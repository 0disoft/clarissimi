import { createHash } from "node:crypto";
import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, relative, sep } from "node:path";

import { ProposalBranchWriterError, assertOwnedStagedPath } from "./branch-writer-support.js";
import type { ProposalStagedFile } from "./staging.js";

export async function readVerifiedStagedFile(stagedOutputDir: string, file: ProposalStagedFile) {
  const content = await readFile(join(stagedOutputDir, file.path));
  if (createHash("sha256").update(content).digest("hex") !== file.sha256) {
    throw new ProposalBranchWriterError(
      "staged_file_hash_mismatch",
      `Staged file hash does not match manifest for ${file.path}.`,
    );
  }
  if (content.byteLength !== file.bytes) {
    throw new ProposalBranchWriterError(
      "staged_file_size_mismatch",
      `Staged file byte count does not match manifest for ${file.path}.`,
    );
  }
  return content;
}

export async function writeStagedRepositoryFiles(input: {
  readonly repositoryDir: string;
  readonly stagedOutputDir: string;
  readonly manifest: { readonly files: readonly ProposalStagedFile[] };
}): Promise<void> {
  for (const file of input.manifest.files) {
    assertOwnedStagedPath(file);
    await assertSafeRepositoryOutputPath(input.repositoryDir, file.path);
    const content = await readVerifiedStagedFile(input.stagedOutputDir, file);
    const destination = join(input.repositoryDir, file.path);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, content);
  }
}

export async function assertSafeRepositoryOutputPath(
  repositoryDir: string,
  path: string,
): Promise<void> {
  const repositoryRoot = await realpath(repositoryDir);
  let currentPath = repositoryRoot;

  for (const segment of normalize(path).split(sep)) {
    currentPath = join(currentPath, segment);

    try {
      const stats = await lstat(currentPath);
      if (stats.isSymbolicLink() || (stats.isFile() && stats.nlink > 1)) {
        throw unsafeRepositoryOutputPathError();
      }

      const resolvedPath = await realpath(currentPath);
      const relativePath = relative(repositoryRoot, resolvedPath);
      if (
        relativePath === ".." ||
        relativePath.startsWith(`..${sep}`) ||
        isAbsolute(relativePath)
      ) {
        throw unsafeRepositoryOutputPathError();
      }
    } catch (error) {
      if (isNodeError(error) && error.code === "ENOENT") {
        continue;
      }

      throw error;
    }
  }
}

function unsafeRepositoryOutputPathError(): ProposalBranchWriterError {
  return new ProposalBranchWriterError(
    "unsafe_repository_output_path",
    "Proposal output paths must not traverse symbolic links, junctions, hard links, or the repository boundary.",
  );
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
