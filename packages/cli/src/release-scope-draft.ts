import { lstat, mkdir, rmdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";

import {
  collectGitHubReleaseRange,
  createGitHubReleaseClient,
  GitHubApiClientError,
  GitHubReleaseRangeError,
  isGitHubTagName,
} from "@clarissimi/github";
import { renderPrettyJson } from "@clarissimi/renderers";
import {
  MAX_RELEASE_SCOPE_PRS,
  RELEASE_SCOPE_SCHEMA,
  isGitHubRepository,
} from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { canonicalFilePath, resolveFromCwd, writeTextFilesAtomically, type CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import { isWithinDirectory, releaseOutputPath } from "./release-scope.js";

const COMMAND = "release-scope";

export async function runReleaseScopeDraft(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const repo = getStringFlag(args, "repo");
  const fromTag = getStringFlag(args, "from-tag");
  const toTag = getStringFlag(args, "to-tag");
  const outDir = getStringFlag(args, "out-dir");
  if (
    args.positionals.length > 0 ||
    !isGitHubRepository(repo) ||
    !isGitHubTagName(fromTag) ||
    !isGitHubTagName(toTag) ||
    outDir === undefined
  )
    throw new CliUsageError(
      "Use --repo <owner/name>, --from-tag <tag>, --to-tag <tag>, and --out-dir <new-directory>.",
    );

  try {
    const repository = repo.toLowerCase();
    const root = await canonicalFilePath(
      resolveFromCwd(io.cwd, getStringFlag(args, "checkout") ?? "."),
    );
    if (!(await stat(root)).isDirectory())
      throw new CliUsageError("--checkout must point to a local directory.");
    const directory = await releaseOutputPath(outDir, io, {
      repositories: [{ repository, root, pullRequests: [] }],
    });
    if (isWithinDirectory(join(root, ".git"), directory))
      throw new CliUsageError("Save release scope drafts outside Git metadata.");
    await requireNewDirectory(resolveFromCwd(io.cwd, outDir));
    const env = io.env ?? process.env;
    const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
    const client = createGitHubReleaseClient({
      ...(token === undefined ? {} : { token }),
      ...(io.fetch === undefined ? {} : { fetch: io.fetch }),
    });
    const range = await collectGitHubReleaseRange(client, repository, fromTag, toTag);
    const checkoutPath = relative(directory, root).split(sep).join("/") || ".";
    const scopes = [];
    for (let index = 0; index < range.pullRequests.length; index += MAX_RELEASE_SCOPE_PRS) {
      const pullRequests = range.pullRequests.slice(index, index + MAX_RELEASE_SCOPE_PRS);
      const file = `scope-${String(index / MAX_RELEASE_SCOPE_PRS + 1).padStart(3, "0")}.json`;
      const scope = {
        schemaVersion: RELEASE_SCOPE_SCHEMA,
        repositories: [{ path: checkoutPath, repository, pullRequests }],
      };
      scopes.push({ file, pullRequests, scope });
    }
    const { pullRequests, ...comparison } = range;
    const review = {
      schemaVersion: "clarissimi.release-scope-review/v1",
      ...comparison,
      scopes: scopes.map(({ file, pullRequests }) => ({ file, pullRequests })),
    };
    const reviewPath = join(directory, "review.json");
    await mkdir(directory, { mode: 0o700 });
    try {
      await writeTextFilesAtomically(
        [
          ...scopes.map(({ file, scope }) => ({
            path: join(directory, file),
            value: renderPrettyJson(scope),
          })),
          { path: reviewPath, value: renderPrettyJson(review) },
        ],
        reviewPath,
      );
    } catch (error) {
      await rmdir(directory).catch(() => undefined);
      throw error;
    }
    const needsReview = range.commits.filter(({ status }) => status !== "matched").length;
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        reviewPath,
        scopePaths: scopes.map(({ file }) => join(directory, file)),
        suggestedPullRequests: pullRequests.length,
        comparison: range.comparison,
        commitsNeedingReview: needsReview,
        message: `Review suggested release scopes and unresolved commits: ${reviewPath}`,
      },
      [
        `Suggested PRs: ${pullRequests.length}. Commits needing review: ${needsReview}. Comparison: ${range.comparison.coverage}.`,
        ...scopes.map(({ file }) => join(directory, file)),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    if (error instanceof GitHubReleaseRangeError) return CLI_EXIT_CODES.policyRejection;
    return error instanceof GitHubApiClientError
      ? CLI_EXIT_CODES.providerFailure
      : CLI_EXIT_CODES.writeFailure;
  }
}

async function requireNewDirectory(path: string) {
  try {
    await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
  throw new CliUsageError("--out-dir must name a new directory.");
}
