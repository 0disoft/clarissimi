import {
  MAX_RELEASE_REVIEW_COMMITS,
  MAX_RELEASE_RANGE_COMMITS,
  isCommitSha,
  parseReleaseReviewCommit,
  type ReleaseReviewCommit,
} from "./release-scope-review.js";

export const RELEASE_SCOPE_PROGRESS_SCHEMA = "clarissimi.release-scope-progress/v1";
export const RELEASE_COMPARE_PAGE_SIZE = 25;
export const MAX_RELEASE_COMPARE_PAGES = MAX_RELEASE_REVIEW_COMMITS / RELEASE_COMPARE_PAGE_SIZE;
export const MAX_RELEASE_RANGE_PAGES = MAX_RELEASE_RANGE_COMMITS / RELEASE_COMPARE_PAGE_SIZE;
export const RANGE_PROGRESS_SCHEMA = "clarissimi.release-range-progress/v1";
export const RELEASE_ASSOCIATION_CONCURRENCY = 3;

export interface ReleaseRangePage {
  readonly total: number;
  readonly commits: readonly string[];
}

export type ReleaseRangeReadStep =
  | { readonly kind: "tag"; readonly endpoint: "base" | "head" }
  | { readonly kind: "comparison"; readonly page: number }
  | { readonly kind: "association"; readonly commit: string };

const failureCodes = [
  "timeout",
  "rate_limited",
  "incomplete_response",
  "tags_moved",
  "not_ancestor",
  "read_failed",
] as const;

export interface ReleaseRangeFailure {
  readonly step: ReleaseRangeReadStep;
  readonly code: (typeof failureCodes)[number];
}

export interface ReleaseRangeSelection {
  readonly repository: string;
  readonly fromTag: string;
  readonly toTag: string;
}

export interface ReleaseScopeProgressState {
  readonly base: string | null;
  readonly head: string | null;
  readonly pages: readonly ReleaseRangePage[];
  readonly associations: readonly ReleaseReviewCommit[];
  readonly lastFailures: readonly ReleaseRangeFailure[];
}

export function appendReleaseComparisonPage(
  compared: Set<string>,
  base: string,
  page: number,
  total: number,
  result: ReleaseRangePage,
): boolean {
  const offset = (page - 1) * RELEASE_COMPARE_PAGE_SIZE;
  if (
    compared.size !== offset ||
    result.total !== total ||
    (page > 1 && total <= offset) ||
    result.commits.length !== Math.min(RELEASE_COMPARE_PAGE_SIZE, total - offset) ||
    new Set(result.commits).size !== result.commits.length ||
    result.commits.some((sha) => sha === base || compared.has(sha))
  )
    return false;
  for (const sha of result.commits) compared.add(sha);
  return true;
}

export function parseReleaseScopeProgress(
  value: unknown,
  selection: ReleaseRangeSelection,
  allPages = false,
): ReleaseScopeProgressState | undefined {
  const maxPages = allPages ? MAX_RELEASE_RANGE_PAGES : MAX_RELEASE_COMPARE_PAGES;
  if (
    !isRecord(value) ||
    value.schemaVersion !== (allPages ? RANGE_PROGRESS_SCHEMA : RELEASE_SCOPE_PROGRESS_SCHEMA) ||
    value.repository !== selection.repository ||
    value.fromTag !== selection.fromTag ||
    value.toTag !== selection.toTag ||
    !Array.isArray(value.pages) ||
    value.pages.length > maxPages ||
    !Array.isArray(value.associations) ||
    value.associations.length > maxPages * RELEASE_COMPARE_PAGE_SIZE ||
    !Array.isArray(value.lastFailures) ||
    value.lastFailures.length > RELEASE_ASSOCIATION_CONCURRENCY
  )
    return undefined;
  const { base, head } = value;
  if (
    (base !== null && !isCommitSha(base)) ||
    (head !== null && !isCommitSha(head)) ||
    (head !== null && base === null) ||
    (selection.fromTag === selection.toTag && base !== head) ||
    (value.pages.length > 0 && (base === null || head === null || base === head))
  )
    return undefined;

  const pages: ReleaseRangePage[] = [];
  const compared = new Set<string>();
  for (const entry of value.pages as unknown[]) {
    if (
      base === null ||
      !isRecord(entry) ||
      !isCount(entry.total) ||
      !Array.isArray(entry.commits) ||
      !entry.commits.every(isCommitSha)
    )
      return undefined;
    const page = { total: entry.total, commits: entry.commits };
    if (
      !appendReleaseComparisonPage(
        compared,
        base,
        pages.length + 1,
        pages[0]?.total ?? page.total,
        page,
      )
    )
      return undefined;
    pages.push(page);
  }
  if (value.associations.length > 0 && pages.length < maxPages && compared.size !== pages[0]?.total)
    return undefined;
  const associations: ReleaseReviewCommit[] = [];
  const seen = new Set<string>();
  for (const entry of value.associations as unknown[]) {
    const commit = parseReleaseReviewCommit(entry);
    if (commit === undefined || !compared.has(commit.sha) || seen.has(commit.sha)) return undefined;
    seen.add(commit.sha);
    associations.push(commit);
  }
  const lastFailures: ReleaseRangeFailure[] = [];
  for (const entry of value.lastFailures as unknown[]) {
    if (!isRecord(entry)) return undefined;
    const code = failureCodes.find((code) => code === entry.code);
    const step = parseReadStep(entry.step, maxPages);
    if (code === undefined || step === undefined) return undefined;
    lastFailures.push({ code, step });
  }
  return { base, head, pages, associations, lastFailures };
}

function parseReadStep(value: unknown, maxPages: number): ReleaseRangeReadStep | undefined {
  if (!isRecord(value)) return undefined;
  if (value.kind === "tag" && (value.endpoint === "base" || value.endpoint === "head"))
    return { kind: value.kind, endpoint: value.endpoint };
  if (
    value.kind === "comparison" &&
    isCount(value.page) &&
    value.page >= 1 &&
    value.page <= maxPages
  )
    return { kind: value.kind, page: value.page };
  if (value.kind === "association" && isCommitSha(value.commit))
    return { kind: value.kind, commit: value.commit };
  return undefined;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
