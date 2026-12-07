import { join } from "node:path";

import {
  collectGitHubReleaseRange,
  GitHubApiClientError,
  GitHubReleaseRangeError,
  type GitHubReleaseClient,
  type ReleaseRangeReadFailure,
} from "@clarissimi/github";
import { CONTRIBUTIONS_JSONL_PATH, renderPrettyJson } from "@clarissimi/renderers";
import {
  RELEASE_SCOPE_PROGRESS_SCHEMA,
  parseReleaseScopeProgress,
  type ReleaseRangeFailure,
  type ReleaseRangeSelection,
  type ReleaseScopeProgressState,
} from "@clarissimi/schemas";

import { CliUsageError } from "./args.js";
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
import { isWithinDirectory, releaseOutputPath } from "./release-scope.js";

const MAX_PROGRESS_BYTES = 256 * 1024;
const emptyState: ReleaseScopeProgressState = {
  base: null,
  head: null,
  pages: [],
  associations: [],
  lastFailures: [],
};

export async function collectReleaseScopeWithProgress(
  client: GitHubReleaseClient,
  io: CliIo,
  selection: ReleaseRangeSelection,
  output: { readonly root: string; readonly directory: string },
  progress: {
    readonly file: string;
    readonly resume: boolean;
    readonly usePinnedTags: boolean;
  },
) {
  const path = await resolveProgressPath(io, progress.file, selection.repository, output);
  let locked = false;
  try {
    return await withFileLock(`${path}.lock`, async () => {
      locked = true;
      if (pathKey(await canonicalFilePath(path)) !== pathKey(path))
        throw new CliUsageError(
          "The release scope progress path changed while acquiring its lock.",
        );
      let saved = await readRegularFile(path, MAX_PROGRESS_BYTES);
      let state = emptyState;
      const serialize = (next: ReleaseScopeProgressState) =>
        renderPrettyJson({ schemaVersion: RELEASE_SCOPE_PROGRESS_SCHEMA, ...selection, ...next });
      if (progress.resume) {
        if (saved === undefined)
          throw new CliUsageError("There is no release scope progress to resume.");
        const parsed = parseReleaseScopeProgress(parseProgressJson(saved), selection);
        if (parsed === undefined)
          throw new CliUsageError(
            "Release scope progress is invalid or belongs to a different repository or tag range.",
          );
        state = parsed;
      } else {
        if (saved !== undefined)
          throw new CliUsageError(
            "Release scope progress already exists. Pass --resume or choose a new file.",
          );
        saved = serialize(state);
        await writeTextFileExclusive(path, saved);
      }
      if (progress.usePinnedTags && (state.base === null || state.head === null))
        throw new CliUsageError("Both tags must be saved before resuming with --use-pinned-tags.");

      let writes = Promise.resolve();
      const update = (
        change: (current: ReleaseScopeProgressState) => Partial<ReleaseScopeProgressState>,
      ) => {
        // Several association reads may finish together. Apply each change to the latest saved state.
        writes = writes.then(async () => {
          if ((await readRegularFile(path, MAX_PROGRESS_BYTES)) !== saved)
            throw new CliUsageError("Release scope progress changed during this invocation.");
          const next = { ...state, ...change(state) };
          const text = serialize(next);
          if (Buffer.byteLength(text) > MAX_PROGRESS_BYTES)
            throw new CliUsageError("Release scope progress exceeds its byte limit.");
          await writeTextFilesAtomically([{ path, value: text }], path);
          saved = text;
          state = next;
        });
        return writes;
      };

      return collectGitHubReleaseRange(
        client,
        selection.repository,
        selection.fromTag,
        selection.toTag,
        {
          parallelAssociations: true,
          checkpoint: {
            state,
            usePinnedTags: progress.usePinnedTags,
            saveTag(endpoint, sha) {
              return update(() =>
                selection.fromTag === selection.toTag
                  ? { base: sha, head: sha }
                  : { [endpoint]: sha },
              );
            },
            savePage(page) {
              return update((current) => ({ pages: [...current.pages, page] }));
            },
            saveAssociation(entry) {
              return update((current) => ({ associations: [...current.associations, entry] }));
            },
            saveFailures(failures) {
              return update(() => ({ lastFailures: failures.map(toSavedFailure) }));
            },
          },
        },
      );
    });
  } catch (error) {
    if (locked) throw error;
    throw new Error(
      "Could not lock release scope progress. Check its sibling .lock file for an active writer.",
      {
        cause: error,
      },
    );
  }
}

async function resolveProgressPath(
  io: CliIo,
  file: string,
  repository: string,
  { root, directory }: { readonly root: string; readonly directory: string },
) {
  const requested = resolveFromCwd(io.cwd, file);
  await assertRegularFile(requested, MAX_PROGRESS_BYTES);
  const scope = { repositories: [{ root, repository, pullRequests: [] }] };
  const path = await releaseOutputPath(requested, io, scope);
  const lock = `${path}.lock`;
  await assertRegularFile(lock, MAX_PROGRESS_BYTES);
  await releaseOutputPath(lock, io, scope);
  const ledgerLock = join(root, `${CONTRIBUTIONS_JSONL_PATH}.lock`);
  for (const target of [path, lock]) {
    if (
      isWithinDirectory(join(root, ".git"), target) ||
      isWithinDirectory(directory, target) ||
      isWithinDirectory(target, directory) ||
      (await pathsReferToSameFile(target, ledgerLock))
    )
      throw new CliUsageError(
        "Save release scope progress separately from its outputs and repository metadata.",
      );
  }
  return path;
}

function toSavedFailure({ step, error }: ReleaseRangeReadFailure): ReleaseRangeFailure {
  if (error instanceof GitHubReleaseRangeError) return { step, code: error.code };
  if (error instanceof GitHubApiClientError) {
    if (error.code === "rate_limited" || error.code === "timeout")
      return { step, code: error.code };
    if (error.code === "unexpected_response" || error.code === "response_too_large")
      return { step, code: "incomplete_response" };
  }
  return { step, code: "read_failed" };
}
