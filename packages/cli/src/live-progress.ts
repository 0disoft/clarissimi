import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

import type { GitHubCollectionCoverage } from "@clarissimi/github";
import {
  RENDERED_OUTPUT_PATHS,
  draftReviewFilename,
  renderDraftReviewJson,
  renderPrettyJson,
  stableStringify,
  toDraftReviewRecord,
} from "@clarissimi/renderers";
import type { ContributionAssessment } from "@clarissimi/schemas";

import { CliUsageError } from "./args.js";
import {
  canonicalFilePath,
  ExclusiveFileExistsError,
  withFileLock,
  writeTextFileExclusive,
  writeTextFilesAtomically,
} from "./io.js";
import { assertConfigIsSeparateFromOutputs, pathKey, pathsReferToSameFile } from "./paths.js";

const SCHEMA = "clarissimi.recognition-progress/v1";
const MAX_DRAFT_BYTES = 512 * 1024;
const MAX_PROGRESS_BYTES = 2 * 1024 * 1024;

interface DraftReceipt {
  readonly filename: string;
  readonly sha256: string;
  readonly collectionCoverage: GitHubCollectionCoverage;
}

type Entry =
  | { readonly status: "pending" }
  | { readonly status: "assessing" }
  | (DraftReceipt & { readonly status: "ready"; readonly draft: string })
  | (DraftReceipt & { readonly status: "staged" });

interface ProgressPlan {
  readonly repository: string;
  readonly numbers: readonly number[];
  readonly draftsDir: string;
  readonly allowPartialFiles: boolean;
  readonly providerFingerprint: string;
}

interface BatchOptions {
  readonly cwd: string;
  readonly progressFile: string;
  readonly configPath: string | undefined;
  readonly resume: boolean;
  readonly retryProvider: boolean;
  readonly plan: ProgressPlan;
  readonly assess: (
    pullRequestNumber: number,
    markStarted: () => Promise<void>,
  ) => Promise<{
    assessment: ContributionAssessment;
    collectionCoverage: GitHubCollectionCoverage;
  }>;
}

export class RecognitionProgressWriteError extends Error {}

export class RecognitionProgressProviderError extends Error {
  constructor(number: number, cause: unknown) {
    super(
      `Provider outcome for PR #${number} could not be saved. Inspect progress before allowing another call with --resume --retry-provider.`,
      { cause },
    );
  }
}

export function contentSha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function stageResumableBatch(options: BatchOptions) {
  const plan = { ...options.plan, draftsDir: await canonicalFilePath(options.plan.draftsDir) };
  await assertRegularFile(options.progressFile, MAX_PROGRESS_BYTES);
  const progressFile = await canonicalFilePath(options.progressFile);
  const inboxRelative = relative(plan.draftsDir, progressFile);
  if (
    !isAbsolute(inboxRelative) &&
    inboxRelative !== ".." &&
    !inboxRelative.startsWith(`..${sep}`)
  ) {
    throw new CliUsageError("Save the progress file outside the draft inbox.");
  }
  const lockFile = `${progressFile}.lock`;
  await assertConfigIsSeparateFromOutputs(options.cwd, options.configPath, [
    progressFile,
    lockFile,
  ]);
  for (const path of [
    ...Object.values(RENDERED_OUTPUT_PATHS),
    `${RENDERED_OUTPUT_PATHS.contributionsJsonl}.lock`,
  ]) {
    if (await pathsReferToSameFile(progressFile, join(options.cwd, path))) {
      throw new CliUsageError(
        "Save the progress file separately from repository recognition outputs.",
      );
    }
  }

  let phase: "acquiring" | "working" | "releasing" = "acquiring";
  try {
    return await withFileLock(lockFile, async () => {
      phase = "working";
      if (pathKey(await canonicalFilePath(options.progressFile)) !== pathKey(progressFile))
        throw new CliUsageError("The selected progress path changed while acquiring its lock.");
      let saved = await readRegularFile(progressFile, MAX_PROGRESS_BYTES);
      const entries: Entry[] = options.resume
        ? parseProgress(saved, plan)
        : plan.numbers.map(() => ({ status: "pending" }));
      if (!options.resume) {
        if (saved !== undefined)
          throw new CliUsageError(
            "Progress file already exists. Pass --resume or choose a new file.",
          );
        saved = renderPrettyJson({ schemaVersion: SCHEMA, plan, entries });
        await writeProgress(() => writeTextFileExclusive(progressFile, saved!));
      }

      const persist = async (index: number, entry: Entry) => {
        if ((await readRegularFile(progressFile, MAX_PROGRESS_BYTES)) !== saved)
          throw new CliUsageError("Progress file changed during this invocation.");
        entries[index] = entry;
        const next = renderPrettyJson({ schemaVersion: SCHEMA, plan, entries });
        if (Buffer.byteLength(next) > MAX_PROGRESS_BYTES)
          throw new CliUsageError("Progress file exceeds its byte limit.");
        await writeProgress(() =>
          writeTextFilesAtomically([{ path: progressFile, value: next }], progressFile),
        );
        saved = next;
      };

      const stagedDraftPaths: string[] = [];
      for (const [index, number] of plan.numbers.entries()) {
        let entry = entries[index]!;
        if (entry.status === "staged") {
          const path = join(plan.draftsDir, entry.filename);
          await verifyDraftFile(path, entry, plan, number);
          stagedDraftPaths.push(path);
          continue;
        }
        if (entry.status === "assessing" && !options.retryProvider) {
          throw new CliUsageError(
            `The provider outcome for PR #${number} is unknown. Pass --retry-provider with --resume to allow another call.`,
          );
        }
        if (entry.status !== "ready") {
          const { assessment, collectionCoverage } = await options.assess(number, () =>
            persist(index, { status: "assessing" }),
          );
          const text = renderDraftReviewJson(assessment);
          entry = {
            status: "ready",
            filename: draftReviewFilename(assessment),
            sha256: contentSha256(text),
            collectionCoverage,
            draft: text,
          };
          verifyDraft(text, entry, plan, number);
          await persist(index, entry);
        }
        const path = join(plan.draftsDir, entry.filename);
        if (pathKey(await canonicalFilePath(plan.draftsDir)) !== pathKey(plan.draftsDir))
          throw new CliUsageError("The draft inbox changed during this invocation.");
        await verifyDraftFile(path, entry, plan, number, true);
        await persist(index, {
          status: "staged",
          filename: entry.filename,
          sha256: entry.sha256,
          collectionCoverage: entry.collectionCoverage,
        });
        stagedDraftPaths.push(path);
      }
      const results = entries.flatMap((entry, index) =>
        entry.status === "staged"
          ? [
              {
                pullRequestNumber: plan.numbers[index]!,
                collectionCoverage: entry.collectionCoverage,
              },
            ]
          : [],
      );
      phase = "releasing";
      return { progressFile, stagedDraftPaths, results };
    });
  } catch (error) {
    if (phase === "acquiring")
      throw new RecognitionProgressWriteError(
        "Could not lock the progress file. Check its sibling .lock file for an active writer.",
      );
    if (phase === "releasing")
      throw new RecognitionProgressWriteError(
        "Drafts were staged, but the progress lock could not be released.",
      );
    throw error;
  }
}

async function verifyDraftFile(
  path: string,
  entry: Extract<Entry, { status: "ready" | "staged" }>,
  plan: ProgressPlan,
  number: number,
  mayWrite = false,
): Promise<void> {
  let text = await readRegularFile(path, MAX_DRAFT_BYTES);
  if (text === undefined && mayWrite && entry.status === "ready") {
    try {
      await writeTextFileExclusive(path, entry.draft);
    } catch (error) {
      if (!(error instanceof ExclusiveFileExistsError)) {
        throw new RecognitionProgressWriteError(`Could not save the draft for PR #${number}.`);
      }
    }
    text = await readRegularFile(path, MAX_DRAFT_BYTES);
  }
  verifyDraft(text, entry, plan, number);
}

function verifyDraft(
  text: string | undefined,
  entry: Extract<Entry, { status: "ready" | "staged" }>,
  plan: ProgressPlan,
  number: number,
): void {
  if (
    text === undefined ||
    Buffer.byteLength(text) > MAX_DRAFT_BYTES ||
    contentSha256(text) !== entry.sha256
  )
    throw new CliUsageError(`Draft for PR #${number} is missing or differs from saved progress.`);
  const draft = toDraftReviewRecord(parseJson(text));
  if (
    draft.source.repository.toLowerCase() !== plan.repository.toLowerCase() ||
    draft.source.pullRequestNumber !== number ||
    draftReviewFilename(draft) !== entry.filename ||
    renderDraftReviewJson(draft) !== text
  )
    throw new CliUsageError(`Saved draft does not match PR #${number} and the review format.`);
}

function parseProgress(text: string | undefined, plan: ProgressPlan): Entry[] {
  if (text === undefined) throw new CliUsageError("There is no progress file to resume.");
  const value = parseJson(text);
  if (
    !isRecord(value) ||
    value.schemaVersion !== SCHEMA ||
    stableStringify(value.plan) !== stableStringify(plan) ||
    !Array.isArray(value.entries) ||
    value.entries.length !== plan.numbers.length
  )
    throw new CliUsageError(
      "Progress does not match the selected PRs, inbox, and provider options.",
    );

  const entries = value.entries.map((entry: unknown, index: number): Entry => {
    if (isRecord(entry)) {
      if (entry.status === "pending" || entry.status === "assessing")
        return { status: entry.status };
      if (
        typeof entry.filename === "string" &&
        /^[A-Za-z0-9._-]+\.json$/.test(entry.filename) &&
        typeof entry.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(entry.sha256)
      ) {
        const receipt = {
          filename: entry.filename,
          sha256: entry.sha256,
          collectionCoverage: parseCoverage(entry.collectionCoverage),
        };
        if (entry.status === "staged") return { status: "staged", ...receipt };
        if (entry.status === "ready" && typeof entry.draft === "string") {
          const ready = { status: "ready" as const, draft: entry.draft, ...receipt };
          verifyDraft(ready.draft, ready, plan, plan.numbers[index]!);
          return ready;
        }
      }
    }
    throw new CliUsageError("Progress contains an invalid PR state.");
  });
  const firstUnstaged = entries.findIndex((entry) => entry.status !== "staged");
  if (
    firstUnstaged !== -1 &&
    entries.slice(firstUnstaged + 1).some((entry) => entry.status !== "pending")
  )
    throw new CliUsageError("Progress contains PR states out of order.");
  return entries;
}

function parseCoverage(value: unknown): GitHubCollectionCoverage {
  if (
    !isRecord(value) ||
    !isCount(value.changedFilesCollected) ||
    !isCount(value.changedFilesOmittedAtLeast) ||
    typeof value.reviewCommentsMayBeOmitted !== "boolean" ||
    typeof value.linkedIssuesOmitted !== "boolean" ||
    typeof value.candidateReviewsMayBeOmitted !== "boolean" ||
    typeof value.candidateIssuesMayBeOmitted !== "boolean" ||
    !isCount(value.candidateIssueLookupsUnavailable)
  )
    throw new CliUsageError("Progress contains invalid evidence coverage.");
  return {
    changedFilesCollected: value.changedFilesCollected,
    changedFilesOmittedAtLeast: value.changedFilesOmittedAtLeast,
    reviewCommentsMayBeOmitted: value.reviewCommentsMayBeOmitted,
    linkedIssuesOmitted: value.linkedIssuesOmitted,
    candidateReviewsMayBeOmitted: value.candidateReviewsMayBeOmitted,
    candidateIssuesMayBeOmitted: value.candidateIssuesMayBeOmitted,
    candidateIssueLookupsUnavailable: value.candidateIssueLookupsUnavailable,
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function assertRegularFile(path: string, maxBytes: number): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.nlink > 1 || info.size > maxBytes)
      throw new CliUsageError(
        "Progress and its drafts must be regular bounded files without extra links.",
      );
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

async function readRegularFile(path: string, maxBytes: number): Promise<string | undefined> {
  if (!(await assertRegularFile(path, maxBytes))) return undefined;
  const bytes = await readFile(path, "utf8");
  if (Buffer.byteLength(bytes) > maxBytes)
    throw new CliUsageError("Progress or draft exceeds its byte limit.");
  return bytes;
}

async function writeProgress(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch {
    throw new RecognitionProgressWriteError("Could not save the progress file.");
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliUsageError("Progress or saved draft is not valid JSON.");
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
