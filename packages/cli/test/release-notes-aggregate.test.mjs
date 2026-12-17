import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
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

test("managed planning resumes interrupted batches, verifies plans and observes local changes offline", async (t) => {
  const cwd = await workspace(t);
  const prs = Array.from({ length: 27 }, (_, i) => i + 1);
  const manifest = await confirm(cwd, "scope", "sample/core", "checkouts/core", prs);
  const ledger = join(cwd, "checkouts/core/.clarissimi/contributions.jsonl");
  await writeFile(ledger, "");
  const args = ["release-plan", "--confirmed", manifest, "--all-batches", "--work-dir", "work"];
  const status = ["release-status", "--work-dir", "work"];
  const seen = [];
  const first = await run(cwd, [...args, "--concurrency", "3"], async (input) => {
    if (new URL(input).pathname.endsWith("/pulls/27")) return new Response(null, { status: 403 });
    return checkpointGitHub(input, { seen });
  });
  assert.equal(first.code, 4, JSON.stringify(first.value));
  assert.equal(first.value.completedBatches, 1);
  assert.equal(first.value.nextBatch, 2);
  assert.deepEqual(seen, prs.slice(0, -1));
  const partial = await run(cwd, status);
  assert.equal(partial.value.nextAction, "resume_planning");
  assert.equal(partial.value.batches[1].checkpointed, 1);
  assert.equal((await run(cwd, args)).code, 1);
  seen.length = 0;
  const resumed = await run(cwd, [...args, "--resume"], (input) =>
    checkpointGitHub(input, { seen }),
  );
  assert.equal(resumed.code, 0, JSON.stringify(resumed.value));
  assert.deepEqual(seen, [27]);
  assert.equal(resumed.value.completedBatches, 2);
  assert.equal(resumed.value.batches[0].indexPath, first.value.batches[0].indexPath);
  assert.deepEqual(
    resumed.value.batches.map((b) => b.reused),
    [true, false],
  );
  const again = await run(cwd, [...args, "--resume"]);
  assert.equal(again.code, 0);
  assert.ok(again.value.batches.every((b) => b.reused));
  const before = await run(cwd, status);
  assert.equal(before.value.counts.unrecorded, 108);
  const handoff = await run(cwd, [
    "release-notes-aggregate",
    "--confirmed",
    manifest,
    "--out-dir",
    "handoff",
    "--handoff",
  ]);
  const check = [...status, "--handoff", handoff.value.handoffPath];
  assert.equal((await run(cwd, check)).value.handoff, "verified");
  await writeFile(ledger, JSON.stringify(record(1, "22", "sample/core")));
  const changed = await run(cwd, check);
  assert.equal(changed.value.counts.recorded, 1);
  assert.equal(changed.value.changes.length, 1);
  assert.equal(changed.value.handoff, "stale");
  const index = JSON.parse(await readFile(resumed.value.batches[1].indexPath, "utf8"));
  const part = index.parts[0];
  const staged = await run(
    cwd,
    [
      "release-plan",
      "--scope",
      part.scopePath,
      "--from-plan",
      part.planPath,
      "--repo",
      "sample/core",
      "--candidate",
      "27:22",
    ],
    checkpointGitHub,
  );
  assert.equal(staged.code, 0, JSON.stringify(staged.value));
  assert.equal((await run(cwd, status)).value.counts.pending_review, 1);
  const review = await run(cwd, [
    "review-drafts",
    "--drafts-dir",
    "checkouts/core/.clarissimi/drafts",
    "--review",
    "review.json",
  ]);
  assert.equal(review.code, 0);
  const reviewed = await run(cwd, [...status, "--review", "review.json"]);
  assert.deepEqual(reviewed.value.review, { status: "verified", drafts: 1 });
  const text = await readFile(part.planPath, "utf8");
  await writeFile(part.planPath, text + " ");
  assert.equal((await run(cwd, [...args, "--resume"])).code, 1);
  assert.equal((await run(cwd, status)).code, 1);
  await writeFile(part.planPath, text);
  await writeFile(manifest, (await readFile(manifest, "utf8")) + " ");
  assert.equal((await run(cwd, [...args, "--resume"])).code, 1);
  assert.equal((await run(cwd, status)).code, 1);
});

test("gap inspection replaces stale batch failures with completed retry lookups", async (t) => {
  const cwd = await workspace(t);
  const manifest = await confirm(cwd, "scope", "sample/core", "checkouts/core", [1, 2]);
  await writeFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), "");
  for (const work of ["unavailable", "partial"]) {
    const args = ["release-plan", "--confirmed", manifest, "--all-batches", "--work-dir", work];
    const inspect = ["recognition-gaps", "--work-dir", work];
    const initial = await run(cwd, args, async (url) => {
      const path = new URL(url).pathname;
      if (work === "unavailable" || path.endsWith("/pulls/2") || path.endsWith("/comments"))
        return new Response(null, { status: 403 });
      if (path.endsWith("/reviews"))
        return Response.json([{ id: 77, state: "APPROVED", user: { id: 77, login: "former" } }]);
      return checkpointGitHub(url);
    });
    assert.equal(initial.code, 4);
    const before = await run(cwd, inspect);
    assert.equal(before.value.incomplete[0].status, work);
    if (work === "partial")
      assert.ok(before.value.entries.some((entry) => entry.accountId === "77"));

    await interruptBatch(cwd, [...args, "--resume"]);
    const gaps = await run(cwd, inspect);
    assert.equal(gaps.code, 0);
    assert.deepEqual(
      gaps.value.entries.map((entry) => entry.accountId),
      ["11", "22", "33", "44"],
    );
    assert.deepEqual(
      gaps.value.incomplete.map((pr) => pr.pullRequestNumber),
      [2],
    );
    assert.equal(gaps.value.counts.unrecorded, 4);
  }
});

test("a killed managed batch can be inspected and resumed from its last complete lookup", async (t) => {
  const cwd = await workspace(t);
  const manifest = await confirm(cwd, "scope", "sample/core", "checkouts/core", [1, 2, 3]);
  await writeFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), "");
  const args = ["release-plan", "--confirmed", manifest, "--all-batches", "--work-dir", "work"];
  await interruptBatch(cwd, args);
  const gaps = await run(cwd, ["recognition-gaps", "--work-dir", "work"]);
  assert.equal(gaps.value.counts.unrecorded, 4);
  assert.deepEqual(
    gaps.value.incomplete.map((pr) => pr.pullRequestNumber),
    [2, 3],
  );
  const status = await run(cwd, ["release-status", "--work-dir", "work"]);
  assert.equal(status.code, 0);
  assert.equal(status.value.batches[0].checkpointed, 1);
  assert.equal(status.value.completedBatches, 0);
  const seen = [];
  const resumed = await run(cwd, status.value.resumeArgs, (input) =>
    checkpointGitHub(input, { seen }),
  );
  assert.equal(resumed.code, 0, JSON.stringify(resumed.value));
  assert.deepEqual(seen, [2, 3]);
  const path = join(cwd, "work/work.json");
  const work = JSON.parse(await readFile(path, "utf8"));
  work.batches[0].complete = false;
  await writeFile(path, JSON.stringify(work));
  assert.equal((await run(cwd, [...args, "--resume"])).code, 1);
});

test("all-batch flags reject conflicting outputs before lookups", async (t) => {
  const cwd = await workspace(t);
  const base = [
    "release-plan",
    "--confirmed",
    "missing.json",
    "--all-batches",
    "--work-dir",
    "work",
  ];
  for (const extra of [
    ["--batch", "1"],
    ["--out-dir", "out"],
    ["--plan-progress", "file"],
    ["--select", "token"],
  ]) {
    assert.equal((await run(cwd, [...base, ...extra])).code, 1);
  }
  assert.equal((await run(cwd, ["release-plan", "--work-dir", "work", "--all-batches"])).code, 1);
  assert.equal((await run(cwd, ["release-status", "--work-dir", "work"])).code, 1);
  assert.deepEqual(await readdir(cwd), ["checkouts"]);
});

test("confirmed batch resumes after forced termination and reprojects current local recognition", async (t) => {
  const cwd = await workspace(t);
  const repo = "sample/core";
  const manifest = await confirm(cwd, "core", repo, "checkouts/core", [1, 2, 3, 4]);
  const local = join(cwd, "checkouts/core/.clarissimi");
  const progress = join(cwd, "plan-progress.json");
  await writeFile(join(local, "contributions.jsonl"), "");
  const args = ["release-plan", "--confirmed", manifest, "--plan-progress", progress];
  const { stderr } = await interruptBatch(cwd, [...args, "--out-dir", "interrupted"]);
  assert.equal(stderr, "");
  await assert.rejects(readdir(join(cwd, "interrupted")), { code: "ENOENT" });
  const snapshot = await readFile(progress, "utf8");
  const checkpoint = JSON.parse(snapshot);
  assert.equal(checkpoint.schemaVersion, "clarissimi.confirmed-release-plan-progress/v1");
  assert.deepEqual(
    checkpoint.completed.map(({ pullRequestNumber }) => pullRequestNumber),
    [1],
  );
  assert.deepEqual(Object.keys(checkpoint.completed[0].candidates[1]).sort(), [
    "accountId",
    "evidenceRefs",
    "login",
    "roles",
    "selectionToken",
  ]);
  assert.doesNotMatch(snapshot, /Original review body|Draft PR title|pending_review|recorded/);

  await writeFile(join(local, "contributions.jsonl"), JSON.stringify(record(1, "22", repo)));
  await mkdir(join(local, "drafts"));
  await writeFile(
    join(local, "drafts/review.json"),
    JSON.stringify({
      ...record(1, "33", repo),
      maintainerApprovalStatus: "draft",
    }),
  );
  const seen = [];
  const resumed = await run(cwd, [...args, "--resume", "--out-dir", "resumed"], (url) =>
    checkpointGitHub(url, { seen, fail: true }),
  );
  assert.equal(resumed.code, 4);
  assert.deepEqual(seen, [2, 3, 4]);
  const [planned] = resumed.value.repositories;
  assert.equal(planned.ledger.records, 1);
  assert.deepEqual(
    planned.pullRequests.map(({ status }) => status),
    ["complete", "partial", "unavailable", "complete"],
  );
  assert.deepEqual(
    planned.pullRequests[0].entries.map(({ status }) => status),
    ["unrecorded", "recorded", "pending_review", "unrecorded"],
  );
  const { scopePath, planPath } = resumed.value.parts[0];
  const part = JSON.parse(await readFile(planPath, "utf8"));
  assert.equal(part.schemaVersion, "clarissimi.release-plan/v1");
  assert.equal(part.scopePath, scopePath);
  const stage = [
    "release-plan",
    "--scope",
    scopePath,
    "--from-plan",
    planPath,
    "--repo",
    repo,
    "--candidate",
    "1:44",
  ];
  const stale = await run(cwd, stage, (url) => checkpointGitHub(url, { changed: true }));
  assert.equal(stale.code, 6);
  assert.equal(stale.value.code, "selection_changed");
  const staged = await run(cwd, stage, checkpointGitHub);
  assert.equal(staged.code, 0, JSON.stringify(staged.value));
  assert.equal(
    JSON.parse(await readFile(staged.value.stagedDraftPaths[0], "utf8")).contributor.id,
    "44",
  );

  seen.length = 0;
  const final = await run(cwd, [...args, "--resume", "--out-dir", "final"], (url) =>
    checkpointGitHub(url, { seen }),
  );
  assert.equal(final.code, 0);
  assert.deepEqual(seen, [2, 3]);
  assert.equal(final.value.repositories[0].pullRequests[0].entries[3].status, "pending_review");
  const offline = await run(cwd, [...args, "--resume", "--out-dir", "offline"]);
  assert.equal(offline.code, 0);
  assert.deepEqual(offline.value.repositories, final.value.repositories);
  assert.deepEqual(
    (await readdir(cwd)).filter((name) => name.endsWith(".lock")),
    [],
  );

  const saved = await readFile(progress, "utf8");
  const corrupted = JSON.parse(saved);
  corrupted.completed[0].candidates[0].selectionToken =
    corrupted.completed[1].candidates[0].selectionToken;
  await writeFile(progress, JSON.stringify(corrupted));
  assert.equal((await run(cwd, [...args, "--resume", "--out-dir", "corrupted"])).code, 1);
  await writeFile(progress, saved);

  await writeFile(manifest, (await readFile(manifest, "utf8")) + "\n");
  const changed = await run(cwd, [...args, "--resume", "--out-dir", "changed"]);
  assert.equal(changed.code, 1);
  assert.match(changed.value.message, /does not match the manifests, checkouts, and batch/);
  assert.equal(await readFile(progress, "utf8"), saved);
});

test("concurrent checkpoint writes preserve the latest completed candidates", async (t) => {
  const cwd = await workspace(t);
  const manifest = await confirm(cwd, "core", "sample/core", "checkouts/core", [1]);
  await writeFile(join(cwd, "checkouts/core/.clarissimi/contributions.jsonl"), "");
  const base = ["release-plan", "--confirmed", manifest];
  const args = [...base, "--plan-progress", "checkpoint.json"];
  assert.equal((await run(cwd, [...base, "--resume", "--out-dir", "missing"])).code, 1);
  assert.equal(
    (await run(cwd, [...base, "--plan-progress", manifest, "--out-dir", "overlap"])).code,
    1,
  );
  let unblock;
  let started;
  const waiting = new Promise((resolve) => {
    unblock = resolve;
  });
  const querying = new Promise((resolve) => {
    started = resolve;
  });
  const first = run(cwd, [...args, "--out-dir", "first"], async (url) => {
    if (new URL(url).pathname.endsWith("/pulls/1")) {
      started();
      await waiting;
    }
    return checkpointGitHub(url);
  });
  await Promise.race([querying, first.then(({ value }) => assert.fail(JSON.stringify(value)))]);
  try {
    const second = await run(cwd, [...args, "--resume", "--out-dir", "second"], checkpointGitHub);
    assert.equal(second.code, 0, JSON.stringify(second.value));
  } finally {
    unblock();
  }
  const rejected = await first;
  assert.equal(rejected.code, 1);
  assert.match(rejected.value.message, /changed during this run/);
  const saved = await run(cwd, [...args, "--resume", "--out-dir", "saved"]);
  assert.equal(saved.code, 0);
  assert.equal(saved.value.repositories[0].pullRequests[0].entries.length, 4);
});

async function interruptBatch(cwd, args) {
  const child = spawn(
    process.execPath,
    [
      "--input-type=module",
      "-e",
      `
    import { runCli } from ${JSON.stringify(new URL("../dist/index.js", import.meta.url).href)};
    const github = ${checkpointGitHub.toString()};
    const code = await runCli(JSON.parse(process.argv[1]), {
      cwd: process.cwd(), env: {},
      stdout: (part) => process.stdout.write(part),
      stderr: (part) => process.stderr.write(part),
      async fetch(url) {
        if (new URL(url).pathname.endsWith("/pulls/2")) {
          process.stdout.write("started PR 2\\n");
          return new Promise(() => { setInterval(() => {}, 60_000); });
        }
        return github(url);
      },
    });
    process.exitCode = code;
  `,
      JSON.stringify(args),
    ],
    { cwd, stdio: ["ignore", "pipe", "pipe"] },
  );
  const lines = createInterface({ input: child.stdout });
  const closed = once(child, "close");
  let stderr = "";
  child.stderr.on("data", (part) => {
    stderr += part;
  });
  try {
    const [line] = await Promise.race([
      once(lines, "line", { signal: AbortSignal.timeout(30_000) }),
      closed.then(([code]) =>
        assert.fail(`Plan exited before the interruption (${code}) ${stderr}`),
      ),
    ]);
    assert.equal(line, "started PR 2");
  } finally {
    child.kill("SIGKILL");
    lines.close();
  }
  const [, signal] = await closed;
  assert.equal(signal, "SIGKILL");
  return { stderr };
}

async function checkpointGitHub(input, { seen, fail = false, changed = false } = {}) {
  const path = new URL(input).pathname;
  const [, number, resource] = /^\/repos\/sample\/core\/pulls\/(\d+)(?:\/(\w+))?$/.exec(path);
  const pr = Number(number);
  if (resource === "comments") return Response.json([]);
  if (resource === "reviews") {
    if (fail && pr === 2) return new Response(null, { status: 403 });
    return Response.json(
      [22, 33, 44].map((id) => ({
        id,
        state: "APPROVED",
        body: changed && id === 44 ? "Updated review evidence." : "Original review body.",
        user: { id, login: "reviewer-" + id },
      })),
    );
  }
  seen?.push(pr);
  if (fail && pr === 3) return new Response(null, { status: 403 });
  return Response.json({
    number: pr,
    title: "Draft PR title",
    body: "",
    html_url: `https://github.com/sample/core/pull/${pr}`,
    merged_at: "2026-07-08T00:00:00Z",
    user: { id: 11, login: "author" },
  });
}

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

const gapArgs = ["recognition-gaps", "--work-dir", "work"];
const linkArgs = (account, url, pr = "1") => [
  "recognition-link",
  "--work-dir",
  "work",
  "--repo",
  "sample/core",
  "--pr",
  pr,
  "--account-id",
  account,
  "--evidence",
  url,
];
async function gapWork(t, fail = false) {
  const cwd = await workspace(t);
  const manifest = await confirm(cwd, "scope", "sample/core", "checkouts/core", [1, 2, 3], fail);
  const ledger = join(cwd, "checkouts/core/.clarissimi/contributions.jsonl");
  await writeFile(
    ledger,
    [
      record(1, "22", "sample/core"),
      record(1, "99", "sample/core"),
      record(45, "77", "sample/core"),
    ]
      .map((r) => JSON.stringify(r))
      .join("\n") + "\n",
  );
  const plan = await run(
    cwd,
    ["release-plan", "--confirmed", manifest, "--all-batches", "--work-dir", "work"],
    (url) => checkpointGitHub(url, { fail }),
  );
  assert.equal(plan.code, fail ? 4 : 0, JSON.stringify(plan.value));
  return { cwd, ledger };
}
function publicEvidence(input, init) {
  assert.equal(new Headers(init.headers).has("authorization"), false);
  const path = new URL(input).pathname;
  if (path.endsWith("/pulls/1")) return checkpointGitHub(input);
  const pr = path.endsWith("/issues/8");
  assert.ok(pr || path.endsWith("/issues/7"));
  return Response.json({
    number: pr ? 8 : 7,
    title: "PRIVATE_TITLE",
    body: "PRIVATE_BODY",
    html_url: "https://github.com/sample/core/" + (pr ? "pull/8" : "issues/7"),
    user: { id: pr ? 66 : 55, login: pr ? "helper" : "tester" },
    ...(pr ? { pull_request: {} } : {}),
  });
}

test("recognition gaps joins plans, extra approved identities, linked drafts and hash-bound decisions offline", async (t) => {
  const { cwd, ledger } = await gapWork(t);
  const before = await readFile(ledger, "utf8");
  const gaps = await run(cwd, gapArgs);
  assert.equal(gaps.code, 0, JSON.stringify(gaps.value));
  assert.equal(gaps.value.entries.length, 13);
  assert.equal(gaps.value.accounts, 5);
  assert.equal(gaps.value.counts.recorded, 2);
  assert.equal(gaps.value.counts.unrecorded, 11);
  assert.deepEqual(gaps.value.incomplete, []);
  const issue = linkArgs("55", "https://github.com/sample/core/issues/7");
  for (const args of [issue, linkArgs("66", "https://github.com/sample/core/pull/8")]) {
    const linked = await run(cwd, args, publicEvidence);
    assert.equal(linked.code, 0, JSON.stringify(linked.value));
    const content = await readFile(linked.value.stagedDraftPaths[0], "utf8");
    assert.doesNotMatch(content, /PRIVATE_TITLE|PRIVATE_BODY/);
    const draft = JSON.parse(content);
    assert.equal(draft.maintainerApprovalStatus, "draft");
    assert.equal(draft.evidenceRefs[0].url, args.at(-1));
    assert.equal(draft.contributor.id, args[args.indexOf("--account-id") + 1]);
    assert.equal((await run(cwd, args)).code, 6);
  }
  assert.equal((await run(cwd, gapArgs)).value.counts.pending_review, 2);
  const review = await run(cwd, [
    "review-drafts",
    "--drafts-dir",
    "checkouts/core/.clarissimi/drafts",
    "--review",
    "review.json",
  ]);
  assert.equal(review.code, 0, JSON.stringify(review.value));
  const manifest = JSON.parse(await readFile(join(cwd, "review.json"), "utf8"));
  const file = join(cwd, "decisions.json");
  const decisions = {
    schemaVersion: "clarissimi.review-decisions/v1",
    entries: manifest.entries.map(({ filename, contentSha256 }, i) => ({
      filename,
      contentSha256,
      decision: i ? "request_changes" : "defer",
    })),
  };
  await writeFile(file, JSON.stringify(decisions));
  const inspect = [...gapArgs, "--review", "review.json", "--decisions", file];
  const checked = await run(cwd, inspect);
  assert.equal(checked.code, 0, JSON.stringify(checked.value));
  assert.equal(checked.value.counts.deferred, 1);
  assert.equal(checked.value.counts.request_changes, 1);
  assert.equal(checked.value.entries.length, 15);
  assert.doesNotMatch(
    JSON.stringify(checked.value),
    /publicRecognitionText|evidenceSummary|selectionToken/,
  );
  assert.equal(await readFile(ledger, "utf8"), before);
  decisions.entries[1].decision = "approve";
  await writeFile(file, JSON.stringify(decisions));
  const pending = await run(cwd, inspect);
  assert.equal(pending.value.counts.pending_review, 1);
  assert.equal(pending.value.counts.recorded, 2);
  const imported = await run(cwd, [
    "review-drafts",
    "--review",
    "review.json",
    "--approve",
    "--decisions",
    file,
    "--ledger",
    ledger,
    "--out-dir",
    "checkouts/core",
  ]);
  assert.equal(imported.code, 0, JSON.stringify(imported.value));
  const after = await run(cwd, inspect);
  assert.equal(after.value.counts.deferred, 1);
  assert.equal(after.value.counts.recorded, 3);
  assert.equal(after.value.entries.length, 15);
  decisions.entries[0].contentSha256 = "0".repeat(64);
  await writeFile(file, JSON.stringify(decisions));
  assert.equal((await run(cwd, inspect)).code, 1);
});

test("incomplete PR coverage stays separate from unknown local status and blocks duplicate links", async (t) => {
  const { cwd, ledger } = await gapWork(t, true);
  const report = await run(cwd, gapArgs);
  assert.deepEqual(
    report.value.incomplete.map((p) => p.status),
    ["partial", "unavailable"],
  );
  assert.equal(report.value.partial.length, 1);
  assert.ok(report.value.incomplete[0].reasons.includes("candidateReviewsMayBeOmitted"));
  assert.deepEqual(report.value.incomplete[1].reasons, ["permission_denied"]);
  const url = "https://github.com/sample/core/issues/7";
  assert.equal((await run(cwd, linkArgs("22", url))).code, 6);
  assert.equal((await run(cwd, linkArgs("55", url, "41"))).code, 1);
  for (const bad of [
    "https://github.com/sample/docs/issues/7",
    url + "?x",
    "http://github.com/sample/core/issues/7",
  ])
    assert.equal((await run(cwd, linkArgs("55", bad))).code, 1);
  assert.equal((await run(cwd, linkArgs("66", url), publicEvidence)).code, 6);
  assert.equal(
    (await run(cwd, linkArgs("55", url), () => new Response(null, { status: 403 }))).code,
    4,
  );
  await writeFile(ledger + ".lock", "busy");
  const locked = await run(cwd, gapArgs);
  assert.ok(locked.value.counts.unknown > 0);
  assert.equal(locked.value.counts.unrecorded, 0);
  assert.equal((await run(cwd, linkArgs("55", url))).code, 6);
  assert.deepEqual(await readdir(join(cwd, "checkouts/core/.clarissimi")), [
    "contributions.jsonl",
    "contributions.jsonl.lock",
  ]);
});

test("linked contributions retain the target PR merge time in date-based release notes", async (t) => {
  const { cwd, ledger } = await gapWork(t);
  for (const args of [
    linkArgs("55", "https://github.com/sample/core/issues/7"),
    linkArgs("66", "https://github.com/sample/core/pull/8"),
  ]) {
    const result = await run(cwd, args, publicEvidence);
    assert.equal(result.code, 0, JSON.stringify(result.value));
  }
  const review = ["review-drafts", "--review", "review.json"];
  assert.equal(
    (await run(cwd, [...review, "--drafts-dir", "checkouts/core/.clarissimi/drafts"])).code,
    0,
  );
  const approved = await run(cwd, [
    ...review,
    "--approve",
    "--ledger",
    ledger,
    "--out-dir",
    "checkouts/core",
  ]);
  assert.equal(approved.code, 0, JSON.stringify(approved.value));
  const result = await run(cwd, [
    "release-notes",
    "--scope",
    "scope/scope-001.json",
    "--from",
    "2026-07-08",
    "--until",
    "2026-07-09",
    "--out",
    "daily.json",
  ]);
  assert.equal(result.code, 0, JSON.stringify(result.value));
  const notes = JSON.parse(await readFile(join(cwd, "daily.json"), "utf8"));
  assert.equal(result.value.included, 2);
  assert.deepEqual(
    notes.groups
      .flatMap((group) => group.entries.map((entry) => [entry.login, entry.mergedAt]))
      .sort(),
    [
      ["helper", "2026-07-08T00:00:00.000Z"],
      ["tester", "2026-07-08T00:00:00.000Z"],
    ],
  );
});
