import { createHash } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";

import { CliUsageError } from "./args.js";

export const MAX_DRAFT_BYTES = 512 * 1024;

export function contentSha256(value: string | Uint8Array): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function assertRegularFile(path: string, maxBytes: number): Promise<boolean> {
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.nlink > 1 || info.size > maxBytes)
      throw new CliUsageError(
        "Progress and its drafts must be regular bounded files without extra links.",
      );
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}

export async function readRegularFile(path: string, maxBytes: number): Promise<string | undefined> {
  if (!(await assertRegularFile(path, maxBytes))) return undefined;
  const bytes = await readFile(path, "utf8");
  if (Buffer.byteLength(bytes) > maxBytes)
    throw new CliUsageError("Progress or draft exceeds its byte limit.");
  return bytes;
}

export function parseProgressJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliUsageError("Progress or saved draft is not valid JSON.");
  }
}
