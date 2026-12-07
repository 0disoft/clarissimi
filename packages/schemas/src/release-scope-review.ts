import {
  MAX_RELEASE_SCOPE_PRS,
  isGitHubRepository,
  isPullRequestNumber,
  isPullRequestSelection,
  releaseScopePartFilename,
} from "./release-scope.js";

export const RELEASE_SCOPE_REVIEW_SCHEMA = "clarissimi.release-scope-review/v1";
export const RELEASE_SCOPE_DECISIONS_SCHEMA = "clarissimi.release-scope-decisions/v1";
export const RELEASE_SCOPE_CONFIRMATION_SCHEMA = "clarissimi.release-scope-confirmation/v1";
export const MAX_RELEASE_REVIEW_COMMITS = 100;
export const MAX_RELEASE_REVIEW_ASSOCIATIONS = 20;

const commitStatuses = [
  "matched",
  "unmatched",
  "ambiguous",
  "association_limit",
  "merge_commit_not_observed",
] as const;
const comparisonStatuses = ["complete", "commit_limit", "comparison_incomplete"] as const;
const COMMIT_SHA = /^[a-f0-9]{40}$/;
const SHA256 = /^[a-f0-9]{64}$/;

export type ReleaseReviewCommitStatus = (typeof commitStatuses)[number];
export type ReleaseComparisonStatus = (typeof comparisonStatuses)[number];

export interface ReleaseReviewCommit {
  readonly sha: string;
  readonly status: ReleaseReviewCommitStatus;
  readonly candidates: readonly number[];
}

export type ReleaseScopeDecision =
  | {
      readonly commit: string;
      readonly action: "include";
      readonly pullRequest: number;
      readonly reason: string;
    }
  | { readonly commit: string; readonly action: "exclude"; readonly reason: string };

export function parseReleaseScopeReview(value: unknown) {
  if (
    !isRecord(value) ||
    value.schemaVersion !== RELEASE_SCOPE_REVIEW_SCHEMA ||
    !isGitHubRepository(value.repository) ||
    !Array.isArray(value.commits) ||
    value.commits.length > MAX_RELEASE_REVIEW_COMMITS ||
    !isRecord(value.comparison)
  )
    return undefined;
  const base = parseReleaseReviewTag(value.base);
  const head = parseReleaseReviewTag(value.head);
  const { total, inspected, coverage } = value.comparison;
  if (
    base === undefined ||
    head === undefined ||
    typeof total !== "number" ||
    !Number.isSafeInteger(total) ||
    total < value.commits.length ||
    inspected !== value.commits.length ||
    !isOneOf(coverage, comparisonStatuses) ||
    (coverage === "complete" && total !== inspected) ||
    (coverage === "commit_limit" && total === inspected)
  )
    return undefined;

  const commits: ReleaseReviewCommit[] = [];
  const seen = new Set<string>();
  const matched = new Set<number>();
  for (const entry of value.commits as unknown[]) {
    const commit = parseReleaseReviewCommit(entry);
    if (commit === undefined || commit.sha === base.sha || seen.has(commit.sha)) return undefined;
    seen.add(commit.sha);
    if (commit.status === "matched") matched.add(commit.candidates[0]!);
    commits.push(commit);
  }
  if (
    (base.sha === head.sha && total !== 0) ||
    (coverage === "complete" && base.sha !== head.sha && !seen.has(head.sha)) ||
    !matchesSuggestedParts(value.scopes, matched)
  )
    return undefined;
  return {
    repository: value.repository.toLowerCase(),
    base,
    head,
    comparison: { total, inspected, coverage },
    commits,
  };
}

export function parseReleaseReviewCommit(value: unknown): ReleaseReviewCommit | undefined {
  if (
    !isRecord(value) ||
    !isCommitSha(value.sha) ||
    !isOneOf(value.status, commitStatuses) ||
    !Array.isArray(value.candidates) ||
    value.candidates.length > MAX_RELEASE_REVIEW_ASSOCIATIONS ||
    !value.candidates.every(isPullRequestNumber) ||
    new Set(value.candidates).size !== value.candidates.length ||
    (value.status === "matched" && value.candidates.length !== 1) ||
    (value.status === "unmatched" && value.candidates.length !== 0)
  )
    return undefined;
  return { sha: value.sha, status: value.status, candidates: value.candidates };
}

export function parseReleaseScopeDecisions(value: unknown) {
  if (
    !isRecord(value) ||
    value.schemaVersion !== RELEASE_SCOPE_DECISIONS_SCHEMA ||
    typeof value.reviewSha256 !== "string" ||
    !SHA256.test(value.reviewSha256) ||
    !Array.isArray(value.decisions) ||
    value.decisions.length > MAX_RELEASE_REVIEW_COMMITS
  )
    return undefined;

  const decisions = new Map<string, ReleaseScopeDecision>();
  for (const entry of value.decisions as unknown[]) {
    if (
      !isRecord(entry) ||
      !isCommitSha(entry.commit) ||
      decisions.has(entry.commit) ||
      typeof entry.reason !== "string" ||
      !entry.reason.trim() ||
      entry.reason.length > 500
    )
      return undefined;
    const { commit, action, reason, pullRequest } = entry;
    if (action === "include" && isPullRequestNumber(pullRequest))
      decisions.set(commit, { commit, action, pullRequest, reason: reason.trim() });
    else if (action === "exclude" && pullRequest === undefined)
      decisions.set(commit, { commit, action, reason: reason.trim() });
    else return undefined;
  }
  return { reviewSha256: value.reviewSha256, decisions };
}

function matchesSuggestedParts(value: unknown, matched: ReadonlySet<number>): boolean {
  if (!Array.isArray(value) || value.length !== Math.ceil(matched.size / MAX_RELEASE_SCOPE_PRS))
    return false;
  const expected = [...matched].sort((left, right) => left - right);
  let offset = 0;
  for (const part of value as unknown[]) {
    const name = releaseScopePartFilename(offset / MAX_RELEASE_SCOPE_PRS + 1);
    if (
      !isRecord(part) ||
      part.file !== name ||
      !Array.isArray(part.pullRequests) ||
      !isPullRequestSelection(part.pullRequests) ||
      part.pullRequests.length !== Math.min(MAX_RELEASE_SCOPE_PRS, expected.length - offset) ||
      !part.pullRequests.every((pullRequest, index) => pullRequest === expected[offset + index])
    )
      return false;
    offset += part.pullRequests.length;
  }
  return true;
}

export function parseReleaseReviewTag(value: unknown) {
  if (
    !isRecord(value) ||
    typeof value.tag !== "string" ||
    !value.tag.trim() ||
    value.tag.length > 255 ||
    !isCommitSha(value.sha)
  )
    return undefined;
  return { tag: value.tag, sha: value.sha };
}

export function isCommitSha(value: unknown): value is string {
  return typeof value === "string" && COMMIT_SHA.test(value);
}

function isOneOf<T extends string>(value: unknown, choices: readonly T[]): value is T {
  return choices.some((choice) => choice === value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
