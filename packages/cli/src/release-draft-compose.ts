import { extname, join } from "node:path";

import { composeReleaseDraft } from "@clarissimi/renderers";
import { MAX_RELEASE_REPORT_BYTES } from "@clarissimi/schemas";

import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import {
  canonicalFilePath,
  ExclusiveFileExistsError,
  resolveFromCwd,
  writeTextFileExclusive,
  type CliIo,
} from "./io.js";
import { writeOutput } from "./output.js";
import {
  decodeReleaseMarkdown,
  readVerifiedHandoff,
  writeReleaseHandoffFailure,
} from "./release-handoff.js";
import { isWithinDirectory, readBoundedReleaseBytes, releaseOutputPath } from "./release-scope.js";

const COMMAND = "release-draft-compose";

export async function draftOutputPath(out: string, io: CliIo) {
  if (![".md", ".markdown"].includes(extname(out).toLowerCase()))
    throw new CliUsageError("--out must name a new Markdown file.");
  const root = await canonicalFilePath(io.cwd);
  const outputPath = await releaseOutputPath(out, io, { repositories: [{ root }] });
  if (isWithinDirectory(join(root, ".git"), outputPath))
    throw new CliUsageError("Save the composed draft outside Git metadata.");
  return outputPath;
}

export async function runReleaseDraftCompose(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const draft = getStringFlag(args, "draft");
  const out = getStringFlag(args, "out");
  if (
    draft === undefined ||
    out === undefined ||
    ![".md", ".markdown"].includes(extname(out).toLowerCase())
  )
    throw new CliUsageError(
      "Use --handoff <handoff.json> --draft <draft.md> --out <new Markdown file>.",
    );

  try {
    const { manifest, section, handoffSha256 } = await readVerifiedHandoff(args, io);
    const outputPath = await draftOutputPath(out, io);
    const draftPath = resolveFromCwd(io.cwd, draft);
    const bytes = await readBoundedReleaseBytes(
      draftPath,
      "Release draft",
      MAX_RELEASE_REPORT_BYTES,
      "Markdown",
    );
    const composed = composeReleaseDraft(
      decodeReleaseMarkdown(bytes, "Release draft", true),
      section,
    );
    if (!composed.ok) throw new CliUsageError(composed.message);
    if (Buffer.byteLength(composed.body) > MAX_RELEASE_REPORT_BYTES)
      throw new CliUsageError("The composed release draft exceeds 32 MiB.");
    await writeTextFileExclusive(outputPath, composed.body);
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        outputPath,
        operation: composed.operation,
        status: manifest.status,
        currentCoverage: manifest.verification.currentCoverage,
        handoffSha256,
        message: `Saved composed release draft: ${outputPath}`,
      },
      [`Acknowledgments ${composed.operation}. Report coverage is ${manifest.status}.`],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof ExclusiveFileExistsError)
      throw new CliUsageError("--out must name a new Markdown file.");
    return writeReleaseHandoffFailure(io, args, COMMAND, error);
  }
}
