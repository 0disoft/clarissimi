import { lstat, stat } from "node:fs/promises";
import { join } from "node:path";

import { CONTRIBUTIONS_JSONL_PATH, RENDERED_OUTPUT_PATHS } from "@clarissimi/renderers";

import { DEFAULT_CONFIG_PATHS } from "./config.js";
import { canonicalFilePath } from "./io.js";

interface WorkspaceObservation {
  readonly version: string;
  readonly locked: boolean;
}

export async function observeWorkspaceComparison<T>(
  root: string,
  inspect: (compare: boolean) => Promise<T>,
  paths: readonly string[] = [...Object.values(RENDERED_OUTPUT_PATHS), ...DEFAULT_CONFIG_PATHS],
) {
  const first = await inspectObservedWorkspace(root, inspect, paths);
  if (first.status !== "unstable") return { ...first, attempts: 1 };
  return { ...(await inspectObservedWorkspace(root, inspect, paths)), attempts: 2 };
}

async function inspectObservedWorkspace<T>(
  root: string,
  inspect: (compare: boolean) => Promise<T>,
  paths: readonly string[],
) {
  const before = await readObservation(root, paths);
  const result = await inspect(before !== undefined && !before.locked);
  const after = await readObservation(root, paths);
  if (before === undefined || after === undefined) return { result, status: "unreadable" } as const;
  const stable = !before.locked && !after.locked && before.version === after.version;
  return { result, status: stable ? ("stable" as const) : ("unstable" as const) };
}

async function readObservation(
  root: string,
  paths: readonly string[],
): Promise<WorkspaceObservation | undefined> {
  try {
    const ledger = await canonicalFilePath(join(root, CONTRIBUTIONS_JSONL_PATH));
    const lock = await readFileVersion(`${ledger}.lock`, false);
    const versions = await Promise.all(paths.map((path) => readFileVersion(join(root, path))));
    return { version: JSON.stringify([ledger, versions]), locked: lock !== null };
  } catch {
    return undefined;
  }
}

async function readFileVersion(path: string, followSymlinks = true): Promise<string | null> {
  try {
    const entry = followSymlinks
      ? await stat(path, { bigint: true })
      : await lstat(path, { bigint: true });
    return [entry.dev, entry.ino, entry.mode, entry.size, entry.mtimeNs, entry.ctimeNs].join(":");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}
