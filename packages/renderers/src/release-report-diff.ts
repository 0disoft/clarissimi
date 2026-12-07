import { RELEASE_REPORT_DIFF_SCHEMA, type ReleaseReportForComparison } from "@clarissimi/schemas";

import { compareDeterministically } from "./deterministic.js";
import { compareReleaseReport } from "./release-report.js";

export function compareSavedReleaseReports(
  baseline: ReleaseReportForComparison,
  current: ReleaseReportForComparison,
) {
  const before = new Map(baseline.repositories.map((entry) => [entry.repository, entry]));
  const after = new Map(current.repositories.map((entry) => [entry.repository, entry]));
  const baselineCoverage = groupByRepository(baseline.confirmations);
  const currentCoverage = groupByRepository(current.confirmations);
  const names = new Set([
    ...before.keys(),
    ...after.keys(),
    ...(baselineCoverage?.keys() ?? []),
    ...(currentCoverage?.keys() ?? []),
  ]);
  const repositories = [...names].sort(compareDeterministically).map((repository) => {
    const previous = before.get(repository);
    const next = after.get(repository);
    const baselineLedgerStatus = previous?.ledgerStatus ?? null;
    const currentLedgerStatus = next?.ledgerStatus ?? null;
    const baselineConfirmations =
      baselineCoverage === null ? null : (baselineCoverage.get(repository) ?? []);
    const currentConfirmations =
      currentCoverage === null ? null : (currentCoverage.get(repository) ?? []);
    const comparison =
      previous !== undefined && next !== undefined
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
    repositories.some(
      ({ baselineLedgerStatus, currentLedgerStatus, comparison }) =>
        (baselineLedgerStatus !== null && baselineLedgerStatus !== "valid") ||
        (currentLedgerStatus !== null && currentLedgerStatus !== "valid") ||
        comparison.status === "unverified",
    ) ||
    [baseline, current].some(({ confirmations }) =>
      confirmations?.some(({ status }) => status === "partial"),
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
