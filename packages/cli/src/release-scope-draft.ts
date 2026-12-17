import { mkdir, lstat } from "node:fs/promises";
import { join } from "node:path";

import {
  collectGitHubReleaseRange,
  RANGE_REQUEST_LIMIT,
  createGitHubReleaseClient,
  GitHubApiClientError,
  GitHubReleaseRangeError,
  isGitHubTagName,
} from "@clarissimi/github";
import { RELEASE_SCOPE_REVIEW_SCHEMA, isGitHubRepository } from "@clarissimi/schemas";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { releaseOutputPath } from "./release-scope.js";
import { rangeReview } from "./release-range-files.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import {
  createReleaseScopeParts,
  resolveReleaseScopeDirectory,
  writeReleaseScopeParts,
} from "./release-scope-output.js";
import { collectReleaseScopeWithProgress } from "./release-scope-progress.js";

const COMMAND = "release-scope";

export async function runReleaseScopeDraft(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const repo = getStringFlag(args, "repo");
  const fromTag = getStringFlag(args, "from-tag");
  const toTag = getStringFlag(args, "to-tag");
  const outDir = getStringFlag(args, "out-dir");
  const allPages = getBooleanFlag(args, "all-pages");
  const work = getStringFlag(args, "work-dir");
  const budget = getStringFlag(args, "request-budget");
  const progressFile = getStringFlag(args, "progress");
  if (
    allPages !== (work !== undefined) ||
    (allPages && (outDir !== undefined || progressFile !== undefined)) ||
    (!allPages && budget !== undefined)
  )
    throw new CliUsageError(
      "Use --all-pages with --work-dir instead of --out-dir or --progress. Only this mode accepts --request-budget.",
    );
  if (budget !== undefined && (!/^[1-9]\d*$/.test(budget) || Number(budget) > RANGE_REQUEST_LIMIT))
    throw new CliUsageError(`Use --request-budget from 1 to ${RANGE_REQUEST_LIMIT}.`);
  const output = work === undefined ? outDir : join(work, "review");
  const progress = work === undefined ? progressFile : join(work, "progress.json");
  const resume = getBooleanFlag(args, "resume");
  const usePinnedTags = getBooleanFlag(args, "use-pinned-tags");
  if (
    args.positionals.length > 0 ||
    !isGitHubRepository(repo) ||
    !isGitHubTagName(fromTag) ||
    !isGitHubTagName(toTag) ||
    output === undefined
  )
    throw new CliUsageError(
      "Use --repo <owner/name>, --from-tag <tag>, --to-tag <tag>, and --out-dir <new-directory>.",
    );
  if (resume && progress === undefined) throw new CliUsageError("--resume requires --progress.");
  if (usePinnedTags && !resume) throw new CliUsageError("--use-pinned-tags requires --resume.");

  try {
    const repository = repo.toLowerCase();
    const { root, directory } = await resolveReleaseScopeDirectory(
      io,
      getStringFlag(args, "checkout") ?? ".",
      output,
    );
    if (work !== undefined) {
      const path = await releaseOutputPath(work, io, { repositories: [{ root }] });
      const requested = resolveFromCwd(io.cwd, work);
      if (!resume)
        await mkdir(path, { mode: 0o700 }).catch((error: unknown) => {
          if (error instanceof Error && "code" in error && error.code === "EEXIST")
            throw new CliUsageError("Use a new work directory or --resume.");
          throw error;
        });
      else if (!(await lstat(requested).catch(() => undefined))?.isDirectory())
        throw new CliUsageError("Resume from an existing work directory.");
    }
    const env = io.env ?? process.env;
    const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
    const client = createGitHubReleaseClient({
      ...(allPages ? { rangeBudget: Number(budget ?? RANGE_REQUEST_LIMIT) } : {}),
      ...(token === undefined ? {} : { token }),
      ...(io.fetch === undefined ? {} : { fetch: io.fetch }),
    });
    const range =
      progress === undefined
        ? await collectGitHubReleaseRange(client, repository, fromTag, toTag, {
            parallelAssociations: true,
          })
        : await collectReleaseScopeWithProgress(
            client,
            io,
            { repository, fromTag, toTag },
            { root, directory },
            { file: progress, resume, usePinnedTags, allPages },
          );
    const { pullRequests, ...comparison } = range;
    const scopes = createReleaseScopeParts(root, directory, repository, pullRequests);
    const review = {
      schemaVersion: RELEASE_SCOPE_REVIEW_SCHEMA,
      ...comparison,
      scopes: scopes.map(({ file, pullRequests }) => ({ file, pullRequests })),
    };
    const reviewPath = await writeReleaseScopeParts(
      directory,
      scopes,
      "review.json",
      allPages ? rangeReview(review) : review,
    );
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
