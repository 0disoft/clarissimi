import { constants } from "node:fs";
import { open, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";

import { DRAFTS_DIR_PATH, RENDERED_OUTPUT_PATHS } from "@clarissimi/renderers";
import { MAX_RELEASE_SCOPE_PRS, parseReleaseScope } from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { DEFAULT_CONFIG_PATHS } from "./config.js";
import {
  canonicalFilePath,
  parseJsonText,
  readTextFile,
  resolveFromCwd,
  type CliIo,
} from "./io.js";
import { pathKey } from "./paths.js";
import { assertRegularFile } from "./progress-files.js";

const MAX_SCOPE_INPUT_BYTES = 256 * 1024;

export interface ReleaseRepository {
  readonly root: string;
  readonly repository: string;
  readonly pullRequests: readonly number[];
}

export async function readBoundedReleaseJson(
  path: string,
  label: string,
  maxBytes = MAX_SCOPE_INPUT_BYTES,
) {
  const bytes = await readBoundedReleaseBytes(path, label, maxBytes);
  return { bytes, value: parseBoundedReleaseJson(bytes, path, label, maxBytes) };
}

export class ReleaseInputUnavailableError extends CliUsageError {}

export async function readBoundedReleaseBytes(
  path: string,
  label: string,
  maxBytes: number,
  type: "JSON" | "Markdown" = "JSON",
) {
  const message = boundedInputMessage(label, maxBytes, type);
  try {
    if (!(await assertRegularFile(path, maxBytes))) throw new ReleaseInputUnavailableError(message);
    const file = await open(
      path,
      constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || info.nlink > 1 || info.size > maxBytes) throw new Error();
      const chunks: Buffer[] = [];
      for await (const chunk of file.createReadStream({ autoClose: false, end: maxBytes }))
        chunks.push(chunk);
      const bytes = Buffer.concat(chunks);
      if (bytes.length !== info.size) throw new Error();
      return bytes;
    } finally {
      await file.close();
    }
  } catch (error) {
    if (error instanceof ReleaseInputUnavailableError) throw error;
    if (error instanceof Error && "code" in error && error.code !== "ELOOP")
      throw new ReleaseInputUnavailableError(message);
    throw new CliUsageError(message);
  }
}

export function parseBoundedReleaseJson(
  bytes: Uint8Array,
  path: string,
  label: string,
  maxBytes: number,
): unknown {
  try {
    return parseJsonText(new TextDecoder("utf-8", { fatal: true }).decode(bytes), path);
  } catch {
    throw new CliUsageError(boundedInputMessage(label, maxBytes));
  }
}

function boundedInputMessage(label: string, maxBytes: number, type = "JSON") {
  const limit =
    maxBytes >= 1024 * 1024 ? `${maxBytes / (1024 * 1024)} MiB` : `${maxBytes / 1024} KiB`;
  return `${label} must be a readable regular ${type} file of at most ${limit}.`;
}

export async function readReleaseScope(args: ParsedArgs, io: CliIo, requirePullRequests: boolean) {
  const input = getStringFlag(args, "scope");
  if (input === undefined || args.positionals.length > 0)
    throw new CliUsageError("Select an explicit release scope with --scope <file.json>.");
  const limit = 256 * 1024;
  let value: unknown;
  let scopePath: string;
  try {
    scopePath = await canonicalFilePath(resolveFromCwd(io.cwd, input));
    const info = await stat(scopePath);
    if (!info.isFile() || info.size > limit) throw new Error();
    const text = await readTextFile(scopePath);
    if (Buffer.byteLength(text) > limit) throw new Error();
    value = parseJsonText(text, scopePath);
  } catch {
    throw new CliUsageError("Release scope must be a readable JSON file of at most 256 KiB.");
  }
  const scope = parseReleaseScope(value, {
    requirePullRequests,
    isPathAllowed: (path) => !path.includes("://") && !path.includes("\0"),
  });
  if (!scope.ok) {
    if (scope.issue === "scope")
      throw new CliUsageError("Use clarissimi.release-scope/v1 with 1 to 25 repositories.");
    if (scope.issue === "repository")
      throw new CliUsageError(
        "Each scope entry needs a local path and a GitHub owner/name repository.",
      );
    throw new CliUsageError(
      "Each PR selection needs 1 to 25 unique positive safe-integer PR numbers.",
    );
  }

  const repositories: ReleaseRepository[] = [];
  for (const { path: configuredPath, repository, pullRequests } of scope.repositories) {
    const path = resolveFromCwd(dirname(scopePath), configuredPath);
    // Preserve inaccessible roots in the plan so their failures do not hide other repositories.
    const root = await canonicalFilePath(path).catch(() => path);
    repositories.push({ root, repository, pullRequests });
  }
  if (
    new Set(repositories.map(({ root }) => pathKey(root))).size !== repositories.length ||
    new Set(repositories.map(({ repository }) => repository)).size !== repositories.length
  )
    throw new CliUsageError("Release scope paths and GitHub repositories must each be distinct.");
  if (
    repositories.reduce((count, repo) => count + repo.pullRequests.length, 0) >
    MAX_RELEASE_SCOPE_PRS
  )
    throw new CliUsageError("Release scope supports up to 25 PRs across its repositories.");
  return { scopePath, repositories };
}

export async function releaseOutputPath(
  out: string,
  io: CliIo,
  scope: {
    readonly scopePath?: string;
    readonly repositories: readonly Pick<ReleaseRepository, "root">[];
  },
) {
  const requested = resolveFromCwd(io.cwd, out);
  const target = await canonicalFilePath(requested);
  if (scope.scopePath !== undefined && pathKey(target) === pathKey(scope.scopePath))
    throw new CliUsageError("Save release output separately from the scope file.");
  for (const { root } of scope.repositories) {
    const inbox = join(root, DRAFTS_DIR_PATH);
    const managed = [...DEFAULT_CONFIG_PATHS, ...Object.values(RENDERED_OUTPUT_PATHS)].map((path) =>
      join(root, path),
    );
    const resolvedInbox = await canonicalFilePath(inbox).catch(() => inbox);
    if (isWithinDirectory(inbox, requested) || isWithinDirectory(resolvedInbox, target))
      throw new CliUsageError("Save release output outside the draft inbox.");
    for (const path of managed) {
      const resolved = await canonicalFilePath(path).catch(() => path);
      if (pathKey(path) === pathKey(requested) || pathKey(resolved) === pathKey(target))
        throw new CliUsageError("Save release output outside managed Clarissimi file paths.");
    }
  }
  return target;
}

export function isWithinDirectory(directory: string, path: string): boolean {
  const child = relative(pathKey(directory), pathKey(path));
  return (
    !isAbsolute(child) && child !== ".." && !child.startsWith("../") && !child.startsWith("..\\")
  );
}
