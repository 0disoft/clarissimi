import { stat } from "node:fs/promises";

import { CliUsageError } from "./args.js";
import { parseJsonText, readTextFile } from "./io.js";
import { isGitHubRepository, MAX_LIVE_PULL_REQUESTS } from "./live-pull-requests.js";
import { pathKey } from "./paths.js";
import type { ReleaseRepository } from "./release-scope.js";

export const RELEASE_PLAN_SCHEMA = "clarissimi.release-plan/v1";
const MAX_PLAN_BYTES = 16 * 1024 * 1024;

export interface ReleaseSelection {
  readonly token: string;
  readonly accountId?: string;
}

export function selectedPullRequests(
  repositories: readonly ReleaseRepository[],
  selections: readonly ReleaseSelection[],
) {
  if (
    selections.length === 0 ||
    selections.length > MAX_LIVE_PULL_REQUESTS ||
    new Set(selections.map(({ token }) => token)).size !== selections.length
  )
    throw new CliUsageError("Select up to 25 distinct release tokens.");
  const selected = selections.map((selection) => {
    const parts = /^([^#]+)#([1-9]\d*):[a-f0-9]{64}$/.exec(selection.token);
    const repo = repositories.find(({ repository }) => repository === parts?.[1]);
    const number = Number(parts?.[2]);
    if (repo === undefined || !repo.pullRequests.includes(number))
      throw new CliUsageError("Select release tokens for PRs in the supplied scope.");
    return { repo, target: { ...selection, number } };
  });
  const repo = selected[0]!.repo;
  if (selected.some((selection) => selection.repo !== repo))
    throw new CliUsageError("Stage release selections for one local repository per invocation.");
  return { repo, targets: selected.map(({ target }) => target) };
}

export type SelectedReleaseTargets = ReturnType<typeof selectedPullRequests>;

export async function readSavedReleaseSelections(
  path: string,
  scope: { readonly scopePath: string; readonly repositories: readonly ReleaseRepository[] },
  repository: string | undefined,
  candidates: readonly string[],
): Promise<ReleaseSelection[]> {
  if (!isGitHubRepository(repository))
    throw new CliUsageError("--from-plan requires --repo <owner/name>.");
  const repo = scope.repositories.find((entry) => entry.repository === repository.toLowerCase());
  if (repo === undefined)
    throw new CliUsageError("Select one repository in the supplied release scope.");

  if (
    candidates.length === 0 ||
    candidates.length > MAX_LIVE_PULL_REQUESTS ||
    new Set(candidates).size !== candidates.length
  )
    throw new CliUsageError("Select 1 to 25 distinct --candidate <pr:account-id> pairs.");
  const requested = candidates.map((pair) => {
    const match = /^([1-9]\d*):([1-9]\d{0,19})$/.exec(pair);
    const number = Number(match?.[1]);
    if (match === null || !repo.pullRequests.includes(number))
      throw new CliUsageError(
        "Use --candidate <pr:account-id> for a PR in the selected repository.",
      );
    return { number, accountId: match[2]! };
  });

  const plan = await readPlan(path);
  if (
    !isRecord(plan) ||
    plan.schemaVersion !== RELEASE_PLAN_SCHEMA ||
    plan.command !== "release-plan" ||
    typeof plan.scopePath !== "string" ||
    pathKey(plan.scopePath) !== pathKey(scope.scopePath)
  )
    throw new CliUsageError("Use a saved release-plan/v1 report for the supplied scope file.");

  const savedRepo = findUnique(plan.repositories, "repository", repo.repository);
  if (typeof savedRepo?.root !== "string" || pathKey(savedRepo.root) !== pathKey(repo.root))
    throw new CliUsageError("The selected checkout no longer matches the saved release plan.");

  return requested.map(({ number, accountId }) => {
    const pr = findUnique(savedRepo.pullRequests, "pullRequestNumber", number);
    const candidate = findUnique(pr?.entries, "accountId", accountId);
    const token = candidate?.selectionToken;
    const prefix = `${repo.repository}#${number}:`;
    if (
      candidate?.status !== "unrecorded" ||
      typeof token !== "string" ||
      !token.startsWith(prefix) ||
      !/^[a-f0-9]{64}$/.test(token.slice(prefix.length))
    )
      throw new CliUsageError(
        "Select an unrecorded PR and account pair in the saved release plan.",
      );
    return { token, accountId };
  });
}

async function readPlan(path: string): Promise<unknown> {
  try {
    const info = await stat(path);
    if (!info.isFile() || info.size > MAX_PLAN_BYTES) throw new Error();
    const text = await readTextFile(path);
    if (Buffer.byteLength(text) > MAX_PLAN_BYTES) throw new Error();
    return parseJsonText(text, path);
  } catch {
    throw new CliUsageError("Use a readable saved release plan JSON file of at most 16 MiB.");
  }
}

function findUnique(value: unknown, key: string, expected: string | number) {
  if (!Array.isArray(value)) return undefined;
  const matches = (value as unknown[]).filter(isRecord).filter((entry) => entry[key] === expected);
  return matches.length === 1 ? matches[0] : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
