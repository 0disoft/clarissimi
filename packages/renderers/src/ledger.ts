import { canPublishAssessment, findUnsafeRepositoryAssessmentFields } from "@clarissimi/core";
import type { ContributionAssessment } from "@clarissimi/schemas";

import { RendererValidationError, type PublicContributionRecord } from "./types.js";
import { copyClaimEvidenceLinks } from "./claim-evidence.js";

export function toPublicContributionRecord(value: unknown): PublicContributionRecord {
  return normalizePublicContributionRecord(value, true);
}

function normalizePublicContributionRecord(
  value: unknown,
  enforceRepositorySafety: boolean,
): PublicContributionRecord {
  const result = canPublishAssessment(normalizeLegacyMergedAt(value));

  if (!result.ok) {
    throw new RendererValidationError(
      "Only valid approved assessments can be rendered as public contribution records.",
      result.issues,
    );
  }

  const record = sanitizePublicContributionRecord(result.value.assessment);
  if (enforceRepositorySafety) {
    assertRepositorySafePublicRecord(record);
  }
  return record;
}

export function assertRepositorySafePublicRecord(record: PublicContributionRecord): void {
  const issues = findUnsafeRepositoryAssessmentFields(record);
  if (issues.length > 0) {
    throw new RendererValidationError(
      "Assessment contains unsafe repository-visible text.",
      issues,
    );
  }
}

function normalizeLegacyMergedAt(value: unknown): unknown {
  if (!isRecord(value) || !isRecord(value.source)) {
    return value;
  }

  const mergedAt = value.source.mergedAt;
  if (typeof mergedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(mergedAt)) {
    return value;
  }

  const parsed = new Date(mergedAt);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  const canonical = parsed.toISOString();
  if (canonical !== mergedAt.replace(/Z$/, ".000Z")) {
    return value;
  }

  return {
    ...value,
    source: {
      ...value.source,
      mergedAt: canonical,
    },
  };
}

export function toPublicContributionRecords(
  values: readonly unknown[],
): readonly PublicContributionRecord[] {
  return values.map(toPublicContributionRecord);
}

export function appendPublicContributionRecord(
  existingValues: readonly unknown[],
  nextValue: unknown,
): readonly PublicContributionRecord[] {
  return IndexedContributionLedger.fromValues(existingValues).append([nextValue]);
}

export function assertUniqueContributionRecords(
  records: readonly PublicContributionRecord[],
): void {
  indexContributionRecords(records);
}

function indexContributionRecords(
  records: readonly PublicContributionRecord[],
): Map<string, number> {
  const seen = new Map<string, number>();

  records.forEach((record, index) => {
    const key = contributionIdentityKey(record);
    const firstIndex = seen.get(key);
    if (firstIndex !== undefined) {
      throw duplicateRecords(index, firstIndex);
    }

    seen.set(key, index);
  });
  return seen;
}

function duplicateRecords(index: number, firstIndex: number): RendererValidationError {
  return new RendererValidationError("Ledger contains duplicate contribution records.", [
    {
      path: `$[${index}].source`,
      code: "duplicate_source",
      message:
        "Ledger records must be unique for contributor platform, contributor id, repository, event, and pull request number.",
    },
    {
      path: `$[${firstIndex}].source`,
      code: "duplicate_source_original",
      message: "This earlier ledger record has the same contribution identity.",
    },
  ]);
}

export class IndexedContributionLedger {
  private constructor(
    readonly records: readonly PublicContributionRecord[],
    private readonly identities: ReadonlyMap<string, number>,
    private readonly repositorySafe: boolean,
  ) {}

  static parse(input: string): IndexedContributionLedger {
    const records = parseContributionsJsonl(input);
    return new IndexedContributionLedger(records, indexContributionRecords(records), false);
  }

  static fromValues(values: readonly unknown[]): IndexedContributionLedger {
    const records = toPublicContributionRecords(values);
    return new IndexedContributionLedger(records, indexContributionRecords(records), true);
  }

  has(value: Pick<PublicContributionRecord, "contributor" | "source">): boolean {
    return this.identities.has(contributionIdentityKey(value));
  }

  append(
    values: readonly unknown[],
    duplicateDiagnostics: "append" | "indexed" = "append",
  ): readonly PublicContributionRecord[] {
    if (!this.repositorySafe) this.records.forEach(assertRepositorySafePublicRecord);
    if (values.length === 0) return this.records;
    const added = new Map<string, number>();
    return [
      ...this.records,
      ...values.map((value, index) => {
        const record = toPublicContributionRecord(value);
        const key = contributionIdentityKey(record);
        const recordIndex = this.records.length + index;
        const originalIndex = this.identities.get(key) ?? added.get(key);
        if (originalIndex !== undefined) {
          if (duplicateDiagnostics === "indexed")
            throw duplicateRecords(recordIndex, originalIndex);
          throw new RendererValidationError("Contribution already exists in the selected ledger.", [
            {
              path: "$.source",
              code: "duplicate_source",
              message:
                "A contribution from this contributor and merged pull request is already recorded.",
            },
          ]);
        }
        added.set(key, recordIndex);
        return record;
      }),
    ];
  }
}

export function renderContributionsJsonl(values: readonly unknown[]): string {
  const records = toPublicContributionRecords(values);
  return renderPublicContributionRecordsJsonl(records);
}

export function renderPublicContributionRecordsJsonl(
  records: readonly PublicContributionRecord[],
): string {
  if (records.length === 0) {
    return "";
  }

  return `${records.map((record) => stableStringify(record)).join("\n")}\n`;
}

function sanitizePublicContributionRecord(
  assessment: ContributionAssessment,
): PublicContributionRecord {
  return {
    schemaVersion: assessment.schemaVersion,
    contributor: {
      platform: assessment.contributor.platform,
      id: assessment.contributor.id,
      login: assessment.contributor.login,
      profileUrl: assessment.contributor.profileUrl,
      ...(assessment.contributor.kind === undefined ? {} : { kind: assessment.contributor.kind }),
    },
    contributionType: assessment.contributionType,
    affectedArea: assessment.affectedArea,
    impactLevel: assessment.impactLevel,
    evidenceSummary: assessment.evidenceSummary,
    evidenceRefs: assessment.evidenceRefs.map((ref) => ({
      kind: ref.kind,
      id: ref.id,
      ...(ref.url === undefined ? {} : { url: ref.url }),
      ...(ref.title === undefined ? {} : { title: ref.title }),
    })),
    ...copyClaimEvidenceLinks(assessment),
    suggestedBadge: assessment.suggestedBadge,
    publicRecognitionText: assessment.publicRecognitionText,
    confidence: assessment.confidence,
    maintainerApprovalStatus: assessment.maintainerApprovalStatus,
    source: {
      repository: assessment.source.repository,
      event: assessment.source.event,
      pullRequestNumber: assessment.source.pullRequestNumber,
      ...(assessment.source.mergedAt === undefined ? {} : { mergedAt: assessment.source.mergedAt }),
    },
  };
}

export function parseContributionsJsonl(input: string): readonly PublicContributionRecord[] {
  const records: PublicContributionRecord[] = [];

  const text = input.replace(/^\uFEFF/, "");
  text.split(/\r?\n/).forEach((line, index) => {
    if (line.trim().length === 0) {
      return;
    }

    const lineNumber = index + 1;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      throw new RendererValidationError(
        `Ledger JSONL contains invalid JSON on line ${lineNumber}.`,
        [
          {
            path: `$[${index}]`,
            code: "invalid_json",
            message: `Ledger line ${lineNumber} must be valid JSON.`,
          },
        ],
      );
    }

    try {
      records.push(normalizePublicContributionRecord(parsed, false));
    } catch (error) {
      if (!(error instanceof RendererValidationError)) {
        throw error;
      }
      const field = error.issues[0]?.path;
      throw new RendererValidationError(
        `Ledger record on line ${lineNumber} is invalid${field === undefined ? "" : ` at ${field}`}. ${error.message}`,
        error.issues,
      );
    }
  });

  return records;
}

export function stableStringify(value: unknown): string {
  return JSON.stringify(sortJsonValue(value));
}

export function contributionIdentityKey(
  record: Pick<PublicContributionRecord, "contributor" | "source">,
): string {
  return [
    record.contributor.platform,
    record.contributor.id,
    record.source.repository.toLowerCase(),
    record.source.event,
    String(record.source.pullRequestNumber),
  ].join("\0");
}

export function renderPrettyJson(value: unknown): string {
  return `${JSON.stringify(sortJsonValue(value), null, 2)}\n`;
}

function sortJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonValue);
  }

  if (isRecord(value)) {
    const sorted: Record<string, unknown> = {};
    Object.keys(value)
      .sort()
      .forEach((key) => {
        sorted[key] = sortJsonValue(value[key]);
      });
    return sorted;
  }

  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
