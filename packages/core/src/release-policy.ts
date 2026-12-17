import type { ReleaseHandoffManifest, ReleaseReportLedgerStatus } from "@clarissimi/schemas";

export type ReleaseComparability = "pass" | "ledger_unavailable" | "not_comparable";

export function evaluateReleaseReportPolicy(
  currentLedger: ReleaseReportLedgerStatus | null,
  comparisonStatus: string | undefined,
  requireComparable: boolean,
): ReleaseComparability {
  if (currentLedger !== null && currentLedger !== "valid") return "ledger_unavailable";
  if (requireComparable && comparisonStatus !== "changed" && comparisonStatus !== "unchanged")
    return "not_comparable";
  return "pass";
}

interface RepositoryComparison {
  readonly currentLedgerStatus: ReleaseReportLedgerStatus | null;
  readonly comparison: { readonly status: string };
}

function requiredComparability(
  repositories: readonly RepositoryComparison[],
): ReleaseComparability {
  let selected = false;
  let comparable = true;
  for (const { currentLedgerStatus, comparison } of repositories) {
    if (comparison.status === "no_selection") continue;
    selected = true;
    const result = evaluateReleaseReportPolicy(currentLedgerStatus, comparison.status, true);
    if (result === "ledger_unavailable") return result;
    if (result === "not_comparable") comparable = false;
  }
  return selected && comparable ? "pass" : "not_comparable";
}

export function evaluateSavedReleasePolicy(
  requiredComparisons: readonly RepositoryComparison[] | undefined,
  requiredCoverage: ReleaseHandoffManifest["verification"]["currentCoverage"] | undefined,
) {
  const comparability =
    requiredComparisons === undefined ? undefined : requiredComparability(requiredComparisons);
  const decision =
    comparability === "ledger_unavailable" || comparability === "not_comparable"
      ? comparability
      : requiredCoverage !== undefined && requiredCoverage !== "complete"
        ? "coverage_not_complete"
        : "pass";
  return { comparability, decision } as const;
}

export function aggregateReleaseStatus(
  repositories: readonly { readonly ledgerStatus: ReleaseReportLedgerStatus }[],
  confirmations: readonly { readonly status: "complete" | "partial" }[],
) {
  return repositories.some(({ ledgerStatus }) => ledgerStatus !== "valid") ||
    confirmations.some(({ status }) => status === "partial")
    ? "partial"
    : "complete";
}
