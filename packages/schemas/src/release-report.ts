import {
  MAX_RELEASE_REVIEW_COMMITS,
  MAX_RELEASE_RANGE_COMMITS,
  RANGE_CONFIRMATION_SCHEMA,
  RELEASE_SCOPE_CONFIRMATION_SCHEMA,
  parseReleaseReviewCommit,
  parseReleaseReviewTag,
} from "./release-scope-review.js";
import {
  MAX_RELEASE_SCOPE_PRS,
  isGitHubRepository,
  isPullRequestNumber,
  isPullRequestSelection,
  releaseScopePartFilename,
} from "./release-scope.js";

export const RELEASE_REPORT_SCHEMA = "clarissimi.release-recognition-report/v1";
export const RELEASE_REPORT_DIFF_SCHEMA = "clarissimi.release-report-diff/v1";
export const MAX_RELEASE_REPORT_BYTES = 32 * 1024 * 1024;
export const MAX_RELEASE_REPORT_REPOSITORIES = 25;
export const MAX_RELEASE_REPORT_PRS = 1000;

const ledgerStatuses = ["valid", "missing", "invalid", "unreadable"] as const;
export type ReleaseReportLedgerStatus = (typeof ledgerStatuses)[number];

export interface ReleaseReportRecord {
  readonly pullRequestNumber: number;
  readonly identitySha256: string;
  readonly recognitionSha256: string;
  readonly evidenceSha256: string;
}

export interface ReleaseReportRepository {
  readonly repository: string;
  readonly pullRequests: readonly number[];
  readonly scopeSha256: string;
  readonly ledgerStatus: ReleaseReportLedgerStatus;
  readonly records: readonly ReleaseReportRecord[];
}

export interface ReleaseReportSnapshot {
  readonly schemaVersion: typeof RELEASE_REPORT_SCHEMA;
  readonly repositories: readonly ReleaseReportRepository[];
}

export interface ReleaseReportConfirmationCoverage {
  readonly repository: string;
  readonly baseSha: string;
  readonly headSha: string;
  readonly reviewSha256: string;
  readonly status: "complete" | "partial";
  readonly unresolvedCommits: number;
  readonly uninspectedCommits: number;
}

export interface ReleaseReportForComparison extends ReleaseReportSnapshot {
  readonly confirmations: readonly ReleaseReportConfirmationCoverage[] | null;
}

export function parseReleaseScopeConfirmation(value: unknown) {
  const segmented = isRecord(value) && value.schemaVersion === RANGE_CONFIRMATION_SCHEMA;
  const limit = segmented ? MAX_RELEASE_RANGE_COMMITS : MAX_RELEASE_REVIEW_COMMITS;
  if (
    !isRecord(value) ||
    (!segmented && value.schemaVersion !== RELEASE_SCOPE_CONFIRMATION_SCHEMA) ||
    !isGitHubRepository(value.repository) ||
    !isReleaseSha256(value.reviewSha256) ||
    !isRecord(value.comparison) ||
    !Array.isArray(value.unresolvedCommits) ||
    !Array.isArray(value.scopes) ||
    value.scopes.length > Math.ceil(limit / MAX_RELEASE_SCOPE_PRS)
  )
    return undefined;
  const base = parseReleaseReviewTag(value.base);
  const head = parseReleaseReviewTag(value.head);
  const { coverage, total, inspected } = value.comparison;
  if (
    base === undefined ||
    head === undefined ||
    !isCount(total) ||
    !isCount(inspected) ||
    inspected > limit ||
    (segmented && inspected !== Math.min(total, limit)) ||
    inspected > total ||
    value.uninspectedCommits !== total - inspected ||
    value.unresolvedCommits.length > inspected ||
    (coverage !== "complete" &&
      coverage !== "commit_limit" &&
      coverage !== "comparison_incomplete") ||
    (coverage === "complete" && total !== inspected) ||
    (coverage === "commit_limit" && total === inspected)
  )
    return undefined;
  const status =
    coverage === "complete" && value.unresolvedCommits.length === 0 ? "complete" : "partial";
  if (value.status !== status) return undefined;
  const unresolved = new Set<string>();
  for (const entry of value.unresolvedCommits as unknown[]) {
    const commit = parseReleaseReviewCommit(entry);
    if (commit === undefined || commit.status === "matched" || unresolved.has(commit.sha))
      return undefined;
    unresolved.add(commit.sha);
  }
  const scopes: { file: string; scopeSha256: string; pullRequests: readonly number[] }[] = [];
  const selected = new Set<number>();
  for (const entry of value.scopes as unknown[]) {
    const file = releaseScopePartFilename(scopes.length + 1);
    if (
      !isRecord(entry) ||
      entry.file !== file ||
      !isReleaseSha256(entry.scopeSha256) ||
      !Array.isArray(entry.pullRequests) ||
      !isPullRequestSelection(entry.pullRequests) ||
      entry.pullRequests.some((number) => selected.has(number))
    )
      return undefined;
    for (const number of entry.pullRequests) selected.add(number);
    scopes.push({ file, scopeSha256: entry.scopeSha256, pullRequests: entry.pullRequests });
  }
  if (selected.size > inspected) return undefined;
  return {
    repository: value.repository.toLowerCase(),
    base,
    head,
    reviewSha256: value.reviewSha256,
    status,
    unresolvedCommits: unresolved.size,
    uninspectedCommits: total - inspected,
    scopes,
  } as const;
}

export function parseReleaseReportSnapshot(value: unknown): ReleaseReportSnapshot | undefined {
  if (
    !isRecord(value) ||
    value.schemaVersion !== RELEASE_REPORT_SCHEMA ||
    !Array.isArray(value.repositories) ||
    value.repositories.length > MAX_RELEASE_REPORT_REPOSITORIES
  )
    return undefined;
  const repositories: ReleaseReportRepository[] = [];
  const seen = new Set<string>();
  let prCount = 0;
  for (const entry of value.repositories as unknown[]) {
    if (
      !isRecord(entry) ||
      !isGitHubRepository(entry.repository) ||
      entry.repository !== entry.repository.toLowerCase() ||
      seen.has(entry.repository) ||
      !isReleaseSha256(entry.scopeSha256) ||
      !Array.isArray(entry.pullRequests) ||
      entry.pullRequests.length === 0 ||
      entry.pullRequests.length + prCount > MAX_RELEASE_REPORT_PRS ||
      !entry.pullRequests.every(isPullRequestNumber) ||
      new Set(entry.pullRequests).size !== entry.pullRequests.length ||
      !Array.isArray(entry.records)
    )
      return undefined;
    const ledgerStatus = ledgerStatuses.find((status) => status === entry.ledgerStatus);
    if (ledgerStatus === undefined || (ledgerStatus !== "valid" && entry.records.length !== 0))
      return undefined;
    const pullRequests = new Set(entry.pullRequests);
    const records: ReleaseReportRecord[] = [];
    const identities = new Set<string>();
    for (const record of entry.records as unknown[]) {
      if (
        !isRecord(record) ||
        !isPullRequestNumber(record.pullRequestNumber) ||
        !pullRequests.has(record.pullRequestNumber) ||
        !isReleaseSha256(record.identitySha256) ||
        identities.has(record.identitySha256) ||
        !isReleaseSha256(record.recognitionSha256) ||
        !isReleaseSha256(record.evidenceSha256)
      )
        return undefined;
      identities.add(record.identitySha256);
      records.push({
        pullRequestNumber: record.pullRequestNumber,
        identitySha256: record.identitySha256,
        recognitionSha256: record.recognitionSha256,
        evidenceSha256: record.evidenceSha256,
      });
    }
    seen.add(entry.repository);
    prCount += pullRequests.size;
    repositories.push({
      repository: entry.repository,
      pullRequests: [...pullRequests].sort((left, right) => left - right),
      scopeSha256: entry.scopeSha256,
      ledgerStatus,
      records,
    });
  }
  return { schemaVersion: RELEASE_REPORT_SCHEMA, repositories };
}

export function parseReleaseReportForComparison(
  value: unknown,
): ReleaseReportForComparison | undefined {
  if (!isRecord(value)) return undefined;
  const snapshot = parseReleaseReportSnapshot(value);
  if (snapshot === undefined) return undefined;
  if (value.confirmations === undefined) return { ...snapshot, confirmations: null };
  if (
    !Array.isArray(value.confirmations) ||
    value.confirmations.length > MAX_RELEASE_REPORT_REPOSITORIES
  )
    return undefined;
  const confirmations: ReleaseReportConfirmationCoverage[] = [];
  for (const entry of value.confirmations as unknown[]) {
    if (
      !isRecord(entry) ||
      !isGitHubRepository(entry.repository) ||
      entry.repository !== entry.repository.toLowerCase() ||
      !isReleaseSha256(entry.reviewSha256) ||
      !isCount(entry.unresolvedCommits) ||
      entry.unresolvedCommits > MAX_RELEASE_RANGE_COMMITS ||
      !isCount(entry.uninspectedCommits) ||
      (entry.status !== "complete" && entry.status !== "partial") ||
      (entry.status === "complete" && (entry.unresolvedCommits > 0 || entry.uninspectedCommits > 0))
    )
      return undefined;
    const base = parseReleaseReviewTag(entry.base);
    const head = parseReleaseReviewTag(entry.head);
    if (base === undefined || head === undefined) return undefined;
    confirmations.push({
      repository: entry.repository,
      baseSha: base.sha,
      headSha: head.sha,
      reviewSha256: entry.reviewSha256,
      status: entry.status,
      unresolvedCommits: entry.unresolvedCommits,
      uninspectedCommits: entry.uninspectedCommits,
    });
  }
  return { ...snapshot, confirmations };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function isReleaseSha256(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
