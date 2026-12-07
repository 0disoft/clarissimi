import { compareSavedReleaseReports, hasValidReleaseReportScope } from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  parseReleaseReportForComparison,
  type ReleaseReportLedgerStatus,
} from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeOutput } from "./output.js";
import { readBoundedReleaseJson } from "./release-scope.js";

const COMMAND = "release-report-diff";

export async function runReleaseReportDiff(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const baselinePath = getStringFlag(args, "baseline");
  const currentPath = getStringFlag(args, "current");
  if (baselinePath === undefined || currentPath === undefined || args.positionals.length > 0)
    throw new CliUsageError("Use --baseline <report.json> and --current <report.json>.");

  const baseline = await readReport(io, baselinePath, "Baseline report");
  const current = await readReport(io, currentPath, "Current report");
  const diff = compareSavedReleaseReports(baseline, current);
  const details = getBooleanFlag(args, "json")
    ? []
    : [
        ...(baseline.confirmations === null
          ? ["Baseline snapshot has no tag confirmation coverage."]
          : []),
        ...(current.confirmations === null
          ? ["Current snapshot has no tag confirmation coverage."]
          : []),
        ...diff.repositories.flatMap(renderRepositoryFindings),
      ];
  writeOutput(
    io,
    args,
    {
      ok: true,
      command: COMMAND,
      ...diff,
      message: `Release report comparison is ${diff.status}.`,
    },
    details,
  );
  return CLI_EXIT_CODES.success;
}

async function readReport(io: CliIo, input: string, label: string) {
  const { value } = await readBoundedReleaseJson(
    resolveFromCwd(io.cwd, input),
    label,
    MAX_RELEASE_REPORT_BYTES,
  );
  const report = parseReleaseReportForComparison(value);
  if (report === undefined)
    throw new CliUsageError(
      `${label} must use a valid clarissimi.release-recognition-report/v1 document.`,
    );
  const invalidScope = report.repositories.find(
    (repository) => !hasValidReleaseReportScope(repository),
  );
  if (invalidScope !== undefined)
    throw new CliUsageError(
      `${label} has a mismatched scope SHA-256 for ${invalidScope.repository}.`,
    );
  return report;
}

function renderRepositoryFindings(
  repository: ReturnType<typeof compareSavedReleaseReports>["repositories"][number],
): string[] {
  const { comparison } = repository;
  const lines = [`[${comparison.status}] ${repository.repository}`];
  if (comparison.addedPullRequests.length > 0)
    lines.push(`  The scope adds ${formatPrs(comparison.addedPullRequests)}.`);
  if (comparison.removedPullRequests.length > 0)
    lines.push(`  The scope removes ${formatPrs(comparison.removedPullRequests)}.`);
  if (comparison.unverifiedPullRequests.length > 0)
    lines.push(`  Approvals unverified for ${formatPrs(comparison.unverifiedPullRequests)}.`);
  if (comparison.status === "repository_added" || comparison.status === "repository_removed")
    lines.push("  Select the repository in both reports to compare its approvals.");
  for (const {
    pullRequestNumber,
    added,
    removed,
    recognitionChanged,
    evidenceChanged,
  } of comparison.approvalChanges)
    lines.push(
      `  PR #${pullRequestNumber} has ${added} added approvals, ${removed} removed approvals, ${recognitionChanged} wording or type changes, and ${evidenceChanged} evidence changes.`,
    );
  for (const { label, ledger, confirmations } of [
    {
      label: "Baseline",
      ledger: repository.baselineLedgerStatus,
      confirmations: repository.baselineConfirmations,
    },
    {
      label: "Current",
      ledger: repository.currentLedgerStatus,
      confirmations: repository.currentConfirmations,
    },
  ]) {
    if (ledger !== null && ledger !== "valid")
      lines.push(
        `  ${label} ledger is ${ledger}. ${ledgerNextStep[ledger]} Then regenerate the report.`,
      );
    for (const {
      status,
      baseSha,
      headSha,
      unresolvedCommits,
      uninspectedCommits,
    } of confirmations ?? []) {
      if (status !== "partial") continue;
      lines.push(
        `  ${label} confirmation ${baseSha.slice(0, 12)}..${headSha.slice(0, 12)} has ${unresolvedCommits} unresolved and ${uninspectedCommits} uninspected commits.`,
      );
      if (unresolvedCommits > 0)
        lines.push("    Review and confirm the unresolved commit decisions.");
      if (uninspectedCommits > 0)
        lines.push("    Inspect the missing range before relying on full coverage.");
      if (unresolvedCommits === 0 && uninspectedCommits === 0)
        lines.push("    Review the incomplete tag comparison.");
    }
  }
  return lines;
}

const ledgerNextStep: Record<Exclude<ReleaseReportLedgerStatus, "valid">, string> = {
  missing: "Restore the canonical contribution ledger.",
  invalid: "Validate and correct the canonical contribution ledger.",
  unreadable: "Check that the checkout and ledger can be read.",
};

function formatPrs(numbers: readonly number[]): string {
  return numbers.map((number) => `#${number}`).join(", ");
}
