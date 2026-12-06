import {
  validateClarissimiConfig,
  type ClarissimiConfig,
  type ValidationIssue,
} from "@clarissimi/schemas";
import { lstat, stat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { pathToFileURL } from "node:url";

import { fileExists, parseJsonText, readTextFile, resolveFromCwd } from "./io.js";

export type CliConfig = ClarissimiConfig;

export const DEFAULT_CONFIG_PATHS = ["clarissimi.config.ts", ".clarissimi/config.json"] as const;

export class CliConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliConfigError";
  }
}

export class StaticConfigRequiredError extends CliConfigError {}

export interface ConfigValidationResult {
  readonly ok: true;
  readonly path?: string;
  readonly config: CliConfig;
}

export async function validateConfigFile(
  cwd: string,
  requestedPath?: string,
  options: { allowTypeScript?: boolean } = {},
): Promise<ConfigValidationResult> {
  try {
    const path = requestedPath ?? (await resolveDefaultConfigPath(cwd));
    if (path === undefined) {
      return {
        ok: true,
        config: {},
      };
    }

    const resolvedPath = resolveFromCwd(cwd, path);
    if (options.allowTypeScript === false && isSupportedTypeScriptConfigPath(path)) {
      throw new StaticConfigRequiredError(
        "Workspace status does not execute TypeScript configuration.",
      );
    }

    if (!(await fileExists(resolvedPath))) {
      throw new CliConfigError(
        `Selected config file does not exist or is not a regular file: ${path}.`,
      );
    }

    const parsed = await loadConfigValue(path, resolvedPath);
    const result = validateClarissimiConfig(parsed);
    if (!result.ok) {
      throw new CliConfigError(
        `Invalid config in ${path}: ${formatConfigValidationIssue(result.issues[0])}`,
      );
    }

    return {
      ok: true,
      path,
      config: result.value,
    };
  } catch (error) {
    if (error instanceof CliConfigError) {
      throw error;
    }
    throw new CliConfigError(
      error instanceof Error ? error.message : "Clarissimi config could not be loaded.",
    );
  }
}

async function resolveDefaultConfigPath(cwd: string): Promise<string | undefined> {
  const existing = [];
  for (const path of DEFAULT_CONFIG_PATHS) {
    try {
      // Discover invalid entries too; file validation must not silently fall back to defaults.
      await lstat(resolveFromCwd(cwd, path));
      existing.push(path);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        (error.code !== "ENOENT" && error.code !== "ENOTDIR")
      ) {
        throw error;
      }
      await assertDefaultConfigParent(cwd, path);
    }
  }

  if (existing.length > 1) {
    throw new Error(
      `Multiple Clarissimi config files found (${existing.join(", ")}). Pass --config <path> to choose one.`,
    );
  }

  return existing[0];
}

async function assertDefaultConfigParent(cwd: string, path: string): Promise<void> {
  const parent = dirname(resolveFromCwd(cwd, path));
  try {
    await lstat(parent);
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return;
    }
    throw error;
  }

  try {
    if ((await stat(parent)).isDirectory()) {
      return;
    }
  } catch (error) {
    if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
      throw error;
    }
  }
  throw new CliConfigError(
    `Default config path ${path} has a parent that is not an existing directory. Restore its directory or link target, or pass --config <path> to select another config file.`,
  );
}

async function loadConfigValue(path: string, resolvedPath: string): Promise<unknown> {
  if (resolvedPath.endsWith(".json")) {
    return parseJsonText(await readTextFile(resolvedPath), path);
  }

  if (isSupportedTypeScriptConfigPath(path)) {
    return loadTypeScriptConfig(path, resolvedPath);
  }

  throw new Error(
    "Clarissimi config files must be clarissimi.config.ts or .clarissimi/config.json.",
  );
}

async function loadTypeScriptConfig(path: string, resolvedPath: string): Promise<unknown> {
  let module;
  try {
    module = await import(pathToFileURL(resolvedPath).href);
  } catch {
    throw new Error(`Failed to load TypeScript config ${path}.`);
  }

  if (!("default" in module)) {
    throw new Error(`TypeScript config ${path} must export a default config object.`);
  }

  return module.default;
}

function isSupportedTypeScriptConfigPath(path: string): boolean {
  return basename(path.replaceAll("\\", "/")) === "clarissimi.config.ts";
}

function formatConfigValidationIssue(issue: ValidationIssue | undefined): string {
  if (issue === undefined) {
    return "Clarissimi config is invalid.";
  }

  if (issue.path === "$" && issue.code === "expected_object") {
    return "Clarissimi config must be a JSON object.";
  }

  const field = issue.path.startsWith("$.") ? issue.path.slice(2) : issue.path;
  if (issue.code === "invalid_enum") {
    return `Config field ${field} has an unsupported value. ${issue.message}`;
  }

  if (issue.code === "empty_string") {
    return `Config field ${field} must be a non-empty string.`;
  }

  return `Config field ${field}: ${issue.message}`;
}
