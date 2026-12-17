import {
  isReleaseSha256,
  MAX_RELEASE_REPORT_REPOSITORIES,
  MAX_RELEASE_REPORT_PRS,
} from "./release-report.js";
import { MAX_RELEASE_SCOPE_PRS } from "./release-scope.js";

export const RELEASE_WORK_SCHEMA = "clarissimi.release-work/v1";

export interface ReleaseBatchReceipt {
  readonly generation: string;
  readonly digest: string;
  readonly complete: boolean;
}

export interface ReleaseWork {
  readonly schemaVersion: typeof RELEASE_WORK_SCHEMA;
  readonly manifests: readonly string[];
  readonly fingerprint: string;
  readonly batches: readonly ReleaseBatchReceipt[];
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseReleaseWork(value: unknown): ReleaseWork | undefined {
  if (
    !record(value) ||
    value.schemaVersion !== RELEASE_WORK_SCHEMA ||
    !isReleaseSha256(value.fingerprint) ||
    !Array.isArray(value.manifests) ||
    !value.manifests.length ||
    value.manifests.length > MAX_RELEASE_REPORT_REPOSITORIES ||
    !Array.isArray(value.batches) ||
    value.batches.length > Math.ceil(MAX_RELEASE_REPORT_PRS / MAX_RELEASE_SCOPE_PRS)
  )
    return undefined;
  const manifests: string[] = [];
  for (const path of value.manifests as unknown[]) {
    if (typeof path !== "string" || !path.trim()) return undefined;
    manifests.push(path);
  }
  const batches: ReleaseBatchReceipt[] = [];
  for (const item of value.batches as unknown[]) {
    if (
      !record(item) ||
      typeof item.generation !== "string" ||
      !/^[a-f0-9]{32}$/.test(item.generation) ||
      !isReleaseSha256(item.digest) ||
      typeof item.complete !== "boolean"
    )
      return undefined;
    batches.push({ generation: item.generation, digest: item.digest, complete: item.complete });
  }
  return { schemaVersion: RELEASE_WORK_SCHEMA, manifests, fingerprint: value.fingerprint, batches };
}
