import { canonicalJsonSha256 } from "@clarissimi/core";
import type { ContributionType } from "@clarissimi/schemas";

import { compareDeterministically } from "./deterministic.js";
import type { ContributorRecognitionProfile, PublicContributionRecord } from "./types.js";

const DECISIONS_SCHEMA = "clarissimi.all-contributors-decisions/v1";
const REVIEW_SCHEMA = "clarissimi.all-contributors-review/v1";
export const ALL_CONTRIBUTORS_LOGIN_PATTERN = /^[A-Za-z0-9][A-Za-z0-9-]*(?:\[bot\])?$/i;
export const ALL_CONTRIBUTORS_REPOSITORY_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9_.-]*\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/;

// Standard keywords from the All Contributors specification's emoji key.
const STANDARD_TYPES = new Set([
  "audio",
  "a11y",
  "bug",
  "blog",
  "business",
  "code",
  "content",
  "data",
  "doc",
  "design",
  "example",
  "eventOrganizing",
  "financial",
  "fundingFinding",
  "ideas",
  "infra",
  "maintenance",
  "mentoring",
  "platform",
  "plugin",
  "projectManagement",
  "promotion",
  "question",
  "research",
  "review",
  "security",
  "tool",
  "translation",
  "test",
  "tutorial",
  "talk",
  "userTesting",
  "video",
]);

interface Decision {
  accountId: string;
  pullRequestNumber: number;
  contentSha256: string;
  type?: string;
  targetLogin?: string;
}

interface AccountMapping {
  mapped: Set<string>;
  unmapped: Set<ContributionType>;
  targets: Set<string>;
}

type ConflictReason =
  | "record_missing"
  | "record_changed"
  | "unknown_type"
  | "login_changed"
  | "invalid_login"
  | "ambiguous_login"
  | "missing_target"
  | "conflicting_target";

export interface AllContributorsEntryChange {
  action: "add" | "update";
  login: string;
  previousLogin?: string;
  contributionsAdded: readonly string[];
}

export class AllContributorsDecisionsError extends Error {}

export function planAllContributorsReview(input: {
  readonly repository: string | undefined;
  readonly records: readonly PublicContributionRecord[];
  readonly profiles: readonly ContributorRecognitionProfile[];
  readonly existingLogins: ReadonlySet<string>;
  readonly customTypes: unknown;
  readonly defaultMapping: Partial<Record<ContributionType, string>>;
  readonly decisions: unknown;
}) {
  const pending = readDecisions(input.decisions, input.repository);
  const currentLogins = new Map(
    input.profiles.map(({ contributor }) => [contributor.id, contributor.login]),
  );
  const accounts = new Map<string, AccountMapping>();
  const blocked = new Set<string>();
  const conflicts: { accountId: string; reason: ConflictReason; pullRequestNumber?: number }[] = [];
  const conflict = (accountId: string, reason: ConflictReason, pullRequestNumber?: number) => {
    blocked.add(accountId);
    conflicts.push({
      accountId,
      reason,
      ...(pullRequestNumber === undefined ? {} : { pullRequestNumber }),
    });
  };
  const records = [...input.records]
    .sort((a, b) => compareDeterministically(a.contributionType, b.contributionType))
    .map((record) => {
      const { id: accountId, login } = record.contributor;
      const { pullRequestNumber } = record.source;
      const key = recordKey(accountId, pullRequestNumber);
      const decision = pending.get(key);
      pending.delete(key);
      const contentSha256 = canonicalJsonSha256(record);
      let mappedType = input.defaultMapping[record.contributionType];
      const account = accounts.get(accountId) ?? {
        mapped: new Set<string>(),
        unmapped: new Set<ContributionType>(),
        targets: new Set<string>(),
      };
      accounts.set(accountId, account);
      if (decision !== undefined) {
        if (decision.contentSha256 !== contentSha256) {
          conflict(accountId, "record_changed", pullRequestNumber);
        } else if (
          decision.type !== undefined &&
          !isSupportedType(decision.type, input.customTypes)
        ) {
          conflict(accountId, "unknown_type", pullRequestNumber);
        } else if (
          decision.targetLogin !== undefined &&
          currentLogins.get(accountId)?.toLowerCase() !== login.toLowerCase()
        ) {
          conflict(accountId, "login_changed", pullRequestNumber);
        } else {
          mappedType = decision.type ?? mappedType;
          if (decision.targetLogin !== undefined)
            account.targets.add(decision.targetLogin.toLowerCase());
        }
      }
      if (mappedType === undefined) account.unmapped.add(record.contributionType);
      else account.mapped.add(mappedType);
      return {
        accountId,
        login,
        currentLogin: currentLogins.get(accountId)!,
        pullRequestNumber,
        contentSha256,
        contributionType: record.contributionType,
        publicRecognitionText: record.publicRecognitionText,
        mappedType: mappedType ?? null,
      };
    });
  for (const { accountId, pullRequestNumber } of pending.values()) {
    conflict(accountId, "record_missing", pullRequestNumber);
  }

  const owners = new Map<string, string[]>();
  for (const {
    contributor: { id, login },
  } of input.profiles) {
    const key = login.toLowerCase();
    const current = owners.get(key) ?? [];
    current.push(id);
    owners.set(key, current);
    if (!ALL_CONTRIBUTORS_LOGIN_PATTERN.test(login)) conflict(id, "invalid_login");
  }
  for (const ids of owners.values()) {
    if (ids.length > 1) for (const id of ids) conflict(id, "ambiguous_login");
  }
  const previousLogins = new Map<string, string>();
  const claimedTargets = new Map<string, string>();
  for (const {
    contributor: { id, login },
  } of input.profiles) {
    const { targets } = accounts.get(id)!;
    const current = login.toLowerCase();
    const target = targets.values().next().value;
    if (target === undefined) continue;
    if (
      targets.size > 1 ||
      (target !== current && (owners.has(target) || input.existingLogins.has(current)))
    ) {
      conflict(id, "conflicting_target");
    } else if (!input.existingLogins.has(target)) {
      conflict(id, "missing_target");
    } else {
      const previousClaim = claimedTargets.get(target);
      if (previousClaim !== undefined) {
        conflict(id, "conflicting_target");
        conflict(previousClaim, "conflicting_target");
      } else claimedTargets.set(target, id);
      previousLogins.set(id, target);
    }
  }
  return {
    accounts,
    blocked,
    previousLogins,
    report: { schemaVersion: REVIEW_SCHEMA, records, conflicts },
  };
}

function readDecisions(value: unknown, repository: string | undefined): Map<string, Decision> {
  const decisions = new Map<string, Decision>();
  if (value === undefined) return decisions;
  if (
    !isRecord(value) ||
    value.schemaVersion !== DECISIONS_SCHEMA ||
    typeof value.repository !== "string" ||
    !ALL_CONTRIBUTORS_REPOSITORY_PATTERN.test(value.repository) ||
    value.repository.toLowerCase() !== repository?.toLowerCase() ||
    !Array.isArray(value.decisions)
  ) {
    throw new AllContributorsDecisionsError(
      "Decisions must use clarissimi.all-contributors-decisions/v1 and match the selected repository.",
    );
  }
  for (const entry of value.decisions as unknown[]) {
    const decision = readDecision(entry);
    const key = recordKey(decision.accountId, decision.pullRequestNumber);
    if (decisions.has(key))
      throw new AllContributorsDecisionsError(
        "Only one decision is allowed for each ledger record.",
      );
    decisions.set(key, decision);
  }
  return decisions;
}

function readDecision(value: unknown): Decision {
  if (
    !isRecord(value) ||
    Object.keys(value).some(
      (key) =>
        !["accountId", "pullRequestNumber", "contentSha256", "type", "targetLogin"].includes(key),
    ) ||
    typeof value.accountId !== "string" ||
    value.accountId.trim() !== value.accountId ||
    value.accountId.length === 0 ||
    typeof value.pullRequestNumber !== "number" ||
    !Number.isSafeInteger(value.pullRequestNumber) ||
    value.pullRequestNumber < 1 ||
    typeof value.contentSha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.contentSha256) ||
    (value.type === undefined && value.targetLogin === undefined) ||
    (value.type !== undefined &&
      (typeof value.type !== "string" ||
        value.type.length === 0 ||
        value.type.trim() !== value.type)) ||
    (value.targetLogin !== undefined &&
      (typeof value.targetLogin !== "string" ||
        !ALL_CONTRIBUTORS_LOGIN_PATTERN.test(value.targetLogin)))
  ) {
    throw new AllContributorsDecisionsError(
      "Each decision needs an account ID, PR number, record SHA-256, and a type or target login.",
    );
  }
  return {
    accountId: value.accountId,
    pullRequestNumber: value.pullRequestNumber,
    contentSha256: value.contentSha256,
    ...(value.type === undefined ? {} : { type: value.type }),
    ...(value.targetLogin === undefined ? {} : { targetLogin: value.targetLogin }),
  };
}

function recordKey(accountId: string, pullRequestNumber: number): string {
  return JSON.stringify([accountId, pullRequestNumber]);
}

function isSupportedType(type: string, customTypes: unknown): boolean {
  return (
    STANDARD_TYPES.has(type) ||
    (isRecord(customTypes) && Object.hasOwn(customTypes, type) && isRecord(customTypes[type]))
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
