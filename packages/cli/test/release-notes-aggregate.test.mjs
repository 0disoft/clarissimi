import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { parseReleaseReportSnapshot } from "@clarissimi/schemas";
import { runCli } from "../dist/index.js";

test("aggregate reports union confirmed parts and distinguish unknown ledger and commit coverage", async (t) => {
  const cwd = await workspace(t);
  const prs = Array.from({ length: 26 }, (_, index) => index + 1);
  const core = await confirm(cwd, "core", "sample/core", "checkouts/core", prs);
  const overlap = await confirm(cwd, "overlap", "sample/core", "checkouts/core", [25, 26, 27]);
  const docs = await confirm(cwd, "docs", "sample/docs", "checkouts/docs", [1], true);
  const other = await confirm(cwd, "other", "sample/other", "checkouts/other", [1]);
  const ledger = [
    record(1, "11", "sample/core"),
    record(26, "22", "sample/core"),
    record(27, "33", "sample/core"),
    record(28, "44", "sample/core"),
    record(1, "55", "sample/docs"),
  ]
    .map((entry) => JSON.stringify(entry))
    .join("\n");
  await writeFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), ledger);
  const duplicate = JSON.stringify(record(1, "66", "sample/other"));
  await writeFile(
    join(cwd, "checkouts/other/.clarissimi/contributions.jsonl"),
    `${duplicate}\n${duplicate}\n`,
  );

  const result = await run(cwd, [
    "release-notes-aggregate",
    "--confirmed",
    core,
    "--confirmed",
    overlap,
    "--confirmed",
    docs,
    "--confirmed",
    other,
    "--confirmed",
    core,
    "--out-dir",
    "aggregate",
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.value.status, "partial");
  assert.equal(result.value.included, 3);
  assert.deepEqual(result.value.unverifiedRepositories, ["sample/docs", "sample/other"]);
  assert.equal(result.value.partialConfirmations, 1);
  const report = JSON.parse(await readFile(result.value.reportPath, "utf8"));
  assert.equal(report.schemaVersion, "clarissimi.release-recognition-report/v1");
  assert.ok(parseReleaseReportSnapshot(report));
  assert.equal(report.confirmations.length, 4);
  assert.deepEqual(
    report.confirmations.map(({ unresolvedCommits, uninspectedCommits }) => [
      unresolvedCommits,
      uninspectedCommits,
    ]),
    [
      [0, 0],
      [0, 0],
      [1, 2],
      [0, 0],
    ],
  );
  assert.deepEqual(
    report.repositories.map(({ repository, ledgerStatus, pullRequests, records }) => ({
      repository,
      ledgerStatus,
      pullRequests,
      credited: records.map(({ pullRequestNumber }) => pullRequestNumber),
    })),
    [
      {
        repository: "sample/core",
        ledgerStatus: "valid",
        pullRequests: [...prs, 27],
        credited: [1, 26, 27],
      },
      { repository: "sample/docs", ledgerStatus: "missing", pullRequests: [1], credited: [] },
      { repository: "sample/other", ledgerStatus: "invalid", pullRequests: [1], credited: [] },
    ],
  );
  const notes = await readFile(result.value.notesPath, "utf8");
  assert.match(notes, /Coverage: \*\*partial\*\*/);
  assert.match(notes, /1 unresolved, 2 uninspected commits/);
  assert.match(notes, /missing ledger.*Recognition is unknown for selected PRs \(1\)/);
  assert.match(notes, /invalid ledger/);
  assert.match(notes, /reviewer\\-22 \(sample\/core#26\)/);
  assert.doesNotMatch(notes, /reviewer\\-(44|55|66)/);
  assert.equal(
    await readFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), "utf8"),
    ledger,
  );
  assert.deepEqual((await readdir(join(cwd, "aggregate"))).sort(), ["notes.md", "report.json"]);
  assert.equal(result.value.sectionPath, undefined);
  const withSection = await run(cwd, [
    "release-notes-aggregate",
    "--confirmed",
    core,
    "--confirmed",
    overlap,
    "--confirmed",
    docs,
    "--confirmed",
    other,
    "--out-dir",
    "with-section",
    "--section",
  ]);
  assert.equal(withSection.code, 0);
  assert.equal(
    await readFile(withSection.value.reportPath, "utf8"),
    await readFile(result.value.reportPath, "utf8"),
  );
  assert.equal(await readFile(withSection.value.notesPath, "utf8"), notes);
  const section = await readFile(withSection.value.sectionPath, "utf8");
  assert.match(
    section,
    /^## Release acknowledgments\n\n> Release recognition coverage is partial\.\n\n### test\n/,
  );
  const bullets = (markdown) =>
    markdown.split("\n").filter((line) => line.includes("[Evidence 1]"));
  assert.equal(bullets(section).length, 3);
  assert.deepEqual(bullets(section), bullets(notes));
  assert.doesNotMatch(
    section,
    /Selected pull requests|sample\/docs|sample\/other|missing ledger|uninspected/,
  );
});

test("aggregate verifies hashes, rejects checkout conflicts, and does not replace outputs", async (t) => {
  const cwd = await workspace(t);
  const first = await confirm(cwd, "core", "sample/core", "checkouts/core", [1]);
  const conflicted = await confirm(cwd, "other", "sample/core", "checkouts/other", [1]);
  const args = ["release-notes-aggregate", "--confirmed", first];
  const output = ["--out-dir", "result"];
  const conflict = await run(cwd, [...args, "--confirmed", conflicted, ...output]);
  assert.equal(conflict.code, 1);
  assert.match(conflict.value.message, /one distinct local checkout/);
  const part = join(cwd, "core/scope-001.json");
  const original = await readFile(part, "utf8");
  const tampered = JSON.parse(original);
  tampered.repositories[0].path = "../checkouts/other";
  await writeFile(part, JSON.stringify(tampered));
  const rejected = await run(cwd, [...args, ...output]);
  assert.equal(rejected.code, 1);
  assert.match(rejected.value.message, /SHA-256/);
  await assert.rejects(readdir(join(cwd, "result")), { code: "ENOENT" });
  await writeFile(part, original);
  const alias = join(cwd, "part-alias.json");
  await link(part, alias);
  assert.equal((await run(cwd, [...args, ...output])).code, 1);
  await rm(alias);
  const successful = await run(cwd, [...args, ...output]);
  assert.equal(successful.code, 0);
  const previous = await readFile(successful.value.reportPath, "utf8");
  assert.equal((await run(cwd, [...args, ...output])).code, 1);
  assert.equal(await readFile(successful.value.reportPath, "utf8"), previous);
});

test("aggregate preserves an empty confirmation as valid coverage without reading a ledger", async (t) => {
  const cwd = await workspace(t);
  const empty = await confirm(cwd, "empty", "sample/docs", "checkouts/docs", []);
  const result = await run(cwd, [
    "release-notes-aggregate",
    "--confirmed",
    empty,
    "--out-dir",
    "result",
    "--section",
  ]);
  assert.equal(result.code, 0);
  assert.equal(result.value.status, "complete");
  const report = JSON.parse(await readFile(result.value.reportPath, "utf8"));
  assert.deepEqual(report.repositories, []);
  assert.equal(report.confirmations[0].repository, "sample/docs");
  assert.match(await readFile(result.value.notesPath, "utf8"), /No pull requests were selected/);
  assert.equal(await readFile(result.value.sectionPath, "utf8"), "");
});

test("confirmed candidate planning deduplicates bounded lookups and saves stageable scoped v1 plans", async (t) => {
  const cwd = await workspace(t);
  const core = await confirm(
    cwd,
    "core",
    "sample/core",
    "checkouts/core",
    Array.from({ length: 26 }, (_, index) => index + 1),
  );
  const overlap = await confirm(cwd, "overlap", "sample/core", "checkouts/core", [25, 26, 27]);
  const docs = await confirm(cwd, "docs", "sample/docs", "checkouts/docs", [4], true);
  await writeFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), "");
  await writeFile(join(cwd, "checkouts/docs/.clarissimi/contributions.jsonl"), "");
  const args = ["release-plan", "--confirmed", core, "--confirmed", overlap, "--confirmed", docs];

  const seen = [];
  const fetch = async (input) => {
    const path = new URL(input).pathname;
    const [, repository, prText, resource] =
      /^\/repos\/(sample\/(?:core|docs))\/pulls\/(\d+)(?:\/(\w+))?$/.exec(path);
    const pr = Number(prText);
    if (resource === "comments") return Response.json([]);
    if (resource === "reviews")
      return Response.json([
        {
          id: 101,
          state: "APPROVED",
          body: "Verified the parser.",
          user: { id: 22, login: "reviewer" },
        },
      ]);
    assert.equal(resource, undefined);
    seen.push([repository, pr]);
    if (pr === 24) return new Response(null, { status: 403 });
    return Response.json({
      number: pr,
      title: "Improve parser validation",
      body: "Validated regression coverage.",
      html_url: `https://github.com/${repository}/pull/${pr}`,
      merged_at: "2026-07-08T00:00:00Z",
      user: { id: 11, login: "author" },
      labels: [],
    });
  };
  const first = await run(cwd, [...args, "--out-dir", "first"], fetch);
  assert.equal(first.code, 4);
  assert.equal(first.value.schemaVersion, "clarissimi.confirmed-release-plan/v1");
  assert.equal(first.value.batch, 1);
  assert.equal(first.value.batchCount, 2);
  assert.deepEqual(
    seen,
    Array.from({ length: 25 }, (_, index) => ["sample/core", index + 1]),
  );
  assert.deepEqual(first.value.unqueried, [
    { repository: "sample/core", pullRequests: [26, 27] },
    { repository: "sample/docs", pullRequests: [4] },
  ]);
  assert.equal(first.value.confirmations[2].status, "partial");
  const denied = first.value.repositories[0].pullRequests[23];
  assert.equal(denied.status, "unavailable");
  assert.equal(denied.reason, "permission_denied");
  assert.equal(first.value.parts.length, 2);
  const overlapFirst = JSON.parse(await readFile(first.value.parts[1].planPath, "utf8"));
  assert.equal(overlapFirst.ok, true);
  assert.deepEqual(
    overlapFirst.repositories[0].pullRequests.map((pr) => pr.pullRequestNumber),
    [25],
  );
  assert.deepEqual(JSON.parse(await readFile(first.value.indexPath, "utf8")), first.value);

  seen.length = 0;
  const second = await run(cwd, [...args, "--batch", "2", "--out-dir", "second"], fetch);
  assert.equal(second.code, 0, JSON.stringify(second.value));
  assert.deepEqual(seen, [
    ["sample/core", 26],
    ["sample/core", 27],
    ["sample/docs", 4],
  ]);
  const part = second.value.parts[0];
  assert.match(part.scopePath, /scope-002\.json$/);
  const saved = JSON.parse(await readFile(part.planPath, "utf8"));
  assert.equal(saved.schemaVersion, "clarissimi.release-plan/v1");
  assert.equal(saved.scopePath, part.scopePath);
  assert.equal(saved.repositories[0].pullRequests[0].entries[1].accountId, "22");
  const stage = [
    "release-plan",
    "--scope",
    part.scopePath,
    "--from-plan",
    part.planPath,
    "--repo",
    part.repository,
    "--candidate",
    "26:22",
  ];
  const stale = await run(cwd, stage, async (input) =>
    new URL(input).pathname.endsWith("/reviews") ? Response.json([]) : fetch(input),
  );
  assert.equal(stale.code, 6);
  assert.equal(stale.value.code, "selection_changed");
  const staged = await run(cwd, stage, fetch);
  assert.equal(staged.code, 0, JSON.stringify(staged.value));
  const draft = JSON.parse(await readFile(staged.value.stagedDraftPaths[0], "utf8"));
  assert.equal(draft.contributor.id, "22");
  assert.equal(draft.source.pullRequestNumber, 26);
  assert.equal(draft.maintainerApprovalStatus, "draft");

  assert.equal((await run(cwd, [...args, "--batch", "3", "--out-dir", "misuse"])).code, 1);
  assert.equal(
    (await run(cwd, [...args, "--scope", part.scopePath, "--out-dir", "misuse"])).code,
    1,
  );
  assert.equal((await run(cwd, [...args, "--out-dir", "first"])).code, 1);
  const modified = JSON.parse(await readFile(part.scopePath, "utf8"));
  modified.repositories[0].pullRequests = [99];
  await writeFile(part.scopePath, JSON.stringify(modified));
  const tampered = await run(cwd, [...args, "--out-dir", "misuse"]);
  assert.equal(tampered.code, 1);
  assert.match(tampered.value.message, /SHA-256/);
  await assert.rejects(readdir(join(cwd, "misuse")), { code: "ENOENT" });
});

async function workspace(t) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-release-aggregate-"));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  for (const name of ["core", "docs", "other"])
    await mkdir(join(cwd, `checkouts/${name}/.clarissimi`), { recursive: true });
  return cwd;
}

async function confirm(cwd, name, repository, checkout, prs, partial = false) {
  const base = "a".repeat(40);
  const commits = prs.map((number, index) => ({
    sha: (index + 1).toString(16).padStart(40, "0"),
    status: "matched",
    candidates: [number],
  }));
  if (partial) commits.push({ sha: "b".repeat(40), status: "unmatched", candidates: [] });
  const review = join(cwd, `${name}.review.json`);
  const decisions = join(cwd, `${name}.decisions.json`);
  await writeFile(
    review,
    JSON.stringify({
      schemaVersion: "clarissimi.release-scope-review/v1",
      repository,
      base: { tag: "v1", sha: base },
      head: { tag: "v2", sha: commits.at(-1)?.sha ?? base },
      comparison: {
        coverage: partial ? "commit_limit" : "complete",
        total: commits.length + (partial ? 2 : 0),
        inspected: commits.length,
      },
      commits,
      scopes: Array.from({ length: Math.ceil(prs.length / 25) }, (_, index) => ({
        file: `scope-${String(index + 1).padStart(3, "0")}.json`,
        pullRequests: prs.slice(index * 25, (index + 1) * 25),
      })),
    }),
  );
  const template = await run(cwd, ["release-scope-confirm", "--review", review, "--template"]);
  assert.equal(template.code, 0);
  await writeFile(decisions, JSON.stringify(template.value));
  const confirmation = await run(cwd, [
    "release-scope-confirm",
    "--review",
    review,
    "--decisions",
    decisions,
    "--out-dir",
    name,
    "--checkout",
    checkout,
  ]);
  assert.equal(confirmation.code, 0, JSON.stringify(confirmation.value));
  return confirmation.value.confirmationPath;
}

function record(pullRequestNumber, id, repository) {
  return {
    schemaVersion: "clarissimi.assessment/v1",
    contributor: {
      platform: "github",
      id,
      login: `reviewer-${id}`,
      profileUrl: `https://github.com/reviewer-${id}`,
    },
    contributionType: "test",
    affectedArea: "Parser",
    impactLevel: "low",
    evidenceSummary: "Validated the parser.",
    evidenceRefs: [
      {
        kind: "pull_request",
        id: `PR-${pullRequestNumber}`,
        url: `https://github.com/${repository}/pull/${pullRequestNumber}`,
      },
    ],
    publicRecognitionText: "Helped validate the parser.",
    suggestedBadge: "Contributor",
    confidence: 0.7,
    maintainerApprovalStatus: "approved",
    source: { repository, event: "merged_pull_request", pullRequestNumber },
  };
}

async function run(cwd, args, fetch) {
  let stdout = "";
  let calls = 0;
  const code = await runCli([...args, "--json"], {
    cwd,
    env: {},
    stdout: (part) => {
      stdout += part;
    },
    stderr: assert.fail,
    fetch:
      fetch ??
      (async () => {
        calls += 1;
        throw new Error("unexpected network");
      }),
  });
  assert.equal(calls, 0);
  return { code, value: JSON.parse(stdout) };
}
