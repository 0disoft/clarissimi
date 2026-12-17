import { constants } from "node:fs";
import { lstat, open, readFile, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

import {
  CONTRIBUTORS_JSON_PATH,
  CONTRIBUTORS_MARKDOWN_PATH,
  IndexedContributionLedger,
  decodeLedgerBytes,
  readContributionIdentities,
  readScopedContributionRecords,
  STATIC_DATA_JSON_PATH,
  RendererValidationError,
} from "@clarissimi/renderers";

import { canonicalFilePath, withFileLock } from "./io.js";
import { assertLedgerIsSeparateFromOutputs, pathKey } from "./paths.js";

type LedgerReadOptions = { readonly allowMissing?: boolean };
interface LedgerSnapshot {
  readonly text: string;
  readonly indexed: IndexedContributionLedger;
}
export type ReadIndexedLedger = (options?: LedgerReadOptions) => Promise<IndexedContributionLedger>;

export async function withLedgerOutputLocks<T>(
  source: string,
  destination: string | undefined,
  task: (read: ReadIndexedLedger) => Promise<T>,
): Promise<T> {
  const beforeLock = await readLedgerSnapshot(source, { allowMissing: true });
  if (destination !== undefined) {
    const outDir = dirname(dirname(destination));
    await assertLedgerIsSeparateFromOutputs(source, [
      join(outDir, CONTRIBUTORS_JSON_PATH),
      join(outDir, CONTRIBUTORS_MARKDOWN_PATH),
      join(outDir, STATIC_DATA_JSON_PATH),
    ]);
  }
  const paths = destination === undefined ? [source] : [source, destination];
  const canonical = await Promise.all(paths.map(canonicalFilePath));
  const ordered = [...new Map(canonical.map((path) => [pathKey(path), path])).values()].sort(
    (left, right) => (pathKey(left) < pathKey(right) ? -1 : pathKey(left) > pathKey(right) ? 1 : 0),
  );
  const acquire = async (index: number): Promise<T> => {
    const path = ordered[index];
    if (path !== undefined) {
      return withFileLock(`${path}.lock`, () => acquire(index + 1));
    }
    for (const [i, requested] of paths.entries()) {
      if (pathKey(await canonicalFilePath(requested)) !== pathKey(canonical[i]!)) {
        throw new Error("Selected ledger path changed while acquiring its lock.");
      }
    }
    return task(async (options) => (await readLedgerSnapshot(source, options, beforeLock)).indexed);
  };
  return acquire(0);
}

export class CliLedgerValidationError extends RendererValidationError {
  constructor(error: RendererValidationError) {
    super(error.message, error.issues);
    this.name = "CliLedgerValidationError";
  }
}

export async function readLedgerRecords(
  path: string,
  options: LedgerReadOptions = {},
): Promise<IndexedContributionLedger["records"]> {
  return (await readIndexedLedger(path, options)).records;
}

export async function readIndexedLedger(
  path: string,
  options: LedgerReadOptions = {},
): Promise<IndexedContributionLedger> {
  return (await readLedgerSnapshot(path, options)).indexed;
}

async function readLedgerSnapshot(
  path: string,
  options?: LedgerReadOptions,
  prior?: LedgerSnapshot,
): Promise<LedgerSnapshot> {
  try {
    const text = await readLedgerText(path, options);
    return prior?.text === text ? prior : { text, indexed: IndexedContributionLedger.parse(text) };
  } catch (error) {
    if (error instanceof RendererValidationError) {
      throw new CliLedgerValidationError(error);
    }
    throw error;
  }
}

export async function readLedgerText(
  path: string,
  options: { readonly allowMissing?: boolean } = {},
): Promise<string> {
  return inspectLedgerFile(
    path,
    async (source) => decodeLedgerBytes(await readFile(source)),
    options.allowMissing ? () => "" : undefined,
  );
}

export async function readScopedLedger(
  path: string,
  repository: string,
  pullRequests: readonly number[],
) {
  return readStreamedLedger(path, (chunks) =>
    readScopedContributionRecords(chunks, repository, pullRequests),
  );
}

export function readLedgerIdentities(
  path: string,
  visit?: Parameters<typeof readContributionIdentities>[1],
) {
  return readStreamedLedger(path, (chunks) => readContributionIdentities(chunks, visit));
}

async function readStreamedLedger<T>(
  path: string,
  read: (chunks: AsyncIterable<Uint8Array>) => Promise<T>,
): Promise<T> {
  try {
    return await inspectLedgerFile(path, async (source) => {
      const file = await open(source, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
      try {
        if (!(await file.stat()).isFile()) throw invalidLedgerPath();
        return await read(file.createReadStream({ autoClose: false }));
      } finally {
        await file.close();
      }
    });
  } catch (error) {
    if (error instanceof RendererValidationError) throw new CliLedgerValidationError(error);
    throw error;
  }
}

export async function assertLedgerFilePath(
  path: string,
  options: { readonly allowMissing?: boolean } = {},
): Promise<void> {
  await inspectLedgerFile(
    path,
    () => undefined,
    options.allowMissing ? () => undefined : undefined,
  );
}

async function inspectLedgerFile<T>(
  path: string,
  read: (path: string) => T | Promise<T>,
  onMissing?: () => T,
): Promise<T> {
  try {
    if (!(await stat(path)).isFile()) {
      throw invalidLedgerPath();
    }
    return await read(path);
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error)) {
      throw error;
    }
    if (error.code === "EISDIR" || error.code === "ENOTDIR") {
      throw invalidLedgerPath();
    }
    if (error.code !== "ENOENT") {
      throw error;
    }
    await assertLedgerLinkTargetExists(path);
    // Windows can report ENOENT when a parent component is a file.
    await assertLedgerDirectoryParents(path);
    if (onMissing !== undefined) return onMissing();
    throw new RendererValidationError("The selected canonical ledger file does not exist.", [
      {
        path: "$.ledger",
        code: "missing_ledger",
        message: "Select an existing ledger file before reading or rebuilding its outputs.",
      },
    ]);
  }
}

export async function assertLedgerDirectoryParents(path: string): Promise<void> {
  let ancestor = dirname(path);
  while (true) {
    try {
      if (!(await stat(ancestor)).isDirectory()) {
        throw invalidLedgerPath();
      }
      return;
    } catch (error) {
      if (!(error instanceof Error) || !("code" in error)) {
        throw error;
      }
      if (error.code === "ENOTDIR") {
        throw invalidLedgerPath();
      }
      if (error.code !== "ENOENT") {
        throw error;
      }
      await assertLedgerLinkTargetExists(ancestor);
    }
    const parent = dirname(ancestor);
    if (parent === ancestor) {
      return;
    }
    ancestor = parent;
  }
}

async function assertLedgerLinkTargetExists(path: string): Promise<void> {
  let entry;
  try {
    entry = await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }
  if (entry.isSymbolicLink()) {
    throw new RendererValidationError(
      "The selected canonical ledger uses a symbolic link whose target does not exist. Restore its target or select a regular ledger file.",
      [
        {
          path: "$.ledger",
          code: "missing_ledger_link_target",
          message: "Restore the symbolic link target or select an existing JSONL ledger file.",
        },
      ],
    );
  }
}

function invalidLedgerPath(): RendererValidationError {
  return new RendererValidationError(
    "The selected canonical ledger path must be a regular file with directory parents.",
    [
      {
        path: "$.ledger",
        code: "invalid_ledger_path",
        message:
          "Select a JSONL ledger file inside a directory, rather than a directory or a path through a file.",
      },
    ],
  );
}
