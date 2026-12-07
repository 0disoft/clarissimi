import type { EvidenceRef } from "./types.js";

export const CONFIRMED_PLAN_PROGRESS_SCHEMA = "clarissimi.confirmed-release-plan-progress/v1";

const candidateRoles = ["author", "reviewer", "issue_reporter"] as const;
type CandidateRole = (typeof candidateRoles)[number];

export interface ReleasePlanCandidate {
  readonly accountId: string;
  readonly login: string;
  readonly roles: readonly CandidateRole[];
  readonly evidenceRefs: readonly EvidenceRef[];
  readonly selectionToken: string;
}

export interface CompletedReleasePlanLookup {
  readonly repository: string;
  readonly pullRequestNumber: number;
  readonly candidates: readonly ReleasePlanCandidate[];
}

export function parseConfirmedPlanProgress(
  value: unknown,
  fingerprint: string,
  selected: ReadonlyMap<string, readonly number[]>,
): CompletedReleasePlanLookup[] | undefined {
  if (
    !isRecord(value) ||
    value.schemaVersion !== CONFIRMED_PLAN_PROGRESS_SCHEMA ||
    value.fingerprint !== fingerprint ||
    !Array.isArray(value.completed)
  )
    return undefined;
  const seen = new Map<string, Set<number>>();
  const completed: CompletedReleasePlanLookup[] = [];
  for (const entry of value.completed as unknown[]) {
    if (
      !isRecord(entry) ||
      typeof entry.repository !== "string" ||
      typeof entry.pullRequestNumber !== "number" ||
      !selected.get(entry.repository)?.includes(entry.pullRequestNumber)
    )
      return undefined;
    const { repository, pullRequestNumber } = entry;
    const numbers = seen.get(repository) ?? new Set<number>();
    if (numbers.has(pullRequestNumber)) return undefined;
    const candidates = parseCandidates(entry.candidates, `${repository}#${pullRequestNumber}:`);
    if (candidates === undefined) return undefined;
    numbers.add(pullRequestNumber);
    seen.set(repository, numbers);
    completed.push({ repository, pullRequestNumber, candidates });
  }
  return completed;
}

function parseCandidates(value: unknown, tokenPrefix: string): ReleasePlanCandidate[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const candidates: ReleasePlanCandidate[] = [];
  const accounts = new Set<string>();
  let authors = 0;
  for (const entry of value as unknown[]) {
    if (
      !isRecord(entry) ||
      !isSingleLine(entry.accountId) ||
      !isSingleLine(entry.login) ||
      accounts.has(entry.accountId) ||
      typeof entry.selectionToken !== "string" ||
      entry.selectionToken.length !== tokenPrefix.length + 64 ||
      !entry.selectionToken.startsWith(tokenPrefix) ||
      !/^[a-f0-9]{64}$/.test(entry.selectionToken.slice(tokenPrefix.length)) ||
      !Array.isArray(entry.roles) ||
      entry.roles.length === 0
    )
      return undefined;
    const roles = new Set<CandidateRole>();
    for (const role of entry.roles as unknown[]) {
      const valid = candidateRoles.find((candidate) => candidate === role);
      if (valid === undefined || roles.has(valid)) return undefined;
      roles.add(valid);
    }
    if (roles.has("author")) {
      if (roles.size !== 1) return undefined;
      authors += 1;
    }
    const evidenceRefs = parseEvidenceRefs(entry.evidenceRefs);
    if (evidenceRefs === undefined) return undefined;
    accounts.add(entry.accountId);
    candidates.push({
      accountId: entry.accountId,
      login: entry.login,
      roles: [...roles],
      evidenceRefs,
      selectionToken: entry.selectionToken,
    });
  }
  return authors === 1 ? candidates : undefined;
}

function parseEvidenceRefs(value: unknown): EvidenceRef[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const refs: EvidenceRef[] = [];
  for (const ref of value as unknown[]) {
    if (
      !isRecord(ref) ||
      (ref.kind !== "pull_request" && ref.kind !== "issue" && ref.kind !== "review") ||
      !isSingleLine(ref.id) ||
      !isSingleLine(ref.url) ||
      (ref.title !== undefined && !isSingleLine(ref.title)) ||
      ref.excerpt !== undefined
    )
      return undefined;
    const url = URL.parse(ref.url);
    if (
      url === null ||
      url.origin !== "https://github.com" ||
      url.username ||
      url.password ||
      url.search
    )
      return undefined;
    refs.push({
      kind: ref.kind,
      id: ref.id,
      url: ref.url,
      ...(ref.title === undefined ? {} : { title: ref.title }),
    });
  }
  return refs;
}

function isSingleLine(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim().length > 0 && !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(value)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
