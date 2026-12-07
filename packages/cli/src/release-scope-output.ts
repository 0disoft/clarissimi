import { lstat, mkdir, rmdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import { renderPrettyJson } from "@clarissimi/renderers";
import {
  MAX_RELEASE_SCOPE_PRS,
  RELEASE_SCOPE_SCHEMA,
  releaseScopePartFilename,
} from "@clarissimi/schemas";

import { CliUsageError } from "./args.js";
import { canonicalFilePath, resolveFromCwd, writeTextFilesAtomically, type CliIo } from "./io.js";
import { isWithinDirectory, releaseOutputPath, type ReleaseRepository } from "./release-scope.js";

export async function resolveReleaseScopeDirectory(
  io: CliIo,
  repository: string,
  checkout: string,
  outDir: string,
) {
  const root = await canonicalFilePath(resolveFromCwd(io.cwd, checkout));
  if (!(await stat(root)).isDirectory())
    throw new CliUsageError("--checkout must point to a local directory.");
  const directory = await releaseOutputPath(outDir, io, {
    repositories: [{ repository, root, pullRequests: [] }],
  });
  if (isWithinDirectory(join(root, ".git"), directory))
    throw new CliUsageError("Save release scope drafts outside Git metadata.");
  await requireNewDirectory(resolveFromCwd(io.cwd, outDir));
  return { root, directory };
}

export function createReleaseScopeParts(
  root: string,
  directory: string,
  repository: string,
  pullRequests: readonly number[],
) {
  const path = relative(directory, root).split(sep).join("/") || ".";
  const parts = [];
  for (let index = 0; index < pullRequests.length; index += MAX_RELEASE_SCOPE_PRS) {
    const selection = pullRequests.slice(index, index + MAX_RELEASE_SCOPE_PRS);
    const file = releaseScopePartFilename(index / MAX_RELEASE_SCOPE_PRS + 1);
    parts.push({
      file,
      pullRequests: selection,
      scope: {
        schemaVersion: RELEASE_SCOPE_SCHEMA,
        repositories: [{ path, repository, pullRequests: selection }],
      },
    });
  }
  return parts;
}

export async function writeReleaseScopeParts(
  directory: string,
  parts: ReturnType<typeof createReleaseScopeParts>,
  indexFile: string,
  index: object,
) {
  const indexPath = join(directory, indexFile);
  await writeNewReleaseDirectory(
    directory,
    [
      ...parts.map(({ file, scope }) => ({
        path: join(directory, file),
        value: renderPrettyJson(scope),
      })),
      { path: indexPath, value: renderPrettyJson(index) },
    ],
    indexPath,
  );
  return indexPath;
}

export async function writeNewReleaseDirectory(
  directory: string,
  entries: readonly { readonly path: string; readonly value: string }[],
  commitPoint: string,
) {
  await mkdir(directory, { mode: 0o700 });
  try {
    await writeTextFilesAtomically(entries, commitPoint);
  } catch (error) {
    await rmdir(directory).catch(() => undefined);
    throw error;
  }
}

export async function requireNewDirectory(path: string) {
  try {
    await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  throw new CliUsageError("--out-dir must name a new directory.");
}

export async function resolveNewReleaseOutputDirectory(
  io: CliIo,
  out: string,
  repositories: readonly ReleaseRepository[],
) {
  const directory = await releaseOutputPath(out, io, { repositories });
  const roots = [...repositories.map(({ root }) => root), await canonicalFilePath(io.cwd)];
  if (roots.some((root) => isWithinDirectory(join(root, ".git"), directory)))
    throw new CliUsageError("Save aggregate release reports outside Git metadata.");
  await requireNewDirectory(resolveFromCwd(io.cwd, out));
  return directory;
}
