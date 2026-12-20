import type { ContributionType } from "@clarissimi/schemas";

import { hasValidCalendarDate } from "./calendar-date.js";
import { compareDeterministically } from "./deterministic.js";
import { escapeHtml } from "./html.js";
import { escapeMarkdown, normalizeMarkdownLinkDestination } from "./markdown.js";
import { normalizeSafeHttpsUrl } from "./safe-url.js";
import type { IndexedContributionLedger } from "./ledger.js";
import { RendererValidationError, type PublicContributionRecord } from "./types.js";

interface ReleaseNoteIdentity {
  readonly repository: string;
  readonly pullRequestNumber: number;
  readonly login: string;
}

interface ReleaseNote<MergeDate extends string | null> extends ReleaseNoteIdentity {
  readonly mergedAt: MergeDate;
  readonly publicRecognitionText: string;
  readonly evidenceLinks: readonly string[];
}

interface ReleaseLedger {
  readonly repository: string;
  readonly ledger: IndexedContributionLedger;
}

interface ReleaseWindow {
  readonly from: string;
  readonly until: string;
}

interface ReleaseRecords {
  readonly repository: string;
  readonly records: readonly PublicContributionRecord[];
}

interface ReleaseSelection {
  readonly repository: string;
  readonly pullRequests: readonly number[];
}

export function buildReleaseNotesDocument(
  ledgers: readonly ReleaseLedger[],
  window: ReleaseWindow,
) {
  return {
    schemaVersion: "clarissimi.release-notes/v1",
    repositories: ledgers.map(({ repository }) => repository).sort(compareDeterministically),
    window,
    ...collectReleaseNotes(releaseRecords(ledgers), selectMergeDates(window)),
  } as const;
}

export function buildScopedReleaseNotesDocument(
  ledgers: readonly (ReleaseLedger & { readonly pullRequests: readonly number[] })[],
  window?: ReleaseWindow,
) {
  return buildScopedReleaseNotes(ledgers, releaseRecords(ledgers), window);
}

export function buildScopedReleaseNotesFromRecords(
  sources: readonly (ReleaseRecords & ReleaseSelection)[],
  window?: ReleaseWindow,
) {
  return buildScopedReleaseNotes(sources, sources, window);
}

function buildScopedReleaseNotes(
  selections: readonly ReleaseSelection[],
  records: Iterable<ReleaseRecords>,
  window?: ReleaseWindow,
) {
  const selection = selections
    .map(({ repository, pullRequests }) => ({
      repository,
      pullRequests: [...pullRequests].sort((left, right) => left - right),
    }))
    .sort((left, right) => compareDeterministically(left.repository, right.repository));
  const selected = new Map(
    selection.map(({ repository, pullRequests }) => [repository, new Set(pullRequests)]),
  );
  return {
    schemaVersion: "clarissimi.release-notes/v2",
    repositories: selection.map(({ repository }) => repository),
    selection,
    window: window ?? null,
    ...collectReleaseNotes(
      records,
      window === undefined ? (mergedAt) => mergedAt ?? null : selectMergeDates(window),
      selected,
    ),
  } as const;
}

function* releaseRecords(ledgers: readonly ReleaseLedger[]): Iterable<ReleaseRecords> {
  for (const { repository, ledger } of ledgers) yield { repository, records: ledger.append([]) };
}

function selectMergeDates(window: ReleaseWindow) {
  const start = Date.parse(window.from);
  const end = Date.parse(window.until);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !hasValidCalendarDate(window.from) ||
    !hasValidCalendarDate(window.until) ||
    start >= end
  )
    throw new RendererValidationError("Release notes require an increasing merge-date range.", [
      {
        path: "$.window",
        code: "invalid_release_window",
        message: "The start must precede the end date.",
      },
    ]);
  return (mergedAt: string | undefined) => {
    if (mergedAt === undefined) return undefined;
    const timestamp = Date.parse(mergedAt);
    return timestamp < start || timestamp >= end ? undefined : mergedAt;
  };
}

function collectReleaseNotes<MergeDate extends string | null>(
  sources: Iterable<ReleaseRecords>,
  pickMergeDate: (mergedAt: string | undefined) => MergeDate | undefined,
  selected?: ReadonlyMap<string, ReadonlySet<number>>,
) {
  const entries = new Map<ContributionType, ReleaseNote<MergeDate>[]>();
  const undated: ReleaseNoteIdentity[] = [];
  for (const { repository, records } of sources) {
    for (const record of records) {
      if (record.source.repository.toLowerCase() !== repository.toLowerCase()) continue;
      const { pullRequestNumber } = record.source;
      if (selected !== undefined && !selected.get(repository)?.has(pullRequestNumber)) continue;
      const identity = { repository, pullRequestNumber, login: record.contributor.login };
      const mergedAt = pickMergeDate(record.source.mergedAt);
      if (mergedAt === undefined) {
        if (record.source.mergedAt === undefined) undated.push(identity);
        continue;
      }
      const evidenceLinks = new Set<string>();
      for (const { url } of record.evidenceRefs) {
        if (url !== undefined)
          evidenceLinks.add(normalizeSafeHttpsUrl(url, "$.evidenceRefs[].url", "Markdown"));
      }
      const notes = entries.get(record.contributionType) ?? [];
      notes.push({
        ...identity,
        mergedAt,
        publicRecognitionText: record.publicRecognitionText,
        evidenceLinks: [...evidenceLinks],
      });
      entries.set(record.contributionType, notes);
    }
  }
  return {
    groups: Array.from(entries, ([contributionType, notes]) => ({
      contributionType,
      entries: notes.sort(compareIdentity),
    })).sort((left, right) =>
      compareDeterministically(left.contributionType, right.contributionType),
    ),
    undated: undated.sort(compareIdentity),
  } as const;
}

type ReleaseNotesDocument =
  | ReturnType<typeof buildReleaseNotesDocument>
  | ReturnType<typeof buildScopedReleaseNotesDocument>;

export function renderReleaseNotesMarkdown(document: ReleaseNotesDocument): string {
  const lines = ["# Release acknowledgments", ""];
  if ("selection" in document) {
    const prs = document.selection.flatMap(({ repository, pullRequests }) =>
      pullRequests.map((number) => literalMarkdown(`${repository}#${number}`)),
    );
    lines.push(`Selected pull requests: ${prs.join(", ")}.`, "");
  }
  if (document.window !== null)
    lines.push(
      `Merge dates (UTC): ${literalMarkdown(document.window.from)} through ${literalMarkdown(document.window.until)} (exclusive).`,
      "",
    );
  if (document.groups.length === 0)
    lines.push(
      "selection" in document
        ? "No approved recognition for the selected pull requests."
        : "No approved recognition in this period.",
      "",
    );
  renderAcknowledgmentGroups(lines, document.groups, "##");
  if (document.undated.length > 0) {
    lines.push("## Records without a merge date", "", "Omitted from the selected period:", "");
    for (const entry of document.undated) lines.push(`- ${renderIdentity(entry)}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function renderReleaseAcknowledgmentsSection(
  document: Pick<ReleaseNotesDocument, "groups">,
  coverage: "complete" | "partial",
): string {
  if (document.groups.length === 0) return "";
  const lines = ["## Release acknowledgments", ""];
  if (coverage === "partial") lines.push("> Release recognition coverage is partial.", "");
  renderAcknowledgmentGroups(lines, document.groups, "###");
  return lines.join("\n");
}

function renderAcknowledgmentGroups(
  lines: string[],
  groups: ReleaseNotesDocument["groups"],
  heading: "##" | "###",
): void {
  for (const { contributionType, entries } of groups) {
    lines.push(`${heading} ${escapeMarkdown(contributionType)}`, "");
    for (const entry of entries) {
      const links = entry.evidenceLinks.map(
        (url, index) =>
          `[Evidence ${index + 1}](${normalizeMarkdownLinkDestination(url, "$.evidenceLinks[]")})`,
      );
      lines.push(
        `- ${renderIdentity(entry)} — ${literalMarkdown(entry.publicRecognitionText)}${links.length === 0 ? "" : ` ${links.join(" · ")}`}`,
      );
    }
    lines.push("");
  }
}

function compareIdentity(left: ReleaseNoteIdentity, right: ReleaseNoteIdentity): number {
  return (
    compareDeterministically(left.repository, right.repository) ||
    left.pullRequestNumber - right.pullRequestNumber ||
    compareDeterministically(left.login, right.login)
  );
}

function renderIdentity({ repository, pullRequestNumber, login }: ReleaseNoteIdentity): string {
  return `${literalMarkdown(login)} (${literalMarkdown(repository)}#${pullRequestNumber})`;
}

function literalMarkdown(value: string): string {
  return escapeHtml(escapeMarkdown(value.replace(/\s+/g, " ").trim()));
}
