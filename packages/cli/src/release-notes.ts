import { extname, join } from "node:path";

import {
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  buildReleaseNotesDocument,
  buildScopedReleaseNotesFromRecords,
  renderPrettyJson,
  renderReleaseNotesMarkdown,
} from "@clarissimi/renderers";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { writeTextFileExclusive, type CliIo } from "./io.js";
import { readIndexedLedger, readScopedLedger } from "./ledger.js";
import { writeFailure, writeOutput } from "./output.js";
import { readReleaseScope, releaseOutputPath } from "./release-scope.js";

const COMMAND = "release-notes";

export async function runReleaseNotes(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const scopePrs = getBooleanFlag(args, "scope-prs");
  const scope = await readReleaseScope(args, io, scopePrs);
  const window = readDateWindow(args, scopePrs);
  const out = getStringFlag(args, "out");
  const ext = extname(out ?? "").toLowerCase();
  if (out === undefined || (ext !== ".md" && ext !== ".json"))
    throw new CliUsageError("release-notes requires --out <notes.md|notes.json>.");

  try {
    const notesPath = await releaseOutputPath(out, io, scope);
    const document = await readReleaseDocument(scope.repositories, scopePrs, window);
    await writeTextFileExclusive(
      notesPath,
      ext === ".md" ? renderReleaseNotesMarkdown(document) : renderPrettyJson(document),
    );
    const included = document.groups.reduce((count, group) => count + group.entries.length, 0);
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        notesPath,
        repositories: document.repositories,
        window: document.window,
        ...("selection" in document ? { selection: document.selection } : {}),
        included,
        excludedWithoutMergedAt: document.undated.length,
        message: `Saved release acknowledgments: ${notesPath}`,
      },
      [
        `Included ${included} approved records. Listed ${document.undated.length} undated records separately.`,
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return error instanceof RendererValidationError
      ? CLI_EXIT_CODES.invalidLedger
      : CLI_EXIT_CODES.writeFailure;
  }
}

async function readReleaseDocument(
  repositories: Awaited<ReturnType<typeof readReleaseScope>>["repositories"],
  scopePrs: boolean,
  window: ReturnType<typeof readDateWindow>,
) {
  if (scopePrs || window === undefined) {
    const sources = [];
    for (const { root, repository, pullRequests } of repositories) {
      const records = await readScopedLedger(
        join(root, CONTRIBUTIONS_JSONL_PATH),
        repository,
        pullRequests,
      );
      sources.push({ repository, pullRequests, records });
    }
    return buildScopedReleaseNotesFromRecords(sources, window);
  }
  const ledgers = [];
  for (const { root, repository } of repositories) {
    const ledger = await readIndexedLedger(join(root, CONTRIBUTIONS_JSONL_PATH));
    ledgers.push({ repository, ledger });
  }
  return buildReleaseNotesDocument(ledgers, window);
}

function readDateWindow(args: ParsedArgs, scopePrs: boolean) {
  const fromInput = getStringFlag(args, "from");
  const untilInput = getStringFlag(args, "until");
  if (scopePrs && fromInput === undefined && untilInput === undefined) return undefined;
  const from = calendarDate(fromInput, "from");
  const until = calendarDate(untilInput, "until");
  if (from >= until) throw new CliUsageError("--until must be later than --from.");
  return { from, until };
}

function calendarDate(value: string | undefined, flag: "from" | "until"): string {
  if (value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const ms = Date.parse(`${value}T00:00:00.000Z`);
    if (Number.isFinite(ms) && new Date(ms).toISOString() === `${value}T00:00:00.000Z`)
      return value;
  }
  throw new CliUsageError(`--${flag} requires a valid UTC calendar date (YYYY-MM-DD).`);
}
