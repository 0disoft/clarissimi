import type { ClaimEvidenceField, EvidenceRef } from "@clarissimi/schemas";

import { escapeHtml } from "./html.js";
import {
  renderDecisionScript,
  DECISION_STYLES,
  renderDecisionBar,
  renderDecisionControls,
} from "./review-controls.js";
import { normalizeSafeHttpsUrl } from "./safe-url.js";
import { RendererValidationError, type DraftReviewRecord } from "./types.js";

interface ReviewPageEntry {
  readonly filename: string;
  readonly contentSha256: string;
  readonly assessment: DraftReviewRecord;
}

export function renderReviewPage(
  manifestName: string,
  entries: readonly ReviewPageEntry[],
  scriptDigest?: (script: string) => string,
): string {
  const interactive = scriptDigest !== undefined;
  const script = interactive ? renderDecisionScript() : "";
  const scriptPolicy = scriptDigest ? `; script-src 'sha256-${scriptDigest(script)}'` : "";
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'${escapeHtml(scriptPolicy)}">
  <meta name="referrer" content="no-referrer">
  <title>Draft review · Clarissimi</title>
  <style>${PAGE_STYLES}${interactive ? DECISION_STYLES : ""}</style>
</head>
<body>
  <header>
    <h1>Draft review</h1>
    <p class="meta">${entries.length} ${entries.length === 1 ? "draft" : "drafts"} · <code>${escapeHtml(manifestName)}</code></p>
    <p>${interactive ? "Choose a decision for every draft, then download decisions.json. Apply it with the CLI using --review, --approve and --decisions. Reloading clears unsaved choices." : "Check the proposed wording and evidence before approving the JSON manifest with the CLI. If a draft changes, create a fresh manifest and review page. For live collection limits, consult the original command output."}</p>
  </header>
  ${interactive ? renderDecisionBar() : entries.length > 1 ? renderNavigation(entries) : ""}
  <main aria-label="Drafts">
${entries.map((entry, index) => renderEntry(entry, index, interactive)).join("\n")}
  </main>${interactive ? `<script>${script}</script>` : ""}
</body>
</html>
`;
}

function renderNavigation(entries: readonly ReviewPageEntry[]): string {
  const items = entries.map(
    ({ assessment }, index) =>
      `<li><a href="#draft-${index + 1}">@${escapeHtml(assessment.contributor.login)} · ${escapeHtml(assessment.source.repository)} #${assessment.source.pullRequestNumber}</a></li>`,
  );
  return `<nav aria-label="Review contents"><ul>${items.join("")}</ul></nav>`;
}

function renderEntry(entry: ReviewPageEntry, index: number, interactive: boolean): string {
  const { assessment } = entry;
  const draftId = `draft-${index + 1}`;
  const evidenceId = (refIndex: number) => `${draftId}-evidence-${refIndex + 1}`;
  const renderField = (field: ClaimEvidenceField, label: string) => {
    const claims = assessment.claimEvidenceLinks?.filter((claim) => claim.field === field) ?? [];
    const claimList = claims.map((claim) => {
      const links = claim.evidenceRefIndexes.map(
        (refIndex) => `<a href="#${evidenceId(refIndex)}">Evidence ${refIndex + 1}</a>`,
      );
      return `<li><span class="exact">${escapeHtml(claim.text)}</span><span class="refs">${links.join(" · ")}</span></li>`;
    });
    return `<h3>${label}</h3>
          <p class="exact wording">${escapeHtml(assessment[field])}</p>
          ${
            claims.length === 0
              ? '<p class="meta">No claim-level evidence links in this draft.</p>'
              : `<details open><summary>Evidence by claim</summary><ul>${claimList.join("")}</ul></details>`
          }`;
  };
  return `    <article id="${draftId}" aria-labelledby="${draftId}-title">
      <h2 id="${draftId}-title">@${escapeHtml(assessment.contributor.login)}</h2>
      <p class="meta">${escapeHtml(assessment.source.repository)} #${assessment.source.pullRequestNumber} · GitHub account ${escapeHtml(assessment.contributor.id)}</p>
      <dl class="metadata">
        <div><dt>Contribution type</dt><dd>${escapeHtml(assessment.contributionType)}</dd></div>
        <div><dt>Impact</dt><dd>${escapeHtml(assessment.impactLevel)}</dd></div>
        <div><dt>Affected area</dt><dd>${escapeHtml(assessment.affectedArea)}</dd></div>
        <div><dt>Suggested badge</dt><dd>${escapeHtml(assessment.suggestedBadge)}</dd></div>
      </dl>
      <div class="columns">
        <section>
          ${renderField("publicRecognitionText", "Proposed public wording")}
        </section>
        <section>
          ${renderField("evidenceSummary", "Evidence summary")}
          <h3>Evidence references</h3>
          <ol class="evidence">${assessment.evidenceRefs
            .map((ref, refIndex) => `<li id="${evidenceId(refIndex)}">${renderReference(ref)}</li>`)
            .join("")}</ol>
        </section>
      </div>${interactive ? renderDecisionControls(draftId, entry.filename, entry.contentSha256) : ""}
      <footer><code>${escapeHtml(entry.filename)}</code> <span>SHA-256 <code>${escapeHtml(entry.contentSha256)}</code></span></footer>
    </article>`;
}

function renderReference(ref: EvidenceRef): string {
  const label = escapeHtml(ref.title ?? ref.id);
  const identifier = `<span class="meta">${escapeHtml(ref.kind)} · ${escapeHtml(ref.id)}</span>`;
  if (ref.url !== undefined) {
    try {
      const href = escapeHtml(normalizeSafeHttpsUrl(ref.url, "$.evidenceRefs[].url", "HTML"));
      return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>${identifier}`;
    } catch (error) {
      if (!(error instanceof RendererValidationError)) throw error;
      return `${label}${identifier}<span class="meta">Link unavailable in this view</span>`;
    }
  }
  return `${label}${identifier}`;
}

const PAGE_STYLES = `
  :root { color-scheme: light dark; font: 100%/1.55 system-ui, sans-serif; --text: #192828; --muted: #435b59; --page: #f2f6f5; --card: #fff; --line: #b9ceca; --link: #00655d; --highlight: #e4f3ee; background: var(--page); }
  @media (prefers-color-scheme: dark) { :root { --text: #e8f1ef; --muted: #bdd0cd; --page: #101c1b; --card: #192b29; --line: #506965; --link: #81ddd0; --highlight: #203b36; } }
  body { max-width: 73rem; margin: 0 auto; padding: 2.5rem 1rem; background: var(--page); color: var(--text); overflow-wrap: anywhere; }
  h1, h2, h3 { margin: 0 0 .45rem; line-height: 1.2; }
  h1 { font-size: clamp(2rem, 6vw, 3.25rem); }
  h2 { font-size: 1.5rem; }
  h3 { font-size: 1.125rem; }
  header p { max-width: 69ch; }
  p { margin: .35rem 0 1rem; }
  a { color: var(--link); }
  a:focus-visible, summary:focus-visible { outline: 2px solid var(--link); outline-offset: 3px; }
  nav ul { display: flex; flex-wrap: wrap; gap: .5rem 1.25rem; list-style: none; padding: 0; }
  article { margin-top: 1.4rem; padding: clamp(1rem, 4vw, 1.8rem); background: var(--card); border: 1px solid var(--line); border-radius: .8rem; }
  .metadata { display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; margin: 1rem 0; }
  .metadata dt, .meta, footer { color: var(--muted); font-size: .875rem; }
  .metadata dd { margin: 0; }
  .columns { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem 1.5rem; border-block: 1px solid var(--line); padding: 1rem 0; }
  .wording { background: var(--highlight); border-radius: .35rem; padding: .8rem; }
  .exact { white-space: pre-wrap; }
  details { margin-bottom: 1rem; }
  summary { cursor: pointer; font-weight: 600; }
  ul, ol { padding-inline-start: 1.25rem; }
  details li, .evidence li { margin-bottom: .45rem; }
  .refs, .evidence .meta { display: block; }
  :target { outline: 2px solid var(--link); outline-offset: .25rem; }
  footer { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .5rem 1rem; padding-top: .8rem; }
  @media (max-width: 44rem) { .columns { grid-template-columns: minmax(0, 1fr); } }
`;
