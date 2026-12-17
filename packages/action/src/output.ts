import { randomUUID } from "node:crypto";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { EOL } from "node:os";
import { OpenAiCompatibleProviderError } from "@clarissimi/providers";
import { dirname } from "node:path";

import {
  sanitizeValidationIssuePath,
  publicValidationDiagnostics,
  type ValidationIssue,
} from "@clarissimi/schemas";

import type { ActionRunSummary } from "./types.js";

export async function writeGitHubOutputs(
  outputPath: string | undefined,
  summary: ActionRunSummary,
  summaryJsonPath: string | undefined,
): Promise<void> {
  if (outputPath === undefined || outputPath.trim().length === 0) {
    return;
  }

  const outputs: Record<string, string | number | boolean> = {
    "draft-count": summary.draftCount,
    "proposed-entry-count": summary.proposedEntryCount,
    "skipped-entry-count": summary.skippedEntryCount,
    mode: summary.mode,
    "input-source": summary.inputSource,
    "approval-status": summary.approvalStatus ?? "",
    "redaction-match-count": summary.redactionMatchCount,
  };
  if (summaryJsonPath !== undefined) {
    outputs["summary-json-path"] = summaryJsonPath;
  }

  if (
    summary.mode === "propose" ||
    summary.mode === "stage-draft" ||
    summary.mode === "promote-draft"
  ) {
    Object.assign(outputs, {
      "staged-file-count": summary.stagedFileCount,
      "proposal-branch": summary.proposalBranch,
      "proposal-commit-sha": summary.proposalCommitSha,
      "proposal-pull-request-number": summary.proposalPullRequestNumber,
      "proposal-pull-request-url": summary.proposalPullRequestUrl,
      "proposal-pull-request-action": summary.proposalPullRequestAction,
      "source-comment-action": summary.sourceCommentAction ?? "",
      "source-comment-url": summary.sourceCommentUrl ?? "",
    });
  }

  if (summary.mode === "commit") {
    Object.assign(outputs, {
      "staged-file-count": summary.stagedFileCount,
      "direct-commit-branch": summary.directCommitBranch,
      "direct-commit-base-sha": summary.directCommitBaseSha,
      "direct-commit-sha": summary.directCommitSha,
      "direct-commit-created": summary.directCommitCreated,
      "direct-commit-pushed": summary.directCommitPushed,
    });
  }

  if (summary.mode === "gate") {
    Object.assign(outputs, {
      "gate-mode": summary.gateMode,
      "gate-passed": summary.gatePassed,
      "gate-decision": summary.gateDecision ?? "",
      "gate-reason": summary.gateReason,
    });
  }

  if (summary.mode === "release-report") {
    Object.assign(outputs, {
      "release-ledger-status": summary.ledgerStatus,
      "release-included-pr-count": summary.releaseIncludedPullRequests.length,
      "release-pending-pr-count": summary.releasePendingPullRequests.length,
      "release-unknown-pr-count": summary.releaseUnknownPullRequests.length,
      "release-approved-record-count": summary.releaseApprovedRecords,
      ...(summary.releaseNotesPath === undefined
        ? {}
        : { "release-notes-path": summary.releaseNotesPath }),
      ...(summary.releaseComposedPath === undefined
        ? {}
        : {
            "release-composed-path": summary.releaseComposedPath,
            "release-composed-sha256": summary.releaseComposedSha256,
            "release-draft-operation": summary.releaseDraftOperation,
          }),
      ...(summary.releaseSnapshotPath === undefined
        ? {}
        : { "release-snapshot-path": summary.releaseSnapshotPath }),
      ...(summary.releaseComparison === undefined
        ? {}
        : { "release-comparison-status": summary.releaseComparison.status }),
    });
  }

  const lines = Object.entries(outputs).map(([name, value]) =>
    encodeGitHubOutput(name, String(value)),
  );
  await appendFile(outputPath, `${lines.join("\n")}\n`, "utf8");
}

function encodeGitHubOutput(name: string, value: string): string {
  if (!/[\r\n]/.test(value)) {
    return `${name}=${value}`;
  }

  // Never let a value terminate its own multiline command, even on UUID collision.
  let delimiter: string;
  do {
    delimiter = `clarissimi_${randomUUID()}`;
  } while (value.includes(delimiter));

  return `${name}<<${delimiter}${EOL}${value}${EOL}${delimiter}`;
}

export async function writeActionSummaryJson(
  summaryJsonPath: string | undefined,
  summary: ActionRunSummary,
): Promise<void> {
  if (summaryJsonPath === undefined) {
    return;
  }

  await mkdir(dirname(summaryJsonPath), { recursive: true });
  await writeFile(summaryJsonPath, `${JSON.stringify(summary, null, 2)}\n`, {
    encoding: "utf8",
    ...(summary.mode === "release-report" ? { flag: "wx", mode: 0o600 } : {}),
  });
}

export async function writeGitHubStepSummary(
  summaryPath: string | undefined,
  summary: ActionRunSummary,
  releaseNotes?: string,
): Promise<void> {
  if (summaryPath === undefined || summaryPath.trim().length === 0) {
    return;
  }

  const rows = [
    ["Mode", summary.mode],
    ["Input source", summary.inputSource],
    ["Drafts", String(summary.draftCount)],
    ["Proposed entries", String(summary.proposedEntryCount)],
    ["Skipped entries", String(summary.skippedEntryCount)],
    ["Approval status", summary.approvalStatus ?? "none"],
    ["Redaction matches", String(summary.redactionMatchCount)],
  ];

  if (
    summary.mode === "propose" ||
    summary.mode === "stage-draft" ||
    summary.mode === "promote-draft"
  ) {
    rows.push(
      ["Staged files", String(summary.stagedFileCount)],
      ["Proposal branch", summary.proposalBranch],
      ["Proposal pull request", summary.proposalPullRequestUrl],
      ["Proposal PR action", summary.proposalPullRequestAction],
    );
    if (summary.sourceCommentAction !== undefined && summary.sourceCommentUrl !== undefined) {
      rows.push(
        ["Source comment action", summary.sourceCommentAction],
        ["Source comment", summary.sourceCommentUrl],
      );
    }
  }

  if (summary.mode === "commit") {
    rows.push(
      ["Staged files", String(summary.stagedFileCount)],
      ["Target branch", summary.directCommitBranch],
      ["Commit SHA", summary.directCommitSha],
      ["Commit created", String(summary.directCommitCreated)],
      ["Commit pushed", String(summary.directCommitPushed)],
    );
  }

  if (summary.mode === "gate") {
    rows.push(
      ["Gate mode", summary.gateMode],
      ["Gate passed", String(summary.gatePassed)],
      ["Gate decision", summary.gateDecision ?? "none"],
      ["Gate reason", summary.gateReason],
    );
  }

  if (summary.mode === "release-report") {
    rows.push(
      ["Release ledger", summary.ledgerStatus],
      ["Included PRs", String(summary.releaseIncludedPullRequests.length)],
      ["Pending PRs", String(summary.releasePendingPullRequests.length)],
      ["Unknown PRs", String(summary.releaseUnknownPullRequests.length)],
      ["Approved records", String(summary.releaseApprovedRecords)],
    );
    if (summary.releaseComparison !== undefined) {
      const comparison = summary.releaseComparison;
      rows.push(
        ["Baseline comparison", comparison.status],
        [
          "Added or removed PRs",
          `${comparison.addedPullRequests.length} added, ${comparison.removedPullRequests.length} removed`,
        ],
        ["PRs with approval changes", String(comparison.approvalChanges.length)],
        ["Unverified comparison PRs", String(comparison.unverifiedPullRequests.length)],
      );
      if (comparison.reason !== undefined) rows.push(["Comparison reason", comparison.reason]);
    }
  }

  if (summary.mode === "dry-run" && summary.skippedReason !== undefined) {
    rows.push(["Skipped reason", summary.skippedReason]);
  }

  const markdown = [
    `## Clarissimi ${summary.mode} summary`,
    "",
    "| Field | Value |",
    "| --- | --- |",
    ...rows.map(
      ([field, value]) =>
        `| ${escapeMarkdownTableCell(field)} | ${escapeMarkdownTableCell(value)} |`,
    ),
    "",
  ].join("\n");

  const releaseSection =
    releaseNotes === undefined
      ? ""
      : Buffer.byteLength(releaseNotes) + Buffer.byteLength(markdown) < 1024 * 1024
        ? `\n${releaseNotes}\n`
        : "\nAcknowledgments exceed the step summary size limit. Use the Markdown artifact to read them.\n";
  await appendFile(summaryPath, markdown + releaseSection, "utf8");
}

const MAX_PROVIDER_FAILURE_ISSUES = 8;
const MAX_PROVIDER_FAILURE_FIELD_LENGTH = 120;

export async function writeGitHubProviderFailureStepSummary(
  summaryPath: string | undefined,
  error: { readonly issues?: readonly ValidationIssue[] },
): Promise<void> {
  if (
    summaryPath === undefined ||
    summaryPath.trim().length === 0 ||
    error.issues === undefined ||
    error.issues.length === 0
  ) {
    return;
  }

  const issues = error.issues.slice(0, MAX_PROVIDER_FAILURE_ISSUES);
  const providerFailure = error instanceof OpenAiCompatibleProviderError;
  const diagnostics = publicValidationDiagnostics(error.issues);
  const markdown = [
    providerFailure
      ? "## Clarissimi provider result rejected"
      : "## Clarissimi draft validation rejected",
    "",
    providerFailure
      ? "The provider output failed Clarissimi's result-quality contract. Raw provider content is intentionally omitted."
      : "The assessment failed validation. Review the fields below before retrying; raw draft content is omitted.",
    "",
    "| Rule | Path |",
    "| --- | --- |",
    ...issues.map(
      (issue) =>
        `| ${escapeMarkdownTableCell(boundedProviderFailureField(issue.code))} | ${escapeMarkdownTableCell(boundedProviderFailureField(sanitizeValidationIssuePath(issue.path)))} |`,
    ),
    ...(error.issues.length > issues.length
      ? [`| additional_issues_omitted | ${error.issues.length - issues.length} |`]
      : []),
    "",
    ...(diagnostics.recoveryHint === undefined ? [] : [diagnostics.recoveryHint]),
  ].join("\n");

  await appendFile(summaryPath, markdown, "utf8");
}

function boundedProviderFailureField(value: string): string {
  const normalized = value.replaceAll("\r", " ").replaceAll("\n", " ").trim();
  if (normalized.length <= MAX_PROVIDER_FAILURE_FIELD_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_PROVIDER_FAILURE_FIELD_LENGTH - 1)}…`;
}

function escapeMarkdownTableCell(value: string): string {
  return value.replaceAll("|", "\\|").replaceAll("\n", " ");
}
