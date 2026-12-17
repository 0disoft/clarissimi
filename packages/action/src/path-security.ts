import { lstat, realpath } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

import { DRAFTS_DIR_PATH, RENDERED_OUTPUT_PATHS } from "@clarissimi/renderers";

import { readEnvInput } from "./environment.js";
import { ActionUsageError } from "./errors.js";

export async function resolveActionSummaryPath(
  env: NodeJS.ProcessEnv,
  inputName:
    | "INPUT_SUMMARY_PATH"
    | "INPUT_RELEASE_NOTES_PATH"
    | "INPUT_RELEASE_COMPOSED_PATH"
    | "INPUT_RELEASE_DRAFT_PATH"
    | "INPUT_RELEASE_SNAPSHOT_PATH" = "INPUT_SUMMARY_PATH",
): Promise<string | undefined> {
  const inputPath = readEnvInput(env[inputName]);
  if (inputPath === undefined) {
    return undefined;
  }

  if (isAbsolute(inputPath)) {
    throw new ActionUsageError(`${inputName} must be a relative path inside GITHUB_WORKSPACE.`);
  }

  const workspace = resolve(readEnvInput(env.GITHUB_WORKSPACE) ?? process.cwd());
  const resolvedPath = resolve(workspace, inputPath);
  if (!isPathInside(workspace, resolvedPath)) {
    throw new ActionUsageError(`${inputName} must stay inside GITHUB_WORKSPACE.`);
  }
  const overlapsRecognitionOutput = Object.values(RENDERED_OUTPUT_PATHS).some(
    (path) => relative(resolve(workspace, path), resolvedPath).length === 0,
  );
  if (
    overlapsRecognitionOutput ||
    isPathInside(resolve(workspace, DRAFTS_DIR_PATH), resolvedPath)
  ) {
    throw new ActionUsageError(
      `${inputName} must not overwrite Clarissimi recognition outputs or draft inbox files.`,
    );
  }

  await checkActionWorkspaceFile(workspace, resolvedPath, inputName);
  return resolvedPath;
}

export async function checkActionWorkspaceFile(
  workspace: string,
  resolvedPath: string,
  inputName: string,
): Promise<void> {
  if (!isPathInside(workspace, resolvedPath))
    throw new ActionUsageError(`${inputName} must stay inside GITHUB_WORKSPACE.`);
  const workspaceRoot = await realpath(workspace);
  let currentPath = workspaceRoot;
  const relativePath = relative(workspace, resolvedPath);
  const segments = relativePath.split(/[\\/]+/).filter((value) => value.length > 0);
  if (segments.length === 0) {
    throw new ActionUsageError(`${inputName} must point to a file inside GITHUB_WORKSPACE.`);
  }
  for (const [index, segment] of segments.entries()) {
    currentPath = join(currentPath, segment);
    try {
      const stats = await lstat(currentPath);
      if (stats.isSymbolicLink() || (stats.isFile() && stats.nlink > 1)) {
        throw new ActionUsageError(
          `${inputName} must not traverse symbolic links, junctions, or hard links.`,
        );
      }
      const isDestination = index === segments.length - 1;
      if (isDestination ? !stats.isFile() : !stats.isDirectory()) {
        throw new ActionUsageError(
          `${inputName} must point to a file whose parent paths are directories.`,
        );
      }

      const resolvedCurrentPath = await realpath(currentPath);
      if (!isPathInside(workspaceRoot, resolvedCurrentPath)) {
        throw new ActionUsageError(`${inputName} must stay inside GITHUB_WORKSPACE.`);
      }
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") {
        continue;
      }
      throw error;
    }
  }
}

export function isPathInside(basePath: string, targetPath: string): boolean {
  const relativePath = relative(basePath, targetPath);
  return (
    relativePath.length === 0 ||
    (relativePath !== ".." && !relativePath.startsWith(`..${sep}`) && !isAbsolute(relativePath))
  );
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
