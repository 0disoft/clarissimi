import { evaluateSavedReleasePolicy } from "@clarissimi/core";
import { assessCurrentReleaseCoverage, compareSavedReleaseReports } from "@clarissimi/renderers";
import {
  isGitHubRepository,
  MAX_RELEASE_REPORT_BYTES,
  type ReleaseReportLedgerStatus,
} from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeOutput } from "./output.js";
import {
  baselineIssueMessage,
  parseReport,
  readBaselineReport,
  readExpectedSha256,
  RELEASE_LEDGER_UNAVAILABLE_EXIT,
} from "./release-report-verification.js";
import { readBoundedReleaseBytes } from "./release-scope.js";

const COMMAND = "release-report-diff";

export async function runReleaseReportDiff(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const baselinePath = getStringFlag(args, "baseline");
  const currentPath = getStringFlag(args, "current");
  if (baselinePath === undefined || currentPath === undefined || args.positionals.length > 0)
    throw new CliUsageError("Use --baseline <report.json> and --current <report.json>.");

  const requestedRepository = getStringFlag(args, "repo")?.trim();
  if (requestedRepository !== undefined && !isGitHubRepository(requestedRepository))
    throw new CliUsageError("Use --repo <owner/name> to select one GitHub repository.");
  const selectedRepository = requestedRepository?.toLowerCase();
  const expectedDigest = readExpectedSha256(args, "baseline-sha256");

  const requireComparable = getBooleanFlag(args, "require-comparable");
  const requireCoverage = getBooleanFlag(args, "require-confirmed-coverage");
  const baseline = await readBaselineReport(
    resolveFromCwd(io.cwd, baselinePath),
    selectedRepository,
    expectedDigest,
    requireComparable,
  );
  const currentFile = resolveFromCwd(io.cwd, currentPath);
  const current = parseReport(
    await readBoundedReleaseBytes(currentFile, "Current report", MAX_RELEASE_REPORT_BYTES),
    currentFile,
    "Current report",
    selectedRepository,
  );
  const diff = compareSavedReleaseReports(
    "report" in baseline ? baseline.report : baseline,
    current,
    selectedRepository,
  );
  const currentCoverage = requireCoverage
    ? assessCurrentReleaseCoverage(diff, selectedRepository)
    : undefined;
  const { comparability, decision } = evaluateSavedReleasePolicy(
    requireComparable ? diff.repositories : undefined,
    currentCoverage?.status,
  );
  const exitCode =
    decision === "ledger_unavailable"
      ? RELEASE_LEDGER_UNAVAILABLE_EXIT
      : decision === "pass"
        ? CLI_EXIT_CODES.success
        : CLI_EXIT_CODES.policyRejection;
  const verification = {
    ...(baseline.digest === undefined ? {} : { baselineDigest: baseline.digest }),
    ...("issue" in baseline ? { baselineIssue: baseline.issue } : {}),
    ...(comparability === undefined ? {} : { comparability }),
    ...(currentCoverage === undefined ? {} : { currentCoverage }),
  };
  const details = getBooleanFlag(args, "json")
    ? []
    : [
        ...("report" in baseline && baseline.report.confirmations === null
          ? ["Baseline snapshot has no tag confirmation coverage."]
          : []),
        ...(current.confirmations === null
          ? ["Current snapshot has no tag confirmation coverage."]
          : []),
        ...diff.repositories.flatMap(renderRepositoryFindings),
        ...("issue" in baseline ? [baselineIssueMessage[baseline.issue]] : []),
        ...(baseline.digest === "matched" ? ["Baseline SHA-256 matches the saved bytes."] : []),
        ...(comparability === undefined ? [] : [comparabilityMessage[comparability]]),
        ...(currentCoverage === undefined ? [] : renderCurrentCoverage(currentCoverage)),
      ];
  writeOutput(
    io,
    args,
    {
      ok: exitCode === CLI_EXIT_CODES.success,
      command: COMMAND,
      ...diff,
      ...(Object.keys(verification).length === 0 ? {} : { verification }),
      message: `Release report comparison is ${diff.status}.`,
    },
    details,
  );
  return exitCode;
}

const comparabilityMessage = {
  pass: "Required comparability passed.",
  not_comparable: "Required comparability failed for the selected release scope.",
  ledger_unavailable: "Required comparability failed because a current ledger is unavailable.",
};

function renderCurrentCoverage(
  coverage: ReturnType<typeof assessCurrentReleaseCoverage>,
): string[] {
  return [
    `Required current tag coverage is ${coverage.status}.`,
    ...coverage.repositories.flatMap(({ repository, status, ranges }) => [
      `  [${status}] ${repository}`,
      ...ranges.map(
        ({ baseSha, headSha, status }) =>
          `    [${status}] ${baseSha.slice(0, 12)}..${headSha.slice(0, 12)}`,
      ),
    ]),
  ];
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
  if ("reason" in comparison && comparison.reason === "repository_not_reported")
    lines.push(`  ${baselineIssueMessage.repository_not_reported}`);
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
