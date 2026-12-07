import { dirname, join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  buildReleaseReportRepository,
  buildScopedReleaseNotesFromRecords,
  renderPrettyJson,
  renderReleaseNotesMarkdown,
  selectReleaseReportRecords,
  type PublicContributionRecord,
} from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  MAX_RELEASE_REPORT_PRS,
  MAX_RELEASE_REPORT_REPOSITORIES,
  RELEASE_REPORT_SCHEMA,
  parseReleaseScope,
  parseReleaseScopeConfirmation,
  type ReleaseReportLedgerStatus,
} from "@clarissimi/schemas";

import { CliUsageError, getRepeatedStringFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { canonicalFilePath, resolveFromCwd, type CliIo } from "./io.js";
import { readIndexedLedger } from "./ledger.js";
import { writeFailure, writeOutput } from "./output.js";
import { pathKey } from "./paths.js";
import { requireNewDirectory, writeNewReleaseDirectory } from "./release-scope-output.js";
import { isWithinDirectory, readBoundedReleaseJson, releaseOutputPath } from "./release-scope.js";

const COMMAND = "release-notes-aggregate";
type RepositorySelection = { readonly root: string; readonly pullRequests: Set<number> };

export async function runReleaseNotesAggregate(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const inputs = getRepeatedStringFlag(args, "confirmed");
  const out = getStringFlag(args, "out-dir");
  if (
    out === undefined ||
    inputs.length === 0 ||
    inputs.length > MAX_RELEASE_REPORT_REPOSITORIES ||
    args.positionals.length > 0
  )
    throw new CliUsageError(
      "Supply 1 to 25 --confirmed <confirmed.json> paths and --out-dir <new-directory>.",
    );

  try {
    const { confirmations, repositories } = await readConfirmedSelection(io, inputs);
    const requestedOut = resolveFromCwd(io.cwd, out);
    const directory = await releaseOutputPath(out, io, { repositories });
    const roots = [...repositories.map(({ root }) => root), await canonicalFilePath(io.cwd)];
    if (roots.some((root) => isWithinDirectory(join(root, ".git"), directory)))
      throw new CliUsageError("Save aggregate release reports outside Git metadata.");
    await requireNewDirectory(requestedOut);

    const sources = [];
    const snapshots = [];
    for (const { root, repository, pullRequests } of repositories) {
      const { ledgerStatus, records } = await observeLedger(root, repository, pullRequests);
      sources.push({ repository, pullRequests, records });
      snapshots.push(buildReleaseReportRepository(repository, pullRequests, ledgerStatus, records));
    }
    const notes = buildScopedReleaseNotesFromRecords(sources);
    const unavailable = snapshots.filter(({ ledgerStatus }) => ledgerStatus !== "valid");
    const partialConfirmations = confirmations.filter(({ status }) => status === "partial");
    const status =
      unavailable.length > 0 || partialConfirmations.length > 0 ? "partial" : "complete";
    const report = renderPrettyJson({
      schemaVersion: RELEASE_REPORT_SCHEMA,
      status,
      confirmations,
      repositories: snapshots,
      acknowledgments: notes.groups,
    });
    if (Buffer.byteLength(report) > MAX_RELEASE_REPORT_BYTES)
      throw new CliUsageError("Aggregate report exceeds 32 MiB. Select fewer confirmed scopes.");

    const coverage = [
      `Coverage: **${status}**.`,
      ...partialConfirmations.map(
        ({ repository, base, head, unresolvedCommits, uninspectedCommits }) =>
          `- \`${repository}\` (\`${base.sha.slice(0, 12)}..${head.sha.slice(0, 12)}\`): ${unresolvedCommits} unresolved, ${uninspectedCommits} uninspected commits.`,
      ),
      ...unavailable.map(
        ({ repository, ledgerStatus, pullRequests }) =>
          `- \`${repository}\`: ${ledgerStatus} ledger. Recognition is unknown for selected PRs (${pullRequests.length}).`,
      ),
    ].join("\n");
    const markdown =
      snapshots.length === 0
        ? `# Release acknowledgments\n\n${coverage}\n\nNo pull requests were selected.\n`
        : renderReleaseNotesMarkdown(notes).replace(
            "# Release acknowledgments\n",
            `# Release acknowledgments\n\n${coverage}\n`,
          );
    const reportPath = join(directory, "report.json");
    const notesPath = join(directory, "notes.md");
    await writeNewReleaseDirectory(
      directory,
      [
        { path: notesPath, value: markdown },
        { path: reportPath, value: report },
      ],
      reportPath,
    );
    const included = snapshots.reduce((count, { records }) => count + records.length, 0);
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        status,
        reportPath,
        notesPath,
        included,
        unverifiedRepositories: unavailable.map(({ repository }) => repository),
        partialConfirmations: partialConfirmations.length,
        message: `Saved aggregate release acknowledgments: ${notesPath}`,
      },
      [
        `Coverage: ${status}. Approved records: ${included}. Unverified repositories: ${unavailable.length}.`,
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function readConfirmedSelection(io: CliIo, inputs: readonly string[]) {
  const seenInputs = new Set<string>();
  const checkouts = new Map<string, string>();
  const selections = new Map<string, RepositorySelection>();
  const confirmations = [];
  let total = 0;
  for (const input of inputs) {
    const requested = resolveFromCwd(io.cwd, input);
    const { value } = await readBoundedReleaseJson(requested, "Confirmation");
    const path = await canonicalFilePath(requested);
    if (seenInputs.has(pathKey(path))) continue;
    seenInputs.add(pathKey(path));
    const confirmed = parseReleaseScopeConfirmation(value);
    if (confirmed === undefined)
      throw new CliUsageError(
        "Use a consistent clarissimi.release-scope-confirmation/v1 manifest.",
      );
    const { scopes, ...coverage } = confirmed;
    confirmations.push(coverage);
    const repository = confirmed.repository;
    for (const part of scopes) {
      const partPath = join(dirname(path), part.file);
      const { value: partDocument } = await readBoundedReleaseJson(
        partPath,
        "Confirmed scope part",
      );
      const scope = parseReleaseScope(partDocument, {
        requirePullRequests: true,
        singleRepository: true,
        isPathAllowed: (path) => !path.includes("://") && !/[\r\n\0]/.test(path),
      });
      const entry = scope.ok ? scope.repositories[0] : undefined;
      const expected = new Set(part.pullRequests);
      if (
        entry === undefined ||
        entry.repository !== repository ||
        entry.pullRequests.length !== expected.size ||
        !entry.pullRequests.every((number) => expected.has(number)) ||
        canonicalJsonSha256(partDocument) !== part.scopeSha256
      )
        throw new CliUsageError(
          "A confirmed scope part does not match its manifest or recorded SHA-256.",
        );

      const checkout = resolveFromCwd(dirname(partPath), entry.path);
      const root = await canonicalFilePath(checkout).catch(() => checkout);
      const existing = selections.get(repository);
      const owner = checkouts.get(pathKey(root));
      if (
        (existing !== undefined && pathKey(existing.root) !== pathKey(root)) ||
        (owner !== undefined && owner !== repository)
      )
        throw new CliUsageError("Each GitHub repository must map to one distinct local checkout.");
      checkouts.set(pathKey(root), repository);
      const selection = existing ?? { root, pullRequests: new Set<number>() };
      for (const number of entry.pullRequests) {
        if (!selection.pullRequests.has(number)) total += 1;
        selection.pullRequests.add(number);
      }
      if (total > MAX_RELEASE_REPORT_PRS)
        throw new CliUsageError(
          "An aggregate report supports at most 1,000 distinct repository PRs.",
        );
      selections.set(repository, selection);
    }
  }
  const repositories = [...selections.keys()].sort().map((repository) => {
    const { root, pullRequests } = selections.get(repository)!;
    return {
      root,
      repository,
      pullRequests: [...pullRequests].sort((left, right) => left - right),
    };
  });
  return { confirmations, repositories };
}

async function observeLedger(
  root: string,
  repository: string,
  pullRequests: readonly number[],
): Promise<{
  ledgerStatus: ReleaseReportLedgerStatus;
  records: readonly PublicContributionRecord[];
}> {
  try {
    const ledger = await readIndexedLedger(join(root, CONTRIBUTIONS_JSONL_PATH));
    return {
      ledgerStatus: "valid",
      records: selectReleaseReportRecords(ledger.append([]), repository, pullRequests),
    };
  } catch (error) {
    const ledgerStatus =
      error instanceof RendererValidationError
        ? error.issues.some(({ code }) => code === "missing_ledger")
          ? "missing"
          : "invalid"
        : "unreadable";
    return { ledgerStatus, records: [] };
  }
}
