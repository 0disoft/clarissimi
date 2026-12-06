import type { ContributionAssessment, DraftApprovalSnapshot } from "@clarissimi/schemas";

import { canonicalJsonSha256 } from "./canonical-json.js";

export function createDraftApprovalSnapshot(
  assessment: ContributionAssessment,
  recordedAt: string,
): DraftApprovalSnapshot {
  return {
    contentSha256: draftContentSha256(assessment),
    recordedAt,
  };
}

export type DraftApprovalSnapshotCheck = "valid" | "missing" | "mismatch" | "not_required";

export type ExternalDraftApprovalCheck = DraftApprovalSnapshotCheck | "auto_approval_unconfigured";

export function checkExternalDraftApproval(
  assessment: ContributionAssessment,
): ExternalDraftApprovalCheck {
  if (assessment.maintainerApprovalStatus === "auto_approved") {
    return "auto_approval_unconfigured";
  }
  return checkDraftApprovalSnapshot(assessment);
}

export function checkDraftApprovalSnapshot(
  assessment: ContributionAssessment,
): DraftApprovalSnapshotCheck {
  if (assessment.maintainerApprovalStatus !== "approved") {
    return "not_required";
  }
  if (assessment.approvalSnapshot === undefined) {
    return "missing";
  }
  return assessment.approvalSnapshot.contentSha256 === draftContentSha256(assessment)
    ? "valid"
    : "mismatch";
}

export function matchesDraftApprovalSnapshot(assessment: ContributionAssessment): boolean {
  return checkDraftApprovalSnapshot(assessment) !== "mismatch";
}

function draftContentSha256(assessment: ContributionAssessment): string {
  const content: Record<string, unknown> = { ...assessment };
  delete content.maintainerApprovalStatus;
  delete content.approvalSnapshot;
  return canonicalJsonSha256(content);
}
