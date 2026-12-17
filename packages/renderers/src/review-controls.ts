import { DRAFT_DECISIONS, REVIEW_DECISIONS_SCHEMA, type DraftDecision } from "@clarissimi/schemas";

import { escapeHtml } from "./html.js";

const LABELS: Record<DraftDecision, string> = {
  approve: "Approve",
  defer: "Defer",
  request_changes: "Request changes",
};

export function renderDecisionControls(id: string, filename: string, digest: string) {
  return `<fieldset data-file="${escapeHtml(JSON.stringify(filename))}" data-hash="${escapeHtml(digest)}">
    <legend>Decision for ${escapeHtml(filename)}</legend>
    ${DRAFT_DECISIONS.map((choice) => `<label><input type="radio" name="${id}" value="${choice}" autocomplete="off"> ${LABELS[choice]}</label>`).join("")}
  </fieldset>`;
}

export function renderDecisionBar() {
  return `<div class="decision-bar">
    <label>Show <select id="filter"><option value="all">All drafts</option><option value="">Undecided</option>${DRAFT_DECISIONS.map((choice) => `<option value="${choice}">${LABELS[choice]}</option>`).join("")}</select></label>
    <output id="summary" aria-live="polite"></output>
    <button id="export" type="button" disabled>Download decisions</button>
  </div>
  <noscript>Enable JavaScript to filter drafts and download decisions.</noscript>
  <p id="empty" hidden>No drafts match this filter.</p>`;
}

export const DECISION_STYLES = `
  .decision-bar { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; gap: .6rem 1rem; padding: .85rem; background: var(--card); border: 1px solid var(--line); border-radius: .8rem; }
  .decision-bar output { flex: 1 1 16rem; font-size: .925rem; }
  button, select { font: inherit; padding: .45rem .75rem; border: 1px solid var(--line); border-radius: .45rem; background: var(--card); color: var(--text); cursor: pointer; }
  button { background: var(--link); color: var(--card); font-weight: 650; }
  button:disabled { background: var(--page); color: var(--muted); cursor: default; }
  fieldset { border: 0; padding: 0; margin: 1rem 0 0; min-width: 0; }
  legend { font-size: .875rem; color: var(--muted); padding: 0; }
  fieldset label { display: inline-flex; align-items: center; gap: .4rem; padding: .6rem .85rem; margin: .45rem .35rem 0 0; border-radius: .5rem; border: 1px solid var(--line); cursor: pointer; }
  fieldset label:has(:checked) { background: var(--highlight); border-color: var(--link); }
  input { margin: 0; accent-color: var(--link); }
  article, .evidence li { scroll-margin-top: 6rem; }
  @media (max-width: 44rem) { .decision-bar { position: static; } }
`;

export function renderDecisionScript() {
  return `
const groups = Array.from(document.querySelectorAll("fieldset"));
const filter = document.getElementById("filter");
const download = document.getElementById("export");
const summary = document.getElementById("summary");
function selected(group) {
  return group.querySelector("input:checked")?.value ?? "";
}
function refresh() {
  let visible = 0;
  const counts = new Map();
  for (const group of groups) {
    const choice = selected(group);
    counts.set(choice, (counts.get(choice) ?? 0) + 1);
    const show = filter.value === "all" || filter.value === choice;
    group.closest("article").hidden = !show;
    if (show) visible++;
  }
  document.getElementById("empty").hidden = visible > 0;
  const remaining = counts.get("") ?? 0;
  summary.textContent = (counts.get("approve") ?? 0) + " approved · " +
    (counts.get("defer") ?? 0) + " deferred · " +
    (counts.get("request_changes") ?? 0) + " changes requested · " + remaining + " undecided";
  download.disabled = remaining > 0;
}
document.addEventListener("change", refresh);
download.addEventListener("click", () => {
  if (groups.some(group => !selected(group))) return;
  const entries = groups.map(group => ({
    filename: JSON.parse(group.dataset.file),
    contentSha256: group.dataset.hash,
    decision: selected(group)
  }));
  const data = { schemaVersion: "${REVIEW_DECISIONS_SCHEMA}", entries };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "decisions.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
refresh();
`;
}
