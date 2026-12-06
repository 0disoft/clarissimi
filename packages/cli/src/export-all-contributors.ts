import { stat } from "node:fs/promises";
import { extname } from "node:path";

import {
  AllContributorsConfigError,
  AllContributorsDecisionsError,
  AllContributorsSelectionError,
  CONTRIBUTIONS_JSONL_PATH,
  RendererValidationError,
  planAllContributorsExport,
} from "@clarissimi/renderers";

import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import {
  canonicalFilePath,
  parseJsonText,
  readTextFile,
  resolveFromCwd,
  writeTextFileExclusive,
  type CliIo,
} from "./io.js";
import { readIndexedLedger } from "./ledger.js";
import { writeFailure, writeOutput } from "./output.js";
import { pathsReferToSameFile } from "./paths.js";

export async function runExportAllContributors(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  if (args.positionals.length > 0)
    throw new CliUsageError("export-all-contributors does not accept positional arguments.");
  const out = getStringFlag(args, "out");
  const decisions = getStringFlag(args, "decisions");
  const reviewRequested = decisions !== undefined || getBooleanFlag(args, "review");
  if (out === undefined ? !reviewRequested : extname(out).toLowerCase() !== ".json")
    throw new CliUsageError("export-all-contributors requires --out <proposal.json>.");
  const source = getStringFlag(args, "all-contributorsrc");
  const sourcePath = resolveFromCwd(io.cwd, source ?? ".all-contributorsrc");
  const ledgerPath = resolveFromCwd(
    io.cwd,
    getStringFlag(args, "ledger") ?? CONTRIBUTIONS_JSONL_PATH,
  );
  const proposalPath = out === undefined ? null : resolveFromCwd(io.cwd, out);
  const decisionsPath = decisions === undefined ? undefined : resolveFromCwd(io.cwd, decisions);
  const repository = getStringFlag(args, "repo");

  try {
    if (
      proposalPath !== null &&
      ((await pathsReferToSameFile(sourcePath, proposalPath)) ||
        (await pathsReferToSameFile(ledgerPath, proposalPath)))
    )
      throw new CliUsageError(
        "Save the proposal separately from the input configuration and ledger.",
      );
    if (
      proposalPath !== null &&
      decisionsPath !== undefined &&
      (await pathsReferToSameFile(decisionsPath, proposalPath))
    )
      throw new CliUsageError("Save the proposal separately from the decisions file.");
    const { config, found } = await readConfiguration(sourcePath, source !== undefined);
    const decisionInput =
      decisionsPath === undefined ? undefined : await readDecisions(decisionsPath);
    const ledger = await readIndexedLedger(ledgerPath);
    const { proposal, ...report } = planAllContributorsExport(ledger, config, {
      ...(repository === undefined ? {} : { repository }),
      includeAutomationContributors: !getBooleanFlag(args, "exclude-automation-contributors"),
      ...(reviewRequested ? { review: { decisions: decisionInput } } : {}),
    });
    const blocked = (report.review?.conflicts.length ?? 0) > 0;
    const savedPath = blocked ? null : proposalPath;
    if (savedPath !== null)
      await writeTextFileExclusive(savedPath, `${JSON.stringify(proposal, null, 2)}\n`);
    writeOutput(
      blocked && !getBooleanFlag(args, "json") ? { ...io, stdout: io.stderr } : io,
      args,
      {
        ok: !blocked,
        command: "export-all-contributors",
        proposalPath: savedPath,
        configPath: found ? sourcePath : null,
        ledgerPath,
        ...report,
        message:
          savedPath !== null
            ? `Saved All Contributors proposal: ${savedPath}`
            : blocked
              ? "Resolve the export review conflicts before saving a proposal."
              : "Reviewed All Contributors changes. Use --out to save a proposal.",
      },
      [
        `${report.added} new contributors, ${report.updated} updated entries.`,
        `Type mapping: ${Object.entries(report.mappedTypes)
          .map(([from, to]) => `${from} → ${to}`)
          .join(", ")}`,
        ...report.unmapped.map(
          ({ login, contributionTypes }) =>
            `Unmapped for @${login}: ${contributionTypes.join(", ")}`,
        ),
        ...(report.review?.changes.map(
          ({ action, login, previousLogin, contributionsAdded }) =>
            `${action === "add" ? "Add" : "Update"} @${login}${previousLogin === undefined ? "" : ` (from @${previousLogin})`}${contributionsAdded.length === 0 ? "" : `: ${contributionsAdded.join(", ")}`}`,
        ) ?? []),
        ...(report.review?.records.map(
          ({ login, accountId, pullRequestNumber, contentSha256, mappedType }) =>
            `@${login} (account ID ${accountId}, PR #${pullRequestNumber}, ${mappedType ?? "unmapped"}): ${contentSha256}`,
        ) ?? []),
        ...(report.review?.conflicts.map(
          ({ accountId, pullRequestNumber, reason }) =>
            `Conflict for account ID ${accountId}${pullRequestNumber === undefined ? "" : `, PR #${pullRequestNumber}`}: ${reason}`,
        ) ?? []),
      ],
    );
    return blocked ? CLI_EXIT_CODES.policyRejection : CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    if (error instanceof AllContributorsSelectionError) throw new CliUsageError(error.message);
    writeFailure(io, args, "export-all-contributors", error);
    if (
      error instanceof AllContributorsConfigError ||
      error instanceof AllContributorsDecisionsError
    )
      return CLI_EXIT_CODES.invalidConfig;
    if (error instanceof RendererValidationError) return CLI_EXIT_CODES.invalidLedger;
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function readConfiguration(
  path: string,
  required: boolean,
): Promise<{ config: unknown; found: boolean }> {
  try {
    return { config: await readBoundedJson(path, "All Contributors configuration"), found: true };
  } catch (error) {
    if (!required && error instanceof Error && "code" in error && error.code === "ENOENT")
      return { config: {}, found: false };
    throw new AllContributorsConfigError(
      error instanceof Error ? error.message : "Cannot read All Contributors configuration.",
    );
  }
}

async function readDecisions(path: string): Promise<unknown> {
  try {
    return await readBoundedJson(path, "All Contributors decisions file");
  } catch (error) {
    throw new AllContributorsDecisionsError(
      error instanceof Error ? error.message : "Cannot read the All Contributors decisions file.",
    );
  }
}

async function readBoundedJson(path: string, label: string): Promise<unknown> {
  const limit = 4 * 1024 * 1024;
  const resolved = await canonicalFilePath(path);
  const info = await stat(resolved);
  if (!info.isFile() || info.size > limit)
    throw new Error(`${label} must be a regular JSON file of at most 4 MiB.`);
  const text = await readTextFile(resolved);
  if (Buffer.byteLength(text) > limit) throw new Error(`${label} grew beyond 4 MiB.`);
  return parseJsonText(text, path);
}
