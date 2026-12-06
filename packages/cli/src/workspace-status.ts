import { stat } from "node:fs/promises";
import { join, resolve } from "node:path";

import {
  CONTRIBUTIONS_JSONL_PATH,
  DRAFTS_DIR_PATH,
  RendererValidationError,
} from "@clarissimi/renderers";

import { CliUsageError, getBooleanFlag, getRepeatedStringFlag, type ParsedArgs } from "./args.js";
import { StaticConfigRequiredError, validateConfigFile } from "./config.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { type CliIo } from "./io.js";
import { readIndexedLedger } from "./ledger.js";
import { writeOutput } from "./output.js";
import { compareRecognitionOutputs } from "./output-plan.js";
import { pathKey } from "./paths.js";
import { inspectReviewInbox } from "./review-batch.js";
import { observeWorkspaceComparison } from "./workspace-observation.js";

const EXIT_PRIORITY = [
  CLI_EXIT_CODES.writeFailure,
  CLI_EXIT_CODES.invalidLedger,
  CLI_EXIT_CODES.invalidConfig,
  CLI_EXIT_CODES.policyRejection,
  CLI_EXIT_CODES.outputDrift,
] as const;

export async function runWorkspaceStatus(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  if (args.positionals.length > 0)
    throw new CliUsageError("workspace-status does not accept positional arguments.");
  const paths = getRepeatedStringFlag(args, "repo");
  const consistent = getBooleanFlag(args, "consistent");
  if (paths.length === 0 || paths.length > 25 || paths.some((path) => path.includes("://")))
    throw new CliUsageError("Select 1 to 25 local directories with --repo <path>.");
  const roots = paths.map((path) => resolve(io.cwd, path));
  if (new Set(roots.map(pathKey)).size !== roots.length)
    throw new CliUsageError("Select distinct repository directories with --repo.");

  const repositories: Awaited<ReturnType<typeof inspectRepository>>[] = [];
  for (const root of roots) repositories.push(await inspectRepository(root, consistent));
  const exitCode =
    EXIT_PRIORITY.find((code) => repositories.some((repo) => repo.exitCode === code)) ??
    CLI_EXIT_CODES.success;
  writeOutput(
    io,
    args,
    {
      ok: exitCode === CLI_EXIT_CODES.success,
      command: "workspace-status",
      schemaVersion: "clarissimi.workspace-status/v1",
      repositories,
      message: `Checked ${repositories.length} local ${repositories.length === 1 ? "repository" : "repositories"}.`,
    },
    repositories.flatMap(({ root, ledger, config, outputs, inbox, nextActions }) => [
      root,
      `  Ledger: ${ledger.status}${"records" in ledger ? ` (${ledger.records} records)` : ""}. Config: ${config.status}.`,
      `  Derived outputs: ${outputs.status}${"staleFiles" in outputs && outputs.staleFiles.length > 0 ? ` (${outputs.staleFiles.join(", ")})` : ""}.`,
      `  Draft inbox: ${inbox.status}${inbox.status === "valid" || inbox.status === "invalid" || inbox.status === "missing" ? ` (${inbox.pending} pending, ${inbox.approved} approved, ${inbox.invalid.length} invalid)` : ""}.`,
      ...nextActions.map((action) => `  ${action}`),
    ]),
  );
  return exitCode;
}

async function inspectRepository(root: string, consistent: boolean) {
  try {
    if (!(await stat(root)).isDirectory()) throw new Error();
  } catch {
    return {
      root,
      ok: false,
      exitCode: CLI_EXIT_CODES.writeFailure,
      ledger: { status: "unavailable" },
      config: { status: "unavailable" },
      outputs: { status: "blocked" },
      inbox: { status: "unavailable" },
      nextActions: ["Select an accessible repository directory."],
    } as const;
  }
  const [inspection, inbox] = await Promise.all([
    inspectRepositoryFiles(root, consistent),
    inspectReviewInbox(join(root, DRAFTS_DIR_PATH)),
  ]);
  const { ledger, config, outputs } = inspection;

  const findings: { code: CliExitCode; action: string }[] = [];
  if (outputs.status === "unstable")
    findings.push({
      code: CLI_EXIT_CODES.writeFailure,
      action: "Wait for the active write to finish, then rerun workspace-status --consistent.",
    });
  if (ledger.status === "missing" && outputs.status !== "unstable")
    findings.push({
      code: CLI_EXIT_CODES.invalidLedger,
      action: "Restore the canonical ledger or import the first approved draft.",
    });
  if (
    outputs.status === "invalidLedger" ||
    (ledger.status === "invalid" && outputs.status !== "unstable")
  )
    findings.push({
      code: CLI_EXIT_CODES.invalidLedger,
      action:
        "Run clarissimi validate-ledger in this repository and inspect the ledger before rebuilding.",
    });
  if (
    ledger.status === "unreadable" ||
    outputs.status === "unreadable" ||
    inbox.status === "unreadable"
  )
    findings.push({
      code: CLI_EXIT_CODES.writeFailure,
      action: "Check file paths and permissions for the unreadable check.",
    });
  if (config.status === "invalid" && outputs.status !== "unstable")
    findings.push({
      code: CLI_EXIT_CODES.invalidConfig,
      action: "Resolve the default Clarissimi configuration before comparing outputs.",
    });
  if (config.status === "typescript" && outputs.status !== "unstable")
    findings.push({
      code: CLI_EXIT_CODES.invalidConfig,
      action:
        "Run clarissimi rebuild --out-dir . --check separately in the trusted repository to apply its TypeScript configuration.",
    });
  if (outputs.status === "drift")
    findings.push({
      code: CLI_EXIT_CODES.outputDrift,
      action:
        "Run clarissimi rebuild --out-dir . in this repository to regenerate the listed derived files.",
    });
  if (inbox.status === "invalid")
    findings.push({
      code: CLI_EXIT_CODES.policyRejection,
      action: "Inspect the listed invalid draft files before generating a review manifest.",
    });
  if (inbox.status === "limitExceeded")
    findings.push({
      code: CLI_EXIT_CODES.policyRejection,
      action:
        "Use review-drafts with explicit --draft filenames for this inbox of over 1,000 files.",
    });
  const exitCode =
    EXIT_PRIORITY.find((code) => findings.some((finding) => finding.code === code)) ??
    CLI_EXIT_CODES.success;
  return {
    root,
    ok: exitCode === CLI_EXIT_CODES.success,
    exitCode,
    ledger,
    config,
    outputs,
    inbox,
    nextActions: [
      ...findings.map(({ action }) => action),
      ...("pending" in inbox && inbox.pending > 0
        ? ["Use review-drafts to review pending drafts."]
        : []),
    ],
  };
}

async function inspectRepositoryFiles(root: string, consistent: boolean) {
  const ledgerPath = join(root, CONTRIBUTIONS_JSONL_PATH);
  const inspect = async (compare: boolean) => {
    const { indexed, ...ledger } = await inspectLedger(ledgerPath);
    const { value, ...config } = await inspectConfig(root);
    const outputs =
      compare && indexed !== undefined && value !== undefined
        ? await inspectOutputs(root, ledgerPath, indexed, value)
        : ({ status: "blocked" } as const);
    return { ledger, config, outputs };
  };
  if (!consistent) return inspect(true);

  const { result, status, attempts } = await observeWorkspaceComparison(root, inspect);
  return {
    ...result,
    outputs: status === "stable" ? { ...result.outputs, attempts } : { status, attempts },
  };
}

async function inspectLedger(ledgerPath: string) {
  try {
    const indexed = await readIndexedLedger(ledgerPath);
    return { status: "valid", records: indexed.records.length, indexed } as const;
  } catch (error) {
    if (error instanceof RendererValidationError) {
      const missing = error.issues.some(({ code }) => code === "missing_ledger");
      return { status: missing ? "missing" : "invalid" } as const;
    }
    return { status: "unreadable" } as const;
  }
}

async function inspectConfig(root: string) {
  try {
    const { config, path } = await validateConfigFile(root, undefined, { allowTypeScript: false });
    return { status: path === undefined ? "default" : "valid", value: config } as const;
  } catch (error) {
    return {
      status: error instanceof StaticConfigRequiredError ? "typescript" : "invalid",
    } as const;
  }
}

async function inspectOutputs(
  root: string,
  ledgerPath: string,
  ledger: Awaited<ReturnType<typeof readIndexedLedger>>,
  config: Awaited<ReturnType<typeof validateConfigFile>>["config"],
) {
  try {
    const { staleFiles } = await compareRecognitionOutputs(root, ledgerPath, ledger, {
      summary: config.markdownSummary ?? "none",
      includeAutomationContributors: config.includeAutomationContributors ?? true,
    });
    return { status: staleFiles.length > 0 ? "drift" : "current", staleFiles } as const;
  } catch (error) {
    return {
      status: error instanceof RendererValidationError ? "invalidLedger" : "unreadable",
    } as const;
  }
}
