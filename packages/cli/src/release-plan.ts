import { extname, join } from "node:path";

import { CONTRIBUTIONS_JSONL_PATH, renderPrettyJson } from "@clarissimi/renderers";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { createCandidateGitHubClient } from "./candidate-discovery.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, writeTextFileExclusive, type CliIo } from "./io.js";
import { writeFailure } from "./output.js";
import { createReleaseCollection } from "./release-collection.js";
import { pathsReferToSameFile } from "./paths.js";
import { runConfirmedReleasePlan } from "./release-plan-confirmed.js";
import {
  RELEASE_PLAN_COMMAND as COMMAND,
  planReleaseRepository,
  releasePlanReport,
  renderPlannedRepositories,
  reportOutput,
  type PlannedRepository,
} from "./release-planning.js";
import { readReleaseScope, releaseOutputPath } from "./release-scope.js";
import { stageReleaseSelection } from "./release-staging.js";
import { readSavedReleaseSelections, selectedPullRequests } from "./saved-release-plan.js";

type ReleaseScope = Awaited<ReturnType<typeof readReleaseScope>>;

export async function runReleasePlan(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const confirmed = getRepeatedStringFlag(args, "confirmed");
  if (confirmed.length > 0) return runConfirmedReleasePlan(args, io, confirmed);
  if (args.flags.has("all-batches") || args.flags.has("work-dir"))
    throw new CliUsageError("--all-batches and --work-dir require --confirmed.");
  if (getStringFlag(args, "plan-progress") !== undefined)
    throw new CliUsageError("--plan-progress requires --confirmed.");
  if (getStringFlag(args, "out-dir") !== undefined || getStringFlag(args, "batch") !== undefined)
    throw new CliUsageError("--out-dir and --batch require --confirmed.");
  const scope = await readReleaseScope(args, io, true);
  const tokens = getRepeatedStringFlag(args, "select");
  const fromPlan = getStringFlag(args, "from-plan");
  const repository = getStringFlag(args, "repo");
  const candidates = getRepeatedStringFlag(args, "candidate");
  const out = getStringFlag(args, "out");
  if (fromPlan === undefined && (repository !== undefined || candidates.length > 0))
    throw new CliUsageError("--repo and --candidate require --from-plan.");
  if (fromPlan !== undefined && (out !== undefined || tokens.length > 0))
    throw new CliUsageError("Use --from-plan without --out or --select.");
  if (tokens.length > 0 && out !== undefined)
    throw new CliUsageError("Use --out for planning or --select for staging.");
  if (out !== undefined && extname(out).toLowerCase() !== ".json")
    throw new CliUsageError("Save a release plan to a .json file.");
  const selections =
    fromPlan === undefined
      ? tokens.map((token) => ({ token }))
      : await readSavedReleaseSelections(
          resolveFromCwd(io.cwd, fromPlan),
          scope,
          repository,
          candidates,
        );
  const progressPath = getStringFlag(args, "progress");
  const resume = getBooleanFlag(args, "resume");
  const retryProvider = getBooleanFlag(args, "retry-provider");
  if (resume && progressPath === undefined)
    throw new CliUsageError("--resume requires --progress.");
  if (retryProvider && !resume) throw new CliUsageError("--retry-provider requires --resume.");
  if (progressPath !== undefined && selections.length === 0)
    throw new CliUsageError("--progress requires release selections to stage.");
  const progress =
    progressPath === undefined
      ? undefined
      : {
          path: await resolveProgressPath(progressPath, io, scope, fromPlan),
          resume,
          retryProvider,
        };
  if (selections.length > 0) {
    if (args.flags.has("concurrency") || args.flags.has("stats"))
      throw new CliUsageError("--concurrency and --stats are for planning only.");
    const client = createCandidateGitHubClient(io, true);
    const selected = selectedPullRequests(scope.repositories, selections);
    return stageReleaseSelection(args, io, scope.scopePath, client, selected, progress);
  }

  try {
    const collection = createReleaseCollection(io, args);
    const planPath = out === undefined ? null : await releaseOutputPath(out, io, scope);
    const repositories: PlannedRepository[] = [];
    for (const repo of scope.repositories) {
      repositories.push(await planReleaseRepository(repo, collection));
    }
    const { report, exitCode } = releasePlanReport(scope.scopePath, planPath, repositories);
    if (planPath !== null) await writeTextFileExclusive(planPath, renderPrettyJson(report));
    collection.writeOutput(reportOutput(io, args, report.ok), args, report, [
      ...(planPath === null ? [] : [`Saved release plan: ${planPath}`]),
      ...renderPlannedRepositories(repositories),
    ]);
    return exitCode;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function resolveProgressPath(
  requested: string,
  io: CliIo,
  scope: ReleaseScope,
  fromPlan: string | undefined,
) {
  const path = await releaseOutputPath(requested, io, scope);
  const lock = `${path}.lock`;
  await releaseOutputPath(lock, io, scope);
  const protectedPaths = scope.repositories.map(({ root }) =>
    join(root, `${CONTRIBUTIONS_JSONL_PATH}.lock`),
  );
  if (fromPlan !== undefined) protectedPaths.push(resolveFromCwd(io.cwd, fromPlan));
  for (const protectedPath of protectedPaths) {
    if (
      (await pathsReferToSameFile(path, protectedPath)) ||
      (await pathsReferToSameFile(lock, protectedPath))
    )
      throw new CliUsageError(
        "Save release progress separately from the saved plan and ledger locks.",
      );
  }
  return path;
}
