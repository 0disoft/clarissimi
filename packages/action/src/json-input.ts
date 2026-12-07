import { constants } from "node:fs";
import { open } from "node:fs/promises";

const MAX_ACTION_JSON_BYTES = 32 * 1024 * 1024;

export async function readActionJsonFile(
  path: string,
  maxBytes = MAX_ACTION_JSON_BYTES,
): Promise<unknown> {
  const text = await readActionInputText(path, maxBytes);
  try {
    return JSON.parse(text.replace(/^\uFEFF/, "")) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // V8 can include input excerpts. Retain only its numeric location suffix.
    const location = /\(line ([1-9]\d*) column ([1-9]\d*)\)$/.exec(error.message);
    const detail = location === null ? "" : ` at line ${location[1]}, column ${location[2]}`;
    throw new SyntaxError(`Invalid JSON in Action input${detail}.`);
  }
}

export async function readActionInputText(
  path: string,
  maxBytes = MAX_ACTION_JSON_BYTES,
): Promise<string> {
  const file = await open(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > maxBytes) {
      throw new Error(
        maxBytes === MAX_ACTION_JSON_BYTES
          ? "Action JSON input must be a regular file of at most 32 MiB."
          : `Action input must be a regular file of at most ${maxBytes / 1024} KiB.`,
      );
    }

    // Read at most the checked size plus one byte so growth cannot bypass the bound.
    const buffer = Buffer.alloc(info.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) return buffer.toString("utf8", 0, offset);
      offset += bytesRead;
    }
    throw new Error("Action JSON input grew while being read.");
  } finally {
    await file.close();
  }
}
