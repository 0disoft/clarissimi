import { createHash } from "node:crypto";
import { lstat, readdir, stat } from "node:fs/promises";
import { basename, dirname, extname, join } from "node:path";

import { checkExternalDraftApproval, createDraftApprovalSnapshot } from "@clarissimi/core";
import {
  CONTRIBUTIONS_JSONL_PATH,
  DRAFTS_DIR_PATH,
  RendererValidationError,
  planRecognitionOutputs,
  renderPrettyJson,
  renderReviewPage,
  toDraftReviewRecord,
} from "@clarissimi/renderers";
import {
  parseReviewDecisions,
  validateContributionAssessment,
  type ContributionAssessment,
} from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { CliConfigError, validateConfigFile } from "./config.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import {
  canonicalFilePath,
  parseJsonText,
  readTextFile,
  resolveFromCwd,
  writeTextFileExclusive,
  writeTextFilesAtomically,
  type CliIo,
} from "./io.js";
import { CliLedgerValidationError, withLedgerOutputLocks } from "./ledger.js";
import { resolveIncludeAutomationContributors, resolveMarkdownSummary } from "./output-options.js";
import { planRenderedOutputs } from "./output-plan.js";
import { writeFailure, writeOutput } from "./output.js";
import { assertConfigIsSeparateFromOutputs, pathKey, pathsReferToSameFile } from "./paths.js";

const MANIFEST_SCHEMA = "clarissimi.review-batch/v1";
const MAX_DRAFTS = 25;
const MAX_INBOX_FILES = 1_000;
const INBOX_READ_BATCH_SIZE = 8;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
const HASH_DATE = "2026-10-26T00:00:00.000Z";

interface ReviewEntry {
  readonly filename: string;
  readonly contentSha256: string;
  readonly assessment: ContributionAssessment;
}

interface ReviewManifest {
  readonly schemaVersion: typeof MANIFEST_SCHEMA;
  readonly draftsDir: string;
  readonly entries: readonly ReviewEntry[];
}

function isAlreadyApproved(assessment: ContributionAssessment): boolean {
  return (
    assessment.maintainerApprovalStatus === "approved" &&
    checkExternalDraftApproval(assessment) === "valid"
  );
}

export async function runReviewDrafts(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  if (args.positionals.length > 0)
    throw new CliUsageError("review-drafts does not accept positional arguments.");
  const reviewFlag = getStringFlag(args, "review");
  if (reviewFlag === undefined) throw new CliUsageError("review-drafts requires --review <path>.");
  const reviewPath = resolveFromCwd(io.cwd, reviewFlag);
  const approve = getBooleanFlag(args, "approve");
  const selection = getRepeatedStringFlag(args, "draft");
  const decisionsFlag = getStringFlag(args, "decisions");
  if (!approve && decisionsFlag !== undefined)
    throw new CliUsageError("--decisions requires --approve.");
  if (approve && args.flags.has("drafts-dir"))
    throw new CliUsageError("Approval uses the inbox recorded in --review; omit --drafts-dir.");
  if (approve && selection.length > 0)
    throw new CliUsageError("Approval uses the drafts recorded in --review; omit --draft.");
  if (selection.length > 0) assertBatchSize(selection.length);
  if (
    !approve &&
    ["ledger", "out-dir", "markdown-summary", "exclude-automation-contributors"].some((name) =>
      args.flags.has(name),
    )
  )
    throw new CliUsageError("Publication options require --approve.");
  try {
    if (!approve) {
      const draftsDir = await canonicalFilePath(
        resolveFromCwd(io.cwd, getStringFlag(args, "drafts-dir") ?? DRAFTS_DIR_PATH),
      );
      if (pathKey(dirname(await canonicalFilePath(reviewPath))) === pathKey(draftsDir))
        throw new CliUsageError("Save the review manifest outside the draft inbox.");
      const explicitSelection = selection.length > 0;
      const filenames = explicitSelection
        ? selectInboxFilenames(draftsDir, selection)
        : await listInboxFilenames(draftsDir);
      const entries: ReviewEntry[] = [];
      for (const filename of filenames.sort((left, right) => left.localeCompare(right))) {
        if (explicitSelection) await assertSelectedDraftFile(draftsDir, filename);
        const current = await readInboxAssessment(draftsDir, filename);
        if (isAlreadyApproved(current)) {
          if (explicitSelection)
            throw new CliUsageError("A selected draft is already approved. Select pending drafts.");
          continue;
        }
        const assessment = toDraftReviewRecord(current);
        entries.push({ filename, contentSha256: contentHash(assessment), assessment });
        if (entries.length > MAX_DRAFTS) assertBatchSize(entries.length);
      }
      assertBatchSize(entries.length);
      const manifest: ReviewManifest = { schemaVersion: MANIFEST_SCHEMA, draftsDir, entries };
      const content = renderPrettyJson(manifest);
      if (Buffer.byteLength(content) > MAX_MANIFEST_BYTES)
        throw new CliUsageError("Review manifest exceeds 16 MiB.");
      const config = await validateConfigFile(io.cwd, getStringFlag(args, "config"));
      await assertConfigIsSeparateFromOutputs(io.cwd, config.path, [reviewPath]);
      await writeTextFileExclusive(reviewPath, content);
      writeOutput(
        io,
        args,
        {
          ok: true,
          command: "review-drafts",
          reviewPath,
          manifest,
          message:
            "Review the manifest; use --review with --approve to approve and import this exact batch.",
        },
        entries.map(
          (entry) =>
            `${entry.filename}: ${entry.assessment.publicRecognitionText} [${entry.contentSha256}]`,
        ),
      );
    } else {
      const manifest = parseManifest(await readBoundedJson(reviewPath, MAX_MANIFEST_BYTES));
      const decisionsPath =
        decisionsFlag === undefined ? undefined : resolveFromCwd(io.cwd, decisionsFlag);
      const result = await approveReviewBatch(manifest, reviewPath, args, io, decisionsPath);
      writeOutput(io, args, {
        ok: true,
        command: "review-drafts",
        reviewPath,
        ...result,
        message:
          "deferred" in result
            ? `Imported ${result.imported}. Deferred ${result.deferred.length}. Changes requested for ${result.changesRequested.length}.`
            : "Reviewed batch approved and imported; derived outputs rebuilt once.",
      });
    }
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, "review-drafts", error);
    if (error instanceof CliConfigError) return CLI_EXIT_CODES.invalidConfig;
    if (error instanceof CliLedgerValidationError) return CLI_EXIT_CODES.invalidLedger;
    return error instanceof RendererValidationError
      ? CLI_EXIT_CODES.policyRejection
      : CLI_EXIT_CODES.writeFailure;
  }
}

export async function inspectReviewDecisions(
  reviewPath: string,
  decisionsPath: string,
  cwd: string,
) {
  const manifest = parseManifest(await readBoundedJson(reviewPath, MAX_MANIFEST_BYTES));
  const draftsDir = await canonicalFilePath(resolveFromCwd(cwd, manifest.draftsDir));
  const decisions = await readDecisions(decisionsPath, manifest);
  const entries = [];
  for (const entry of manifest.entries) {
    assertReviewedHash(entry.assessment, entry.contentSha256);
    const decision = decisions.get(entry.filename);
    if (decision !== "approve")
      assertReviewedHash(await readInboxDraft(draftsDir, entry.filename), entry.contentSha256);
    entries.push({ ...entry, decision });
  }
  return { draftsDir, entries };
}

export async function inspectSavedReview(reviewPath: string, cwd: string) {
  const manifest = parseManifest(await readBoundedJson(reviewPath, MAX_MANIFEST_BYTES));
  const draftsDir = await canonicalFilePath(resolveFromCwd(cwd, manifest.draftsDir));
  for (const entry of manifest.entries) {
    assertReviewedHash(entry.assessment, entry.contentSha256);
    const current = await readInboxDraft(draftsDir, entry.filename);
    assertReviewedHash(current, entry.contentSha256);
  }
  return { draftsDir, entries: manifest.entries };
}

export async function runRenderReview(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  if (args.positionals.length > 0)
    throw new CliUsageError("render-review does not accept positional arguments.");
  const reviewFlag = getStringFlag(args, "review");
  const outFlag = getStringFlag(args, "out");
  if (
    reviewFlag === undefined ||
    outFlag === undefined ||
    extname(outFlag).toLowerCase() !== ".html"
  )
    throw new CliUsageError("render-review requires --review <path> and --out <path.html>.");
  const reviewPath = resolveFromCwd(io.cwd, reviewFlag);
  const htmlPath = resolveFromCwd(io.cwd, outFlag);
  try {
    const manifest = parseManifest(await readBoundedJson(reviewPath, MAX_MANIFEST_BYTES));
    for (const entry of manifest.entries) assertReviewedHash(entry.assessment, entry.contentSha256);
    const html = renderReviewPage(
      basename(reviewPath),
      manifest.entries,
      getBooleanFlag(args, "interactive")
        ? (script) => createHash("sha256").update(script).digest("base64")
        : undefined,
    );
    await writeTextFileExclusive(htmlPath, html);
    writeOutput(io, args, {
      ok: true,
      command: "render-review",
      reviewPath,
      htmlPath,
      drafts: manifest.entries.length,
      message: `Saved HTML review: ${htmlPath}`,
    });
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, "render-review", error);
    return error instanceof RendererValidationError
      ? CLI_EXIT_CODES.policyRejection
      : CLI_EXIT_CODES.writeFailure;
  }
}

export async function inspectReviewInbox(
  path: string,
  observe?: (
    filename: string,
    assessment: ContributionAssessment,
    approval: "draft" | "approved",
  ) => void,
) {
  let draftsDir: string;
  let filenames: string[];
  try {
    draftsDir = await canonicalFilePath(path);
    filenames = await listInboxFilenames(draftsDir);
  } catch (error) {
    if (error instanceof CliUsageError) return { status: "limitExceeded" } as const;
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return { status: "missing", pending: 0, approved: 0, invalid: [] } as const;
    return { status: "unreadable" } as const;
  }
  let pending = 0;
  let approved = 0;
  const invalid: string[] = [];
  filenames.sort();
  for (let start = 0; start < filenames.length; start += INBOX_READ_BATCH_SIZE) {
    const batch = filenames.slice(start, start + INBOX_READ_BATCH_SIZE);
    const reads = await Promise.allSettled(
      batch.map((name) => readInboxAssessment(draftsDir, name)),
    );
    for (const [index, result] of reads.entries()) {
      const filename = batch[index]!;
      if (result.status === "rejected") {
        invalid.push(filename);
        continue;
      }
      const assessment = result.value;
      try {
        if (isAlreadyApproved(assessment)) {
          observe?.(filename, assessment, "approved");
          approved += 1;
        } else {
          toDraftReviewRecord(assessment);
          observe?.(filename, assessment, "draft");
          pending += 1;
        }
      } catch {
        invalid.push(filename);
      }
    }
  }
  return {
    status: invalid.length === 0 ? ("valid" as const) : ("invalid" as const),
    pending,
    approved,
    invalid,
  };
}

async function listInboxFilenames(draftsDir: string): Promise<string[]> {
  const filenames = (await readdir(draftsDir)).filter((filename) => filename.endsWith(".json"));
  if (filenames.length > MAX_INBOX_FILES)
    throw new CliUsageError("Draft inbox exceeds 1,000 files. Select filenames with --draft.");
  return filenames;
}

function selectInboxFilenames(draftsDir: string, selection: readonly string[]): string[] {
  if (
    selection.some(
      (filename) =>
        !filename.endsWith(".json") || /[/\\:]/.test(filename) || filename.includes("\0"),
    )
  ) {
    throw new CliUsageError("--draft requires a JSON basename within the inbox.");
  }
  if (
    new Set(selection.map((filename) => pathKey(join(draftsDir, filename)))).size !==
    selection.length
  )
    throw new CliUsageError("Selected draft filenames must be unique.");
  return [...selection];
}

async function assertSelectedDraftFile(draftsDir: string, filename: string): Promise<void> {
  try {
    const info = await lstat(join(draftsDir, filename));
    if (!info.isFile())
      throw new CliUsageError("A selected draft is not a regular file in the inbox.");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      throw new CliUsageError(
        "A selected draft was not found. Check the filename and --drafts-dir.",
      );
    throw error;
  }
}

async function readDecisions(path: string, manifest: ReviewManifest) {
  const decisions = parseReviewDecisions(await readBoundedJson(path, 256 * 1024), manifest.entries);
  if (!decisions)
    throw new CliUsageError(
      "Supply exactly one approve, defer or request_changes decision for each reviewed filename and SHA-256.",
    );
  return decisions;
}

async function approveReviewBatch(
  manifest: ReviewManifest,
  reviewPath: string,
  args: ParsedArgs,
  io: CliIo,
  decisionsPath: string | undefined,
) {
  const configResult = await validateConfigFile(io.cwd, getStringFlag(args, "config"));
  const draftsDir = await canonicalFilePath(resolveFromCwd(io.cwd, manifest.draftsDir));
  const decisions =
    decisionsPath === undefined ? undefined : await readDecisions(decisionsPath, manifest);
  const deferred: string[] = [];
  const changesRequested: string[] = [];
  const requestedLedgerPath = resolveFromCwd(
    io.cwd,
    getStringFlag(args, "ledger") ?? CONTRIBUTIONS_JSONL_PATH,
  );
  const ledgerPath = await canonicalFilePath(requestedLedgerPath);
  const outDir = resolveFromCwd(io.cwd, getStringFlag(args, "out-dir") ?? ".");
  const outputLedgerPath = join(outDir, CONTRIBUTIONS_JSONL_PATH);
  return withLedgerOutputLocks(ledgerPath, outputLedgerPath, async (readLedger) => {
    if (pathKey(await canonicalFilePath(requestedLedgerPath)) !== pathKey(ledgerPath))
      throw new Error("Selected ledger path changed while acquiring its lock.");
    const approved: { path: string; assessment: ContributionAssessment }[] = [];
    for (const entry of manifest.entries) {
      const current = await readInboxDraft(draftsDir, entry.filename);
      assertReviewedHash(current, entry.contentSha256);
      assertReviewedHash(entry.assessment, entry.contentSha256);
      const decision = decisions === undefined ? "approve" : decisions.get(entry.filename);
      if (decision !== "approve") {
        if (decision === "defer") deferred.push(entry.filename);
        else if (decision === "request_changes") changesRequested.push(entry.filename);
        else throw new CliUsageError("Missing decision for a reviewed draft.");
        continue;
      }
      approved.push({
        path: join(draftsDir, entry.filename),
        assessment: {
          ...current,
          maintainerApprovalStatus: "approved",
          approvalSnapshot: createDraftApprovalSnapshot(current, new Date().toISOString()),
        },
      });
    }
    const ledger = await readLedger({ allowMissing: true });
    if (approved.length === 0)
      return {
        imported: 0,
        records: ledger.records.length,
        ledgerPath,
        outputDirectory: outDir,
        deferred,
        changesRequested,
      };
    const { outputs, recordCount } = planRecognitionOutputs(
      ledger,
      approved.map((entry) => entry.assessment),
      {
        summary: resolveMarkdownSummary(args, configResult.config),
        includeAutomationContributors: resolveIncludeAutomationContributors(
          args,
          configResult.config,
        ),
      },
      "indexed",
    );
    const plan = await planRenderedOutputs(outDir, ledgerPath, outputs);
    const files = new Map(plan.entries.map((entry) => [entry.path, entry.value]));
    files.set(ledgerPath, outputs.contributionsJsonl);
    for (const output of files.keys()) {
      if (await pathsReferToSameFile(reviewPath, output))
        throw new CliUsageError("An output overlaps the review manifest.");
      if (decisionsPath !== undefined && (await pathsReferToSameFile(decisionsPath, output)))
        throw new CliUsageError("An output overlaps the decisions file.");
      for (const entry of manifest.entries) {
        if (await pathsReferToSameFile(join(draftsDir, entry.filename), output))
          throw new CliUsageError("An output overlaps a reviewed draft.");
      }
    }
    for (const entry of approved) files.set(entry.path, renderPrettyJson(entry.assessment));
    const entries = [...files].map(([path, value]) => ({ path, value }));
    await assertConfigIsSeparateFromOutputs(
      io.cwd,
      configResult.path,
      entries.map((entry) => entry.path),
    );
    // Recheck the current content after planning; never replace a newly edited draft.
    for (const entry of manifest.entries) {
      if (contentHash(await readInboxDraft(draftsDir, entry.filename)) !== entry.contentSha256)
        throw new CliUsageError(
          "Draft changed during batch planning; regenerate the review manifest.",
        );
    }
    if (decisionsPath !== undefined) {
      const latest = await readDecisions(decisionsPath, manifest);
      if (
        manifest.entries.some(({ filename }) => latest.get(filename) !== decisions?.get(filename))
      )
        throw new CliUsageError(
          "Decisions changed during batch planning. Review the decisions again.",
        );
    }
    await writeTextFilesAtomically(entries, ledgerPath);
    const result = {
      imported: approved.length,
      records: recordCount,
      ledgerPath,
      outputDirectory: outDir,
    };
    return decisions === undefined ? result : { ...result, deferred, changesRequested };
  });
}

async function readInboxDraft(
  draftsDir: string,
  filename: string,
): Promise<ContributionAssessment> {
  return toDraftReviewRecord(await readInboxAssessment(draftsDir, filename));
}

async function readInboxAssessment(
  draftsDir: string,
  filename: string,
): Promise<ContributionAssessment> {
  if (basename(filename) !== filename || !filename.endsWith(".json"))
    throw new CliUsageError("Review filenames must be JSON basenames within the inbox.");
  const path = await canonicalFilePath(join(draftsDir, filename));
  if (pathKey(dirname(path)) !== pathKey(draftsDir))
    throw new CliUsageError("A reviewed draft resolves outside the inbox.");
  const info = await stat(path);
  if (info.nlink > 1) throw new CliUsageError("Reviewed drafts must not have multiple hard links.");
  const validation = validateContributionAssessment(await readBoundedJson(path, 512 * 1024));
  if (!validation.ok)
    throw new RendererValidationError("Invalid inbox assessment.", validation.issues);
  return validation.value;
}

async function readBoundedJson(path: string, limit: number): Promise<unknown> {
  const info = await stat(path);
  if (!info.isFile() || info.size > limit)
    throw new CliUsageError("Selected review input must be a bounded JSON file.");
  const text = await readTextFile(path);
  if (Buffer.byteLength(text) > limit)
    throw new CliUsageError("Review input grew beyond its byte limit.");
  return parseJsonText(text, path);
}

function contentHash(assessment: ContributionAssessment): string {
  return createDraftApprovalSnapshot(assessment, HASH_DATE).contentSha256;
}

function assertReviewedHash(assessment: ContributionAssessment, expected: string): void {
  if (contentHash(assessment) === expected) return;
  throw new RendererValidationError(
    "A reviewed draft or manifest changed; generate and review a new manifest.",
    [
      {
        path: "$.approvalSnapshot.contentSha256",
        code: "approval_snapshot_mismatch",
        message: "Review changed content again before approval.",
      },
    ],
  );
}

function assertBatchSize(count: number): void {
  if (count < 1 || count > MAX_DRAFTS)
    throw new CliUsageError(
      "Review batches require 1 to 25 selected drafts. Repeat --draft to select a smaller batch.",
    );
}

function parseManifest(value: unknown): ReviewManifest {
  if (
    !isRecord(value) ||
    value.schemaVersion !== MANIFEST_SCHEMA ||
    typeof value.draftsDir !== "string" ||
    !value.draftsDir.trim() ||
    !Array.isArray(value.entries)
  )
    throw new CliUsageError("Invalid review-batch manifest.");
  assertBatchSize(value.entries.length);
  const entries = value.entries.map((entry: unknown) => {
    if (
      !isRecord(entry) ||
      typeof entry.filename !== "string" ||
      typeof entry.contentSha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(entry.contentSha256)
    )
      throw new CliUsageError("Invalid review-batch entry.");
    return {
      filename: entry.filename,
      contentSha256: entry.contentSha256,
      assessment: toDraftReviewRecord(entry.assessment),
    };
  });
  if (
    new Set(entries.map((entry) => pathKey(join(value.draftsDir as string, entry.filename))))
      .size !== entries.length
  )
    throw new CliUsageError("Review filenames must be unique.");
  return { schemaVersion: MANIFEST_SCHEMA, draftsDir: value.draftsDir, entries };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
