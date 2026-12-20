import { RELEASE_REPORT_DIFF_SCHEMA, type ReleaseReportForComparison } from "@clarissimi/schemas";

import { compareDeterministically } from "./deterministic.js";
import { compareReleaseReport, type ReleaseReportBaselineIssue } from "./release-report.js";

type CoverageStatus = "complete" | "partial" | "unknown";

export function compareSavedReleaseReports(
  baseline: ReleaseReportForComparison | { readonly issue: ReleaseReportBaselineIssue },
  current: ReleaseReportForComparison,
  selectedRepository?: string,
) {
  const baselineReport = "issue" in baseline ? undefined : baseline;
  const before = new Map(baselineReport?.repositories.map((entry) => [entry.repository, entry]));
  const after = new Map(current.repositories.map((entry) => [entry.repository, entry]));
  const baselineCoverage = groupByRepository(baselineReport?.confirmations ?? null);
  const currentCoverage = groupByRepository(current.confirmations);
  const names = new Set([
    ...before.keys(),
    ...after.keys(),
    ...(baselineCoverage?.keys() ?? []),
    ...(currentCoverage?.keys() ?? []),
  ]);
  const selection =
    selectedRepository === undefined
      ? [...names].sort(compareDeterministically)
      : [selectedRepository.toLowerCase()];
  const repositories = selection.map((repository) => {
    const previous = before.get(repository);
    const next = after.get(repository);
    const baselineLedgerStatus = previous?.ledgerStatus ?? null;
    const currentLedgerStatus = next?.ledgerStatus ?? null;
    const baselineConfirmations =
      baselineCoverage === null ? null : (baselineCoverage.get(repository) ?? []);
    const currentConfirmations =
      currentCoverage === null ? null : (currentCoverage.get(repository) ?? []);
    const issue =
      "issue" in baseline
        ? baseline.issue
        : selectedRepository !== undefined && previous === undefined
          ? "repository_not_reported"
          : undefined;
    const comparison =
      next !== undefined && issue !== undefined
        ? compareReleaseReport(next, { issue })
        : previous !== undefined && next !== undefined
          ? compareReleaseReport(next, { repository: previous })
          : ({
              status:
                next !== undefined
                  ? "repository_added"
                  : previous !== undefined
                    ? "repository_removed"
                    : "no_selection",
              addedPullRequests: next?.pullRequests ?? [],
              removedPullRequests: previous?.pullRequests ?? [],
              unverifiedPullRequests: [],
              approvalChanges: [],
            } as const);
    return {
      repository,
      baselineLedgerStatus,
      currentLedgerStatus,
      baselineConfirmations,
      currentConfirmations,
      comparison,
    };
  });
  const partial =
    "issue" in baseline ||
    repositories.some(
      ({
        baselineLedgerStatus,
        currentLedgerStatus,
        comparison,
        baselineConfirmations,
        currentConfirmations,
      }) =>
        (baselineLedgerStatus !== null && baselineLedgerStatus !== "valid") ||
        (currentLedgerStatus !== null && currentLedgerStatus !== "valid") ||
        comparison.status === "unverified" ||
        baselineConfirmations?.some(({ status }) => status === "partial") ||
        currentConfirmations?.some(({ status }) => status === "partial"),
    );
  const changed = repositories.some(
    ({ comparison: { status } }) =>
      status === "changed" ||
      status === "scope_changed" ||
      status === "repository_added" ||
      status === "repository_removed",
  );
  return {
    schemaVersion: RELEASE_REPORT_DIFF_SCHEMA,
    status: partial ? "partial" : changed ? "changed" : "unchanged",
    repositories,
  } as const;
}

export function assessCurrentReleaseCoverage(
  diff: ReturnType<typeof compareSavedReleaseReports>,
  selectedRepository?: string,
) {
  return assessCoverageRanges(
    diff.repositories.filter(
      ({ repository, currentLedgerStatus, currentConfirmations }) =>
        repository === selectedRepository?.toLowerCase() ||
        currentLedgerStatus !== null ||
        (currentConfirmations?.length ?? 0) > 0,
    ),
  );
}

export function assessReportedReleaseCoverage(report: ReleaseReportForComparison) {
  const confirmations = groupByRepository(report.confirmations);
  const names = new Set([
    ...report.repositories.map(({ repository }) => repository),
    ...(confirmations?.keys() ?? []),
  ]);
  return assessCoverageRanges(
    [...names].sort(compareDeterministically).map((repository) => ({
      repository,
      currentConfirmations: confirmations?.get(repository) ?? null,
    })),
  );
}

function assessCoverageRanges(
  rows: readonly {
    readonly repository: string;
    readonly currentConfirmations: ReleaseReportForComparison["confirmations"];
  }[],
) {
  const repositories = rows.map(({ repository, currentConfirmations }) => {
    const ranges = new Map<
      string,
      {
        baseSha: string;
        headSha: string;
        status: "complete" | "partial";
      }
    >();
    for (const { baseSha, headSha, status } of currentConfirmations ?? []) {
      const key = `${baseSha}:${headSha}`;
      if (!ranges.has(key) || status === "partial") ranges.set(key, { baseSha, headSha, status });
    }
    const ordered = [...ranges.entries()]
      .sort(([left], [right]) => compareDeterministically(left, right))
      .map(([, range]) => range);
    return { repository, status: coverageStatus(ordered), ranges: ordered };
  });
  return { status: coverageStatus(repositories), repositories };
}

function coverageStatus(entries: readonly { status: CoverageStatus }[]): CoverageStatus {
  if (entries.some(({ status }) => status === "partial")) return "partial";
  if (entries.length === 0 || entries.some(({ status }) => status === "unknown")) return "unknown";
  return "complete";
}

function groupByRepository(confirmations: ReleaseReportForComparison["confirmations"]) {
  if (confirmations === null) return null;
  const grouped = new Map<string, (typeof confirmations)[number][]>();
  for (const confirmation of confirmations) {
    const group = grouped.get(confirmation.repository);
    if (group === undefined) grouped.set(confirmation.repository, [confirmation]);
    else group.push(confirmation);
  }
  return grouped;
}
