import {
  MAX_RELEASE_REVIEW_ASSOCIATIONS,
  MAX_RELEASE_REVIEW_COMMITS,
  type ReleaseComparisonStatus,
  type ReleaseReviewCommitStatus,
} from "@clarissimi/schemas";

export const RELEASE_COMPARE_PAGE_SIZE = 25;
const MAX_COMPARE_PAGES = MAX_RELEASE_REVIEW_COMMITS / RELEASE_COMPARE_PAGE_SIZE;
export const RELEASE_ASSOCIATION_LIMIT = MAX_RELEASE_REVIEW_ASSOCIATIONS;

export interface GitHubReleaseClient {
  resolveTag(repository: string, tag: string): Promise<string>;
  compareCommits(
    repository: string,
    base: string,
    head: string,
    page: number,
  ): Promise<{
    readonly status: string;
    readonly mergeBase: string;
    readonly total: number;
    readonly commits: readonly string[];
  }>;
  listAssociatedPullRequests(
    repository: string,
    commit: string,
  ): Promise<{
    readonly pulls: readonly {
      readonly number: number;
      readonly repository: string;
      readonly mergeCommit: string | null;
    }[];
    readonly truncated: boolean;
  }>;
}

export class GitHubReleaseRangeError extends Error {}

export function isGitHubTagName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !/[\uD800-\uDFFF]/u.test(value) &&
    value.length <= 255 &&
    !value.includes("..") &&
    !value.includes("@{") &&
    !value.endsWith(".") &&
    !Array.from(value).some(
      (char) => char <= " " || char === "\x7f" || "~^:?*[\\".includes(char),
    ) &&
    value
      .split("/")
      .every(
        (segment) => segment.length > 0 && !segment.startsWith(".") && !segment.endsWith(".lock"),
      )
  );
}

export async function collectGitHubReleaseRange(
  client: GitHubReleaseClient,
  repository: string,
  fromTag: string,
  toTag: string,
) {
  const base = await client.resolveTag(repository, fromTag);
  const head = fromTag === toTag ? base : await client.resolveTag(repository, toTag);
  const compared = new Set<string>();
  let total = 0;
  let coverage: ReleaseComparisonStatus = "complete";
  if (base !== head) {
    for (let page = 1; page <= MAX_COMPARE_PAGES; page += 1) {
      const result = await client.compareCommits(repository, base, head, page);
      if (result.status !== "ahead" || result.mergeBase !== base)
        throw new GitHubReleaseRangeError("The older tag must be an ancestor of the newer tag.");
      if (page === 1) total = result.total;
      for (const sha of result.commits) compared.add(sha);
      if (
        total !== result.total ||
        result.commits.length !==
          Math.min(RELEASE_COMPARE_PAGE_SIZE, total - (page - 1) * RELEASE_COMPARE_PAGE_SIZE) ||
        compared.size !== (page - 1) * RELEASE_COMPARE_PAGE_SIZE + result.commits.length ||
        compared.has(base)
      ) {
        throw new GitHubReleaseRangeError("GitHub returned inconsistent commit comparison pages.");
      }
      if (compared.size === total) {
        if (total === 0 || !compared.has(head)) coverage = "comparison_incomplete";
        break;
      }
      if (page === MAX_COMPARE_PAGES) coverage = "commit_limit";
    }
  }

  const pullRequests = new Set<number>();
  const commits = [];
  for (const sha of compared) {
    const { pulls, truncated } = await client.listAssociatedPullRequests(repository, sha);
    const merged = pulls.filter(
      (pull) => pull.repository === repository && pull.mergeCommit !== null,
    );
    const candidates = [...new Set(merged.map(({ number }) => number))].sort((a, b) => a - b);
    const matched = merged[0];
    let status: ReleaseReviewCommitStatus;
    if (truncated) status = "association_limit";
    else if (matched === undefined) status = "unmatched";
    else if (merged.length > 1) status = "ambiguous";
    else if (!compared.has(matched.mergeCommit!)) status = "merge_commit_not_observed";
    else {
      status = "matched";
      pullRequests.add(matched.number);
    }
    commits.push({ sha, status, candidates });
  }
  return {
    repository,
    base: { tag: fromTag, sha: base },
    head: { tag: toTag, sha: head },
    comparison: { total, inspected: compared.size, coverage },
    commits,
    pullRequests: [...pullRequests].sort((a, b) => a - b),
  };
}
