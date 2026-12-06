import type { ContributionType } from "@clarissimi/schemas";

import {
  ALL_CONTRIBUTORS_LOGIN_PATTERN as LOGIN_PATTERN,
  ALL_CONTRIBUTORS_REPOSITORY_PATTERN as REPOSITORY_PATTERN,
  isRecord,
  planAllContributorsReview,
  type AllContributorsEntryChange,
} from "./all-contributors-review.js";
import {
  deriveContributorProfilesFromPublicRecords,
  filterDisplayedRecords,
} from "./contributors.js";
import type { IndexedContributionLedger } from "./ledger.js";

const TYPE_MAPPING: Partial<Record<ContributionType, string>> = {
  bug_fix: "code",
  bug_report: "bug",
  test: "test",
  documentation: "doc",
  security: "security",
  accessibility: "a11y",
  maintenance: "maintenance",
  translation: "translation",
  example: "example",
};

type ExistingEntry = Record<string, unknown> & {
  login: string;
  contributions: (string | { type: string })[];
};

export class AllContributorsConfigError extends Error {}
export class AllContributorsSelectionError extends Error {}

export function planAllContributorsExport(
  ledger: IndexedContributionLedger,
  input: unknown,
  options: {
    repository?: string;
    includeAutomationContributors: boolean;
    review?: { decisions?: unknown };
  },
) {
  const config = readConfig(input);
  const records = ledger.append([]);
  const repositories = new Map(
    records.map(({ source }) => [source.repository.toLowerCase(), source.repository]),
  );
  const configuredRepository =
    "projectOwner" in config ? `${config.projectOwner}/${config.projectName}` : undefined;
  if (options.repository !== undefined && !REPOSITORY_PATTERN.test(options.repository))
    throw new AllContributorsSelectionError("--repo must use owner/name format.");
  if (
    configuredRepository !== undefined &&
    options.repository !== undefined &&
    configuredRepository.toLowerCase() !== options.repository.toLowerCase()
  )
    throw new AllContributorsSelectionError("--repo must match the All Contributors project.");
  const repository =
    options.repository ??
    configuredRepository ??
    (repositories.size === 1 ? repositories.values().next().value : undefined);
  if (repository === undefined && repositories.size > 1)
    throw new AllContributorsSelectionError(
      "Select a repository with --repo for a multi-repository ledger.",
    );
  if (
    repository !== undefined &&
    repositories.size > 0 &&
    !repositories.has(repository.toLowerCase())
  )
    throw new AllContributorsSelectionError(
      "The selected repository has no records in this ledger.",
    );

  const displayed = filterDisplayedRecords(
    records.filter(({ source }) => source.repository.toLowerCase() === repository?.toLowerCase()),
    options,
  );
  const profiles = deriveContributorProfilesFromPublicRecords(displayed);
  const entries = [...config.contributors];
  const positions = new Map(entries.map((entry, index) => [entry.login.toLowerCase(), index]));
  const review =
    options.review === undefined
      ? undefined
      : planAllContributorsReview({
          repository,
          records: displayed,
          profiles,
          existingLogins: new Set(positions.keys()),
          customTypes: config.types,
          defaultMapping: TYPE_MAPPING,
          decisions: options.review.decisions,
        });
  const seen = new Set<string>();
  const changes: AllContributorsEntryChange[] = [];
  const unmapped: { login: string; contributionTypes: ContributionType[] }[] = [];
  let added = 0;
  let updated = 0;

  for (const { contributor, contributionTypes } of profiles) {
    const { login, id, profileUrl } = contributor;
    const key = login.toLowerCase();
    if (review?.blocked.has(id) === true) continue;
    if (!LOGIN_PATTERN.test(login) || seen.has(key))
      throw new AllContributorsSelectionError(
        "The ledger has an invalid or ambiguous contributor login.",
      );
    seen.add(key);
    const account = review?.accounts.get(id);
    const mapped =
      account === undefined
        ? [...new Set(contributionTypes.flatMap((type) => TYPE_MAPPING[type] ?? []))]
        : [...account.mapped];
    const unsupported =
      account === undefined
        ? contributionTypes.filter((type) => TYPE_MAPPING[type] === undefined)
        : [...account.unmapped];
    if (unsupported.length > 0) unmapped.push({ login, contributionTypes: unsupported });
    const previousKey = review?.previousLogins.get(id) ?? key;
    const rename = previousKey !== key;
    if (mapped.length === 0 && !rename) continue;

    const index = positions.get(previousKey);
    if (index === undefined) {
      entries.push({
        login,
        name: login,
        avatar_url: `https://avatars.githubusercontent.com/u/${encodeURIComponent(id)}?v=4`,
        profile: profileUrl,
        contributions: mapped,
      });
      added += 1;
      if (review !== undefined) changes.push({ action: "add", login, contributionsAdded: mapped });
    } else {
      const entry = entries[index]!;
      const currentTypes = new Set(
        entry.contributions.map((value) => (typeof value === "string" ? value : value.type)),
      );
      const additions = mapped.filter((type) => !currentTypes.has(type));
      if (additions.length === 0 && !rename) continue;
      entries[index] = {
        ...entry,
        ...(rename ? renameEntry(entry, login) : {}),
        contributions: [...entry.contributions, ...additions],
      };
      updated += 1;
      if (review !== undefined)
        changes.push({
          action: "update",
          login,
          ...(rename ? { previousLogin: entry.login } : {}),
          contributionsAdded: additions,
        });
    }
  }

  const [projectOwner, projectName] = repository?.split("/") ?? [];
  return {
    proposal: {
      ...(repository === undefined ? {} : { projectOwner, projectName }),
      ...config,
      contributors: entries,
    },
    repository: repository ?? null,
    mappedTypes: TYPE_MAPPING,
    unmapped,
    added,
    updated,
    contributors: entries.length,
    ...(review === undefined ? {} : { review: { ...review.report, changes } }),
  };
}

function renameEntry(entry: ExistingEntry, login: string) {
  const profile =
    typeof entry.profile === "string" ? entry.profile.toLowerCase().replace(/\/$/, "") : undefined;
  return {
    login,
    ...(profile === `https://github.com/${entry.login.toLowerCase()}`
      ? { profile: `https://github.com/${login}` }
      : {}),
  };
}

function readConfig(value: unknown): Record<string, unknown> & { contributors: ExistingEntry[] } {
  if (!isRecord(value))
    throw new AllContributorsConfigError("All Contributors configuration must be a JSON object.");
  if (
    ("repoType" in value && value.repoType !== "github") ||
    ("repoHost" in value &&
      (typeof value.repoHost !== "string" || !/^https:\/\/github\.com\/?$/i.test(value.repoHost)))
  )
    throw new AllContributorsConfigError("All Contributors export requires a github.com project.");
  if (
    ("projectOwner" in value || "projectName" in value) &&
    (typeof value.projectOwner !== "string" ||
      typeof value.projectName !== "string" ||
      !REPOSITORY_PATTERN.test(`${value.projectOwner}/${value.projectName}`))
  )
    throw new AllContributorsConfigError(
      "All Contributors projectOwner and projectName must identify a GitHub repository.",
    );
  const entries = "contributors" in value ? value.contributors : [];
  if (!Array.isArray(entries))
    throw new AllContributorsConfigError("All Contributors contributors must be an array.");
  const logins = new Set<string>();
  for (const entry of entries) {
    if (
      !isRecord(entry) ||
      typeof entry.login !== "string" ||
      !LOGIN_PATTERN.test(entry.login) ||
      !Array.isArray(entry.contributions) ||
      !entry.contributions.every(isContribution)
    )
      throw new AllContributorsConfigError(
        "An All Contributors entry has an invalid login or contributions array.",
      );
    const key = entry.login.toLowerCase();
    if (logins.has(key))
      throw new AllContributorsConfigError("All Contributors logins must be unique.");
    logins.add(key);
  }
  return { ...value, contributors: entries as ExistingEntry[] };
}

function isContribution(value: unknown): boolean {
  return typeof value === "string"
    ? value.trim().length > 0
    : isRecord(value) && typeof value.type === "string" && value.type.trim().length > 0;
}
