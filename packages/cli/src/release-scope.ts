import { stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";

import { DRAFTS_DIR_PATH, RENDERED_OUTPUT_PATHS } from "@clarissimi/renderers";
import { RELEASE_SCOPE_SCHEMA } from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { DEFAULT_CONFIG_PATHS } from "./config.js";
import {
  canonicalFilePath,
  parseJsonText,
  readTextFile,
  resolveFromCwd,
  type CliIo,
} from "./io.js";
import {
  isGitHubRepository,
  isPullRequestSelection,
  MAX_LIVE_PULL_REQUESTS,
} from "./live-pull-requests.js";
import { pathKey } from "./paths.js";

export interface ReleaseRepository {
  readonly root: string;
  readonly repository: string;
  readonly pullRequests: readonly number[];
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
  if (
    !isObject(value) ||
    value.schemaVersion !== RELEASE_SCOPE_SCHEMA ||
    !Array.isArray(value.repositories) ||
    value.repositories.length === 0 ||
    value.repositories.length > MAX_LIVE_PULL_REQUESTS
  )
    throw new CliUsageError("Use clarissimi.release-scope/v1 with 1 to 25 repositories.");

  const repositories: ReleaseRepository[] = [];
  for (const entry of value.repositories as unknown[]) {
    if (
      !isObject(entry) ||
      typeof entry.path !== "string" ||
      !entry.path.trim() ||
      entry.path.includes("://") ||
      entry.path.includes("\0") ||
      !isGitHubRepository(entry.repository)
    )
      throw new CliUsageError(
        "Each scope entry needs a local path and a GitHub owner/name repository.",
      );
    const numbers = entry.pullRequests;
    if (
      numbers === undefined
        ? requirePullRequests
        : !Array.isArray(numbers) || !isPullRequestSelection(numbers)
    )
      throw new CliUsageError(
        "Each PR selection needs 1 to 25 unique positive safe-integer PR numbers.",
      );
    const path = resolveFromCwd(dirname(scopePath), entry.path);
    // Preserve inaccessible roots in the plan so their failures do not hide other repositories.
    const root = await canonicalFilePath(path).catch(() => path);
    repositories.push({
      root,
      repository: entry.repository.toLowerCase(),
      pullRequests: (numbers ?? []) as readonly number[],
    });
  }
  if (
    new Set(repositories.map(({ root }) => pathKey(root))).size !== repositories.length ||
    new Set(repositories.map(({ repository }) => repository)).size !== repositories.length
  )
    throw new CliUsageError("Release scope paths and GitHub repositories must each be distinct.");
  if (
    repositories.reduce((count, repo) => count + repo.pullRequests.length, 0) >
    MAX_LIVE_PULL_REQUESTS
  )
    throw new CliUsageError("Release scope supports up to 25 PRs across its repositories.");
  return { scopePath, repositories };
}

export async function releaseOutputPath(
  out: string,
  io: CliIo,
  scope: { readonly scopePath?: string; readonly repositories: readonly ReleaseRepository[] },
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

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
