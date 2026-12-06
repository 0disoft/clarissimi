import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { createDraftApprovalSnapshot } from "@clarissimi/core";
import { runCli } from "../dist/index.js";

const planArgs = ["release-plan", "--scope", "scope.json"];
const notesArgs = [
  "release-notes",
  "--scope",
  "scope.json",
  "--from",
  "2026-07-01",
  "--until",
  "2026-08-01",
];

test("release plan reports recognition by account and PR and keeps findings from other repositories", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [
      scope("core", "SAMPLE/CORE", [42]),
      scope("docs", "sample/docs", [42, 43]),
    ]);
    await putLedger(cwd, "core", [
      record("Sample/Core", 42, "22", "former-login"),
      record("sample/core", 41, "11", "author"),
    ]);
    await mkdir(join(cwd, "docs"));
    const inbox = join(cwd, "core/.clarissimi/drafts");
    await mkdir(inbox);
    const reporter = {
      ...record("sample/core", 42, "33", "reporter"),
      maintainerApprovalStatus: "draft",
    };
    const approved = {
      ...reporter,
      maintainerApprovalStatus: "approved",
      approvalSnapshot: createDraftApprovalSnapshot(reporter, "2026-07-09T00:00:00.000Z"),
    };
    await writeFile(join(inbox, "existing.json"), JSON.stringify(approved));
    const api = fixtureApi({ failed: ["/repos/sample/docs/pulls/43"] });
    const plan = await run(cwd, [...planArgs, "--out", "plan.json"], api.fetch);
    assert.equal(plan.code, 3, plan.stdout);
    assert.equal(plan.value.schemaVersion, "clarissimi.release-plan/v1");
    assert.deepEqual(JSON.parse(await readFile(join(cwd, "plan.json"), "utf8")), plan.value);
    const [core, docs] = plan.value.repositories;
    assert.equal(core.ledger.status, "valid");
    assert.equal(core.pullRequests[0].status, "complete");
    const [author, reviewer, issueReporter] = core.pullRequests[0].entries;
    assert.equal(author.status, "unrecorded");
    assert.match(author.selectionToken, /^sample\/core#42:[a-f0-9]{64}$/);
    assert.equal(reviewer.status, "recorded");
    assert.equal(reviewer.selectionToken, undefined);
    assert.equal(issueReporter.status, "pending_review");
    assert.deepEqual(issueReporter.drafts, [{ filename: "existing.json", approval: "approved" }]);
    assert.equal(docs.ledger.status, "missing");
    assert.ok(docs.pullRequests[0].entries.every(({ status }) => status === "unknown"));
    assert.equal(docs.pullRequests[1].status, "unavailable");
    assert.equal(docs.pullRequests[1].reason, "permission_denied");
    assert.equal(api.requests.length, 9);
    assert.ok(api.requests.every((entry) => !entry.endsWith("/files")));
    assert.doesNotMatch(plan.stdout, /PRIVATE_RESPONSE|REVIEW_BODY|ISSUE_BODY/);
    assert.deepEqual(await readdir(inbox), ["existing.json"]);
    assert.deepEqual(await readdir(join(cwd, "docs")), []);
  });
});

test("release plan holds negative judgments while the ledger is locked or inbox data is invalid", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const lock = join(cwd, "core/.clarissimi/contributions.jsonl.lock");
    await writeFile(lock, "current writer\n");
    const locked = await run(cwd, planArgs, fixtureApi().fetch);
    assert.equal(locked.code, 7, locked.stdout);
    assert.equal(locked.value.repositories[0].ledger.status, "unstable");
    assert.ok(
      locked.value.repositories[0].pullRequests[0].entries.every(
        ({ status, selectionToken }) => status === "unknown" && selectionToken === undefined,
      ),
    );
    assert.equal(await readFile(lock, "utf8"), "current writer\n");
    await rm(lock);
    const inbox = join(cwd, "core/.clarissimi/drafts");
    await mkdir(inbox);
    await writeFile(join(inbox, "broken.json"), "broken draft");
    const partial = await run(
      cwd,
      planArgs,
      fixtureApi({ failed: ["/repos/sample/core/pulls/42/comments"] }).fetch,
    );
    assert.equal(partial.code, 6, partial.stdout);
    const [repo] = partial.value.repositories;
    assert.equal(repo.inbox.status, "invalid");
    assert.equal(repo.pullRequests[0].status, "partial");
    assert.equal(repo.pullRequests[0].coverage.reviewCommentsUnavailable, true);
    assert.ok(repo.pullRequests[0].entries.every(({ status }) => status === "unknown"));
  });
});

test("release selections check only selected PRs, reject changed evidence, and stage existing v1 drafts", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [
      scope("core", "sample/core", [42, 43]),
      scope("docs", "sample/docs", [42]),
    ]);
    await putLedger(cwd, "core", []);
    await putLedger(cwd, "docs", []);
    const planned = await run(cwd, planArgs, fixtureApi().fetch);
    assert.equal(planned.code, 0, planned.stdout);
    const [core, docs] = planned.value.repositories;
    const [author, reviewer, reporter] = core.pullRequests[0].entries;
    const options = [
      ...planArgs,
      "--select",
      author.selectionToken,
      "--select",
      reviewer.selectionToken,
    ];
    const denied = await run(
      cwd,
      [...options, "--select", docs.pullRequests[0].entries[0].selectionToken],
      fixtureApi().fetch,
    );
    assert.equal(denied.code, 1);
    const changed = await run(
      cwd,
      options,
      fixtureApi({ reviewBody: "Revised review wording" }).fetch,
    );
    assert.equal(changed.code, 6, changed.stdout);
    assert.equal(changed.value.code, "selection_changed");
    assert.deepEqual(await readdir(join(cwd, "core/.clarissimi")), ["contributions.jsonl"]);

    const api = fixtureApi();
    const staged = await run(cwd, options, api.fetch);
    assert.equal(staged.code, 0, staged.stdout);
    assert.equal(staged.value.stagedDraftPaths.length, 2);
    assert.ok(
      api.requests.every(
        (path) => path.startsWith("/repos/sample/core/") && !path.includes("/pulls/43"),
      ),
    );
    assert.equal(api.requests.filter((path) => path.endsWith("/files")).length, 1);
    const rows = await Promise.all(
      staged.value.stagedDraftPaths.map(async (path) => JSON.parse(await readFile(path, "utf8"))),
    );
    assert.deepEqual(
      rows.map(({ contributor }) => contributor.id),
      ["11", "22"],
    );
    assert.ok(
      rows.every(
        ({ schemaVersion, maintainerApprovalStatus }) =>
          schemaVersion === "clarissimi.assessment/v1" && maintainerApprovalStatus === "draft",
      ),
    );
    assert.equal(await readFile(join(cwd, "core/.clarissimi/contributions.jsonl"), "utf8"), "");
    const review = await run(join(cwd, "core"), ["review-drafts", "--review", "review.json"]);
    assert.equal(review.code, 0, review.stdout);
    assert.equal(review.value.manifest.schemaVersion, "clarissimi.review-batch/v1");
    const repeat = await run(cwd, options, fixtureApi().fetch);
    assert.equal(repeat.code, 6, repeat.stdout);
    const candidateOnly = fixtureApi();
    const finalStage = await run(
      cwd,
      [...planArgs, "--select", reporter.selectionToken],
      candidateOnly.fetch,
    );
    assert.equal(finalStage.code, 0, finalStage.stdout);
    assert.equal(candidateOnly.requests.length, 4);
  });
});

test("a record written while staging is checked again before any release draft is created", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const plan = await run(cwd, planArgs, fixtureApi().fetch);
    const [author, reviewer] = plan.value.repositories[0].pullRequests[0].entries;
    const api = fixtureApi();
    const staged = await run(
      cwd,
      [...planArgs, "--select", author.selectionToken, "--select", reviewer.selectionToken],
      async (url, init) => {
        if (new URL(url).pathname.endsWith("/files"))
          await putLedger(cwd, "core", [record("sample/core", 42, "22", "reviewer")]);
        return api.fetch(url, init);
      },
    );
    assert.equal(staged.code, 6, staged.stdout);
    assert.equal(staged.value.code, "selection_changed");
    assert.deepEqual(staged.value.stagedDraftPaths, []);
    assert.deepEqual(await readdir(join(cwd, "core/.clarissimi")), ["contributions.jsonl"]);
  });
});

test("release acknowledgments contain only selected approved wording and links and list undated rows", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core"), scope("docs", "sample/docs")]);
    const start = record("sample/core", 41, "11", "author", "2026-07-01T00:00:00Z");
    const legacy = record("sample/core", 42, "22", "historical");
    delete legacy.source.mergedAt;
    start.publicRecognitionText = "Improved <em>parser</em> and documented [boundaries].";
    start.evidenceRefs[0].url += "?view=(full)";
    start.evidenceRefs.push({ ...start.evidenceRefs[0], id: "duplicate-url" });
    const end = record("sample/core", 43, "44", "at-end", "2026-08-01T00:00:00.000Z");
    await putLedger(cwd, "core", [
      start,
      legacy,
      end,
      record("other/project", 44, "45", "unrelated"),
    ]);
    await putLedger(cwd, "docs", [
      {
        ...record("sample/docs", 51, "51", "writer", "2026-07-31T23:59:59.999Z"),
        contributionType: "documentation",
      },
    ]);
    const original = await readFile(join(cwd, "core/.clarissimi/contributions.jsonl"));
    const saved = await run(cwd, [...notesArgs, "--out", "thanks.json"]);
    assert.equal(saved.code, 0, saved.stdout);
    assert.equal(saved.value.included, 2);
    assert.equal(saved.value.excludedWithoutMergedAt, 1);
    const raw = await readFile(join(cwd, "thanks.json"), "utf8");
    const notes = JSON.parse(raw);
    assert.equal(notes.schemaVersion, "clarissimi.release-notes/v1");
    assert.deepEqual(
      notes.groups.map(({ contributionType }) => contributionType),
      ["documentation", "test"],
    );
    const [note] = notes.groups[1].entries;
    assert.equal(note.publicRecognitionText, start.publicRecognitionText);
    assert.equal(note.mergedAt, "2026-07-01T00:00:00.000Z");
    assert.equal(note.evidenceLinks.length, 1);
    assert.deepEqual(notes.undated, [
      { repository: "sample/core", pullRequestNumber: 42, login: "historical" },
    ]);
    assert.doesNotMatch(
      raw,
      /at-end|unrelated|internalImpactWeight|impactLevel|rank|confidence|evidenceSummary|maintainerApprovalStatus/i,
    );
    assert.equal((await run(cwd, [...notesArgs, "--out", "thanks.md"])).code, 0);
    const markdown = await readFile(join(cwd, "thanks.md"), "utf8");
    assert.match(markdown, /&lt;em&gt;parser&lt;\/em&gt;/);
    assert.match(markdown, /view=%28full%29/);
    assert.match(markdown, /Records without a merge date/);
    assert.equal((await run(cwd, [...notesArgs, "--out", "thanks.md"])).code, 7);
    assert.deepEqual(await readFile(join(cwd, "core/.clarissimi/contributions.jsonl")), original);
  });
});

test("release commands reject invalid scopes, calendar dates, and managed output paths", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42]), scope("core", "sample/docs", [43])]);
    assert.equal((await run(cwd, planArgs)).code, 1);
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    assert.equal(
      (await run(cwd, [...planArgs, "--out", "core/.clarissimi/drafts/plan.json"])).code,
      1,
    );
    assert.equal((await run(cwd, [...planArgs, "--out", "core/.clarissimi/config.json"])).code, 1);
    assert.equal((await run(cwd, [...planArgs, "--out", "scope.json"])).code, 1);
    assert.equal(
      (
        await run(cwd, [
          "release-notes",
          "--scope",
          "scope.json",
          "--from",
          "2026-02-30",
          "--until",
          "2026-08-01",
          "--out",
          "bad.json",
        ])
      ).code,
      1,
    );
    assert.deepEqual(await readdir(cwd), ["scope.json"]);
  });
});

function scope(path, repository, pullRequests) {
  return { path, repository, pullRequests };
}

async function writeScope(cwd, repositories) {
  await writeFile(
    join(cwd, "scope.json"),
    JSON.stringify({ schemaVersion: "clarissimi.release-scope/v1", repositories }),
  );
}

function record(repository, pullRequestNumber, id, login, mergedAt = "2026-07-08T00:00:00.000Z") {
  return {
    schemaVersion: "clarissimi.assessment/v1",
    contributor: { platform: "github", id, login, profileUrl: `https://github.com/${login}` },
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
    suggestedBadge: "Contributor",
    publicRecognitionText: "Helped validate the parser.",
    confidence: 0.7,
    maintainerApprovalStatus: "approved",
    source: { repository, event: "merged_pull_request", pullRequestNumber, mergedAt },
  };
}

async function putLedger(cwd, repositoryPath, records) {
  const root = join(cwd, repositoryPath, ".clarissimi");
  await mkdir(root, { recursive: true });
  await writeFile(
    join(root, "contributions.jsonl"),
    records.map((row) => `${JSON.stringify(row)}\n`).join(""),
  );
}

function fixtureApi({ failed = [], reviewBody = "REVIEW_BODY" } = {}) {
  const requests = [];
  return {
    requests,
    async fetch(input, init) {
      const url = new URL(input);
      assert.equal(url.origin, "https://api.github.com");
      assert.equal(init.method, "GET");
      requests.push(url.pathname);
      if (failed.includes(url.pathname)) return new Response("PRIVATE_RESPONSE", { status: 403 });
      const [, repository, tail] = /^\/repos\/(sample\/(?:core|docs))\/(.+)$/.exec(url.pathname);
      const pull = /^pulls\/(\d+)$/.exec(tail);
      if (pull)
        return Response.json({
          number: Number(pull[1]),
          title: "Improve parser validation",
          body: "Closes #7.",
          html_url: `https://github.com/${repository}/pull/${pull[1]}`,
          merged_at: "2026-07-08T00:00:00Z",
          user: { id: 11, login: "author" },
          labels: [],
        });
      if (tail.endsWith("/comments")) return Response.json([]);
      if (tail.endsWith("/reviews"))
        return Response.json([
          { id: 101, state: "APPROVED", body: reviewBody, user: { id: 22, login: "reviewer" } },
        ]);
      if (tail.endsWith("/files"))
        return Response.json([{ filename: "src/parser.ts", status: "modified" }]);
      if (tail === "issues/7")
        return Response.json({
          number: 7,
          title: "Parser fails on a symbol",
          body: "ISSUE_BODY",
          html_url: `https://github.com/${repository}/issues/7`,
          user: { id: 33, login: "reporter" },
        });
      assert.fail(`Unexpected fixture route: ${tail}`);
    },
  };
}

async function run(cwd, args, fetch = async () => assert.fail("unexpected network request")) {
  let stdout = "";
  let stderr = "";
  const code = await runCli([...args, "--json"], {
    cwd,
    env: {},
    fetch,
    stdout: (part) => {
      stdout += part;
    },
    stderr: (part) => {
      stderr += part;
    },
  });
  assert.equal(stderr, "");
  return { code, stdout, value: JSON.parse(stdout) };
}

async function withTemp(callback) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-release-review-"));
  try {
    await callback(cwd);
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
