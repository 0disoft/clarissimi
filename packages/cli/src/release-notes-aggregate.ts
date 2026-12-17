import { join } from "node:path";

import { aggregateReleaseStatus } from "@clarissimi/core";
import {
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  buildReleaseReportRepository,
  buildScopedReleaseNotesFromRecords,
  renderPrettyJson,
  renderReleaseAcknowledgmentsSection,
  renderReleaseNotesMarkdown,
  type PublicContributionRecord,
} from "@clarissimi/renderers";
import {
  MAX_RELEASE_REPORT_BYTES,
  MAX_RELEASE_REPORT_REPOSITORIES,
  RELEASE_REPORT_SCHEMA,
  type ReleaseReportLedgerStatus,
} from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { readConfirmedSelection } from "./confirmed-release-scope.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { readScopedLedger } from "./ledger.js";
import { writeOutput } from "./output.js";
import {
  createReleaseHandoff,
  readHandoffOptions,
  writeReleaseHandoffFailure,
} from "./release-handoff.js";
import {
  resolveNewReleaseOutputDirectory,
  writeNewReleaseDirectory,
} from "./release-scope-output.js";

const COMMAND = "release-notes-aggregate";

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
  const handoffOptions = readHandoffOptions(args);

  try {
    const { confirmations, repositories } = await readConfirmedSelection(io, inputs);
    const directory = await resolveNewReleaseOutputDirectory(io, out, repositories);

    const { report, notes, snapshots, unavailable, partialConfirmations, status } =
      await buildCurrentReleaseReport({ confirmations, repositories });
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
    const includeSection = getBooleanFlag(args, "section") || handoffOptions !== undefined;
    const section = includeSection ? renderReleaseAcknowledgmentsSection(notes, status) : undefined;
    const sectionPath = includeSection ? join(directory, "acknowledgments.md") : undefined;
    const handoff =
      handoffOptions !== undefined && section !== undefined
        ? await createReleaseHandoff(io, handoffOptions, report, section)
        : undefined;
    const handoffPath = handoff === undefined ? undefined : join(directory, "handoff.json");
    await writeNewReleaseDirectory(
      directory,
      [
        { path: notesPath, value: markdown },
        ...(sectionPath === undefined || section === undefined
          ? []
          : [{ path: sectionPath, value: section }]),
        { path: reportPath, value: report },
        ...(handoffPath === undefined
          ? []
          : [{ path: handoffPath, value: renderPrettyJson(handoff) }]),
      ],
      handoffPath ?? reportPath,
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
        ...(sectionPath === undefined ? {} : { sectionPath }),
        ...(handoffPath === undefined ? {} : { handoffPath }),
        included,
        unverifiedRepositories: unavailable.map(({ repository }) => repository),
        partialConfirmations: partialConfirmations.length,
        message: `Saved aggregate release acknowledgments: ${notesPath}`,
      },
      [
        `Coverage: ${status}. Approved records: ${included}. Unverified repositories: ${unavailable.length}.`,
        ...(sectionPath === undefined ? [] : [`Saved insertable acknowledgments: ${sectionPath}`]),
        ...(handoffPath === undefined ? [] : [`Saved release handoff: ${handoffPath}`]),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    return writeReleaseHandoffFailure(io, args, COMMAND, error);
  }
}

export async function currentReleaseReportText(
  scope: Awaited<ReturnType<typeof readConfirmedSelection>>,
) {
  return (await buildCurrentReleaseReport(scope)).report;
}

async function buildCurrentReleaseReport({
  confirmations,
  repositories,
}: Pick<Awaited<ReturnType<typeof readConfirmedSelection>>, "confirmations" | "repositories">) {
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
  const status = aggregateReleaseStatus(snapshots, confirmations);
  const report = renderPrettyJson({
    schemaVersion: RELEASE_REPORT_SCHEMA,
    status,
    confirmations,
    repositories: snapshots,
    acknowledgments: notes.groups,
  });
  if (Buffer.byteLength(report) > MAX_RELEASE_REPORT_BYTES)
    throw new CliUsageError("Aggregate report exceeds 32 MiB. Select fewer confirmed scopes.");

  return { report, notes, snapshots, unavailable, partialConfirmations, status };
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
    return {
      ledgerStatus: "valid",
      records: await readScopedLedger(
        join(root, CONTRIBUTIONS_JSONL_PATH),
        repository,
        pullRequests,
      ),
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
