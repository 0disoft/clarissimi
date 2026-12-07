import { constants } from "node:fs";
import { open } from "node:fs/promises";
import { join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import { renderPrettyJson } from "@clarissimi/renderers";
import {
  RELEASE_SCOPE_CONFIRMATION_SCHEMA,
  RELEASE_SCOPE_DECISIONS_SCHEMA,
  parseReleaseScopeDecisions,
  parseReleaseScopeReview,
} from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { parseJsonText, resolveFromCwd, type CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import { assertRegularFile, contentSha256 } from "./progress-files.js";
import {
  createReleaseScopeParts,
  resolveReleaseScopeDirectory,
  writeReleaseScopeParts,
} from "./release-scope-output.js";

const COMMAND = "release-scope-confirm";
const MAX_INPUT_BYTES = 256 * 1024;

export async function runReleaseScopeConfirm(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const reviewPath = getStringFlag(args, "review");
  const decisionsPath = getStringFlag(args, "decisions");
  const outDir = getStringFlag(args, "out-dir");
  const checkout = getStringFlag(args, "checkout");
  const template = getBooleanFlag(args, "template");
  const selection = template
    ? decisionsPath === undefined && outDir === undefined && checkout === undefined
      ? { mode: "template" as const }
      : undefined
    : decisionsPath !== undefined && outDir !== undefined
      ? { mode: "confirm" as const, decisionsPath, outDir, checkout }
      : undefined;
  if (args.positionals.length > 0 || reviewPath === undefined || selection === undefined)
    throw new CliUsageError(
      "Use --review <review.json> with --template or with --decisions <decisions.json> and --out-dir <new-directory>.",
    );

  const input = await readReleaseScopeDocument(io, reviewPath, "Review");
  const report = parseReleaseScopeReview(input.value);
  if (report === undefined)
    throw new CliUsageError(
      "Review must be a consistent clarissimi.release-scope-review/v1 report.",
    );
  const reviewSha256 = contentSha256(input.bytes);
  if (selection.mode === "template") {
    io.stdout(
      renderPrettyJson({
        schemaVersion: RELEASE_SCOPE_DECISIONS_SCHEMA,
        reviewSha256,
        decisions: [],
      }),
    );
    return CLI_EXIT_CODES.success;
  }

  const decisionsInput = await readReleaseScopeDocument(io, selection.decisionsPath, "Decisions");
  const decisionFile = parseReleaseScopeDecisions(decisionsInput.value);
  if (decisionFile === undefined)
    throw new CliUsageError(
      "Use clarissimi.release-scope-decisions/v1 with unique commit decisions and a reason for each.",
    );
  if (decisionFile.reviewSha256 !== reviewSha256)
    throw new CliUsageError(
      "The decisions do not match the review file SHA-256. Review the current report and regenerate the template.",
    );
  const observed = new Set(report.commits.map(({ sha }) => sha));
  if ([...decisionFile.decisions.keys()].some((commit) => !observed.has(commit)))
    throw new CliUsageError("Every decision must refer to a commit in the review report.");

  try {
    const selected = new Set<number>();
    const unresolvedCommits = [];
    const decisions = [];
    for (const commit of report.commits) {
      const decision = decisionFile.decisions.get(commit.sha);
      if (decision !== undefined) {
        decisions.push(decision);
        if (decision.action === "include") selected.add(decision.pullRequest);
      } else if (commit.status === "matched") {
        selected.add(commit.candidates[0]!);
      } else {
        unresolvedCommits.push(commit);
      }
    }
    const pullRequests = [...selected].sort((left, right) => left - right);
    const { repository, base, head, comparison } = report;
    const { root, directory } = await resolveReleaseScopeDirectory(
      io,
      repository,
      selection.checkout ?? ".",
      selection.outDir,
    );
    const parts = createReleaseScopeParts(root, directory, repository, pullRequests);
    const uninspectedCommits = comparison.total - comparison.inspected;
    const status =
      comparison.coverage === "complete" && unresolvedCommits.length === 0 ? "complete" : "partial";
    const confirmationPath = await writeReleaseScopeParts(directory, parts, "confirmed.json", {
      schemaVersion: RELEASE_SCOPE_CONFIRMATION_SCHEMA,
      repository,
      base,
      head,
      comparison,
      reviewSha256,
      status,
      uninspectedCommits,
      unresolvedCommits,
      decisions,
      scopes: parts.map(({ file, pullRequests, scope }) => ({
        file,
        pullRequests,
        scopeSha256: canonicalJsonSha256(scope),
      })),
    });
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        confirmationPath,
        scopePaths: parts.map(({ file }) => join(directory, file)),
        status,
        confirmedPullRequests: pullRequests.length,
        unresolvedCommits: unresolvedCommits.length,
        uninspectedCommits,
        message: `Saved confirmed release scopes: ${confirmationPath}`,
      },
      [
        `Selected PRs: ${pullRequests.length}. Unresolved commits: ${unresolvedCommits.length}. Uninspected commits: ${uninspectedCommits}. Coverage: ${status}.`,
        ...parts.map(({ file }) => join(directory, file)),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function readReleaseScopeDocument(io: CliIo, input: string, label: "Review" | "Decisions") {
  const path = resolveFromCwd(io.cwd, input);
  try {
    if (!(await assertRegularFile(path, MAX_INPUT_BYTES))) throw new Error();
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || info.nlink > 1 || info.size > MAX_INPUT_BYTES) throw new Error();
      const chunks: Buffer[] = [];
      for await (const chunk of file.createReadStream({ autoClose: false, end: MAX_INPUT_BYTES }))
        chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (bytes.length !== info.size) throw new Error();
      const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      return { bytes, value: parseJsonText(text, path) };
    } finally {
      await file.close();
    }
  } catch {
    throw new CliUsageError(`${label} must be a readable regular JSON file of at most 256 KiB.`);
  }
}
