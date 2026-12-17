import { join } from "node:path";

import { DRAFTS_DIR_PATH, RendererValidationError } from "@clarissimi/renderers";
import { parseConfirmedPlanProgress } from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { selectConfirmedBatch, type ConfirmedSelection } from "./confirmed-batch.js";
import { confirmedBatchFingerprint, MAX_PROGRESS_BYTES } from "./confirmed-plan-progress.js";
import { CLI_EXIT_CODES } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeOutput } from "./output.js";
import { pathKey } from "./paths.js";
import { contentSha256, parseProgressJson, readRegularFile } from "./progress-files.js";
import { readVerifiedHandoff, writeReleaseHandoffFailure } from "./release-handoff.js";
import {
  describeInventory,
  observeReleaseInventory,
  recognitionStatus,
} from "./release-inventory.js";
import { currentReleaseReportText } from "./release-notes-aggregate.js";
import { batchProgressPath, loadReleaseWork, readBatchIndex } from "./release-work.js";
import { inspectSavedReview } from "./review-batch.js";

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function plannedCandidates(
  bytes: Uint8Array,
  batch: number,
  selected: ReadonlyMap<string, readonly number[]>,
) {
  const value = parseProgressJson(Buffer.from(bytes).toString("utf8"));
  const invalid = new CliUsageError(`Invalid saved plan for batch ${batch}.`);
  if (
    !object(value) ||
    value.schemaVersion !== "clarissimi.confirmed-release-plan/v1" ||
    value.batch !== batch ||
    !Array.isArray(value.repositories)
  )
    throw invalid;
  const candidates = [];
  const coverage = new Map<string, { status: string; reasons: string[] }>();
  const seen = new Set<string>();
  for (const repo of value.repositories as unknown[]) {
    if (!object(repo) || typeof repo.repository !== "string" || !Array.isArray(repo.pullRequests))
      throw invalid;
    const repository = repo.repository;
    for (const pr of repo.pullRequests as unknown[]) {
      if (
        !object(pr) ||
        typeof pr.pullRequestNumber !== "number" ||
        !selected.get(repository)?.includes(pr.pullRequestNumber) ||
        !Array.isArray(pr.entries)
      )
        throw invalid;
      const number = pr.pullRequestNumber;
      const key = repository + "#" + number;
      if (seen.has(key)) throw invalid;
      seen.add(key);
      if (pr.status !== "complete" && pr.status !== "partial" && pr.status !== "unavailable")
        throw invalid;
      const flags = pr.coverage;
      const reasons = object(flags)
        ? Object.keys(flags).filter((name) => Boolean(flags[name]))
        : [];
      if (typeof pr.reason === "string") reasons.push(pr.reason);
      coverage.set(key, { status: pr.status, reasons });
      for (const entry of pr.entries as unknown[]) {
        if (
          !object(entry) ||
          typeof entry.accountId !== "string" ||
          typeof entry.login !== "string" ||
          typeof entry.status !== "string"
        )
          throw invalid;
        candidates.push({
          repository,
          number,
          login: entry.login,
          accountId: entry.accountId,
          status: entry.status,
        });
      }
    }
  }
  if (seen.size !== [...selected.values()].flat().length) throw invalid;
  return { candidates, coverage };
}

export async function readPlanningBatch(
  state: Awaited<ReturnType<typeof loadReleaseWork>>,
  batch: number,
) {
  const { scope, directory } = state;
  const { selected } = selectConfirmedBatch(scope, batch);
  const index = await readBatchIndex(state, batch);

  const checkpoint = await readRegularFile(batchProgressPath(directory, batch), MAX_PROGRESS_BYTES);
  const lookups =
    checkpoint === undefined
      ? []
      : parseConfirmedPlanProgress(
          parseProgressJson(checkpoint),
          confirmedBatchFingerprint(scope, batch, selected),
          selected,
        );
  if (!lookups) throw new CliUsageError(`Invalid lookup checkpoint for batch ${batch}.`);

  return {
    index,
    lookups,
    selected,
    planned: index
      ? plannedCandidates(index.bytes, batch, selected)
      : { candidates: [], coverage: new Map<string, { status: string; reasons: string[] }>() },
  };
}

async function reviewStatus(path: string, io: CliIo, scope: ConfirmedSelection) {
  const review = await inspectSavedReview(resolveFromCwd(io.cwd, path), io.cwd);
  const repo = scope.repositories.find(
    (repo) => pathKey(join(repo.root, DRAFTS_DIR_PATH)) === pathKey(review.draftsDir),
  );
  if (
    !repo ||
    review.entries.some(
      ({ assessment: { source } }) =>
        source.repository.toLowerCase() !== repo.repository ||
        !repo.pullRequests.includes(source.pullRequestNumber),
    )
  )
    throw new CliUsageError("The review does not match this release work.");
  return { status: "verified", drafts: review.entries.length };
}

export async function runReleaseStatus(args: ParsedArgs, io: CliIo) {
  const workDir = getStringFlag(args, "work-dir");
  const reviewPath = getStringFlag(args, "review");
  const handoffPath = getStringFlag(args, "handoff");
  if (!workDir || args.positionals.length)
    throw new CliUsageError("Use release-status --work-dir <directory>.");
  if (!handoffPath && args.flags.has("handoff-sha256"))
    throw new CliUsageError("--handoff-sha256 requires --handoff.");
  try {
    const state = await loadReleaseWork(io, workDir);
    const { scope, work, directory, batchCount, total } = state;
    const inventories = new Map<string, Awaited<ReturnType<typeof observeReleaseInventory>>>();
    const repositories = [];
    for (const repo of scope.repositories) {
      const inventory = await observeReleaseInventory(repo.root);
      inventories.set(repo.repository, inventory);
      repositories.push({ repository: repo.repository, ...describeInventory(inventory) });
    }
    const counts = { recorded: 0, pending_review: 0, unrecorded: 0, unknown: 0 };
    const changes = [];
    const batches = [];
    for (let batch = 1; batch <= batchCount; batch++) {
      const { index, lookups, planned } = await readPlanningBatch(state, batch);
      const complete = work.batches[batch - 1]?.complete ?? false;
      batches.push({
        batch,
        complete,
        indexPath: index?.indexPath ?? null,
        checkpointed: lookups.length,
      });
      if (!index) continue;
      for (const item of planned.candidates) {
        const { repository, number, accountId } = item;
        const inventory = inventories.get(repository);
        if (!inventory) throw new CliUsageError("Batch repository is outside this release.");
        const current = recognitionStatus(inventory, {
          source: { repository, event: "merged_pull_request", pullRequestNumber: number },
          contributor: { platform: "github", id: accountId },
        });
        counts[current.status]++;
        if (item.status !== current.status)
          changes.push({
            repository,
            pullRequestNumber: number,
            accountId,
            previous: item.status,
            current: current.status,
          });
      }
    }
    const review = reviewPath === undefined ? null : await reviewStatus(reviewPath, io, scope);
    let handoff = "not_checked";
    if (handoffPath !== undefined) {
      const { manifest } = await readVerifiedHandoff(args, io);
      const report = await currentReleaseReportText(scope);
      handoff = contentSha256(report) === manifest.reportSha256 ? "verified" : "stale";
    }
    const completedBatches = batches.filter((item) => item.complete).length;
    const nextBatch = batches.find((item) => !item.complete)?.batch ?? null;
    const partialConfirmations = scope.confirmations.filter(
      (item) => item.status === "partial",
    ).length;
    let nextAction = "prepare_handoff";
    if (repositories.some((repo) => repo.exitCode !== 0)) nextAction = "check_inventory";
    else if (nextBatch !== null) nextAction = "resume_planning";
    else if (counts.pending_review) nextAction = "review_drafts";
    else if (handoff === "stale") nextAction = "refresh_handoff";
    else if (partialConfirmations) nextAction = "review_scope";
    else if (handoff === "verified") nextAction = "compose_release_draft";
    else if (counts.unrecorded) nextAction = "select_candidates";
    const resumeArgs =
      nextBatch === null
        ? null
        : [
            "release-plan",
            ...work.manifests.flatMap((path) => ["--confirmed", path]),
            "--all-batches",
            "--work-dir",
            directory,
            "--resume",
          ];
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: "release-status",
        schemaVersion: "clarissimi.release-status/v1",
        workDir: directory,
        batchCount,
        completedBatches,
        totalPullRequests: total,
        nextBatch,
        batches,
        partialConfirmations,
        repositories,
        counts,
        changes,
        review,
        handoff,
        nextAction,
        resumeArgs,
        message: `Release planning: ${completedBatches}/${batchCount} batches for ${total} PRs.`,
      },
      [
        `Partial confirmations: ${partialConfirmations}. Recorded: ${counts.recorded}. Pending review: ${counts.pending_review}. Unrecorded: ${counts.unrecorded}. Unknown: ${counts.unknown}.`,
        `Changed since planning: ${changes.length}. Review: ${review?.status ?? "not_checked"}. Handoff: ${handoff}.`,
        ...repositories.map(
          (repo) =>
            repo.repository + " — ledger " + repo.ledger.status + ", inbox " + repo.inbox.status,
        ),
        ...batches.map(
          (item) =>
            `Batch ${item.batch}: ${item.complete ? "complete" : "incomplete"}, ${item.checkpointed} saved PR lookups${item.indexPath ? " — " + item.indexPath : ""}`,
        ),
        `Next: ${nextAction}${nextBatch === null ? "" : " (batch " + nextBatch + ")"}`,
        ...(resumeArgs === null ? [] : [`Resume arguments: ${JSON.stringify(resumeArgs)}`]),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof RendererValidationError)
      throw new CliUsageError("The saved review or draft changed. Review it again.");
    return writeReleaseHandoffFailure(io, args, "release-status", error);
  }
}
