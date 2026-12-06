import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";

const REPOSITORY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/;
export const MAX_LIVE_PULL_REQUESTS = 25;

export function isGitHubRepository(value: unknown): value is string {
  return typeof value === "string" && REPOSITORY_PATTERN.test(value);
}

export function isPullRequestSelection(values: readonly unknown[]): values is readonly number[] {
  return (
    values.length > 0 &&
    values.length <= MAX_LIVE_PULL_REQUESTS &&
    values.every(
      (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    ) &&
    new Set(values).size === values.length
  );
}

export function selectPullRequests(args: ParsedArgs): { repository: string; numbers: number[] } {
  if (args.flags.has("fixture") || args.flags.has("github-fixture"))
    throw new CliUsageError("Live and fixture inputs cannot be combined.");
  const pr = getStringFlag(args, "pr");
  let repository = getStringFlag(args, "repo");
  let numbersText = getStringFlag(args, "prs");
  if (pr !== undefined) {
    if (repository !== undefined || numbersText !== undefined)
      throw new CliUsageError("Use --pr or --repo with --prs, not both.");
    let url: URL;
    try {
      url = new URL(pr);
    } catch {
      throw new CliUsageError("--pr requires a merged github.com pull request URL.");
    }
    const match = /^\/([^/]+\/[^/]+)\/pull\/([1-9]\d*)\/?$/.exec(url.pathname);
    if (
      url.origin !== "https://github.com" ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      match === null
    ) {
      throw new CliUsageError(
        "--pr requires a plain https://github.com/owner/name/pull/number URL.",
      );
    }
    repository = match[1];
    numbersText = match[2];
  }
  if (!isGitHubRepository(repository) || numbersText === undefined)
    throw new CliUsageError(
      "Live recognition requires --pr <url> or --repo <owner/name> --prs <numbers>.",
    );
  const parts = numbersText.split(",").map((value) => value.trim());
  const numbers = parts.map(Number);
  if (parts.some((value) => !/^[1-9]\d*$/.test(value)) || !isPullRequestSelection(numbers)) {
    throw new CliUsageError("--prs requires 1 to 25 unique positive safe-integer PR numbers.");
  }
  return { repository, numbers };
}
