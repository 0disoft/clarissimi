import { isReleaseSha256, MAX_RELEASE_REPORT_REPOSITORIES } from "./release-report.js";
import { isGitHubRepository } from "./release-scope.js";

export const RELEASE_HANDOFF_SCHEMA = "clarissimi.release-handoff/v1";

export interface ReleaseHandoffPolicies {
  readonly baselineSha256: string | null;
  readonly requireComparable: boolean;
  readonly requireConfirmedCoverage: boolean;
}

export interface ReleaseHandoffManifest {
  readonly schemaVersion: typeof RELEASE_HANDOFF_SCHEMA;
  readonly status: "complete" | "partial";
  readonly reportSha256: string;
  readonly acknowledgmentsSha256: string;
  readonly scopes: readonly { readonly repository: string; readonly scopeSha256: string }[];
  readonly policies: ReleaseHandoffPolicies;
  readonly verification: {
    readonly baselineComparison: "unchanged" | "changed" | "partial" | null;
    readonly baselineDigest: "matched" | null;
    readonly comparability: "pass" | null;
    readonly currentCoverage: "complete" | "partial" | "unknown";
  };
}

export function parseReleaseHandoffManifest(value: unknown): ReleaseHandoffManifest | undefined {
  if (
    !isRecord(value) ||
    value.schemaVersion !== RELEASE_HANDOFF_SCHEMA ||
    (value.status !== "complete" && value.status !== "partial") ||
    !isReleaseSha256(value.reportSha256) ||
    !isReleaseSha256(value.acknowledgmentsSha256) ||
    !Array.isArray(value.scopes) ||
    value.scopes.length > MAX_RELEASE_REPORT_REPOSITORIES ||
    !isRecord(value.policies) ||
    !isRecord(value.verification)
  )
    return undefined;
  const { baselineSha256, requireComparable, requireConfirmedCoverage } = value.policies;
  const { baselineComparison, baselineDigest, comparability, currentCoverage } = value.verification;
  const expectedBaselineDigest = baselineSha256 === null ? null : "matched";
  const expectedComparability = requireComparable === true ? "pass" : null;
  if (
    (baselineSha256 !== null && !isReleaseSha256(baselineSha256)) ||
    typeof requireComparable !== "boolean" ||
    typeof requireConfirmedCoverage !== "boolean" ||
    (baselineComparison !== null &&
      baselineComparison !== "unchanged" &&
      baselineComparison !== "changed" &&
      baselineComparison !== "partial") ||
    baselineDigest !== expectedBaselineDigest ||
    comparability !== expectedComparability ||
    ((baselineSha256 !== null || requireComparable) && baselineComparison === null) ||
    (currentCoverage !== "complete" &&
      currentCoverage !== "partial" &&
      currentCoverage !== "unknown") ||
    (requireConfirmedCoverage && currentCoverage !== "complete")
  )
    return undefined;

  const scopes: ReleaseHandoffManifest["scopes"][number][] = [];
  const seen = new Set<string>();
  for (const entry of value.scopes as unknown[]) {
    if (
      !isRecord(entry) ||
      !isGitHubRepository(entry.repository) ||
      entry.repository !== entry.repository.toLowerCase() ||
      !isReleaseSha256(entry.scopeSha256) ||
      seen.has(entry.repository)
    )
      return undefined;
    seen.add(entry.repository);
    scopes.push({ repository: entry.repository, scopeSha256: entry.scopeSha256 });
  }

  return {
    schemaVersion: RELEASE_HANDOFF_SCHEMA,
    status: value.status,
    reportSha256: value.reportSha256,
    acknowledgmentsSha256: value.acknowledgmentsSha256,
    scopes,
    policies: { baselineSha256, requireComparable, requireConfirmedCoverage },
    verification: {
      baselineComparison,
      baselineDigest: expectedBaselineDigest,
      comparability: expectedComparability,
      currentCoverage,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
