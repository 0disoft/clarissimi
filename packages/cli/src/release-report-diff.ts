import {
  assessCurrentReleaseCoverage,
  compareSavedReleaseReports,
  evaluateReleaseReportPolicy,
  hasValidReleaseReportScope,
  type ReleaseReportBaselineIssue,
} from "@clarissimi/renderers";
import {
  isGitHubRepository,
  MAX_RELEASE_REPORT_BYTES,
  parseReleaseReportForComparison,
  type ReleaseReportForComparison,
  type ReleaseReportLedgerStatus,
} from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeOutput } from "./output.js";
import { contentSha256 } from "./progress-files.js";
import {
  parseBoundedReleaseJson,
  readBoundedReleaseBytes,
  ReleaseInputUnavailableError,
} from "./release-scope.js";

const COMMAND = "release-report-diff";
const RELEASE_LEDGER_UNAVAILABLE_EXIT = 4; // Matches the Action release-report exit.

type BaselineDigestStatus = "matched" | "mismatch" | "unavailable";
type SavedBaseline = (
  | { readonly report: ReleaseReportForComparison }
  | { readonly issue: ReleaseReportBaselineIssue }
) & { readonly digest?: BaselineDigestStatus };

export async function runReleaseReportDiff(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const baselinePath = getStringFlag(args, "baseline");
  const currentPath = getStringFlag(args, "current");
  if (baselinePath === undefined || currentPath === undefined || args.positionals.length > 0)
    throw new CliUsageError("Use --baseline <report.json> and --current <report.json>.");

  const requestedRepository = getStringFlag(args, "repo")?.trim();
  if (requestedRepository !== undefined && !isGitHubRepository(requestedRepository))
    throw new CliUsageError("Use --repo <owner/name> to select one GitHub repository.");
  const selectedRepository = requestedRepository?.toLowerCase();
  const expectedDigest = getStringFlag(args, "baseline-sha256")?.trim().toLowerCase();
  if (expectedDigest !== undefined && !/^[a-f0-9]{64}$/.test(expectedDigest))
    throw new CliUsageError("Use --baseline-sha256 with a 64-character hexadecimal digest.");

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
  const comparability = requireComparable ? evaluateComparability(diff) : undefined;
  const currentCoverage = requireCoverage
    ? assessCurrentReleaseCoverage(diff, selectedRepository)
    : undefined;
  const exitCode =
    comparability === "ledger_unavailable"
      ? RELEASE_LEDGER_UNAVAILABLE_EXIT
      : comparability === "not_comparable" ||
          (currentCoverage !== undefined && currentCoverage.status !== "complete")
        ? CLI_EXIT_CODES.policyRejection
        : CLI_EXIT_CODES.success;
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

async function readBaselineReport(
  path: string,
  repository: string | undefined,
  expectedDigest: string | undefined,
  requireComparable: boolean,
): Promise<SavedBaseline> {
  const label = "Baseline report";
  const checkBaseline = requireComparable || expectedDigest !== undefined;
  let bytes: Buffer;
  try {
    bytes = await readBoundedReleaseBytes(path, label, MAX_RELEASE_REPORT_BYTES);
  } catch (error) {
    if (checkBaseline && error instanceof ReleaseInputUnavailableError)
      return {
        issue: "baseline_unavailable",
        ...(expectedDigest === undefined ? {} : { digest: "unavailable" }),
      };
    throw error;
  }
  if (expectedDigest !== undefined && contentSha256(bytes) !== expectedDigest)
    return { issue: "baseline_digest_mismatch", digest: "mismatch" };
  const digest = expectedDigest === undefined ? {} : ({ digest: "matched" } as const);
  try {
    return { report: parseReport(bytes, path, label, repository), ...digest };
  } catch (error) {
    if (checkBaseline && error instanceof CliUsageError)
      return { issue: "baseline_invalid", ...digest };
    throw error;
  }
}

function parseReport(bytes: Uint8Array, path: string, label: string, selectedRepository?: string) {
  const value = parseBoundedReleaseJson(bytes, path, label, MAX_RELEASE_REPORT_BYTES);
  const report = parseReleaseReportForComparison(value);
  if (report === undefined)
    throw new CliUsageError(
      `${label} must use a valid clarissimi.release-recognition-report/v1 document.`,
    );
  const invalidScope = report.repositories.find(
    (repository) =>
      (selectedRepository === undefined || repository.repository === selectedRepository) &&
      !hasValidReleaseReportScope(repository),
  );
  if (invalidScope !== undefined)
    throw new CliUsageError(
      `${label} has a mismatched scope SHA-256 for ${invalidScope.repository}.`,
    );
  return report;
}

function evaluateComparability(diff: ReturnType<typeof compareSavedReleaseReports>) {
  const selections = diff.repositories.filter(
    ({ comparison }) => comparison.status !== "no_selection",
  );
  if (selections.length === 0) return evaluateReleaseReportPolicy(null, undefined, true);
  const results = selections.map(({ currentLedgerStatus, comparison }) =>
    evaluateReleaseReportPolicy(currentLedgerStatus, comparison.status, true),
  );
  return results.includes("ledger_unavailable")
    ? "ledger_unavailable"
    : results.includes("not_comparable")
      ? "not_comparable"
      : "pass";
}

const baselineIssueMessage: Record<ReleaseReportBaselineIssue, string> = {
  baseline_unavailable: "Baseline report is unavailable.",
  baseline_invalid: "Baseline report is invalid.",
  baseline_digest_mismatch: "Baseline SHA-256 does not match the saved bytes.",
  repository_not_reported: "Baseline report did not select this repository.",
};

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
