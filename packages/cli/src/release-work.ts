import { randomUUID } from "node:crypto";
import { lstat } from "node:fs/promises";
import { join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import { renderPrettyJson } from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  parseReleaseWork,
  RELEASE_WORK_SCHEMA,
  type ReleaseWork,
} from "@clarissimi/schemas";

import { CliUsageError, type ParsedArgs } from "./args.js";
import {
  confirmedPartPath,
  planConfirmedBatch,
  selectConfirmedBatch,
  type ConfirmedSelection,
} from "./confirmed-batch.js";
import { MAX_PROGRESS_BYTES } from "./confirmed-plan-progress.js";
import { readConfirmedSelection } from "./confirmed-release-scope.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import {
  canonicalFilePath,
  resolveFromCwd,
  withFileLock,
  writeTextFilesAtomically,
  type CliIo,
} from "./io.js";
import type { ReleaseCollection } from "./release-collection.js";
import { pathKey } from "./paths.js";
import { assertRegularFile, contentSha256, parseProgressJson } from "./progress-files.js";
import { RELEASE_PLAN_COMMAND, reportOutput } from "./release-planning.js";
import { isWithinDirectory, readBoundedReleaseBytes, releaseOutputPath } from "./release-scope.js";
import {
  resolveNewReleaseOutputDirectory,
  writeNewReleaseDirectory,
} from "./release-scope-output.js";

const MAX_WORK_BYTES = 1024 * 1024;

function fingerprint(directory: string, scope: ConfirmedSelection) {
  return canonicalJsonSha256({
    directory: pathKey(directory),
    manifests: scope.manifests,
    repositories: scope.repositories,
  });
}

export function batchProgressPath(directory: string, batch: number) {
  return join(directory, `progress-${batch}.json`);
}

function batchDirectory(directory: string, batch: number, generation: string) {
  return join(directory, `batch-${batch}-${generation}`);
}

async function readWorkBytes(directory: string) {
  return readBoundedReleaseBytes(join(directory, "work.json"), "Release work", MAX_WORK_BYTES);
}

function workText(work: ReleaseWork) {
  const text = renderPrettyJson(work);
  if (Buffer.byteLength(text) > MAX_WORK_BYTES)
    throw new CliUsageError("Release work exceeds 1 MiB.");
  return text;
}

export async function loadReleaseWork(io: CliIo, requested: string, supplied?: ConfirmedSelection) {
  const directory = await canonicalFilePath(resolveFromCwd(io.cwd, requested));
  const bytes = await readWorkBytes(directory);
  const work = parseReleaseWork(parseProgressJson(Buffer.from(bytes).toString("utf8")));
  if (!work) throw new CliUsageError("Invalid release work manifest.");
  const scope = supplied ?? (await readConfirmedSelection(io, work.manifests, true));
  const { batchCount, total } = selectConfirmedBatch(scope, 1);
  if (
    work.fingerprint !== fingerprint(directory, scope) ||
    work.batches.length > batchCount ||
    work.manifests.length !== scope.manifests.length ||
    work.manifests.some((path, i) => path !== scope.manifests[i]?.path)
  )
    throw new CliUsageError(
      "Release work does not match its directory, confirmations or checkouts. Review the inputs and start a new work directory.",
    );
  const roots = [...scope.repositories, { root: await canonicalFilePath(io.cwd) }];
  await releaseOutputPath(directory, io, { repositories: roots });
  if (roots.some(({ root }) => isWithinDirectory(join(root, ".git"), directory)))
    throw new CliUsageError("Keep release work outside Git metadata.");
  return { directory, scope, work, batchCount, total, digest: contentSha256(bytes) };
}

type LoadedWork = Awaited<ReturnType<typeof loadReleaseWork>>;

export async function readBatchIndex(state: LoadedWork, batch: number) {
  const receipt = state.work.batches[batch - 1];
  if (!receipt) return undefined;
  const directory = batchDirectory(state.directory, batch, receipt.generation);
  const info = await lstat(directory).catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!info?.isDirectory()) throw new CliUsageError("Expected a local batch directory.");
  const { selected } = selectConfirmedBatch(state.scope, batch);
  const hashes = [];
  for (const [index, { repository: part }] of state.scope.parts.entries()) {
    const numbers = selected.get(part.repository);
    if (!numbers?.some((number) => part.pullRequests.includes(number))) continue;
    const file = confirmedPartPath(directory, index);
    hashes.push(
      contentSha256(await readBoundedReleaseBytes(file, "Scoped plan", MAX_RELEASE_REPORT_BYTES)),
    );
  }
  const indexPath = join(directory, "index.json");
  const bytes = await readBoundedReleaseBytes(indexPath, "Batch index", MAX_RELEASE_REPORT_BYTES);
  hashes.push(contentSha256(bytes));
  if (
    canonicalJsonSha256({
      fingerprint: state.work.fingerprint,
      batch,
      complete: receipt.complete,
      hashes,
    }) !== receipt.digest
  )
    throw new CliUsageError(
      `Batch ${batch} artifacts changed. Review the files and start a new work directory.`,
    );
  return { indexPath, bytes };
}

export async function runAllReleaseBatches(
  args: ParsedArgs,
  io: CliIo,
  scope: ConfirmedSelection,
  requested: string,
  resume: boolean,
  collection: ReleaseCollection,
): Promise<CliExitCode> {
  if (!resume) {
    const directory = await resolveNewReleaseOutputDirectory(io, requested, [
      ...scope.repositories,
      { root: await canonicalFilePath(io.cwd) },
    ]);
    const path = join(directory, "work.json");
    const work: ReleaseWork = {
      schemaVersion: RELEASE_WORK_SCHEMA,
      manifests: scope.manifests.map((m) => m.path),
      fingerprint: fingerprint(directory, scope),
      batches: [],
    };
    await writeNewReleaseDirectory(directory, [{ path, value: workText(work) }], path);
  }
  const state = await loadReleaseWork(io, requested, scope);
  const { directory, work, batchCount, total } = state;
  const path = join(directory, "work.json");
  const batches = [...work.batches];
  const results = [];
  let exitCode: CliExitCode = CLI_EXIT_CODES.success;
  let previous = state.digest;
  for (let batch = 1; batch <= batches.length; batch++) await readBatchIndex(state, batch);
  for (let batch = 1; batch <= batchCount; batch++) {
    const saved = batches[batch - 1];
    if (saved?.complete) {
      results.push({
        batch,
        complete: true,
        reused: true,
        indexPath: join(batchDirectory(directory, batch, saved.generation), "index.json"),
      });
      continue;
    }
    const generation = randomUUID().replaceAll("-", "");
    const output = batchDirectory(directory, batch, generation);
    const progress = batchProgressPath(directory, batch);
    const existing = await assertRegularFile(progress, MAX_PROGRESS_BYTES);
    const result = await planConfirmedBatch(
      io,
      scope,
      batch,
      output,
      progress,
      existing,
      collection,
    );
    const { report, entries } = result;
    if (entries.some((entry) => Buffer.byteLength(entry.value) > MAX_RELEASE_REPORT_BYTES))
      throw new CliUsageError("A batch artifact exceeds 32 MiB.");
    const complete =
      report.ok &&
      report.repositories.every((repo) =>
        repo.pullRequests.every((pr) => pr.status === "complete"),
      );
    const hashes = entries.map((entry) => contentSha256(entry.value));
    const digest = canonicalJsonSha256({ fingerprint: work.fingerprint, batch, complete, hashes });
    batches[batch - 1] = { generation, digest, complete };
    const value = workText({ ...work, batches });
    await withFileLock(path + ".lock", async () => {
      if (contentSha256(await readWorkBytes(directory)) !== previous)
        throw new CliUsageError("Release work changed concurrently. Resume the latest work.");
      await writeNewReleaseDirectory(output, entries, report.indexPath);
      await writeTextFilesAtomically([{ path, value }], path);
    });
    previous = contentSha256(value);
    results.push({ batch, complete, reused: false, indexPath: report.indexPath });
    if (!report.ok) {
      exitCode = result.exitCode;
      break;
    }
  }
  const completedBatches = batches.filter((item) => item.complete).length;
  const firstIncomplete = batches.findIndex((item) => !item.complete);
  const nextBatch =
    firstIncomplete >= 0
      ? firstIncomplete + 1
      : batches.length < batchCount
        ? batches.length + 1
        : null;
  const ok = exitCode === CLI_EXIT_CODES.success;
  collection.writeOutput(
    reportOutput(io, args, ok),
    args,
    {
      ok,
      command: RELEASE_PLAN_COMMAND,
      schemaVersion: "clarissimi.release-plan-batches/v1",
      workDir: directory,
      batchCount,
      completedBatches,
      totalPullRequests: total,
      nextBatch,
      batches: results,
      message: `Completed ${completedBatches}/${batchCount} release batches. ${nextBatch === null ? "Inspect release-status." : "Resume with --resume after checking incomplete lookups."}`,
    },
    results.map(
      (item) =>
        `Batch ${item.batch} (${item.reused ? "reused" : item.complete ? "complete" : "incomplete"}): ${item.indexPath}`,
    ),
  );
  return exitCode;
}
