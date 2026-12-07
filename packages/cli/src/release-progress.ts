import { renderPrettyJson, stableStringify } from "@clarissimi/renderers";

import { CliUsageError } from "./args.js";
import {
  canonicalFilePath,
  withFileLock,
  writeTextFileExclusive,
  writeTextFilesAtomically,
} from "./io.js";
import { pathKey } from "./paths.js";
import { assertRegularFile, parseProgressJson, readRegularFile } from "./progress-files.js";
import type { ReleaseSelection } from "./saved-release-plan.js";

const SCHEMA = "clarissimi.release-progress/v1";
const MAX_PROGRESS_BYTES = 2 * 1024 * 1024;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

export interface ReleaseDraftReceipt {
  readonly filename: string;
  readonly sha256: string;
  readonly accountId: string;
}

export type ReleaseProgressEntry =
  | { readonly status: "pending" }
  | { readonly status: "assessing" }
  | (ReleaseDraftReceipt & { readonly status: "ready"; readonly draft: string })
  | (ReleaseDraftReceipt & { readonly status: "staged" });

export type ReleaseProgressSelection = ReleaseSelection & { readonly number: number };

export interface ReleaseProgressPlan {
  readonly scopePath: string;
  readonly repository: string;
  readonly root: string;
  readonly inbox: string;
  readonly selections: readonly ReleaseProgressSelection[];
}

export interface ReleaseProgress {
  readonly entries: readonly ReleaseProgressEntry[];
  persist(index: number, entry: ReleaseProgressEntry): Promise<void>;
  markAssessing(index: number, fingerprint: string): Promise<void>;
}

export class ReleaseProgressWriteError extends Error {}

export async function withReleaseProgress(
  path: string,
  plan: ReleaseProgressPlan,
  resume: boolean,
  work: (progress: ReleaseProgress) => Promise<void>,
): Promise<void> {
  await assertRegularFile(path, MAX_PROGRESS_BYTES);
  let phase: "acquiring" | "working" | "releasing" = "acquiring";
  try {
    await withFileLock(`${path}.lock`, async () => {
      phase = "working";
      if (pathKey(await canonicalFilePath(path)) !== pathKey(path))
        throw new CliUsageError("The release progress path changed while acquiring its lock.");
      let saved = await readRegularFile(path, MAX_PROGRESS_BYTES);
      const entries: ReleaseProgressEntry[] = plan.selections.map(() => ({ status: "pending" }));
      let providerFingerprint: string | null = null;
      const serialize = () =>
        renderPrettyJson({ schemaVersion: SCHEMA, plan, providerFingerprint, entries });
      if (resume) {
        const parsed = parseProgress(saved, plan);
        entries.splice(0, entries.length, ...parsed.entries);
        providerFingerprint = parsed.providerFingerprint;
      } else {
        if (saved !== undefined)
          throw new CliUsageError(
            "Release progress already exists. Pass --resume or choose a new file.",
          );
        const initial = serialize();
        await saveProgress(() => writeTextFileExclusive(path, initial));
        saved = initial;
      }

      const persist = async (index: number, entry: ReleaseProgressEntry) => {
        if ((await readRegularFile(path, MAX_PROGRESS_BYTES)) !== saved)
          throw new CliUsageError("Release progress changed during this invocation.");
        entries[index] = entry;
        const next = serialize();
        if (Buffer.byteLength(next) > MAX_PROGRESS_BYTES)
          throw new CliUsageError("Release progress exceeds its byte limit.");
        await saveProgress(() => writeTextFilesAtomically([{ path, value: next }], path));
        saved = next;
      };
      await work({
        entries,
        persist,
        async markAssessing(index, fingerprint) {
          if (providerFingerprint !== null && providerFingerprint !== fingerprint)
            throw new CliUsageError("Provider options differ from saved release progress.");
          providerFingerprint = fingerprint;
          await persist(index, { status: "assessing" });
        },
      });
      phase = "releasing";
    });
  } catch (error) {
    if (phase === "acquiring")
      throw new ReleaseProgressWriteError(
        "Could not lock release progress. Check its sibling .lock file for an active writer.",
        { cause: error },
      );
    if (phase === "releasing")
      throw new ReleaseProgressWriteError(
        "Drafts were staged, but the release progress lock could not be released.",
        { cause: error },
      );
    throw error;
  }
}

function parseProgress(text: string | undefined, plan: ReleaseProgressPlan) {
  if (text === undefined) throw new CliUsageError("There is no release progress to resume.");
  const document = parseProgressJson(text);
  if (
    !isRecord(document) ||
    document.schemaVersion !== SCHEMA ||
    stableStringify(document.plan) !== stableStringify(plan) ||
    !Array.isArray(document.entries) ||
    document.entries.length !== plan.selections.length
  )
    throw new CliUsageError("Progress does not match the release scope, checkout, and selections.");
  const { providerFingerprint } = document;
  if (
    providerFingerprint !== null &&
    (typeof providerFingerprint !== "string" || !SHA256_PATTERN.test(providerFingerprint))
  )
    throw new CliUsageError("Release progress contains an invalid provider fingerprint.");
  const entries = (document.entries as unknown[]).map(parseEntry);
  const remaining = entries.findIndex(({ status }) => status !== "staged");
  if (
    (remaining !== -1 && entries.slice(remaining + 1).some(({ status }) => status !== "pending")) ||
    (providerFingerprint === null && entries.some(({ status }) => status === "assessing"))
  )
    throw new CliUsageError(
      "Release progress contains selections out of order or without provider settings.",
    );
  return { entries, providerFingerprint };
}

function parseEntry(value: unknown): ReleaseProgressEntry {
  if (isRecord(value)) {
    const { status, accountId, filename, sha256, draft } = value;
    if (status === "pending" || status === "assessing") return { status };
    if (
      typeof filename === "string" &&
      /^[A-Za-z0-9._-]+\.json$/.test(filename) &&
      typeof sha256 === "string" &&
      SHA256_PATTERN.test(sha256) &&
      typeof accountId === "string" &&
      accountId.length > 0
    ) {
      if (status === "staged") return { status, filename, sha256, accountId };
      if (status === "ready" && typeof draft === "string")
        return { status, filename, sha256, accountId, draft };
    }
  }
  throw new CliUsageError("Release progress contains an invalid selection state.");
}

async function saveProgress(write: () => Promise<void>) {
  try {
    await write();
  } catch (error) {
    throw new ReleaseProgressWriteError("Could not save release progress.", { cause: error });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
