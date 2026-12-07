import {
  compareSavedReleaseReports,
  evaluateReleaseReportPolicy,
  hasValidReleaseReportScope,
  type ReleaseReportBaselineIssue,
} from "@clarissimi/renderers";
import {
  isReleaseSha256,
  MAX_RELEASE_REPORT_BYTES,
  parseReleaseReportForComparison,
  type ReleaseReportForComparison,
} from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { contentSha256 } from "./progress-files.js";
import {
  parseBoundedReleaseJson,
  readBoundedReleaseBytes,
  ReleaseInputUnavailableError,
} from "./release-scope.js";

export const RELEASE_LEDGER_UNAVAILABLE_EXIT = 4; // Matches the Action release report exit.

type SavedBaseline = (
  | { readonly report: ReleaseReportForComparison }
  | { readonly issue: ReleaseReportBaselineIssue }
) & { readonly digest?: "matched" | "mismatch" | "unavailable" };

export function readExpectedSha256(args: ParsedArgs, flag: string): string | undefined {
  const expected = getStringFlag(args, flag)?.trim().toLowerCase();
  if (expected !== undefined && !isReleaseSha256(expected))
    throw new CliUsageError(`Use --${flag} with a 64-character hexadecimal digest.`);
  return expected;
}

export async function readBaselineReport(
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

export function parseReport(
  bytes: Uint8Array,
  path: string,
  label: string,
  selectedRepository?: string,
) {
  return validateReport(
    parseBoundedReleaseJson(bytes, path, label, MAX_RELEASE_REPORT_BYTES),
    label,
    selectedRepository,
  );
}

export function validateReport(value: unknown, label: string, selectedRepository?: string) {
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

export function evaluateComparability(diff: ReturnType<typeof compareSavedReleaseReports>) {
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

export const baselineIssueMessage: Record<ReleaseReportBaselineIssue, string> = {
  baseline_unavailable: "Baseline report is unavailable.",
  baseline_invalid: "Baseline report is invalid.",
  baseline_digest_mismatch: "Baseline SHA-256 does not match the saved bytes.",
  repository_not_reported: "Baseline report did not select this repository.",
};
