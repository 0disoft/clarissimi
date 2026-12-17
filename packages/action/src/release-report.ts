import { createHash } from "node:crypto";
import { lstat, mkdir, open, realpath, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { evaluateReleaseReportPolicy } from "@clarissimi/core";
import {
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  buildReleaseReportRepository,
  buildScopedReleaseNotesFromRecords,
  compareReleaseReport,
  readScopedContributionRecords,
  renderPrettyJson,
  renderReleaseNotesMarkdown,
  composeReleaseDraft,
  renderReleaseAcknowledgmentsSection,
  type ReleaseReportBaseline,
} from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  RELEASE_REPORT_SCHEMA,
  isGitHubRepository,
  parseReleaseReportSnapshot,
  parseReleaseScope,
} from "@clarissimi/schemas";

import { readEnvInput } from "./environment.js";
import { ActionUsageError } from "./errors.js";
import {
  parseActionJson,
  readActionInputBytes,
  readActionInputChunks,
  readActionJsonFile,
} from "./json-input.js";
import { writeGitHubOutputs, writeGitHubStepSummary } from "./output.js";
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
  const composedPath = await resolveReportOutput(
    env,
    workspace,
    "INPUT_RELEASE_COMPOSED_PATH",
    ".md",
  );
  const draftPath = await resolveActionSummaryPath(env, "INPUT_RELEASE_DRAFT_PATH");
  if ((draftPath === undefined) !== (composedPath === undefined))
    throw new ActionUsageError("Use release-draft-path and release-composed-path together.");
  const snapshotPath = await resolveReportOutput(
    env,
    workspace,
    "INPUT_RELEASE_SNAPSHOT_PATH",
    ".json",
  );
  const baselinePath = resolveBaselinePath(workspace, env.INPUT_RELEASE_BASELINE_PATH);
  const baselineDigest = readEnvInput(env.INPUT_RELEASE_BASELINE_SHA256)?.toLowerCase();
  if (
    baselineDigest !== undefined &&
    (baselinePath === undefined || !/^[a-f0-9]{64}$/.test(baselineDigest))
  )
    throw new ActionUsageError(
      "release-baseline-sha256 requires a baseline path and 64 hexadecimal digits.",
    );
  const policy = readEnvInput(env.INPUT_RELEASE_BASELINE_POLICY) ?? "report";
  if (policy !== "report" && policy !== "require-comparable")
    throw new ActionUsageError("release-baseline-policy must be report or require-comparable.");
  if (policy === "require-comparable" && baselinePath === undefined)
    throw new ActionUsageError("require-comparable needs a release-baseline-path.");
  const overlapsOutput = (path: string, outputs: readonly (string | undefined)[]) =>
    outputs.some(
      (output) =>
        output !== undefined && (isPathInside(path, output) || isPathInside(output, path)),
    );
  if (
    (composedPath !== undefined &&
      overlapsOutput(composedPath, [
        summaryPath,
        notesPath,
        snapshotPath,
        baselinePath,
        draftPath,
      ])) ||
    (draftPath !== undefined &&
      overlapsOutput(draftPath, [summaryPath, notesPath, snapshotPath, baselinePath])) ||
    (notesPath !== undefined && overlapsOutput(notesPath, [summaryPath])) ||
    (snapshotPath !== undefined && overlapsOutput(snapshotPath, [summaryPath, notesPath])) ||
    (baselinePath !== undefined &&
      overlapsOutput(baselinePath, [summaryPath, notesPath, snapshotPath]))
  )
    throw new ActionUsageError(
      "Release baseline and report artifacts must use separate file paths.",
    );

  const needsSnapshot = snapshotPath !== undefined || baselinePath !== undefined;
  const report = await readReleaseAcknowledgments(workspace, repository, pullRequests);
  const current = needsSnapshot
    ? buildReleaseReportRepository(
        repository,
        pullRequests,
        report.status,
        report.status === "valid" ? report.selectedRecords : [],
      )
    : undefined;
  const comparison =
    current !== undefined && baselinePath !== undefined
      ? compareReleaseReport(
          current,
          await readBaseline(workspace, baselinePath, repository, baselineDigest),
        )
      : undefined;
  const decision = evaluateReleaseReportPolicy(
    report.status,
    comparison?.status,
    policy === "require-comparable",
  );
  const snapshot =
    current !== undefined && snapshotPath !== undefined
      ? renderPrettyJson({ schemaVersion: RELEASE_REPORT_SCHEMA, repositories: [current] })
      : undefined;
  if (snapshot !== undefined && Buffer.byteLength(snapshot) > MAX_RELEASE_REPORT_BYTES)
    throw new ActionUsageError("Release snapshot exceeds its 32 MiB limit.");
  const markdown = report.status === "valid" ? report.markdown : undefined;
  const composed =
    draftPath !== undefined && report.status === "valid" && decision === "pass"
      ? await composeWorkspaceDraft(
          workspace,
          draftPath,
          renderReleaseAcknowledgmentsSection(
            report.document,
            report.pending.length ? "partial" : "complete",
          ),
        )
      : undefined;
  const summary: ActionReleaseReportSummary = {
    ...(composed && composedPath
      ? {
          releaseComposedPath: composedPath,
          releaseComposedSha256: createHash("sha256").update(composed.body).digest("hex"),
          releaseDraftOperation: composed.operation,
        }
      : {}),
    ok: decision === "pass",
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
    ...(snapshotPath === undefined ? {} : { releaseSnapshotPath: snapshotPath }),
    ...(comparison === undefined ? {} : { releaseComparison: comparison }),
  };
  const summaryJson = `${JSON.stringify(summary, null, 2)}\n`;
  await writeReportArtifacts([
    [snapshotPath, snapshot],
    [notesPath, markdown],
    [composedPath, composed?.body],
    [summaryPath, summaryJson],
  ]);
  await writeGitHubOutputs(env.GITHUB_OUTPUT, summary, summaryPath);
  await writeGitHubStepSummary(env.GITHUB_STEP_SUMMARY, summary, markdown);
  io.stdout(summaryJson);
  if (decision === "ledger_unavailable") {
    io.stderr(
      `The canonical contribution ledger is ${report.status}. Release recognition could not be verified.\n`,
    );
    return 4;
  }
  if (decision === "not_comparable") {
    io.stderr(
      "The current release selection could not be verified against the required baseline.\n",
    );
    return 6;
  }
  return 0;
}

async function writeReportArtifacts(
  artifacts: readonly (readonly [string | undefined, string | undefined])[],
): Promise<void> {
  const created: { path: string; dev: bigint; ino: bigint }[] = [];
  try {
    for (const [path, content] of artifacts) {
      if (path === undefined || content === undefined) continue;
      await mkdir(dirname(path), { recursive: true });
      const file = await open(path, "wx", 0o600);
      try {
        const { dev, ino } = await file.stat({ bigint: true });
        created.push({ path, dev, ino });
        await file.writeFile(content, "utf8");
      } finally {
        await file.close();
      }
    }
  } catch (error) {
    const failures: unknown[] = [];
    for (const { path, dev, ino } of created.reverse()) {
      try {
        const current = await lstat(path, { bigint: true });
        if (current.dev === dev && current.ino === ino) await unlink(path);
      } catch (cleanupError) {
        if (
          cleanupError instanceof Error &&
          "code" in cleanupError &&
          cleanupError.code === "ENOENT"
        )
          continue;
        failures.push(cleanupError);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [error, ...failures],
        "Release artifact rollback incomplete after " +
          (error instanceof Error ? error.message : String(error)),
      );
    throw error;
  }
}

function resolveBaselinePath(workspace: string, value: string | undefined) {
  const input = readEnvInput(value);
  if (input === undefined) return undefined;
  const name = "INPUT_RELEASE_BASELINE_PATH";
  if (isAbsolute(input) || !input.toLowerCase().endsWith(".json") || !isPortablePath(input))
    throw new ActionUsageError(`${name} must be a workspace-relative JSON file.`);
  const path = resolve(workspace, input);
  if (isPathInside(join(workspace, ".git"), path))
    throw new ActionUsageError(`${name} must stay outside Git metadata.`);
  if (!isPathInside(workspace, path))
    throw new ActionUsageError(`${name} must stay inside GITHUB_WORKSPACE.`);
  return path;
}

async function readBaseline(
  workspace: string,
  path: string,
  repository: string,
  expectedSha256: string | undefined,
): Promise<ReleaseReportBaseline> {
  let value: unknown;
  try {
    await checkActionWorkspaceFile(workspace, path, "INPUT_RELEASE_BASELINE_PATH");
    const bytes = await readActionInputBytes(path, MAX_RELEASE_REPORT_BYTES);
    if (
      expectedSha256 !== undefined &&
      createHash("sha256").update(bytes).digest("hex") !== expectedSha256
    )
      return { issue: "baseline_digest_mismatch" };
    value = parseActionJson(bytes);
  } catch (error) {
    if (error instanceof ActionUsageError) throw error;
    return { issue: error instanceof SyntaxError ? "baseline_invalid" : "baseline_unavailable" };
  }
  const baseline = parseReleaseReportSnapshot(value);
  if (baseline === undefined) return { issue: "baseline_invalid" };
  const match = baseline.repositories.find((entry) => entry.repository === repository);
  return match === undefined ? { issue: "repository_not_reported" } : { repository: match };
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
  const scope = parseReleaseScope(data, {
    requirePullRequests: true,
    singleRepository: true,
    isPathAllowed: isPortablePath,
  });
  if (!scope.ok && scope.issue === "scope")
    throw new ActionUsageError(
      "Use clarissimi.release-scope/v1 with exactly one repository in release-report.",
    );
  const entry = scope.ok ? scope.repositories[0] : undefined;
  if (entry === undefined || entry.repository !== repository)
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
  name:
    | "INPUT_SUMMARY_PATH"
    | "INPUT_RELEASE_COMPOSED_PATH"
    | "INPUT_RELEASE_NOTES_PATH"
    | "INPUT_RELEASE_SNAPSHOT_PATH",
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
    const selectedRecords = await readScopedContributionRecords(
      readActionInputChunks(path),
      repository,
      pullRequests,
    );
    const document = buildScopedReleaseNotesFromRecords([
      { repository, records: selectedRecords, pullRequests },
    ]);
    const credited = new Set(selectedRecords.map(({ source }) => source.pullRequestNumber));
    return {
      status: "valid",
      included: pullRequests.filter((number) => credited.has(number)),
      pending: pullRequests.filter((number) => !credited.has(number)),
      recordCount: selectedRecords.length,
      document,
      markdown: renderReleaseNotesMarkdown(document),
      selectedRecords,
    } as const;
  } catch (error) {
    if (error instanceof RendererValidationError) return { status: "invalid" } as const;
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return { status: "missing" } as const;
    return { status: "unreadable" } as const;
  }
}

async function composeWorkspaceDraft(workspace: string, path: string, section: string) {
  if (!path.toLowerCase().endsWith(".md") || isPathInside(join(workspace, ".git"), path))
    throw new ActionUsageError("Use a workspace Markdown draft outside Git metadata.");
  let body: string;
  try {
    body = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      await readActionInputBytes(path, MAX_RELEASE_REPORT_BYTES),
    );
  } catch {
    throw new ActionUsageError("Release draft must be a readable UTF-8 file of at most 32 MiB.");
  }
  const result = composeReleaseDraft(body, section);
  if (!result.ok) throw new ActionUsageError(result.message);
  if (Buffer.byteLength(result.body) > MAX_RELEASE_REPORT_BYTES)
    throw new ActionUsageError("Composed release draft exceeds 32 MiB.");
  return result;
}

function isPortablePath(value: string) {
  return !/[:\r\n\0]/.test(value) && (process.platform === "win32" || !value.includes("\\"));
}
