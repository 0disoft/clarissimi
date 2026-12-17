import { join } from "node:path";
import { DRAFTS_DIR_PATH, RendererValidationError } from "@clarissimi/renderers";
import { CliUsageError, getRepeatedStringFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeOutput } from "./output.js";
import { pathKey } from "./paths.js";
import { writeReleaseHandoffFailure } from "./release-handoff.js";
import {
  observeReleaseInventory,
  recognitionStatus,
  describeInventory,
  type InventoryActor,
} from "./release-inventory.js";
import { readPlanningBatch } from "./release-status.js";
import { loadReleaseWork } from "./release-work.js";
import { inspectReviewDecisions } from "./review-batch.js";

const command = "recognition-gaps";

export async function runRecognitionGaps(args: ParsedArgs, io: CliIo) {
  const work = getStringFlag(args, "work-dir");
  const reviews = getRepeatedStringFlag(args, "review");
  const decisions = getRepeatedStringFlag(args, "decisions");
  if (
    !work ||
    args.positionals.length ||
    reviews.length !== decisions.length ||
    reviews.length > 25
  )
    throw new CliUsageError(
      "Use --work-dir with up to 25 matching --review and --decisions pairs.",
    );
  try {
    const state = await loadReleaseWork(io, work);
    const { scope } = state;
    const holds = new Map<string, "defer" | "request_changes">();
    const reviewed = new Set<string>();
    for (const [i, file] of reviews.entries()) {
      const review = await inspectReviewDecisions(
        resolveFromCwd(io.cwd, file),
        resolveFromCwd(io.cwd, decisions[i]!),
        io.cwd,
      );
      const repo = scope.repositories.find(
        (r) => pathKey(join(r.root, DRAFTS_DIR_PATH)) === pathKey(review.draftsDir),
      );
      for (const {
        filename,
        decision,
        assessment: { source },
      } of review.entries) {
        const key = pathKey(join(review.draftsDir, filename));
        if (
          !repo ||
          source.repository.toLowerCase() !== repo.repository ||
          !repo.pullRequests.includes(source.pullRequestNumber) ||
          reviewed.has(key)
        )
          throw new CliUsageError("Review entries must be unique and belong to this release.");
        reviewed.add(key);
        if (decision === "defer" || decision === "request_changes") holds.set(key, decision);
      }
    }
    const actors = new Map<string, InventoryActor>();
    const add = ({ repository, number, accountId, login }: InventoryActor) =>
      actors.set(repository + "#" + number + ":" + accountId, {
        repository,
        number,
        accountId,
        login,
      });
    const incomplete = [];
    for (let batch = 1; batch <= state.batchCount; batch++) {
      const { selected, planned, lookups } = await readPlanningBatch(state, batch);
      // A retry can checkpoint a complete lookup before publishing its replacement index.
      const replaced = new Set<string>();
      for (const { repository, pullRequestNumber: number, candidates } of lookups) {
        const key = repository + "#" + number;
        if (planned.coverage.get(key)?.status === "complete") continue;
        replaced.add(key);
        planned.coverage.set(key, { status: "complete", reasons: [] });
        for (const { accountId, login } of candidates)
          add({ repository, number, accountId, login });
      }
      for (const actor of planned.candidates) {
        if (!replaced.has(actor.repository + "#" + actor.number)) add(actor);
      }
      for (const [repository, numbers] of selected)
        for (const pullRequestNumber of numbers) {
          const lookup = planned.coverage.get(repository + "#" + pullRequestNumber) ?? {
            status: "not_collected",
            reasons: ["no_saved_lookup"],
          };
          if (lookup.status !== "complete")
            incomplete.push({ repository, pullRequestNumber, ...lookup });
        }
    }
    const partial = scope.confirmations
      .filter((c) => c.status === "partial")
      .map(({ repository, unresolvedCommits, uninspectedCommits }) => ({
        repository,
        unresolvedCommits,
        uninspectedCommits,
      }));
    const repositories = [];
    const entries = [];
    const counts = {
      recorded: 0,
      pending_review: 0,
      deferred: 0,
      request_changes: 0,
      unrecorded: 0,
      unknown: 0,
    };
    for (const repo of scope.repositories) {
      const inventory = await observeReleaseInventory(repo.root, repo);
      const { ledger, inbox } = describeInventory(inventory);
      repositories.push({
        repository: repo.repository,
        ledger: ledger.status,
        inbox: inbox.status,
      });
      for (const actor of inventory.actors ?? []) add(actor);
      for (const { repository, number, accountId, login } of actors.values()) {
        if (repository !== repo.repository) continue;
        const current = recognitionStatus(inventory, {
          source: { repository, event: "merged_pull_request", pullRequestNumber: number },
          contributor: { platform: "github", id: accountId },
        });
        let status: keyof typeof counts = current.status;
        if (current.status === "pending_review") {
          const choices = current.drafts.map(({ filename, approval }) =>
            approval === "draft"
              ? holds.get(pathKey(join(repo.root, DRAFTS_DIR_PATH, filename)))
              : undefined,
          );
          if (choices.includes("request_changes")) status = "request_changes";
          else if (choices.every((choice) => choice === "defer")) status = "deferred";
        }
        counts[status]++;
        entries.push({ repository, pullRequestNumber: number, accountId, login, status });
      }
    }
    entries.sort(
      (a, b) =>
        a.repository.localeCompare(b.repository) ||
        a.pullRequestNumber - b.pullRequestNumber ||
        a.accountId.localeCompare(b.accountId),
    );
    const accounts = new Set(entries.map((e) => e.accountId)).size;
    const message = `Recognition: ${accounts} accounts, ${entries.length} contributions. Incomplete PR lookups: ${incomplete.length}. Partial confirmations: ${partial.length}.`;
    writeOutput(
      io,
      args,
      {
        ok: true,
        command,
        schemaVersion: "clarissimi.recognition-gaps/v1",
        accounts,
        counts,
        entries,
        incomplete,
        partial,
        repositories,
        message,
      },
      [
        ...repositories.map((r) => `${r.repository}: ledger ${r.ledger}, inbox ${r.inbox}`),
        ...partial.map(
          (c) =>
            `${c.repository}: ${c.unresolvedCommits} unresolved and ${c.uninspectedCommits} uninspected commits`,
        ),
        ...incomplete.map(
          (p) => `${p.repository}#${p.pullRequestNumber}: ${p.status} ${p.reasons.join(", ")}`,
        ),
        ...entries.map(
          (e) => `${e.repository}#${e.pullRequestNumber} @${e.login} (${e.accountId}): ${e.status}`,
        ),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof RendererValidationError)
      throw new CliUsageError("Review content changed. Refresh the manifest and decisions.");
    return writeReleaseHandoffFailure(io, args, command, error);
  }
}
