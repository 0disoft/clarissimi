import { MAX_RELEASE_REPORT_REPOSITORIES } from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { planConfirmedBatch } from "./confirmed-batch.js";
import { runAllReleaseBatches } from "./release-work.js";
import { readConfirmedSelection } from "./confirmed-release-scope.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { writeFailure } from "./output.js";
import { createReleaseCollection } from "./release-collection.js";
import {
  resolveNewReleaseOutputDirectory,
  writeNewReleaseDirectory,
} from "./release-scope-output.js";
import {
  RELEASE_PLAN_COMMAND as COMMAND,
  renderPlannedRepositories,
  reportOutput,
} from "./release-planning.js";

export async function runConfirmedReleasePlan(
  args: ParsedArgs,
  io: CliIo,
  inputs: readonly string[],
): Promise<CliExitCode> {
  const out = getStringFlag(args, "out-dir");
  const progressFile = getStringFlag(args, "plan-progress");
  const resume = getBooleanFlag(args, "resume");
  const all = getBooleanFlag(args, "all-batches");
  const workDir = getStringFlag(args, "work-dir");
  if (
    all !== (workDir !== undefined) ||
    (all && (out !== undefined || progressFile !== undefined || args.flags.has("batch")))
  )
    throw new CliUsageError(
      "Use --all-batches with --work-dir instead of --batch, --out-dir or --plan-progress.",
    );
  const batchInput = getStringFlag(args, "batch") ?? "1";
  const batch = Number(batchInput);
  if (
    (out === undefined && !all) ||
    inputs.length > MAX_RELEASE_REPORT_REPOSITORIES ||
    !/^[1-9]\d*$/.test(batchInput) ||
    !Number.isSafeInteger(batch) ||
    args.positionals.length > 0 ||
    ["scope", "out", "from-plan", "repo", "progress"].some(
      (flag) => getStringFlag(args, flag) !== undefined,
    ) ||
    ["select", "candidate"].some((flag) => getRepeatedStringFlag(args, flag).length > 0) ||
    getBooleanFlag(args, "retry-provider")
  )
    throw new CliUsageError(
      "Use 1 to 25 --confirmed <confirmed.json> paths with --out-dir <new-directory> and optional --batch <positive-number>.",
    );
  if (!all && resume && progressFile === undefined)
    throw new CliUsageError("Confirmed batch --resume requires --plan-progress.");

  try {
    const collection = createReleaseCollection(io, args);
    const scope = await readConfirmedSelection(io, inputs, all || progressFile !== undefined);
    if (workDir !== undefined)
      return await runAllReleaseBatches(args, io, scope, workDir, resume, collection);
    if (out === undefined) throw new CliUsageError("Missing --out-dir.");
    const directory = await resolveNewReleaseOutputDirectory(io, out, scope.repositories);
    const { report, exitCode, entries } = await planConfirmedBatch(
      io,
      scope,
      batch,
      directory,
      progressFile,
      resume,
      collection,
    );
    const { indexPath, repositories, unqueried, parts } = report;
    await writeNewReleaseDirectory(directory, entries, indexPath);
    collection.writeOutput(reportOutput(io, args, report.ok), args, report, [
      `Saved confirmed release plan index: ${indexPath}`,
      ...renderPlannedRepositories(repositories),
      ...scope.confirmations
        .filter(({ status }) => status === "partial")
        .map(
          ({ repository, unresolvedCommits, uninspectedCommits }) =>
            `${repository} tag confirmation is partial: ${unresolvedCommits} unresolved and ${uninspectedCommits} uninspected commits.`,
        ),
      ...unqueried.map(
        ({ repository, pullRequests }) =>
          `${repository} not queried in this batch: ${pullRequests.map((number) => `#${number}`).join(", ")}`,
      ),
      ...parts.map(
        ({ scopePath, planPath }) =>
          `Use --scope ${JSON.stringify(scopePath)} with --from-plan ${JSON.stringify(planPath)}.`,
      ),
    ]);
    return exitCode;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}
