import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  MAX_RELEASE_REVIEW_COMMITS,
  RANGE_REVIEW_SCHEMA,
  type ReleaseReviewCommit,
} from "@clarissimi/schemas";
import { CliUsageError } from "./args.js";
import { readBoundedReleaseJson } from "./release-scope.js";

export const RANGE_BYTES = 4 * 1024 * 1024;

export function withRangeDigest(document: object) {
  return { ...document, rangeSha256: canonicalJsonSha256(document) };
}

export function verifyRangeDigest(value: unknown) {
  if (value !== null && typeof value === "object" && "rangeSha256" in value) {
    const { rangeSha256, ...document } = value;
    if (rangeSha256 === canonicalJsonSha256(document)) return;
  }
  throw new CliUsageError(
    "Release range contents or segment order changed. Use the original manifest or start a new range.",
  );
}

export async function readRangeInput(path: string, label: string, schema: string) {
  const input = await readBoundedReleaseJson(path, label, RANGE_BYTES);
  const { value } = input;
  const segmented =
    value !== null &&
    typeof value === "object" &&
    "schemaVersion" in value &&
    value.schemaVersion === schema;
  if (segmented) verifyRangeDigest(value);
  else if (input.bytes.length > 256 * 1024) throw new CliUsageError(`${label} exceeds 256 KiB.`);
  return { ...input, segmented };
}

export function rangeReview({
  commits,
  ...metadata
}: {
  commits: readonly ReleaseReviewCommit[];
  repository: string;
  scopes: readonly unknown[];
  comparison: object;
  base: object;
  head: object;
}) {
  const segments = [];
  for (let offset = 0; offset < commits.length; offset += MAX_RELEASE_REVIEW_COMMITS)
    segments.push({ offset, commits: commits.slice(offset, offset + MAX_RELEASE_REVIEW_COMMITS) });
  return withRangeDigest({ ...metadata, schemaVersion: RANGE_REVIEW_SCHEMA, segments });
}
