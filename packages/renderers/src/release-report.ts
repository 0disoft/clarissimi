import { canonicalJsonSha256 } from "@clarissimi/core";
import type { ReleaseReportLedgerStatus, ReleaseReportRepository } from "@clarissimi/schemas";

import { compareDeterministically } from "./deterministic.js";
import { contributionIdentityKey } from "./ledger.js";
import type { PublicContributionRecord } from "./types.js";

export function selectReleaseReportRecords(
  records: readonly PublicContributionRecord[],
  repository: string,
  pullRequests: readonly number[],
) {
  const selected = new Set(pullRequests);
  return records.filter(
    ({ source }) =>
      source.repository.toLowerCase() === repository && selected.has(source.pullRequestNumber),
  );
}

export function buildReleaseReportRepository(
  repository: string,
  pullRequests: readonly number[],
  ledgerStatus: ReleaseReportLedgerStatus,
  selectedRecords: readonly PublicContributionRecord[],
): ReleaseReportRepository {
  const selection = [...pullRequests].sort((left, right) => left - right);
  const records = selectedRecords.map((record) => ({
    pullRequestNumber: record.source.pullRequestNumber,
    identitySha256: canonicalJsonSha256(contributionIdentityKey(record)),
    recognitionSha256: canonicalJsonSha256({
      contributionType: record.contributionType,
      publicRecognitionText: record.publicRecognitionText,
    }),
    evidenceSha256: canonicalJsonSha256(
      Array.from(
        new Set(
          record.evidenceRefs.map(({ kind, id, url, title }) =>
            canonicalJsonSha256({ kind, id, url, title }),
          ),
        ),
      ).sort(compareDeterministically),
    ),
  }));
  records.sort(
    (left, right) =>
      left.pullRequestNumber - right.pullRequestNumber ||
      compareDeterministically(left.identitySha256, right.identitySha256),
  );
  return {
    repository,
    pullRequests: selection,
    scopeSha256: scopeDigest(repository, selection),
    ledgerStatus,
    records,
  };
}

export type ReleaseReportBaselineIssue =
  | "baseline_unavailable"
  | "baseline_invalid"
  | "baseline_digest_mismatch"
  | "repository_not_reported";
export type ReleaseReportBaseline =
  | { readonly repository: ReleaseReportRepository }
  | { readonly issue: ReleaseReportBaselineIssue };

interface ReleaseApprovalChanges {
  readonly pullRequestNumber: number;
  added: number;
  removed: number;
  recognitionChanged: number;
  evidenceChanged: number;
}

export interface ReleaseReportComparison {
  readonly status: "unchanged" | "changed" | "scope_changed" | "unverified";
  readonly reason?: ReleaseReportBaselineIssue | "ledger_unavailable";
  readonly currentScopeSha256: string;
  readonly baselineScopeSha256?: string;
  readonly addedPullRequests: readonly number[];
  readonly removedPullRequests: readonly number[];
  readonly unverifiedPullRequests: readonly number[];
  readonly approvalChanges: readonly ReleaseApprovalChanges[];
}

export function hasValidReleaseReportScope(report: ReleaseReportRepository): boolean {
  return report.scopeSha256 === scopeDigest(report.repository, report.pullRequests);
}

export function evaluateReleaseReportPolicy(
  currentLedger: ReleaseReportLedgerStatus | null,
  comparisonStatus: string | undefined,
  requireComparable: boolean,
) {
  if (currentLedger !== null && currentLedger !== "valid") return "ledger_unavailable";
  if (requireComparable && comparisonStatus !== "changed" && comparisonStatus !== "unchanged")
    return "not_comparable";
  return "pass";
}

export function compareReleaseReport(
  current: ReleaseReportRepository,
  baseline: ReleaseReportBaseline,
): ReleaseReportComparison {
  if ("issue" in baseline) return unverified(current, baseline.issue);
  const before = baseline.repository;
  if (before.repository !== current.repository || !hasValidReleaseReportScope(before))
    return unverified(current, "baseline_invalid");

  const prior = new Set(before.pullRequests);
  const selected = new Set(current.pullRequests);
  const addedPullRequests = current.pullRequests.filter((number) => !prior.has(number));
  const removedPullRequests = before.pullRequests.filter((number) => !selected.has(number));
  const common = new Set(current.pullRequests.filter((number) => prior.has(number)));
  const scopeChange = before.scopeSha256 !== current.scopeSha256;
  const scope = {
    currentScopeSha256: current.scopeSha256,
    baselineScopeSha256: before.scopeSha256,
    addedPullRequests,
    removedPullRequests,
  };
  if (current.ledgerStatus !== "valid" || before.ledgerStatus !== "valid")
    return {
      ...scope,
      status: "unverified",
      reason: "ledger_unavailable",
      unverifiedPullRequests: [...common],
      approvalChanges: [],
    };

  const approvalChanges = compareApprovals(before, current, common);
  return {
    ...scope,
    status: scopeChange ? "scope_changed" : approvalChanges.length > 0 ? "changed" : "unchanged",
    unverifiedPullRequests: [],
    approvalChanges,
  };
}

function unverified(
  current: ReleaseReportRepository,
  reason: ReleaseReportBaselineIssue,
): ReleaseReportComparison {
  return {
    status: "unverified",
    reason,
    currentScopeSha256: current.scopeSha256,
    addedPullRequests: [],
    removedPullRequests: [],
    unverifiedPullRequests: current.pullRequests,
    approvalChanges: [],
  };
}

function compareApprovals(
  before: ReleaseReportRepository,
  current: ReleaseReportRepository,
  common: ReadonlySet<number>,
) {
  const key = ({ pullRequestNumber, identitySha256 }: ReleaseReportRepository["records"][number]) =>
    `${pullRequestNumber}:${identitySha256}`;
  const prior = new Map(
    before.records
      .filter(({ pullRequestNumber }) => common.has(pullRequestNumber))
      .map((record) => [key(record), record]),
  );
  const changes = new Map<number, ReleaseApprovalChanges>();
  function forPullRequest(pullRequestNumber: number) {
    const existing = changes.get(pullRequestNumber);
    if (existing !== undefined) return existing;
    const result = {
      pullRequestNumber,
      added: 0,
      removed: 0,
      recognitionChanged: 0,
      evidenceChanged: 0,
    };
    changes.set(pullRequestNumber, result);
    return result;
  }
  for (const record of current.records) {
    if (!common.has(record.pullRequestNumber)) continue;
    const id = key(record);
    const old = prior.get(id);
    if (old === undefined) {
      forPullRequest(record.pullRequestNumber).added += 1;
      continue;
    }
    prior.delete(id);
    if (record.recognitionSha256 !== old.recognitionSha256)
      forPullRequest(record.pullRequestNumber).recognitionChanged += 1;
    if (record.evidenceSha256 !== old.evidenceSha256)
      forPullRequest(record.pullRequestNumber).evidenceChanged += 1;
  }
  for (const { pullRequestNumber } of prior.values())
    forPullRequest(pullRequestNumber).removed += 1;
  return [...changes.values()].sort(
    (left, right) => left.pullRequestNumber - right.pullRequestNumber,
  );
}

function scopeDigest(repository: string, pullRequests: readonly number[]): string {
  return canonicalJsonSha256({ repository, pullRequests });
}
