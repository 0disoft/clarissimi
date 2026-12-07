import { constants } from "node:fs";
import { open } from "node:fs/promises";

const MAX_ACTION_JSON_BYTES = 32 * 1024 * 1024;

export async function readActionJsonFile(
  path: string,
  maxBytes = MAX_ACTION_JSON_BYTES,
): Promise<unknown> {
  return parseActionJson(await readActionInputBytes(path, maxBytes));
}

export function parseActionJson(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")) as unknown;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    // V8 can include input excerpts. Retain only its numeric location suffix.
    const location = /\(line ([1-9]\d*) column ([1-9]\d*)\)$/.exec(error.message);
    const detail = location === null ? "" : ` at line ${location[1]}, column ${location[2]}`;
    throw new SyntaxError(`Invalid JSON in Action input${detail}.`);
  }
}

export async function readActionInputBytes(
  path: string,
  maxBytes = MAX_ACTION_JSON_BYTES,
): Promise<Buffer> {
  const { file, size } = await openActionInputFile(path, maxBytes);
  try {
    // Read at most the checked size plus one byte so growth cannot bypass the bound.
    const buffer = Buffer.alloc(size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await file.read(buffer, offset, buffer.length - offset, offset);
      if (bytesRead === 0) return buffer.subarray(0, offset);
      offset += bytesRead;
    }
    throw new Error("Action JSON input grew while being read.");
  } finally {
    await file.close();
  }
}

export async function* readActionInputChunks(path: string): AsyncIterable<Uint8Array> {
  const { file, size } = await openActionInputFile(path, MAX_ACTION_JSON_BYTES);
  try {
    let bytes = 0;
    for await (const chunk of file.createReadStream({ autoClose: false, end: size })) {
      bytes += chunk.length;
      if (bytes > size) throw new Error("Action JSON input grew while being read.");
      yield chunk;
    }
  } finally {
    await file.close();
  }
}

async function openActionInputFile(path: string, maxBytes: number) {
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
    return { file, size: info.size };
  } catch (error) {
    await file.close();
    throw error;
  }
}
