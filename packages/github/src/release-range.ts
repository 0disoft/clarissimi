import {
  MAX_RELEASE_REVIEW_ASSOCIATIONS,
  MAX_RELEASE_REVIEW_COMMITS,
  MAX_RELEASE_COMPARE_PAGES,
  MAX_RELEASE_RANGE_PAGES,
  MAX_RELEASE_RANGE_COMMITS,
  RELEASE_ASSOCIATION_CONCURRENCY,
  RELEASE_COMPARE_PAGE_SIZE,
  appendReleaseComparisonPage,
  type ReleaseComparisonStatus,
  type ReleaseRangePage,
  type ReleaseRangeReadStep,
  type ReleaseReviewCommit,
  type ReleaseScopeProgressState,
} from "@clarissimi/schemas";

export { RELEASE_COMPARE_PAGE_SIZE };
export const RELEASE_ASSOCIATION_LIMIT = MAX_RELEASE_REVIEW_ASSOCIATIONS;
export const MAX_TAG_OBJECTS = 4;
export const RELEASE_REQUEST_LIMIT =
  2 * (1 + MAX_TAG_OBJECTS) + MAX_RELEASE_COMPARE_PAGES + MAX_RELEASE_REVIEW_COMMITS;

export const RANGE_REQUEST_LIMIT =
  2 * (1 + MAX_TAG_OBJECTS) + MAX_RELEASE_RANGE_PAGES + MAX_RELEASE_RANGE_COMMITS;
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

export class GitHubReleaseRangeError extends Error {
  constructor(
    message: string,
    readonly code: "not_ancestor" | "incomplete_response" | "tags_moved" = "incomplete_response",
  ) {
    super(message);
  }
}

export type ReleaseRangeReadFailure = {
  readonly step: ReleaseRangeReadStep;
  readonly error: unknown;
};

interface ReleaseRangeOptions {
  readonly allPages?: boolean;
  readonly parallelAssociations?: boolean;
  readonly checkpoint?: {
    readonly state: ReleaseScopeProgressState;
    readonly usePinnedTags: boolean;
    saveTag(endpoint: "base" | "head", sha: string): Promise<void>;
    savePage(page: ReleaseRangePage): Promise<void>;
    saveAssociation(association: ReleaseReviewCommit): Promise<void>;
    saveFailures(failures: readonly ReleaseRangeReadFailure[]): Promise<void>;
  };
}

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
  options: ReleaseRangeOptions = {},
) {
  const { checkpoint } = options;
  const maxPages = options.allPages ? MAX_RELEASE_RANGE_PAGES : MAX_RELEASE_COMPARE_PAGES;
  const failures: ReleaseRangeReadFailure[] = [];
  async function read<T>(step: ReleaseRangeReadStep, work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error) {
      failures.push({ step, error });
      throw error;
    }
  }
  async function resolveTag(endpoint: "base" | "head", tag: string) {
    const saved = checkpoint?.state[endpoint] ?? null;
    if (checkpoint?.usePinnedTags && saved !== null) return saved;
    const sha = await read({ kind: "tag", endpoint }, async () => {
      const live = await client.resolveTag(repository, tag);
      if (saved !== null && live !== saved)
        throw new GitHubReleaseRangeError(
          "A release tag moved. Use --resume --use-pinned-tags to keep the saved range, or choose a new progress file.",
          "tags_moved",
        );
      return live;
    });
    if (saved === null) await checkpoint?.saveTag(endpoint, sha);
    return sha;
  }

  try {
    const base = await resolveTag("base", fromTag);
    const head = fromTag === toTag ? base : await resolveTag("head", toTag);
    const compared = new Set<string>();
    let total = 0;
    let coverage: ReleaseComparisonStatus = "complete";
    if (base !== head) {
      for (let page = 1; page <= maxPages; page += 1) {
        const acceptPage = (result: ReleaseRangePage) => {
          if (page === 1) total = result.total;
          if (!appendReleaseComparisonPage(compared, base, page, total, result))
            throw new GitHubReleaseRangeError(
              "GitHub returned inconsistent commit comparison pages.",
            );
        };
        const saved = checkpoint?.state.pages[page - 1];
        if (saved !== undefined) {
          acceptPage(saved);
        } else {
          const received = await read({ kind: "comparison", page }, async () => {
            const result = await client.compareCommits(repository, base, head, page);
            if (result.status !== "ahead" || result.mergeBase !== base)
              throw new GitHubReleaseRangeError(
                "The older tag must be an ancestor of the newer tag.",
                "not_ancestor",
              );
            const normalized = { total: result.total, commits: result.commits };
            acceptPage(normalized);
            return normalized;
          });
          await checkpoint?.savePage(received);
        }
        if (compared.size === total) {
          if (total === 0 || !compared.has(head)) coverage = "comparison_incomplete";
          break;
        }
        if (page === maxPages) coverage = "commit_limit";
      }
    }

    const associations = new Map(checkpoint?.state.associations.map((entry) => [entry.sha, entry]));
    const pending = [...compared].filter((sha) => !associations.has(sha));
    await collectAssociations(
      pending,
      options.parallelAssociations ? RELEASE_ASSOCIATION_CONCURRENCY : 1,
      () => failures.length > 0,
      async (sha) => {
        const result = await read({ kind: "association", commit: sha }, () =>
          client.listAssociatedPullRequests(repository, sha),
        );
        const entry = summarizeAssociation(sha, result, repository, compared);
        await checkpoint?.saveAssociation(entry);
        associations.set(sha, entry);
      },
    );
    const commits = [...compared].map((sha) => associations.get(sha)!);
    const pullRequests = new Set(
      commits.flatMap(({ status, candidates }) => (status === "matched" ? candidates : [])),
    );
    if (checkpoint?.state.lastFailures.length) await checkpoint.saveFailures([]);
    return {
      repository,
      base: { tag: fromTag, sha: base },
      head: { tag: toTag, sha: head },
      comparison: { total, inspected: compared.size, coverage },
      commits,
      pullRequests: [...pullRequests].sort((a, b) => a - b),
    };
  } catch (error) {
    if (failures.length > 0) await checkpoint?.saveFailures(failures);
    throw error;
  }
}

async function collectAssociations(
  pending: readonly string[],
  concurrency: number,
  readFailed: () => boolean,
  collect: (sha: string) => Promise<void>,
) {
  let next = 0;
  let failure: { error: unknown } | undefined;
  const worker = async () => {
    while (failure === undefined && !readFailed() && next < pending.length) {
      const sha = pending[next++]!;
      try {
        await collect(sha);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
  if (failure !== undefined) throw failure.error;
}

function summarizeAssociation(
  sha: string,
  { pulls, truncated }: Awaited<ReturnType<GitHubReleaseClient["listAssociatedPullRequests"]>>,
  repository: string,
  compared: ReadonlySet<string>,
): ReleaseReviewCommit {
  const merged = pulls.filter(
    (pull) =>
      pull.repository.toLowerCase() === repository.toLowerCase() && pull.mergeCommit !== null,
  );
  const candidates = [...new Set(merged.map(({ number }) => number))].sort((a, b) => a - b);
  const matched = merged[0];
  if (truncated) return { sha, status: "association_limit", candidates };
  if (matched === undefined) return { sha, status: "unmatched", candidates };
  if (merged.length > 1) return { sha, status: "ambiguous", candidates };
  if (!compared.has(matched.mergeCommit!))
    return { sha, status: "merge_commit_not_observed", candidates };
  return { sha, status: "matched", candidates };
}
