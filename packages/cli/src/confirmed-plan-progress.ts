import { join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import { CONTRIBUTIONS_JSONL_PATH, renderPrettyJson } from "@clarissimi/renderers";
import {
  CONFIRMED_PLAN_PROGRESS_SCHEMA,
  parseConfirmedPlanProgress,
  type CompletedReleasePlanLookup,
} from "@clarissimi/schemas";

import { CliUsageError } from "./args.js";
import type { readConfirmedSelection } from "./confirmed-release-scope.js";
import {
  canonicalFilePath,
  resolveFromCwd,
  withFileLock,
  writeTextFileExclusive,
  writeTextFilesAtomically,
  type CliIo,
} from "./io.js";
import { pathKey, pathsReferToSameFile } from "./paths.js";
import { assertRegularFile, parseProgressJson, readRegularFile } from "./progress-files.js";
import type { CandidatePlanCheckpoint } from "./release-planning.js";
import { isWithinDirectory, releaseOutputPath } from "./release-scope.js";

export const MAX_PROGRESS_BYTES = 8 * 1024 * 1024;
type ConfirmedSelection = Awaited<ReturnType<typeof readConfirmedSelection>>;

export function confirmedBatchFingerprint(
  scope: ConfirmedSelection,
  batch: number,
  selected: ReadonlyMap<string, readonly number[]>,
) {
  return canonicalJsonSha256({
    manifests: scope.manifests.map(({ path, sha256 }) => ({ path: pathKey(path), sha256 })),
    repositories: scope.repositories.map(({ root, repository, pullRequests }) => ({
      repository,
      root: pathKey(root),
      pullRequests,
    })),
    batch,
    selected: [...selected],
  });
}

export async function openConfirmedPlanProgress(
  io: CliIo,
  file: string,
  directory: string,
  scope: ConfirmedSelection,
  batch: number,
  selected: ReadonlyMap<string, readonly number[]>,
  resume: boolean,
): Promise<CandidatePlanCheckpoint> {
  const path = await resolveProgressPath(io, file, directory, scope);
  const fingerprint = confirmedBatchFingerprint(scope, batch, selected);
  const document = (completed: readonly CompletedReleasePlanLookup[]) => ({
    schemaVersion: CONFIRMED_PLAN_PROGRESS_SCHEMA,
    fingerprint,
    completed,
  });
  const completed = new Map<string, CompletedReleasePlanLookup>();
  let saved = await withProgressLock(path, async () => {
    const existing = await readRegularFile(path, MAX_PROGRESS_BYTES);
    if (resume) {
      if (existing === undefined)
        throw new CliUsageError("There is no confirmed plan progress to resume.");
      const parsed = parseConfirmedPlanProgress(parseProgressJson(existing), fingerprint, selected);
      if (parsed === undefined)
        throw new CliUsageError(
          "Confirmed plan progress is invalid or does not match the manifests, checkouts, and batch.",
        );
      for (const lookup of parsed)
        completed.set(lookupKey(lookup.repository, lookup.pullRequestNumber), lookup);
      return existing;
    }
    if (existing !== undefined)
      throw new CliUsageError(
        "Confirmed plan progress already exists. Pass --resume or use a new file.",
      );
    const initial = renderPrettyJson(document([]));
    await writeTextFileExclusive(path, initial);
    return initial;
  });

  return {
    read(repository, pullRequestNumber) {
      return completed.get(lookupKey(repository, pullRequestNumber))?.candidates;
    },
    async save(repository, pullRequestNumber, candidates) {
      const lookup = parseConfirmedPlanProgress(
        document([{ repository, pullRequestNumber, candidates }]),
        fingerprint,
        selected,
      )?.[0];
      // An unsupported candidate shape can still appear in the live plan and be looked up again.
      if (lookup === undefined) return;
      await withProgressLock(path, async () => {
        if ((await readRegularFile(path, MAX_PROGRESS_BYTES)) !== saved)
          throw new CliUsageError(
            "Confirmed plan progress changed during this run. Resume from the latest file.",
          );
        const next = renderPrettyJson(document([...completed.values(), lookup]));
        if (Buffer.byteLength(next) > MAX_PROGRESS_BYTES)
          throw new CliUsageError("Confirmed plan progress exceeds 8 MiB.");
        await writeTextFilesAtomically([{ path, value: next }], path);
        completed.set(lookupKey(repository, pullRequestNumber), lookup);
        saved = next;
      });
    },
  };
}

function lookupKey(repository: string, pullRequestNumber: number): string {
  return `${repository}#${pullRequestNumber}`;
}

async function withProgressLock<T>(path: string, task: () => Promise<T>): Promise<T> {
  let acquired = false;
  try {
    return await withFileLock(`${path}.lock`, async () => {
      acquired = true;
      if (pathKey(await canonicalFilePath(path)) !== pathKey(path))
        throw new CliUsageError(
          "The confirmed plan progress path changed while acquiring its lock.",
        );
      return task();
    });
  } catch (error) {
    if (acquired) throw error;
    throw new Error(
      "Could not lock confirmed plan progress. Check its sibling .lock file for an active writer.",
      { cause: error },
    );
  }
}

async function resolveProgressPath(
  io: CliIo,
  file: string,
  directory: string,
  scope: ConfirmedSelection,
) {
  await assertRegularFile(resolveFromCwd(io.cwd, file), MAX_PROGRESS_BYTES);
  const roots = [
    ...new Set([...scope.repositories.map(({ root }) => root), await canonicalFilePath(io.cwd)]),
  ];
  const pathChecks = { repositories: roots.map((root) => ({ root })) };
  const path = await releaseOutputPath(file, io, pathChecks);
  const lock = `${path}.lock`;
  await assertRegularFile(lock, MAX_PROGRESS_BYTES);
  await releaseOutputPath(lock, io, pathChecks);
  const inputs = [
    ...scope.manifests.map(({ path }) => path),
    ...scope.parts.map(({ scopePath }) => scopePath),
    ...roots.map((root) => join(root, `${CONTRIBUTIONS_JSONL_PATH}.lock`)),
  ];
  for (const target of [path, lock]) {
    if (
      isWithinDirectory(directory, target) ||
      isWithinDirectory(target, directory) ||
      roots.some((root) => isWithinDirectory(join(root, ".git"), target))
    )
      throw new CliUsageError("Save confirmed plan progress outside its output and Git metadata.");
    for (const input of inputs)
      if (await pathsReferToSameFile(target, input))
        throw new CliUsageError(
          "Save confirmed plan progress separately from its inputs and ledger locks.",
        );
  }
  return path;
}
