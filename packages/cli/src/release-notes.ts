import { extname, join } from "node:path";

import {
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  buildReleaseNotesDocument,
  renderPrettyJson,
  renderReleaseNotesMarkdown,
} from "@clarissimi/renderers";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { writeTextFileExclusive, type CliIo } from "./io.js";
import { readIndexedLedger } from "./ledger.js";
import { writeFailure, writeOutput } from "./output.js";
import { readReleaseScope, releaseOutputPath } from "./release-scope.js";

const COMMAND = "release-notes";

export async function runReleaseNotes(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const scope = await readReleaseScope(args, io, false);
  const from = calendarDate(getStringFlag(args, "from"), "from");
  const until = calendarDate(getStringFlag(args, "until"), "until");
  if (from >= until) throw new CliUsageError("--until must be later than --from.");
  const out = getStringFlag(args, "out");
  const ext = extname(out ?? "").toLowerCase();
  if (out === undefined || (ext !== ".md" && ext !== ".json"))
    throw new CliUsageError("release-notes requires --out <notes.md|notes.json>.");

  try {
    const notesPath = await releaseOutputPath(out, io, scope);
    const ledgers = [];
    for (const { root, repository } of scope.repositories) {
      const ledger = await readIndexedLedger(join(root, CONTRIBUTIONS_JSONL_PATH));
      ledgers.push({ repository, ledger });
    }
    const document = buildReleaseNotesDocument(ledgers, { from, until });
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

function calendarDate(value: string | undefined, flag: "from" | "until"): string {
  if (value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const ms = Date.parse(`${value}T00:00:00.000Z`);
    if (Number.isFinite(ms) && new Date(ms).toISOString() === `${value}T00:00:00.000Z`)
      return value;
  }
  throw new CliUsageError(`--${flag} requires a valid UTC calendar date (YYYY-MM-DD).`);
}
