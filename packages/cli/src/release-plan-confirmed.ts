import { join } from "node:path";

import { renderPrettyJson } from "@clarissimi/renderers";
import { MAX_RELEASE_REPORT_REPOSITORIES } from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { createCandidateGitHubClient } from "./candidate-discovery.js";
import { openConfirmedPlanProgress } from "./confirmed-plan-progress.js";
import { readConfirmedSelection } from "./confirmed-release-scope.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { MAX_LIVE_PULL_REQUESTS } from "./live-pull-requests.js";
import { writeFailure, writeOutput } from "./output.js";
import {
  resolveNewReleaseOutputDirectory,
  writeNewReleaseDirectory,
} from "./release-scope-output.js";
import {
  RELEASE_PLAN_COMMAND as COMMAND,
  planReleaseRepository,
  releasePlanReport,
  releasePlanningExitCode,
  renderPlannedRepositories,
  reportOutput,
  type PlannedRepository,
} from "./release-planning.js";

export async function runConfirmedReleasePlan(
  args: ParsedArgs,
  io: CliIo,
  inputs: readonly string[],
): Promise<CliExitCode> {
  const out = getStringFlag(args, "out-dir");
  const progressFile = getStringFlag(args, "plan-progress");
  const resume = getBooleanFlag(args, "resume");
  const batchInput = getStringFlag(args, "batch") ?? "1";
  const batch = Number(batchInput);
  if (
    out === undefined ||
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
  if (resume && progressFile === undefined)
    throw new CliUsageError("Confirmed batch --resume requires --plan-progress.");

  try {
    const scope = await readConfirmedSelection(io, inputs, progressFile !== undefined);
    const selection = scope.repositories.flatMap(({ repository, pullRequests }) =>
      pullRequests.map((number) => ({ repository, number })),
    );
    const batchCount = Math.max(1, Math.ceil(selection.length / MAX_LIVE_PULL_REQUESTS));
    if (batch > batchCount) throw new CliUsageError(`Select a batch between 1 and ${batchCount}.`);
    const start = (batch - 1) * MAX_LIVE_PULL_REQUESTS;
    const selected = new Map<string, number[]>();
    for (const { repository, number } of selection.slice(start, start + MAX_LIVE_PULL_REQUESTS)) {
      const numbers = selected.get(repository);
      if (numbers === undefined) selected.set(repository, [number]);
      else numbers.push(number);
    }
    const directory = await resolveNewReleaseOutputDirectory(io, out, scope.repositories);
    const checkpoint =
      progressFile === undefined
        ? undefined
        : await openConfirmedPlanProgress(
            io,
            progressFile,
            directory,
            scope,
            batch,
            selected,
            resume,
          );
    const client = createCandidateGitHubClient(io);
    const repositories = [];
    const unqueried = [];
    for (const repo of scope.repositories) {
      const checked = selected.get(repo.repository) ?? [];
      const pending = repo.pullRequests.filter((number) => !checked.includes(number));
      if (pending.length > 0)
        unqueried.push({ repository: repo.repository, pullRequests: pending });
      if (checked.length > 0)
        repositories.push(
          await planReleaseRepository({ ...repo, pullRequests: checked }, client, checkpoint),
        );
    }
    const plans = makeConfirmedPartPlans(directory, scope.parts, repositories);
    const exitCode = releasePlanningExitCode(repositories);
    const indexPath = join(directory, "index.json");
    const message = `Checked release recognition for ${Math.min(MAX_LIVE_PULL_REQUESTS, selection.length - start)} of ${selection.length} PRs in batch ${batch}/${batchCount}.`;
    const report = {
      ok: exitCode === CLI_EXIT_CODES.success,
      command: COMMAND,
      schemaVersion: "clarissimi.confirmed-release-plan/v1",
      batch,
      batchCount,
      indexPath,
      confirmations: scope.confirmations,
      repositories,
      unqueried,
      parts: plans.map(({ mapping }) => mapping),
      message,
    };
    await writeNewReleaseDirectory(
      directory,
      [
        ...plans.map(({ mapping, report }) => ({
          path: mapping.planPath,
          value: renderPrettyJson(report),
        })),
        { path: indexPath, value: renderPrettyJson(report) },
      ],
      indexPath,
    );
    writeOutput(reportOutput(io, args, report.ok), args, report, [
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
      ...plans.map(
        ({ mapping: { scopePath, planPath } }) =>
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

function makeConfirmedPartPlans(
  directory: string,
  parts: Awaited<ReturnType<typeof readConfirmedSelection>>["parts"],
  repositories: readonly PlannedRepository[],
) {
  const byRepository = new Map(repositories.map((repo) => [repo.repository, repo]));
  return parts.flatMap(({ scopePath, repository: part }, index) => {
    const repo = byRepository.get(part.repository);
    if (repo === undefined) return [];
    const pullRequests = repo.pullRequests.filter(({ pullRequestNumber }) =>
      part.pullRequests.includes(pullRequestNumber),
    );
    if (pullRequests.length === 0) return [];
    const planPath = join(directory, `plan-${String(index + 1).padStart(3, "0")}.json`);
    const exitCode =
      repo.exitCode === CLI_EXIT_CODES.providerFailure &&
      !pullRequests.some(({ status }) => status === "unavailable")
        ? CLI_EXIT_CODES.success
        : repo.exitCode;
    const { report } = releasePlanReport(scopePath, planPath, [
      { ...repo, pullRequests, exitCode },
    ]);
    return [
      {
        report,
        mapping: {
          repository: part.repository,
          scopePath,
          planPath,
          pullRequests: pullRequests.map(({ pullRequestNumber }) => pullRequestNumber),
        },
      },
    ];
  });
}
