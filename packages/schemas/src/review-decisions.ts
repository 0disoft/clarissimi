export const REVIEW_DECISIONS_SCHEMA = "clarissimi.review-decisions/v1";
export const DRAFT_DECISIONS = ["approve", "defer", "request_changes"] as const;
export type DraftDecision = (typeof DRAFT_DECISIONS)[number];

interface ReviewedDraft {
  readonly filename: string;
  readonly contentSha256: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseReviewDecisions(
  value: unknown,
  reviewed: readonly ReviewedDraft[],
): ReadonlyMap<string, DraftDecision> | undefined {
  if (
    !isRecord(value) ||
    value.schemaVersion !== REVIEW_DECISIONS_SCHEMA ||
    !Array.isArray(value.entries) ||
    value.entries.length !== reviewed.length
  )
    return undefined;
  const hashes = new Map(reviewed.map((entry) => [entry.filename, entry.contentSha256]));
  const decisions = new Map<string, DraftDecision>();
  for (const entry of value.entries as unknown[]) {
    if (
      !isRecord(entry) ||
      typeof entry.filename !== "string" ||
      typeof entry.contentSha256 !== "string" ||
      hashes.get(entry.filename) !== entry.contentSha256 ||
      decisions.has(entry.filename)
    )
      return undefined;
    const decision = DRAFT_DECISIONS.find((item) => item === entry.decision);
    if (!decision) return undefined;
    decisions.set(entry.filename, decision);
  }
  return decisions;
}
