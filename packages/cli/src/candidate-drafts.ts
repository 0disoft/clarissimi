import { createHash } from "node:crypto";
import { lstat } from "node:fs/promises";

import type { GitHubContributorCandidate } from "@clarissimi/github";
import { draftReviewFilename, renderDraftReviewJson } from "@clarissimi/renderers";
import {
  ASSESSMENT_SCHEMA_VERSION,
  type ClaimEvidenceLink,
  type ContributionAssessment,
  type ContributorIdentity,
  type EvidenceRef,
  type RecognitionSource,
} from "@clarissimi/schemas";

import { ExclusiveFileExistsError, writeTextFileExclusive } from "./io.js";

export function prepareCandidateDraft(
  candidate: GitHubContributorCandidate,
  source: RecognitionSource,
): { filename: string; content: string } {
  const pr = `PR #${source.pullRequestNumber}`;
  const claims = candidate.roles.flatMap((role): ClaimEvidenceLink[] => {
    const review = role === "reviewer";
    const evidenceRefIndexes = candidate.evidenceRefs.flatMap((ref, index) =>
      ref.kind === (review ? "review" : "issue") ? [index] : [],
    );
    return [
      {
        field: "evidenceSummary",
        text: review
          ? `GitHub records review activity by this account on ${pr}.`
          : `GitHub lists this account as the author of an issue linked to ${pr}.`,
        evidenceRefIndexes,
      },
      {
        field: "publicRecognitionText",
        text: review ? `Helped review ${pr}.` : `Reported an issue linked to ${pr}.`,
        evidenceRefIndexes,
      },
    ];
  });
  return prepareEvidenceDraft(candidate.contributor, source, candidate.evidenceRefs, claims);
}

export function prepareLinkedDraft(
  contributor: ContributorIdentity,
  source: RecognitionSource,
  ref: EvidenceRef,
) {
  const label = ref.kind === "issue" ? "issue" : "PR";
  const link = `${label} #${ref.id}`;
  return prepareEvidenceDraft(
    contributor,
    source,
    [ref],
    [
      {
        field: "evidenceSummary",
        text: `GitHub lists this account as the author of ${link}. A maintainer linked it to PR #${source.pullRequestNumber}.`,
        evidenceRefIndexes: [0],
      },
      {
        field: "publicRecognitionText",
        text: `Thank you for contributing ${link} in connection with PR #${source.pullRequestNumber}.`,
        evidenceRefIndexes: [0],
      },
    ],
  );
}

function prepareEvidenceDraft(
  contributor: ContributorIdentity,
  source: RecognitionSource,
  evidenceRefs: readonly EvidenceRef[],
  claims: ClaimEvidenceLink[],
) {
  const pr = `PR #${source.pullRequestNumber}`;
  const text = (field: ClaimEvidenceLink["field"]) =>
    claims
      .filter((claim) => claim.field === field)
      .map((claim) => claim.text)
      .join(" ");
  const assessment: ContributionAssessment = {
    schemaVersion: ASSESSMENT_SCHEMA_VERSION,
    contributor,
    contributionType: "other",
    affectedArea: pr,
    impactLevel: "low",
    evidenceSummary: text("evidenceSummary"),
    evidenceRefs,
    claimEvidenceLinks: claims,
    suggestedBadge: "Contributor",
    publicRecognitionText: text("publicRecognitionText"),
    confidence: 0,
    maintainerApprovalStatus: "draft",
    source,
  };
  return {
    filename: candidateDraftFilename(assessment),
    content: renderDraftReviewJson(assessment),
  };
}

export function candidateDraftFilename(assessment: ContributionAssessment): string {
  const { source, contributor } = assessment;
  const repository = source.repository.toLowerCase();
  const accountKey = createHash("sha256")
    .update(JSON.stringify([repository, contributor.id]))
    .digest("hex");
  const sourceFilename = draftReviewFilename({ ...assessment, source: { ...source, repository } });
  return `${sourceFilename.slice(0, -5)}-candidate-${accountKey}.json`;
}

export async function writeCandidateDrafts(
  drafts: readonly { path: string; content: string }[],
  stagedDraftPaths: string[],
): Promise<void> {
  for (const { path } of drafts) {
    try {
      await lstat(path);
      throw new ExclusiveFileExistsError(path);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
  }
  for (const { path, content } of drafts) {
    await writeTextFileExclusive(path, content);
    stagedDraftPaths.push(path);
  }
}
