import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import {
  CONTRIBUTIONS_JSONL_PATH,
  IndexedContributionLedger,
  RendererValidationError,
  buildScopedReleaseNotesDocument,
  renderReleaseNotesMarkdown,
} from "@clarissimi/renderers";
import {
  RELEASE_SCOPE_SCHEMA,
  isGitHubRepository,
  isPullRequestSelection,
} from "@clarissimi/schemas";

import { readEnvInput } from "./environment.js";
import { ActionUsageError } from "./errors.js";
import { readActionInputText, readActionJsonFile } from "./json-input.js";
import { writeActionSummaryJson, writeGitHubOutputs, writeGitHubStepSummary } from "./output.js";
import {
  checkActionWorkspaceFile,
  isPathInside,
  resolveActionSummaryPath,
} from "./path-security.js";
import type { ActionProcessIo, ActionReleaseReportSummary } from "./types.js";

export async function runActionReleaseReport(
  env: NodeJS.ProcessEnv,
  io: ActionProcessIo,
): Promise<number> {
  if (
    readEnvInput(env.INPUT_EVENT_PATH) !== undefined ||
    readEnvInput(env.INPUT_GITHUB_FIXTURE) !== undefined ||
    (readEnvInput(env.INPUT_COMMENT_MODE) ?? "none") !== "none"
  )
    throw new ActionUsageError(
      "release-report accepts release-scope-path and supports only comment-mode none.",
    );
  const repository = env.GITHUB_REPOSITORY?.toLowerCase();
  if (!isGitHubRepository(repository))
    throw new ActionUsageError("release-report requires GITHUB_REPOSITORY in owner/name form.");
  const workspace = resolve(readEnvInput(env.GITHUB_WORKSPACE) ?? process.cwd());
  const pullRequests = await readSingleRepositoryScope(
    workspace,
    repository,
    env.INPUT_RELEASE_SCOPE_PATH,
  );
  const summaryPath = await resolveReportOutput(env, workspace, "INPUT_SUMMARY_PATH", ".json");
  const notesPath = await resolveReportOutput(env, workspace, "INPUT_RELEASE_NOTES_PATH", ".md");
  const report = await readReleaseAcknowledgments(workspace, repository, pullRequests);
  const markdown = report.status === "valid" ? report.markdown : undefined;
  if (markdown !== undefined && notesPath !== undefined) {
    await mkdir(dirname(notesPath), { recursive: true });
    await writeFile(notesPath, markdown, { encoding: "utf8", flag: "wx", mode: 0o600 });
  }
  const summary: ActionReleaseReportSummary = {
    ok: report.status === "valid",
    mode: "release-report",
    inputSource: "release_scope",
    draftCount: 0,
    proposedEntryCount: 0,
    skippedEntryCount: 0,
    approvalStatus: null,
    redactionMatchCount: 0,
    publicOutputsRendered: report.status === "valid",
    ledgerStatus: report.status,
    releaseIncludedPullRequests: report.status === "valid" ? report.included : [],
    releasePendingPullRequests: report.status === "valid" ? report.pending : [],
    releaseUnknownPullRequests: report.status === "valid" ? [] : pullRequests,
    releaseApprovedRecords: report.status === "valid" ? report.recordCount : 0,
    ...(report.status === "valid" && notesPath !== undefined
      ? { releaseNotesPath: notesPath }
      : {}),
  };
  await writeActionSummaryJson(summaryPath, summary);
  await writeGitHubOutputs(env.GITHUB_OUTPUT, summary, summaryPath);
  await writeGitHubStepSummary(env.GITHUB_STEP_SUMMARY, summary, markdown);
  io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
  if (report.status === "valid") return 0;
  io.stderr(
    `The canonical contribution ledger is ${report.status}. Release recognition could not be verified.\n`,
  );
  return 4;
}

async function readSingleRepositoryScope(
  workspace: string,
  repository: string,
  value: string | undefined,
) {
  const name = "INPUT_RELEASE_SCOPE_PATH";
  const input = readEnvInput(value);
  if (
    input === undefined ||
    isAbsolute(input) ||
    !input.toLowerCase().endsWith(".json") ||
    !isPortablePath(input)
  )
    throw new ActionUsageError(`${name} must be a workspace-relative JSON file.`);
  const path = resolve(workspace, input);
  if (isPathInside(join(workspace, ".git"), path))
    throw new ActionUsageError(`${name} must stay outside Git metadata.`);
  await checkActionWorkspaceFile(workspace, path, name);
  let data: unknown;
  try {
    data = await readActionJsonFile(path, 256 * 1024);
  } catch {
    throw new ActionUsageError("Release scope must be a readable JSON file of at most 256 KiB.");
  }
  if (
    !isObject(data) ||
    data.schemaVersion !== RELEASE_SCOPE_SCHEMA ||
    !Array.isArray(data.repositories) ||
    data.repositories.length !== 1
  )
    throw new ActionUsageError(
      "Use clarissimi.release-scope/v1 with exactly one repository in release-report.",
    );
  const entry: unknown = data.repositories[0];
  if (
    !isObject(entry) ||
    !isGitHubRepository(entry.repository) ||
    entry.repository.toLowerCase() !== repository ||
    typeof entry.path !== "string" ||
    !entry.path.trim() ||
    !isPortablePath(entry.path) ||
    !Array.isArray(entry.pullRequests) ||
    !isPullRequestSelection(entry.pullRequests)
  )
    throw new ActionUsageError(
      "The release scope must select 1 to 25 unique PRs in GITHUB_REPOSITORY.",
    );
  const root = await realpath(workspace);
  const checkout = await realpath(resolve(dirname(path), entry.path)).catch(() => undefined);
  if (checkout === undefined || relative(root, checkout) !== "")
    throw new ActionUsageError("The release scope checkout must resolve to GITHUB_WORKSPACE.");
  return [...entry.pullRequests].sort((left, right) => left - right);
}

async function resolveReportOutput(
  env: NodeJS.ProcessEnv,
  workspace: string,
  name: "INPUT_SUMMARY_PATH" | "INPUT_RELEASE_NOTES_PATH",
  extension: string,
) {
  const input = readEnvInput(env[name]);
  if (input === undefined) return undefined;
  if (!isPortablePath(input) || !input.toLowerCase().endsWith(extension))
    throw new ActionUsageError(`${name} must name a new ${extension} file.`);
  const path = await resolveActionSummaryPath(env, name);
  if (path === undefined) return undefined;
  if (
    isPathInside(join(workspace, ".git"), path) ||
    [env.GITHUB_OUTPUT, env.GITHUB_STEP_SUMMARY].some(
      (output) => output !== undefined && relative(resolve(output), path) === "",
    )
  )
    throw new ActionUsageError(
      `${name} must be separate from Git metadata and runner output files.`,
    );
  try {
    await lstat(path);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return path;
    throw error;
  }
  throw new ActionUsageError(`${name} must name a new ${extension} file.`);
}

async function readReleaseAcknowledgments(
  workspace: string,
  repository: string,
  pullRequests: readonly number[],
) {
  try {
    const path = join(workspace, CONTRIBUTIONS_JSONL_PATH);
    await checkActionWorkspaceFile(workspace, path, "Canonical contribution ledger");
    const ledger = IndexedContributionLedger.parse(await readActionInputText(path));
    const document = buildScopedReleaseNotesDocument([{ repository, ledger, pullRequests }]);
    const records = document.groups.flatMap(({ entries }) => entries);
    const credited = new Set(records.map(({ pullRequestNumber }) => pullRequestNumber));
    return {
      status: "valid",
      included: pullRequests.filter((number) => credited.has(number)),
      pending: pullRequests.filter((number) => !credited.has(number)),
      recordCount: records.length,
      markdown: renderReleaseNotesMarkdown(document),
    } as const;
  } catch (error) {
    if (error instanceof RendererValidationError) return { status: "invalid" } as const;
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return { status: "missing" } as const;
    return { status: "unreadable" } as const;
  }
}

function isPortablePath(value: string) {
  return !/[:\r\n\0]/.test(value) && (process.platform === "win32" || !value.includes("\\"));
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
