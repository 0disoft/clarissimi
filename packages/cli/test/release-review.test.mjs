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
    assert.equal(api.requests.filter((path) => path.endsWith("/pulls/42")).length, 1);
    assert.equal(api.requests.filter((path) => path.endsWith("/reviews")).length, 1);
    assert.equal(api.requests.filter((path) => path.endsWith("/issues/7")).length, 1);
    assert.equal(api.requests.filter((path) => path.endsWith("/comments")).length, 2);
    assert.equal(api.requests.length, 6);
    assert.deepEqual(Object.keys(staged.value), [
      "ok",
      "command",
      "repository",
      "root",
      "stagedDraftPaths",
      "message",
    ]);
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

test("an incomplete candidate read can be retried by the full author collector", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const planned = await run(cwd, planArgs, fixtureApi().fetch);
    const { selectionToken } = planned.value.repositories[0].pullRequests[0].entries[0];
    const api = fixtureApi();
    let attempts = 0;
    const result = await run(
      cwd,
      [...planArgs, "--select", selectionToken],
      async (input, init) => {
        if (new URL(input).pathname.endsWith("/reviews") && ++attempts === 1)
          return new Response(null, { status: 503 });
        return api.fetch(input, init);
      },
    );
    assert.equal(result.code, 0, result.stdout);
    assert.equal(attempts, 2);
    assert.equal(api.requests.filter((path) => path.endsWith("/pulls/42")).length, 1);
  });
});

test("a saved v1 plan stages only the selected repository, PR, and accounts", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [
      scope("core", "sample/core", [42, 43]),
      scope("docs", "sample/docs", [42]),
    ]);
    await putLedger(cwd, "core", [record("sample/core", 42, "11", "author")]);
    await putLedger(cwd, "docs", []);
    const saved = await run(cwd, [...planArgs, "--out", "plan.json"], fixtureApi().fetch);
    assert.equal(saved.code, 0, saved.stdout);
    const fromPlan = [...planArgs, "--from-plan", "plan.json", "--repo", "Sample/Core"];
    const chosen = [...fromPlan, "--candidate", "42:22", "--candidate", "42:33"];
    assert.equal((await run(cwd, [...fromPlan, "--candidate", "42:11"])).code, 1);
    assert.equal((await run(cwd, [...fromPlan, "--candidate", "42:99"])).code, 1);
    assert.equal(
      (await run(cwd, [...fromPlan, "--candidate", "42:22", "--candidate", "42:22"])).code,
      1,
    );
    assert.equal((await run(cwd, [...chosen, "--out", "other.json"])).code, 1);
    const stale = await run(cwd, chosen, fixtureApi({ reviewBody: "Revised evidence" }).fetch);
    assert.equal(stale.code, 6, stale.stdout);
    assert.equal(stale.value.code, "selection_changed");
    assert.deepEqual(stale.value.stagedDraftPaths, []);
    assert.deepEqual(await readdir(join(cwd, "core/.clarissimi")), ["contributions.jsonl"]);

    const api = fixtureApi();
    const staged = await run(cwd, chosen, api.fetch);
    assert.equal(staged.code, 0, staged.stdout);
    assert.equal(api.requests.length, 4);
    assert.ok(
      api.requests.every(
        (path) => path.startsWith("/repos/sample/core/") && !path.includes("/pulls/43"),
      ),
    );
    const drafts = await Promise.all(
      staged.value.stagedDraftPaths.map(async (path) => JSON.parse(await readFile(path, "utf8"))),
    );
    assert.deepEqual(
      drafts.map(({ schemaVersion, contributor, maintainerApprovalStatus }) => [
        schemaVersion,
        contributor.id,
        maintainerApprovalStatus,
      ]),
      [
        ["clarissimi.assessment/v1", "22", "draft"],
        ["clarissimi.assessment/v1", "33", "draft"],
      ],
    );
    const review = await run(join(cwd, "core"), ["review-drafts", "--review", "review.json"]);
    assert.equal(review.value.manifest.schemaVersion, "clarissimi.review-batch/v1");
    assert.equal(review.value.manifest.entries.length, 2);
    assert.equal((await run(cwd, chosen, fixtureApi().fetch)).code, 6);
    assert.deepEqual(await readdir(join(cwd, "docs/.clarissimi")), ["contributions.jsonl"]);
  });
});

test("saved selection rejects a changed checkout and a token for a different account", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const saved = await run(cwd, [...planArgs, "--out", "plan.json"], fixtureApi().fetch);
    assert.equal(saved.code, 0, saved.stdout);
    const choose = [
      ...planArgs,
      "--from-plan",
      "plan.json",
      "--repo",
      "sample/core",
      "--candidate",
      "42:22",
    ];
    const entries = saved.value.repositories[0].pullRequests[0].entries;
    entries[1].selectionToken = entries[2].selectionToken;
    await writeFile(join(cwd, "plan.json"), JSON.stringify(saved.value));
    const swapped = await run(cwd, choose, fixtureApi().fetch);
    assert.equal(swapped.code, 6, swapped.stdout);
    assert.equal(swapped.value.code, "selection_changed");
    assert.deepEqual(swapped.value.stagedDraftPaths, []);

    entries.push(entries[1]);
    await writeFile(join(cwd, "plan.json"), JSON.stringify(saved.value));
    assert.equal((await run(cwd, choose)).code, 1);
    entries.pop();
    await writeFile(join(cwd, "plan.json"), JSON.stringify(saved.value));
    await putLedger(cwd, "other", []);
    await writeScope(cwd, [scope("other", "sample/core", [42])]);
    assert.equal((await run(cwd, choose)).code, 1);
    assert.deepEqual(await readdir(join(cwd, "other/.clarissimi")), ["contributions.jsonl"]);
    assert.deepEqual(await readdir(join(cwd, "core/.clarissimi")), ["contributions.jsonl"]);
  });
});

test("release progress skips verified drafts and only recollects outstanding selections", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42, 43])]);
    await putLedger(cwd, "core", []);
    const saved = await run(cwd, [...planArgs, "--out", "plan.json"], fixtureApi().fetch);
    assert.equal(saved.code, 0);
    const args = [
      ...planArgs,
      "--from-plan",
      "plan.json",
      "--repo",
      "sample/core",
      "--candidate",
      "42:22",
      "--candidate",
      "43:33",
      "--progress",
      "progress.json",
    ];
    const firstApi = fixtureApi({ failed: ["/repos/sample/core/pulls/43"] });
    const first = await run(cwd, args, firstApi.fetch);
    assert.equal(first.code, 6, first.stdout);
    assert.equal(first.value.code, "selection_changed");
    const [firstDraft] = first.value.stagedDraftPaths;
    const firstBytes = await readFile(firstDraft, "utf8");
    const progressPath = first.value.progressFile;
    const before = JSON.parse(await readFile(progressPath, "utf8"));
    assert.equal(before.schemaVersion, "clarissimi.release-progress/v1");
    assert.deepEqual(
      before.entries.map(({ status }) => status),
      ["staged", "pending"],
    );
    assert.equal(before.entries[0].draft, undefined);
    assert.equal((await run(cwd, args)).code, 1);
    const changedSelection = [...args];
    changedSelection[changedSelection.indexOf("43:33")] = "43:22";
    assert.equal((await run(cwd, [...changedSelection, "--resume"])).code, 1);

    const secondApi = fixtureApi();
    const resumed = await run(cwd, [...args, "--resume"], secondApi.fetch);
    assert.equal(resumed.code, 0, resumed.stdout);
    assert.equal(secondApi.requests.length, 4);
    assert.ok(secondApi.requests.every((path) => !path.includes("/pulls/42")));
    assert.deepEqual(resumed.value.reusedDraftPaths, [firstDraft]);
    assert.equal(resumed.value.stagedDraftPaths.length, 2);
    assert.equal(await readFile(firstDraft, "utf8"), firstBytes);
    const final = await run(cwd, [...args, "--resume"]);
    assert.equal(final.code, 0, final.stdout);
    assert.deepEqual(final.value.reusedDraftPaths, resumed.value.stagedDraftPaths);
    assert.equal(await readFile(join(cwd, "core/.clarissimi/contributions.jsonl"), "utf8"), "");

    await writeFile(firstDraft, "Maintainer edits.");
    const drift = await run(cwd, [...args, "--resume"]);
    assert.equal(drift.code, 1, drift.stdout);
    assert.match(drift.value.message, /differs from saved release progress/);
    assert.equal(await readFile(firstDraft, "utf8"), "Maintainer edits.");
  });
});

test("release progress recovers saved author drafts on either side of the exclusive write", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const planned = await run(cwd, planArgs, fixtureApi().fetch);
    const author = planned.value.repositories[0].pullRequests[0].entries[0];
    const args = [...planArgs, "--select", author.selectionToken, "--progress", "progress.json"];
    const staged = await run(cwd, args, fixtureApi().fetch);
    assert.equal(staged.code, 0, staged.stdout);
    const [draftPath] = staged.value.stagedDraftPaths;
    const { progressFile } = staged.value;
    const stagedProgress = JSON.parse(await readFile(progressFile, "utf8"));
    const text = await readFile(draftPath, "utf8");
    async function saveState(entry) {
      await writeFile(progressFile, JSON.stringify({ ...stagedProgress, entries: [entry] }));
    }
    const ready = { ...stagedProgress.entries[0], status: "ready", draft: text };
    await saveState(ready);
    const verified = await run(cwd, [...args, "--resume"]);
    assert.equal(verified.code, 0, verified.stdout);
    assert.deepEqual(verified.value.reusedDraftPaths, [draftPath]);

    await saveState(ready);
    await rm(draftPath);
    const verifyApi = fixtureApi();
    const recovered = await run(cwd, [...args, "--resume"], verifyApi.fetch);
    assert.equal(recovered.code, 0, recovered.stdout);
    assert.deepEqual(recovered.value.reusedDraftPaths, []);
    assert.equal(await readFile(draftPath, "utf8"), text);
    assert.equal(verifyApi.requests.length, 4);
    assert.ok(verifyApi.requests.every((path) => !path.endsWith("/files")));

    await rm(draftPath);
    await saveState({ status: "assessing" });
    const uncertain = await run(cwd, [...args, "--resume"]);
    assert.equal(uncertain.code, 1, uncertain.stdout);
    assert.match(uncertain.value.message, /--retry-provider/);
    const denied = await run(cwd, [...args, "--retry-provider"]);
    assert.equal(denied.code, 1, denied.stdout);
    const retried = await run(cwd, [...args, "--resume", "--retry-provider"], fixtureApi().fetch);
    assert.equal(retried.code, 0, retried.stdout);
    assert.equal(await readFile(draftPath, "utf8"), text);
  });
});

test("release progress is separate from saved plans and ledger locks", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42])]);
    await putLedger(cwd, "core", []);
    const saved = await run(cwd, [...planArgs, "--out", "plan.json"], fixtureApi().fetch);
    assert.equal(saved.code, 0);
    const chosen = [
      ...planArgs,
      "--from-plan",
      "plan.json",
      "--repo",
      "sample/core",
      "--candidate",
      "42:22",
    ];
    for (const path of [
      "plan.json",
      "scope.json",
      "core/.clarissimi/contributions.jsonl",
      "core/.clarissimi/contributions.jsonl.lock",
      "core/.clarissimi/drafts/progress.json",
    ]) {
      const result = await run(cwd, [...chosen, "--progress", path]);
      assert.equal(result.code, 1, result.stdout);
    }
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

test("PR-scoped acknowledgments filter by repository and PR, with an optional date window", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [
      scope("docs", "sample/docs", [43]),
      scope("core", "sample/core", [44, 42]),
    ]);
    const undated = record("sample/core", 44, "33", "legacy");
    delete undated.source.mergedAt;
    await putLedger(cwd, "core", [
      record("Sample/Core", 42, "11", "core-selected"),
      record("sample/core", 43, "22", "core-unselected"),
      undated,
    ]);
    await putLedger(cwd, "docs", [
      record("sample/docs", 42, "11", "docs-unselected"),
      record("sample/docs", 43, "22", "at-end", "2026-08-01T00:00:00.000Z"),
    ]);
    const prNotes = ["release-notes", "--scope", "scope.json", "--scope-prs"];
    const save = await run(cwd, [...prNotes, "--out", "selected.json"]);
    assert.equal(save.code, 0, save.stdout);
    assert.equal(save.value.included, 3);
    const result = JSON.parse(await readFile(join(cwd, "selected.json"), "utf8"));
    assert.equal(result.schemaVersion, "clarissimi.release-notes/v2");
    assert.equal(result.window, null);
    assert.deepEqual(result.selection, [
      { repository: "sample/core", pullRequests: [42, 44] },
      { repository: "sample/docs", pullRequests: [43] },
    ]);
    assert.deepEqual(
      result.groups[0].entries.map(({ repository, pullRequestNumber, login, mergedAt }) => [
        repository,
        pullRequestNumber,
        login,
        mergedAt,
      ]),
      [
        ["sample/core", 42, "core-selected", "2026-07-08T00:00:00.000Z"],
        ["sample/core", 44, "legacy", null],
        ["sample/docs", 43, "at-end", "2026-08-01T00:00:00.000Z"],
      ],
    );
    assert.deepEqual(result.undated, []);
    const intersection = await run(cwd, [...notesArgs, "--scope-prs", "--out", "intersection.md"]);
    assert.equal(intersection.value.included, 1);
    assert.equal(intersection.value.excludedWithoutMergedAt, 1);
    const markdown = await readFile(join(cwd, "intersection.md"), "utf8");
    assert.match(markdown, /Selected pull requests:/);
    assert.match(markdown, /core\\-selected/);
    assert.match(markdown, /Records without a merge date/);
    assert.doesNotMatch(markdown, /core\\-unselected|docs\\-unselected|at\\-end/);
    assert.equal(
      (await run(cwd, [...prNotes, "--from", "2026-07-01", "--out", "bad.json"])).code,
      1,
    );
    assert.equal((await run(cwd, [...prNotes, "--out", "selected.json"])).code, 7);

    const legacy = await run(cwd, [...notesArgs, "--out", "legacy.json"]);
    assert.equal(legacy.value.included, 3);
    assert.equal(legacy.value.selection, undefined);
    const legacyDocument = JSON.parse(await readFile(join(cwd, "legacy.json"), "utf8"));
    assert.equal(legacyDocument.schemaVersion, "clarissimi.release-notes/v1");
    assert.deepEqual(Object.keys(legacyDocument).sort(), [
      "groups",
      "repositories",
      "schemaVersion",
      "undated",
      "window",
    ]);
    assert.deepEqual(
      legacyDocument.groups[0].entries.map(({ login }) => login),
      ["core-selected", "core-unselected", "docs-unselected"],
    );
    await writeScope(cwd, [scope("docs", "sample/docs")]);
    assert.equal((await run(cwd, [...prNotes, "--out", "missing-prs.json"])).code, 1);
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

test("planning bounds nested GitHub reads and keeps scope order and saved v1 data", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42, 43, 44, 45, 46])]);
    await putLedger(cwd, "core", []);
    const api = fixtureApi();
    let active = 0,
      peak = 0;
    const fetch = async (input, init) => {
      active++;
      peak = Math.max(peak, active);
      try {
        const path = new URL(input).pathname;
        await new Promise((resolve) => setTimeout(resolve, path.endsWith("/pulls/42") ? 20 : 2));
        if (path.includes("/issues/")) {
          const number = Number(path.split("/").at(-1));
          return Response.json({
            number,
            title: "Issue",
            html_url: "https://github.com/sample/core/issues/" + number,
            user: { id: 33, login: "reporter" },
          });
        }
        const response = await api.fetch(input, init);
        if (/pulls\/\d+$/.test(path)) {
          const pr = await response.json();
          return Response.json({
            ...pr,
            body: "Closes #7. Fixes #8. Resolves #" + (pr.number + 10) + ".",
          });
        }
        return response;
      } finally {
        active--;
      }
    };
    const serial = await run(cwd, [...planArgs, "--concurrency", "1"], fetch);
    assert.equal(serial.code, 0, serial.stdout);
    assert.equal(peak, 1);
    const parallel = await run(
      cwd,
      [...planArgs, "--concurrency", "3", "--stats", "--out", "plan.json"],
      fetch,
    );
    assert.equal(parallel.code, 0, parallel.stdout);
    assert.equal(peak, 3);
    const { stats, ...plan } = parallel.value;
    assert.equal(stats.requests, 22);
    assert.equal(stats.reusedIssues, 8);
    assert.ok(stats.elapsedMs >= 0);
    assert.deepEqual(plan, { ...serial.value, planPath: join(cwd, "plan.json") });
    assert.deepEqual(JSON.parse(await readFile(plan.planPath, "utf8")), plan);
    for (const n of ["0", "7", "1.5", "01", "x"])
      assert.equal((await run(cwd, [...planArgs, "--concurrency", n])).code, 1);
    const token = plan.repositories[0].pullRequests[0].entries[0].selectionToken;
    for (const flags of [["--stats"], ["--concurrency", "2"]])
      assert.equal((await run(cwd, [...planArgs, "--select", token, ...flags])).code, 1);
  });
});

test("failed public issue lookups are retried on the next PR", async () => {
  await withTemp(async (cwd) => {
    await writeScope(cwd, [scope("core", "sample/core", [42, 43])]);
    await putLedger(cwd, "core", []);
    const api = fixtureApi();
    let attempts = 0;
    const result = await run(cwd, [...planArgs, "--stats"], (input, init) => {
      if (new URL(input).pathname.endsWith("/issues/7") && ++attempts === 1)
        return new Response(null, { status: 403 });
      return api.fetch(input, init);
    });
    assert.equal(attempts, 2);
    assert.equal(result.value.stats.reusedIssues, 0);
    assert.deepEqual(
      result.value.repositories[0].pullRequests.map((pr) => pr.status),
      ["partial", "complete"],
    );
  });
});
