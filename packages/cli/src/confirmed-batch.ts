import { join } from "node:path";

import { renderPrettyJson } from "@clarissimi/renderers";

import { CliUsageError } from "./args.js";
import { createCandidateGitHubClient } from "./candidate-discovery.js";
import { openConfirmedPlanProgress } from "./confirmed-plan-progress.js";
import type { readConfirmedSelection } from "./confirmed-release-scope.js";
import { CLI_EXIT_CODES } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { MAX_LIVE_PULL_REQUESTS } from "./live-pull-requests.js";
import {
  RELEASE_PLAN_COMMAND as COMMAND,
  planReleaseRepository,
  releasePlanReport,
  releasePlanningExitCode,
  type PlannedRepository,
} from "./release-planning.js";

export type ConfirmedSelection = Awaited<ReturnType<typeof readConfirmedSelection>>;

export function selectConfirmedBatch(scope: ConfirmedSelection, batch: number) {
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
  return { selected, batchCount, total: selection.length, start };
}

export async function planConfirmedBatch(
  io: CliIo,
  scope: ConfirmedSelection,
  batch: number,
  directory: string,
  progressFile: string | undefined,
  resume: boolean,
) {
  const { selected, batchCount, total, start } = selectConfirmedBatch(scope, batch);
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
    if (pending.length > 0) unqueried.push({ repository: repo.repository, pullRequests: pending });
    if (checked.length > 0)
      repositories.push(
        await planReleaseRepository({ ...repo, pullRequests: checked }, client, checkpoint),
      );
  }
  const plans = makeConfirmedPartPlans(directory, scope.parts, repositories);
  const exitCode = releasePlanningExitCode(repositories);
  const indexPath = join(directory, "index.json");
  const message = `Checked release recognition for ${Math.min(MAX_LIVE_PULL_REQUESTS, total - start)} of ${total} PRs in batch ${batch}/${batchCount}.`;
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
  const entries = [
    ...plans.map(({ mapping, report }) => ({
      path: mapping.planPath,
      value: renderPrettyJson(report),
    })),
    { path: indexPath, value: renderPrettyJson(report) },
  ];
  return { report, entries, exitCode };
}

export function confirmedPartPath(directory: string, index: number) {
  return join(directory, `plan-${String(index + 1).padStart(3, "0")}.json`);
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
    const planPath = confirmedPartPath(directory, index);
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
