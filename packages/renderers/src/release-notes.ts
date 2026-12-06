import type { ContributionType } from "@clarissimi/schemas";

import { compareDeterministically } from "./deterministic.js";
import { escapeHtml } from "./html.js";
import { escapeMarkdown, normalizeMarkdownLinkDestination } from "./markdown.js";
import { normalizeSafeHttpsUrl } from "./safe-url.js";
import type { IndexedContributionLedger } from "./ledger.js";
import { RendererValidationError } from "./types.js";

interface ReleaseNoteIdentity {
  readonly repository: string;
  readonly pullRequestNumber: number;
  readonly login: string;
}

interface ReleaseNote extends ReleaseNoteIdentity {
  readonly mergedAt: string;
  readonly publicRecognitionText: string;
  readonly evidenceLinks: readonly string[];
}

export function buildReleaseNotesDocument(
  ledgers: readonly { repository: string; ledger: IndexedContributionLedger }[],
  window: { readonly from: string; readonly until: string },
) {
  const start = Date.parse(window.from);
  const end = Date.parse(window.until);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
    throw new RendererValidationError("Release notes require an increasing merge-date range.", [
      {
        path: "$.window",
        code: "invalid_release_window",
        message: "The start must precede the end date.",
      },
    ]);
  const entries = new Map<ContributionType, ReleaseNote[]>();
  const undated: ReleaseNoteIdentity[] = [];
  for (const { repository, ledger } of ledgers) {
    for (const record of ledger.append([])) {
      if (record.source.repository.toLowerCase() !== repository.toLowerCase()) continue;
      const { pullRequestNumber, mergedAt } = record.source;
      const identity = { repository, pullRequestNumber, login: record.contributor.login };
      if (mergedAt === undefined) {
        undated.push(identity);
        continue;
      }
      const timestamp = Date.parse(mergedAt);
      if (timestamp < start || timestamp >= end) continue;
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
    schemaVersion: "clarissimi.release-notes/v1",
    repositories: ledgers.map(({ repository }) => repository).sort(compareDeterministically),
    window,
    groups: Array.from(entries, ([contributionType, notes]) => ({
      contributionType,
      entries: notes.sort(compareIdentity),
    })).sort((left, right) =>
      compareDeterministically(left.contributionType, right.contributionType),
    ),
    undated: undated.sort(compareIdentity),
  } as const;
}

export function renderReleaseNotesMarkdown(
  document: ReturnType<typeof buildReleaseNotesDocument>,
): string {
  const lines = [
    "# Release acknowledgments",
    "",
    `Merge dates (UTC): ${literalMarkdown(document.window.from)} through ${literalMarkdown(document.window.until)} (exclusive).`,
    "",
  ];
  if (document.groups.length === 0) lines.push("No approved recognition in this period.", "");
  for (const { contributionType, entries } of document.groups) {
    lines.push(`## ${escapeMarkdown(contributionType)}`, "");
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
  if (document.undated.length > 0) {
    lines.push("## Records without a merge date", "", "Omitted from the selected period:", "");
    for (const entry of document.undated) lines.push(`- ${renderIdentity(entry)}`);
    lines.push("");
  }
  return lines.join("\n");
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
