import { dirname, join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  MAX_RELEASE_REPORT_PRS,
  RANGE_CONFIRMATION_SCHEMA,
  parseReleaseScope,
  parseReleaseScopeConfirmation,
} from "@clarissimi/schemas";

import { CliUsageError } from "./args.js";
import { canonicalFilePath, resolveFromCwd, type CliIo } from "./io.js";
import { pathKey } from "./paths.js";
import { contentSha256 } from "./progress-files.js";
import { readRangeInput } from "./release-range-files.js";
import { readBoundedReleaseJson, type ReleaseRepository } from "./release-scope.js";

type RepositorySelection = { readonly root: string; readonly pullRequests: Set<number> };

export async function readConfirmedSelection(
  io: CliIo,
  inputs: readonly string[],
  captureManifestDigests = false,
) {
  const seenInputs = new Set<string>();
  const checkouts = new Map<string, string>();
  const selections = new Map<string, RepositorySelection>();
  const confirmations = [];
  const manifests = [];
  const parts = new Map<string, { scopePath: string; repository: ReleaseRepository }>();
  let total = 0;
  for (const input of inputs) {
    const requested = resolveFromCwd(io.cwd, input);
    const { bytes, value } = await readRangeInput(
      requested,
      "Confirmation",
      RANGE_CONFIRMATION_SCHEMA,
    );
    const path = await canonicalFilePath(requested);
    if (seenInputs.has(pathKey(path))) continue;
    seenInputs.add(pathKey(path));
    const confirmed = parseReleaseScopeConfirmation(value);
    if (confirmed === undefined)
      throw new CliUsageError(
        "Use a consistent release scope or release range confirmation manifest.",
      );
    const { scopes, ...coverage } = confirmed;
    confirmations.push(coverage);
    if (captureManifestDigests) manifests.push({ path, sha256: contentSha256(bytes) });
    const repository = confirmed.repository;
    for (const part of scopes) {
      const partPath = join(dirname(path), part.file);
      const { value: partDocument } = await readBoundedReleaseJson(
        partPath,
        "Confirmed scope part",
      );
      const scope = parseReleaseScope(partDocument, {
        requirePullRequests: true,
        singleRepository: true,
        isPathAllowed: (path) => !path.includes("://") && !/[\r\n\0]/.test(path),
      });
      const entry = scope.ok ? scope.repositories[0] : undefined;
      const expected = new Set(part.pullRequests);
      if (
        entry === undefined ||
        entry.repository !== repository ||
        entry.pullRequests.length !== expected.size ||
        !entry.pullRequests.every((number) => expected.has(number)) ||
        canonicalJsonSha256(partDocument) !== part.scopeSha256
      )
        throw new CliUsageError(
          "A confirmed scope part does not match its manifest or recorded SHA-256.",
        );

      const checkout = resolveFromCwd(dirname(partPath), entry.path);
      const root = await canonicalFilePath(checkout).catch(() => checkout);
      parts.set(pathKey(partPath), {
        scopePath: partPath,
        repository: { root, repository, pullRequests: entry.pullRequests },
      });
      const existing = selections.get(repository);
      const owner = checkouts.get(pathKey(root));
      if (
        (existing !== undefined && pathKey(existing.root) !== pathKey(root)) ||
        (owner !== undefined && owner !== repository)
      )
        throw new CliUsageError("Each GitHub repository must map to one distinct local checkout.");
      checkouts.set(pathKey(root), repository);
      const selection = existing ?? { root, pullRequests: new Set<number>() };
      for (const number of entry.pullRequests) {
        if (!selection.pullRequests.has(number)) total += 1;
        selection.pullRequests.add(number);
      }
      if (total > MAX_RELEASE_REPORT_PRS)
        throw new CliUsageError(
          "An aggregate report supports at most 1,000 distinct repository PRs.",
        );
      selections.set(repository, selection);
    }
  }
  const repositories = [...selections.keys()].sort().map((repository) => {
    const { root, pullRequests } = selections.get(repository)!;
    return {
      root,
      repository,
      pullRequests: [...pullRequests].sort((left, right) => left - right),
    };
  });
  return { confirmations, manifests, repositories, parts: [...parts.values()] };
}
