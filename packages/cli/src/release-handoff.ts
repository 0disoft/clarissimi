import { dirname, join } from "node:path";

import { aggregateReleaseStatus, evaluateSavedReleasePolicy } from "@clarissimi/core";
import { assessReportedReleaseCoverage, compareSavedReleaseReports } from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  RELEASE_HANDOFF_SCHEMA,
  parseReleaseHandoffManifest,
  type ReleaseHandoffManifest,
  type ReleaseHandoffPolicies,
} from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import { contentSha256 } from "./progress-files.js";
import {
  baselineIssueMessage,
  readBaselineReport,
  readExpectedSha256,
  RELEASE_LEDGER_UNAVAILABLE_EXIT,
  validateReport,
} from "./release-report-verification.js";
import { parseBoundedReleaseJson, readBoundedReleaseBytes } from "./release-scope.js";

const MAX_HANDOFF_BYTES = 64 * 1024;
const COMMAND = "release-handoff-verify";

interface HandoffOptions {
  readonly baselinePath: string | undefined;
  readonly policies: ReleaseHandoffPolicies;
}

export class ReleaseHandoffPolicyError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly exitCode: CliExitCode = CLI_EXIT_CODES.policyRejection,
  ) {
    super(message);
  }
}

export function readHandoffOptions(args: ParsedArgs): HandoffOptions | undefined {
  const handoff = getBooleanFlag(args, "handoff");
  const baselinePath = getStringFlag(args, "baseline");
  const baselineSha256 = readExpectedSha256(args, "baseline-sha256") ?? null;
  const requireComparable = getBooleanFlag(args, "require-comparable");
  const requireConfirmedCoverage = getBooleanFlag(args, "require-confirmed-coverage");
  if (!handoff) {
    if (
      baselinePath !== undefined ||
      baselineSha256 !== null ||
      requireComparable ||
      requireConfirmedCoverage
    )
      throw new CliUsageError("Baseline and verification flags for aggregation require --handoff.");
    return undefined;
  }
  if (baselinePath === undefined && (baselineSha256 !== null || requireComparable))
    throw new CliUsageError("--baseline-sha256 and --require-comparable require --baseline.");
  return {
    baselinePath,
    policies: { baselineSha256, requireComparable, requireConfirmedCoverage },
  };
}

export async function createReleaseHandoff(
  io: CliIo,
  { baselinePath, policies }: HandoffOptions,
  report: string,
  section: string,
): Promise<ReleaseHandoffManifest> {
  if (Buffer.byteLength(section) > MAX_RELEASE_REPORT_BYTES)
    throw new CliUsageError("The acknowledgments section exceeds 32 MiB.");
  const current = reportMetadata(JSON.parse(report));
  const baseline =
    baselinePath === undefined
      ? undefined
      : await readBaselineReport(
          resolveFromCwd(io.cwd, baselinePath),
          undefined,
          policies.baselineSha256 ?? undefined,
          policies.requireComparable,
        );
  const comparison =
    baseline === undefined
      ? undefined
      : compareSavedReleaseReports(
          "report" in baseline ? baseline.report : baseline,
          current.report,
        );
  const { comparability, decision } = evaluateSavedReleasePolicy(
    policies.requireComparable ? comparison?.repositories : undefined,
    policies.requireConfirmedCoverage ? current.coverage : undefined,
  );
  if (comparability === "ledger_unavailable")
    throw new ReleaseHandoffPolicyError(
      "ledger_unavailable",
      "Required comparability failed because a current ledger is unavailable.",
      RELEASE_LEDGER_UNAVAILABLE_EXIT,
    );
  if (baseline !== undefined && "issue" in baseline)
    throw new ReleaseHandoffPolicyError(baseline.issue, baselineIssueMessage[baseline.issue]);
  if (comparability === "not_comparable")
    throw new ReleaseHandoffPolicyError(
      "not_comparable",
      "Required comparability failed for the selected release scopes.",
    );
  if (decision === "coverage_not_complete")
    throw new ReleaseHandoffPolicyError(
      "coverage_not_complete",
      `Required current tag coverage is ${current.coverage}.`,
    );
  return {
    schemaVersion: RELEASE_HANDOFF_SCHEMA,
    status: current.status,
    reportSha256: contentSha256(report),
    acknowledgmentsSha256: contentSha256(section),
    scopes: current.scopes,
    policies,
    verification: {
      baselineComparison: comparison?.status ?? null,
      baselineDigest: baseline?.digest === "matched" ? "matched" : null,
      comparability: comparability ?? null,
      currentCoverage: current.coverage,
    },
  };
}

export async function runReleaseHandoffVerify(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  try {
    const { handoffPath, handoffSha256, manifest } = await readVerifiedHandoff(args, io);
    writeOutput(io, args, {
      ok: true,
      command: COMMAND,
      handoffPath,
      handoffSha256,
      status: manifest.status,
      scopes: manifest.scopes,
      policies: manifest.policies,
      verification: manifest.verification,
      message: `Release handoff verified. Report coverage is ${manifest.status}.`,
    });
    return CLI_EXIT_CODES.success;
  } catch (error) {
    return writeReleaseHandoffFailure(io, args, COMMAND, error);
  }
}

export async function readVerifiedHandoff(args: ParsedArgs, io: CliIo) {
  const input = getStringFlag(args, "handoff");
  if (input === undefined || args.positionals.length > 0)
    throw new CliUsageError("Use --handoff <handoff.json>.");
  const expected = readExpectedSha256(args, "handoff-sha256");
  const handoffPath = resolveFromCwd(io.cwd, input);
  const label = "Release handoff";
  const bytes = await readBoundedReleaseBytes(handoffPath, label, MAX_HANDOFF_BYTES);
  const handoffSha256 = contentSha256(bytes);
  if (expected !== undefined && handoffSha256 !== expected)
    throw new ReleaseHandoffPolicyError(
      "handoff_digest_mismatch",
      "Release handoff SHA-256 does not match the saved bytes.",
    );
  const manifest = parseReleaseHandoffManifest(
    parseBoundedReleaseJson(bytes, handoffPath, label, MAX_HANDOFF_BYTES),
  );
  if (manifest === undefined)
    throw new CliUsageError("Use a valid clarissimi.release-handoff/v1 manifest.");
  const directory = dirname(handoffPath);
  const reportPath = join(directory, "report.json");
  const sectionPath = join(directory, "acknowledgments.md");
  const report = await readBoundedReleaseBytes(
    reportPath,
    "Current report",
    MAX_RELEASE_REPORT_BYTES,
  );
  if (contentSha256(report) !== manifest.reportSha256)
    throw new ReleaseHandoffPolicyError(
      "report_digest_mismatch",
      "The report does not match the handoff SHA-256.",
    );
  const section = await readBoundedReleaseBytes(
    sectionPath,
    "Acknowledgments section",
    MAX_RELEASE_REPORT_BYTES,
    "Markdown",
  );
  if (contentSha256(section) !== manifest.acknowledgmentsSha256)
    throw new ReleaseHandoffPolicyError(
      "acknowledgments_digest_mismatch",
      "The acknowledgments section does not match the handoff SHA-256.",
    );
  const current = reportMetadata(
    parseBoundedReleaseJson(report, reportPath, "Current report", MAX_RELEASE_REPORT_BYTES),
  );
  const scopes = new Map(
    current.scopes.map(({ repository, scopeSha256 }) => [repository, scopeSha256]),
  );
  if (
    current.status !== manifest.status ||
    current.coverage !== manifest.verification.currentCoverage ||
    scopes.size !== manifest.scopes.length ||
    manifest.scopes.some(({ repository, scopeSha256 }) => scopes.get(repository) !== scopeSha256) ||
    (manifest.policies.requireComparable &&
      (scopes.size === 0 ||
        current.report.repositories.some(({ ledgerStatus }) => ledgerStatus !== "valid")))
  )
    throw new ReleaseHandoffPolicyError(
      "report_metadata_mismatch",
      "The report scope, ledger, or coverage does not match the handoff verification.",
    );

  return {
    handoffPath,
    handoffSha256,
    manifest,
    hasTarget: current.hasTarget,
    section: decodeReleaseMarkdown(section, "Acknowledgments section"),
  };
}

export function decodeReleaseMarkdown(bytes: Uint8Array, label: string, preserveBom = false) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: preserveBom }).decode(bytes);
  } catch {
    throw new CliUsageError(`${label} must be valid UTF-8 Markdown.`);
  }
}

export function writeReleaseHandoffFailure(
  io: CliIo,
  args: ParsedArgs,
  command: string,
  error: unknown,
): CliExitCode {
  if (error instanceof CliUsageError) throw error;
  if (error instanceof ReleaseHandoffPolicyError) {
    if (getBooleanFlag(args, "json"))
      writeOutput(io, args, { ok: false, command, code: error.code, message: error.message });
    else io.stderr(`${error.message}\n`);
    return error.exitCode;
  }
  writeFailure(io, args, command, error);
  return CLI_EXIT_CODES.writeFailure;
}

function reportMetadata(value: unknown) {
  const report = validateReport(value, "Current report");
  if (report.confirmations === null)
    throw new CliUsageError(
      "A release handoff requires an aggregate report with confirmation metadata.",
    );
  const status = aggregateReleaseStatus(report.repositories, report.confirmations);
  if (
    value === null ||
    typeof value !== "object" ||
    !("status" in value) ||
    value.status !== status
  )
    throw new CliUsageError("Current aggregate report has an invalid coverage status.");
  return {
    report,
    status,
    scopes: report.repositories.map(({ repository, scopeSha256 }) => ({ repository, scopeSha256 })),
    coverage: assessReportedReleaseCoverage(report).status,
    hasTarget: (repository: string, tag: string) =>
      "confirmations" in value &&
      Array.isArray(value.confirmations) &&
      value.confirmations.some(
        (item: unknown) =>
          item !== null &&
          typeof item === "object" &&
          "repository" in item &&
          item.repository === repository &&
          "head" in item &&
          item.head !== null &&
          typeof item.head === "object" &&
          "tag" in item.head &&
          item.head.tag === tag,
      ),
  } as const;
}
