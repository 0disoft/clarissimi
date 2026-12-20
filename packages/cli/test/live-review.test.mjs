import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";

import { checkExternalDraftApproval } from "@clarissimi/core";

import { runCli } from "../dist/index.js";
import { stageResumableBatch } from "../dist/live-progress.js";

const repoFlags = ["--repo", "sample/project", "--prs", "42,43"];

for (const jsonOutput of [true, false]) {
  for (const jsonBody of [true, false]) {
    test(`live CLI hides GitHub error bodies (${jsonOutput}:${jsonBody})`, async () => {
      await withTemp(async (cwd) => {
        const marker = "AUDIT_RESPONSE_MARKER";
        const message = marker.repeat(2_048);
        let stdout = "",
          stderr = "";
        const code = await runCli(
          [
            "recognize",
            "--pr",
            "https://github.com/sample/project/pull/42",
            ...(jsonOutput ? ["--json"] : []),
          ],
          {
            cwd,
            env: {},
            fetch: async () =>
              new Response(jsonBody ? JSON.stringify({ message }) : message, { status: 403 }),
            stdout: (text) => {
              stdout += text;
            },
            stderr: (text) => {
              stderr += text;
            },
          },
        );
        assert.notEqual(code, 0);
        assert.equal((stdout + stderr).includes(marker), false);
        assert.ok(stdout.length + stderr.length < 512);
        assert.deepEqual(await readdir(cwd), []);
      });
    });
  }
}

test("live recognition accepts a real PR URL and stays read-only by default", async () => {
  await withTemp(async (cwd) => {
    const api = githubApi();
    const result = await run(
      ["recognize", "--pr", "https://github.com/sample/project/pull/42"],
      cwd,
      api.fetch,
    );
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.value.fixtureKind, "live-github");
    assert.equal(result.value.results[0].assessment.maintainerApprovalStatus, "draft");
    assert.deepEqual(await readdir(cwd), []);
    assert.equal(api.requests.length, 4);
  });
});

test("live recognition preserves .github for both PR selection forms", async () => {
  await withTemp(async (cwd) => {
    for (const flags of [
      ["--pr", "https://github.com/sample/.github/pull/42"],
      ["--repo", "sample/.github", "--prs", "42"],
    ]) {
      const api = githubApi(1, false, false, "sample/.github");
      const result = await run(["recognize", ...flags], cwd, api.fetch);
      assert.equal(result.code, 0, result.stdout);
      assert.equal(result.value.results[0].assessment.source.repository, "sample/.github");
      assert.equal(new URL(api.requests[0]).pathname, "/repos/sample/.github/pulls/42");
    }
  });
});

test("selected real PRs stage, review, approve and publish in one batch", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    assert.equal(staged.code, 0, staged.stdout);
    assert.equal(staged.value.stagedDraftPaths.length, 2);
    const review = await run(["review-drafts", "--review", "review.json"], cwd);
    assert.equal(review.code, 0, review.stdout);
    assert.equal(review.value.manifest.entries.length, 2);
    assert.equal(JSON.stringify(review.value).includes("patchExcerpt"), false);
    const approved = await approve(cwd);
    assert.equal(approved.code, 0, approved.stdout);
    assert.equal(approved.value.imported, 2);
    const ledger = await readFile(join(cwd, ".clarissimi/contributions.jsonl"), "utf8");
    assert.equal(ledger.trim().split("\n").length, 2);
    assert.ok((await readFile(join(cwd, "CONTRIBUTORS.md"), "utf8")).includes("octocat"));
    for (const path of staged.value.stagedDraftPaths) {
      assert.equal(checkExternalDraftApproval(JSON.parse(await readFile(path, "utf8"))), "valid");
    }
    const next = await run(
      ["recognize", "--repo", "sample/project", "--prs", "44", "--mode", "stage-draft"],
      cwd,
      githubApi().fetch,
    );
    assert.equal(next.code, 0, next.stdout);
    const nextReview = await run(["review-drafts", "--review", "next-review.json"], cwd);
    assert.equal(nextReview.code, 0, nextReview.stdout);
    assert.equal(nextReview.value.manifest.entries.length, 1);
  });
});

test("mixed review imports 16 of 20 in manifest order and preserves the other drafts", async () => {
  await withTemp(async (cwd) => {
    const prs = Array.from({ length: 20 }, (_, i) => i + 40).join(",");
    const staged = await run(
      ["recognize", "--repo", "sample/project", "--prs", prs, "--mode", "stage-draft"],
      cwd,
      githubApi().fetch,
    );
    assert.equal(staged.code, 0, staged.stdout);
    const review = ["review-drafts", "--review", "review.json"];
    const {
      value: { manifest },
    } = await run(review, cwd);
    const entries = manifest.entries.map(({ filename, contentSha256 }, i) => ({
      filename,
      contentSha256,
      decision: i < 16 ? "approve" : i < 19 ? "defer" : "request_changes",
    }));
    const decisionFile = join(cwd, "decisions.json");
    const decisions = JSON.stringify({
      schemaVersion: "clarissimi.review-decisions/v1",
      entries: entries.toReversed(),
    });
    await writeFile(decisionFile, decisions);
    const readDraft = (entry) => readFile(join(manifest.draftsDir, entry.filename), "utf8");
    const held = await Promise.all(entries.slice(16).map(readDraft));
    const approved = await run([...review, "--approve", "--decisions", "decisions.json"], cwd);
    assert.equal(approved.code, 0, approved.stdout);
    assert.equal(approved.value.imported, 16);
    assert.deepEqual(
      approved.value.deferred,
      entries.slice(16, 19).map((entry) => entry.filename),
    );
    assert.deepEqual(approved.value.changesRequested, [entries[19].filename]);
    const ledger = await readFile(join(cwd, ".clarissimi/contributions.jsonl"), "utf8");
    const rows = ledger
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(
      rows.map((row) => row.source.pullRequestNumber),
      manifest.entries.slice(0, 16).map((entry) => entry.assessment.source.pullRequestNumber),
    );
    assert.deepEqual(await Promise.all(entries.slice(16).map(readDraft)), held);
    assert.equal(await readFile(decisionFile, "utf8"), decisions);
    for (const entry of entries.slice(0, 16))
      assert.equal(checkExternalDraftApproval(JSON.parse(await readDraft(entry))), "valid");
    const pending = await run(["review-drafts", "--review", "pending.json"], cwd);
    assert.equal(pending.value.manifest.entries.length, 4);
    assert.equal((await run(["rebuild", "--check", "--out-dir", "."], cwd)).code, 0);
  });
});

test("decision imports reject incomplete, unknown, duplicate and stale entries before publication", async () => {
  await withTemp(async (cwd) => {
    await stageBatch(cwd);
    const review = ["review-drafts", "--review", "review.json"];
    const {
      value: { manifest },
    } = await run(review, cwd);
    const [first, second] = manifest.entries.map(({ filename, contentSha256 }, i) => ({
      filename,
      contentSha256,
      decision: i ? "defer" : "approve",
    }));
    const path = join(cwd, "decisions.json");
    const apply = [...review, "--approve", "--decisions", path];
    const save = (entries) =>
      writeFile(path, JSON.stringify({ schemaVersion: "clarissimi.review-decisions/v1", entries }));
    assert.equal((await run([...review, "--decisions", path], cwd)).code, 1);
    for (const entries of [
      [],
      [first],
      [first, first],
      [first, second, second],
      [first, { ...second, filename: "other.json" }],
      [first, { ...second, contentSha256: first.contentSha256 }],
      [first, { ...second, decision: "accept" }],
    ]) {
      await save(entries);
      assert.equal((await run(apply, cwd)).code, 1);
    }
    await save([{ ...first, decision: "request_changes" }, second]);
    const held = await run(apply, cwd);
    assert.equal(held.code, 0, held.stdout);
    assert.equal(held.value.imported, 0);
    const file = join(manifest.draftsDir, second.filename);
    const draft = JSON.parse(await readFile(file, "utf8"));
    await writeFile(
      file,
      JSON.stringify({ ...draft, publicRecognitionText: "Changed after review." }),
    );
    await save([first, second]);
    assert.equal((await run(apply, cwd)).code, 6);
    await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });
    await assert.rejects(readFile(join(cwd, "CONTRIBUTORS.md")), { code: "ENOENT" });
    assert.equal(
      JSON.parse(await readFile(join(manifest.draftsDir, first.filename), "utf8"))
        .maintainerApprovalStatus,
      "draft",
    );
  });
});

test("interactive review adds a pinned offline export only on request", async () => {
  await withTemp(async (cwd) => {
    await stageBatch(cwd);
    const review = await run(["review-drafts", "--review", "review.json"], cwd);
    const rendered = await run(
      ["render-review", "--review", "review.json", "--out", "interactive.html", "--interactive"],
      cwd,
    );
    assert.equal(rendered.code, 0, rendered.stdout);
    const html = await readFile(rendered.value.htmlPath, "utf8");
    const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
    const digest = createHash("sha256").update(script).digest("base64");
    assert.ok(html.includes("sha256-" + digest));
    assert.equal(html.match(/type="radio"/g).length, 6);
    assert.match(html, /disabled>Download decisions/);
    assert.match(script, /clarissimi.review-decisions\/v1/);
    for (const entry of review.value.manifest.entries) {
      assert.ok(html.includes('data-hash="' + entry.contentSha256 + '"'));
      assert.ok(!script.includes(entry.filename));
    }
    await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });
  });
});

test("explicit selection reviews only two pending drafts from a large inbox in v1 format", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    const [first, second] = staged.value.stagedDraftPaths;
    const inbox = dirname(first);
    const legacy = await run(["review-drafts", "--review", "legacy.json"], cwd);
    assert.equal(legacy.code, 0, legacy.stdout);
    assert.equal(legacy.value.manifest.schemaVersion, "clarissimi.review-batch/v1");

    for (let index = 0; index < 24; index += 1)
      await copyFile(first, join(inbox, `unselected-${index}.json`));
    const overLimit = await run(["review-drafts", "--review", "all.json"], cwd);
    assert.equal(overLimit.code, 1, overLimit.stdout);
    assert.match(overLimit.value.message, /Repeat --draft/);
    await writeFile(join(inbox, "malformed.json"), "invalid JSON");

    const selected = await run(
      [
        "review-drafts",
        "--review",
        "review.json",
        "--draft",
        basename(second),
        `--draft=${basename(first)}`,
      ],
      cwd,
    );
    assert.equal(selected.code, 0, selected.stdout);
    assert.equal(selected.stderr, "");
    assert.deepEqual(selected.value.manifest, legacy.value.manifest);
    assert.equal(
      await readFile(join(cwd, "review.json"), "utf8"),
      await readFile(join(cwd, "legacy.json"), "utf8"),
    );
    await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });
    const unselected = await readFile(join(inbox, "unselected-0.json"), "utf8");

    const approved = await approve(cwd);
    assert.equal(approved.code, 0, approved.stdout);
    assert.equal(approved.value.imported, 2);
    assert.equal(await readFile(join(inbox, "unselected-0.json"), "utf8"), unselected);
    assert.equal(await readFile(join(inbox, "malformed.json"), "utf8"), "invalid JSON");

    const alreadyApproved = await run(
      ["review-drafts", "--review", "again.json", "--draft", basename(first)],
      cwd,
    );
    assert.equal(alreadyApproved.code, 1, alreadyApproved.stdout);
    assert.match(alreadyApproved.value.message, /already approved/);
    await assert.rejects(readFile(join(cwd, "again.json")), { code: "ENOENT" });
  });
});

test("invalid explicit draft selections fail before writing a manifest", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    const first = staged.value.stagedDraftPaths[0];
    const filename = basename(first);
    await mkdir(join(dirname(first), "directory.json"));
    const cases = [
      [["--draft"], /requires a value/],
      [["--draft="], /cannot be empty/],
      [["--draft", "../outside.json"], /JSON basename/],
      [["--draft", "..\\outside.json"], /JSON basename/],
      [["--draft", "draft.txt"], /JSON basename/],
      [["--draft", filename, `--draft=${filename}`], /unique/],
      [["--draft", "missing.json"], /was not found/],
      [["--draft", "directory.json"], /regular file/],
      [["--draft", filename, "--approve"], /omit --draft/],
      [Array.from({ length: 26 }, (_, index) => `--draft=entry-${index}.json`), /1 to 25/],
    ];
    for (const [flags, message] of cases) {
      const result = await run(["review-drafts", "--review", "review.json", ...flags], cwd);
      assert.equal(result.code, 1, result.stdout);
      assert.equal(result.stderr, "");
      assert.match(result.value.message, message);
      await assert.rejects(readFile(join(cwd, "review.json")), { code: "ENOENT" });
    }
  });
});

test("CLI surfaces other contributors as candidates and stages only the PR author's draft", async () => {
  await withTemp(async (cwd) => {
    const result = await run(
      ["recognize", "--pr", "https://github.com/sample/project/pull/42", "--mode", "stage-draft"],
      cwd,
      githubApi(1, true).fetch,
    );
    assert.equal(result.code, 0, result.stdout);
    const entry = result.value.results[0];
    assert.equal(entry.assessment.contributor.login, "octocat");
    assert.deepEqual(
      entry.contributorCandidates.map((candidate) => candidate.roles),
      [["reviewer"], ["issue_reporter"]],
    );
    assert.equal(result.value.stagedDraftPaths.length, 1);
    assert.equal((await readdir(join(cwd, ".clarissimi/drafts"))).length, 1);
    assert.equal(result.value.publicOutputsRendered, false);
  });
});

test("selected accounts stage one draft per PR and render the exact batch reviewed for approval", async () => {
  await withTemp(async (cwd) => {
    const api = githubApi(1, true, true);
    const flags = ["recognize", "--repo", "sample/project", "--prs", "42", "--mode", "stage-draft"];
    const author = await run(flags, cwd, api.fetch);
    assert.equal(author.code, 0, author.stdout);
    const [authorPath] = author.value.stagedDraftPaths;
    assert.equal(basename(authorPath), "sample-project-merged_pull_request-42.json");
    const authorContent = await readFile(authorPath, "utf8");
    const staged = await run(
      [...flags, "--candidate", "2", "--candidate=3", "--provider", "openai-compatible"],
      cwd,
      api.fetch,
    );
    assert.equal(staged.code, 0, staged.stdout);
    assert.deepEqual(
      staged.value.stagedCandidates.map(({ contributor, roles }) => [contributor.id, roles]),
      [
        ["2", ["reviewer"]],
        ["3", ["reviewer", "issue_reporter"]],
      ],
    );
    const [reviewerPath, reporterPath] = staged.value.stagedDraftPaths;
    assert.deepEqual(
      (await readdir(dirname(authorPath))).sort(),
      [authorPath, reviewerPath, reporterPath].map((path) => basename(path)).sort(),
    );
    assert.equal(await readFile(authorPath, "utf8"), authorContent);
    const reporterContent = await readFile(reporterPath, "utf8");
    assert.doesNotMatch(reporterContent, /REVIEW_BODY_MARKER|ISSUE_BODY_MARKER|"excerpt"/);
    const reporter = JSON.parse(reporterContent);
    assert.equal(reporter.schemaVersion, JSON.parse(authorContent).schemaVersion);
    assert.equal(reporter.maintainerApprovalStatus, "draft");
    assert.equal(reporter.contributionType, "other");
    assert.deepEqual(reporter.source, JSON.parse(authorContent).source);
    assert.deepEqual(
      reporter.evidenceRefs.map((ref) => ref.kind),
      ["review", "issue"],
    );
    assert.deepEqual(
      reporter.claimEvidenceLinks
        .filter((link) => link.field === "publicRecognitionText")
        .map((link) => link.evidenceRefIndexes),
      [[0], [1]],
    );
    assert.match(reporter.publicRecognitionText, /review.*Reported an issue linked to PR #42\./);
    await writeFile(
      reporterPath,
      JSON.stringify({ ...reporter, suggestedBadge: 'Reviewer & <em>"Reporter"</em>' }),
    );

    const review = await run(
      [
        "review-drafts",
        "--review",
        "review.json",
        "--draft",
        basename(reviewerPath),
        "--draft",
        basename(reporterPath),
      ],
      cwd,
    );
    assert.equal(review.code, 0, review.stdout);
    assert.equal(review.value.manifest.schemaVersion, "clarissimi.review-batch/v1");
    const manifestContent = await readFile(join(cwd, "review.json"), "utf8");
    const pageArgs = ["render-review", "--review", "review.json", "--out", "review.html"];
    const page = await run(pageArgs, cwd);
    assert.equal(page.code, 0, page.stdout);
    assert.equal(page.value.drafts, 2);
    const html = await readFile(page.value.htmlPath, "utf8");
    assert.match(html, /Proposed public wording/);
    assert.match(html, /Evidence summary/);
    assert.ok(html.includes(reporter.publicRecognitionText));
    assert.ok(html.includes("Reviewer &amp; &lt;em&gt;&quot;Reporter&quot;&lt;/em&gt;"));
    assert.match(html, /href="#draft-\d-evidence-2"/);
    assert.match(html, /href="https:\/\/github\.com\/sample\/project\/issues\/7"/);
    assert.match(
      html,
      /href="https:\/\/github\.com\/sample\/project\/pull\/42#pullrequestreview-102"/,
    );
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html, /<script|<img|<em>|REVIEW_BODY_MARKER|ISSUE_BODY_MARKER/);
    for (const entry of review.value.manifest.entries) {
      assert.ok(html.includes(entry.filename));
      assert.ok(html.includes(entry.contentSha256));
    }
    assert.equal(await readFile(join(cwd, "review.json"), "utf8"), manifestContent);
    assert.equal((await run(pageArgs, cwd)).code, 7);
    assert.equal(await readFile(page.value.htmlPath, "utf8"), html);
    await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });

    const approved = await approve(cwd);
    assert.equal(approved.code, 0, approved.stdout);
    const ledger = await readFile(join(cwd, ".clarissimi/contributions.jsonl"), "utf8");
    assert.deepEqual(
      ledger
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line).contributor.id)
        .sort(),
      ["2", "3"],
    );
    assert.equal(await readFile(authorPath, "utf8"), authorContent);
    assert.equal((await run(["rebuild", "--out-dir", ".", "--check"], cwd)).code, 0);
  });
});

test("candidate selection checks mode, duplicates, availability and existing drafts before staging", async () => {
  await withTemp(async (cwd) => {
    const base = ["recognize", "--repo", "sample/project"];
    const stage = [...base, "--prs", "42", "--mode", "stage-draft"];
    for (const flags of [
      [...base, "--prs", "42", "--candidate", "2"],
      [...base, "--prs", "42,43", "--mode", "stage-draft", "--candidate", "2"],
      [...stage, "--progress", "progress.json", "--candidate", "2"],
      [...stage, "--candidate", "2", "--candidate=2"],
    ])
      assert.equal((await run(flags, cwd)).code, 1);

    const api = githubApi(1, true);
    const unavailable = await run(
      [...stage, "--candidate=2", "--candidate=123456"],
      cwd,
      api.fetch,
    );
    assert.equal(unavailable.code, 1);
    assert.match(unavailable.value.message, /not found in the collected candidates/);
    assert.deepEqual(await readdir(cwd), []);

    const existing = await run([...stage, "--candidate=3"], cwd, api.fetch);
    assert.equal(existing.code, 0, existing.stdout);
    const [first] = existing.value.stagedDraftPaths;
    const prior = await readFile(first, "utf8");
    const conflict = await run([...stage, "--candidate=2", "--candidate=3"], cwd, api.fetch);
    assert.equal(conflict.code, 7, conflict.stdout);
    assert.deepEqual(await readdir(dirname(first)), [basename(first)]);
    assert.equal(await readFile(first, "utf8"), prior);
  });
});

test("HTML renders saved v1 reviews offline and rejects changed manifest assessments", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    assert.equal(staged.code, 0, staged.stdout);
    const [legacyPath] = staged.value.stagedDraftPaths;
    const legacyDraft = JSON.parse(await readFile(legacyPath, "utf8"));
    delete legacyDraft.claimEvidenceLinks;
    await writeFile(legacyPath, JSON.stringify(legacyDraft));
    const review = await run(["review-drafts", "--review", "review.json"], cwd);
    assert.equal(review.code, 0, review.stdout);
    await rm(dirname(staged.value.stagedDraftPaths[0]), { recursive: true });
    const pageArgs = ["render-review", "--review", "review.json", "--out"];
    const saved = await run([...pageArgs, "saved.html"], cwd);
    assert.equal(saved.code, 0, saved.stdout);
    const html = await readFile(saved.value.htmlPath, "utf8");
    assert.match(html, /No claim-level evidence links in this draft/);
    assert.ok(html.includes(review.value.manifest.entries[0].contentSha256));

    const changed = review.value.manifest;
    changed.entries[0].assessment.suggestedBadge = "Changed badge";
    await writeFile(join(cwd, "review.json"), JSON.stringify(changed));
    const rejected = await run([...pageArgs, "rejected.html"], cwd);
    assert.equal(rejected.code, 6, rejected.stdout);
    assert.deepEqual(rejected.value.issueCodes, ["approval_snapshot_mismatch"]);
    await assert.rejects(readFile(join(cwd, "rejected.html")), { code: "ENOENT" });
  });
});

for (const input of [
  ["--pr", "https://github.com.example.test/sample/project/pull/42"],
  ["--pr", "https://github.com/sample/project/pull/42?extra=1"],
  ["--pr", "https://github.com/sample/project/pull/42", "--repo", "sample/project"],
  ["--repo", "sample/project", "--prs", "42,42"],
  ["--repo", "sample/project", "--prs", "42,,43"],
  ["--repo", "sample/project", "--prs", "9007199254740992"],
  ["--repo", "sample/project", "--prs", Array.from({ length: 26 }, (_, i) => i + 1).join(",")],
  [...repoFlags, "--fixture", "fixture.json"],
]) {
  test(`live input rejected before network: ${input.slice(0, 2).join(" ")} (${input.length}) ${input.at(-1)}`, async () => {
    await withTemp(async (cwd) => {
      const result = await run(["recognize", ...input], cwd, async () =>
        assert.fail("invalid input must not fetch"),
      );
      assert.equal(result.code, 1, result.stdout);
      assert.deepEqual(await readdir(cwd), []);
    });
  });
}

test("large PRs require explicit partial collection and expose omitted evidence", async () => {
  await withTemp(async (cwd) => {
    const strict = await run(
      ["recognize", "--repo", "sample/project", "--prs", "42"],
      cwd,
      githubApi(130).fetch,
    );
    assert.equal(strict.code, 4, strict.stdout);
    const partial = await run(
      ["recognize", "--repo", "sample/project", "--prs", "42", "--allow-partial"],
      cwd,
      githubApi(130).fetch,
    );
    assert.equal(partial.code, 0, partial.stdout);
    assert.equal(partial.value.results[0].collectionCoverage.changedFilesCollected, 100);
    assert.equal(partial.value.results[0].collectionCoverage.changedFilesOmittedAtLeast, 1);
    assert.deepEqual(await readdir(cwd), []);
  });
});

for (const target of ["draft", "manifest"]) {
  test(`batch approval rejects changed ${target} without approving the first draft`, async () => {
    await withTemp(async (cwd) => {
      const staged = await stageBatch(cwd);
      assert.equal((await run(["review-drafts", "--review", "review.json"], cwd)).code, 0);
      const path = target === "draft" ? staged.value.stagedDraftPaths[1] : join(cwd, "review.json");
      const value = JSON.parse(await readFile(path, "utf8"));
      const assessment = target === "draft" ? value : value.entries[1].assessment;
      assessment.publicRecognitionText = "Changed recognition after review.";
      for (const link of assessment.claimEvidenceLinks) {
        if (link.field === "publicRecognitionText") link.text = assessment.publicRecognitionText;
      }
      await writeFile(path, JSON.stringify(value));
      const result = await approve(cwd);
      assert.equal(result.code, 6, result.stdout);
      assert.ok(result.value.issueCodes.includes("approval_snapshot_mismatch"));
      assert.equal(
        JSON.parse(await readFile(staged.value.stagedDraftPaths[0], "utf8"))
          .maintainerApprovalStatus,
        "draft",
      );
      await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
        code: "ENOENT",
      });
    });
  });
}

test("staging never overwrites an existing draft and reports already saved paths", async () => {
  await withTemp(async (cwd) => {
    const first = await run(
      ["recognize", "--repo", "sample/project", "--prs", "43", "--mode", "stage-draft"],
      cwd,
      githubApi().fetch,
    );
    const path = first.value.stagedDraftPaths[0];
    const original = await readFile(path, "utf8");
    const result = await stageBatch(cwd);
    assert.equal(result.code, 7, result.stdout);
    assert.equal(result.value.stagedDraftPaths.length, 1);
    assert.equal(await readFile(path, "utf8"), original);
  });
});

test("resumable recognition retries a transient read and skips a previously staged PR", async () => {
  await withTemp(async (cwd) => {
    const args = [
      "recognize",
      ...repoFlags,
      "--mode",
      "stage-draft",
      "--progress",
      "progress.json",
      "--allow-partial",
    ];
    const progressPath = join(cwd, "progress.json");
    const api = githubApi(101, true);
    const attempts = new Map();
    const first = await run(args, cwd, async (input, init) => {
      const path = new URL(input).pathname;
      attempts.set(path, (attempts.get(path) ?? 0) + 1);
      if (path.endsWith("/pulls/43") || (path.endsWith("/pulls/42") && attempts.get(path) === 1))
        return new Response(null, { status: 503 });
      return api.fetch(input, init);
    });
    assert.equal(first.code, 4, first.stdout);
    assert.equal(attempts.get("/repos/sample/project/pulls/42"), 2);
    assert.equal(attempts.get("/repos/sample/project/pulls/43"), 2);
    const initialProgress = await readFile(progressPath, "utf8");
    const before = JSON.parse(initialProgress);
    assert.deepEqual(
      before.entries.map((entry) => entry.status),
      ["staged", "pending"],
    );
    assert.equal(initialProgress.includes("Closes #7"), false);
    assert.equal(initialProgress.includes("patchExcerpt"), false);
    assert.ok(!("draft" in before.entries[0]));
    const mismatch = await run(
      [...args.filter((value) => value !== "--allow-partial"), "--resume"],
      cwd,
    );
    assert.equal(mismatch.code, 1, mismatch.stdout);

    const secondApi = githubApi();
    const resumed = await run([...args, "--resume"], cwd, secondApi.fetch);
    assert.equal(resumed.code, 0, resumed.stdout);
    assert.deepEqual(
      resumed.value.results.map(({ pullRequestNumber }) => pullRequestNumber),
      [42, 43],
    );
    assert.equal(resumed.value.results[0].collectionCoverage.changedFilesOmittedAtLeast, 1);
    assert.equal(resumed.value.results[1].collectionCoverage.changedFilesOmittedAtLeast, 0);
    assert.ok(secondApi.requests.every((url) => !url.includes("/pulls/42")));
    assert.equal((await run([...args, "--resume"], cwd)).code, 0);
    await assert.rejects(readFile(join(cwd, ".clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });
    await writeFile(resumed.value.stagedDraftPaths[0], "maintainer edit");
    const drift = await run([...args, "--resume"], cwd);
    assert.equal(drift.code, 1, drift.stdout);
    assert.match(drift.value.message, /differs from saved progress/);
    assert.equal(await readFile(resumed.value.stagedDraftPaths[0], "utf8"), "maintainer edit");
  });
});

test("resume verifies a saved ready draft after an exclusive-write conflict", async () => {
  await withTemp(async (cwd) => {
    const args = ["recognize", "--repo", "sample/project", "--prs", "42", "--mode", "stage-draft"];
    const existing = await run(args, cwd, githubApi().fetch);
    assert.equal(existing.code, 0, existing.stdout);
    const draftPath = existing.value.stagedDraftPaths[0];
    await writeFile(draftPath, "existing draft");
    const journalArgs = [...args, "--progress", "progress.json"];
    const conflict = await run(journalArgs, cwd, githubApi().fetch);
    assert.equal(conflict.code, 1, conflict.stdout);
    const progressPath = join(cwd, "progress.json");
    const {
      entries: [receipt],
    } = JSON.parse(await readFile(progressPath, "utf8"));
    assert.equal(receipt.status, "ready");
    assert.equal(await readFile(draftPath, "utf8"), "existing draft");
    await rename(draftPath, `${draftPath}.backup`);
    await writeFile(draftPath, receipt.draft);

    const resumed = await run([...journalArgs, "--resume"], cwd);
    assert.equal(resumed.code, 0, resumed.stdout);
    assert.deepEqual(resumed.value.stagedDraftPaths, [draftPath]);
    assert.equal(await readFile(draftPath, "utf8"), receipt.draft);
    assert.equal(await readFile(`${draftPath}.backup`, "utf8"), "existing draft");
    assert.equal(JSON.parse(await readFile(progressPath, "utf8")).entries[0].status, "staged");
    assert.equal((await run(journalArgs, cwd)).code, 1);
  });
});

test("an uncertain provider call requires explicit retry before any fresh assessment", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    const assessment = JSON.parse(await readFile(staged.value.stagedDraftPaths[0], "utf8"));
    const collectionCoverage = staged.value.results[0].collectionCoverage;
    const options = {
      cwd,
      progressFile: join(cwd, "progress.json"),
      resume: false,
      retryProvider: false,
      plan: {
        repository: "sample/project",
        draftsDir: join(cwd, "resumed-inbox"),
        numbers: [42],
        allowPartialFiles: false,
        providerFingerprint: "fixture",
      },
    };
    await assert.rejects(
      stageResumableBatch({
        ...options,
        async assess(number, markStarted) {
          assert.equal(number, 42);
          await markStarted();
          throw new Error("simulated interrupted provider response");
        },
      }),
      /simulated interrupted/,
    );
    await assert.rejects(
      stageResumableBatch({
        ...options,
        resume: true,
        assess: () => assert.fail("An uncertain outcome must not auto-retry"),
      }),
      /--retry-provider/,
    );
    const result = await stageResumableBatch({
      ...options,
      resume: true,
      retryProvider: true,
      async assess(_number, markStarted) {
        await markStarted();
        return { assessment, collectionCoverage };
      },
    });
    assert.equal(result.stagedDraftPaths.length, 1);
  });
});

test("batch approval refuses output overlap with a reviewed draft", async () => {
  await withTemp(async (cwd) => {
    const staged = await stageBatch(cwd);
    await run(["review-drafts", "--review", "review.json"], cwd);
    const result = await run(
      [
        "review-drafts",
        "--review",
        "review.json",
        "--approve",
        "--ledger",
        staged.value.stagedDraftPaths[0],
      ],
      cwd,
    );
    assert.notEqual(result.code, 0);
    assert.equal(
      JSON.parse(await readFile(staged.value.stagedDraftPaths[0], "utf8")).maintainerApprovalStatus,
      "draft",
    );
  });
});

test("duplicate ledger identity rejects the entire reviewed batch", async () => {
  await withTemp(async (cwd) => {
    await stageBatch(cwd);
    await run(["review-drafts", "--review", "review.json"], cwd);
    assert.equal((await approve(cwd)).code, 0);
    const original = await readFile(join(cwd, ".clarissimi/contributions.jsonl"), "utf8");
    const manifest = JSON.parse(await readFile(join(cwd, "review.json"), "utf8"));
    for (const entry of manifest.entries)
      await writeFile(
        join(cwd, ".clarissimi/drafts", entry.filename),
        JSON.stringify(entry.assessment),
      );
    const result = await approve(cwd);
    assert.equal(result.code, 6, result.stdout);
    assert.equal(await readFile(join(cwd, ".clarissimi/contributions.jsonl"), "utf8"), original);
    assert.equal(
      JSON.parse(
        await readFile(join(cwd, ".clarissimi/drafts", manifest.entries[0].filename), "utf8"),
      ).maintainerApprovalStatus,
      "draft",
    );
  });
});

test("candidate-only discovery skips file and model reads and stages the legacy draft bytes", async () => {
  await withTemp(async (cwd) => {
    const api = githubApi(501, true, true);
    const flags = ["--repo", "sample/project", "--prs", "42"];
    const discovery = await run(["recognize-candidates", ...flags], cwd, api.fetch);
    assert.equal(discovery.code, 0, discovery.stdout);
    assert.deepEqual(await readdir(cwd), []);
    assert.doesNotMatch(discovery.stdout, /REVIEW_BODY_MARKER|ISSUE_BODY_MARKER/);
    const [result] = discovery.value.results;
    assert.deepEqual(
      result.candidates.map(({ contributor }) => contributor.id),
      ["2", "3", "4"],
    );
    assert.deepEqual(
      api.requests.map((url) => new URL(url).pathname),
      [
        "/repos/sample/project/pulls/42",
        "/repos/sample/project/pulls/42/comments",
        "/repos/sample/project/pulls/42/reviews",
        "/repos/sample/project/issues/7",
      ],
    );
    await writeFile(
      join(cwd, "clarissimi.config.ts"),
      "throw new Error('Must stay unevaluated');\n",
    );
    const { selectionToken } = result.candidates[1];
    const staged = await run(
      [
        "recognize-candidates",
        "--pr",
        "https://github.com/SAMPLE/PROJECT/pull/42",
        "--select",
        selectionToken,
        "--drafts-dir",
        "selected",
      ],
      cwd,
      api.fetch,
    );
    assert.equal(staged.code, 0, staged.stdout);
    assert.equal(api.requests.length, 8);
    assert.ok(api.requests.every((url) => !url.includes("/files")));
    await writeFile(join(cwd, "ok.json"), "{}\n");
    const old = await run(
      [
        "recognize",
        ...flags,
        "--config",
        "ok.json",
        "--mode",
        "stage-draft",
        "--candidate",
        "3",
        "--drafts-dir",
        "legacy",
      ],
      cwd,
      githubApi(1, true, true).fetch,
    );
    assert.equal(old.code, 0, old.stdout);
    const [newFile] = staged.value.stagedDraftPaths;
    const [oldFile] = old.value.stagedDraftPaths;
    assert.equal(basename(newFile), basename(oldFile));
    assert.deepEqual(await readFile(newFile), await readFile(oldFile));
    const repeated = await run(
      ["recognize-candidates", ...flags, "--select", selectionToken, "--drafts-dir", "selected"],
      cwd,
      api.fetch,
    );
    assert.equal(repeated.code, 7);
    assert.deepEqual(await readFile(newFile), await readFile(oldFile));
  });
});

test("candidate selection rejects changed account, role or evidence before writing any selected draft", async () => {
  await withTemp(async (cwd) => {
    const args = ["recognize-candidates", "--repo", "sample/project", "--prs", "42"];
    const api = githubApi(1, true, true);
    const listed = await run(args, cwd, api.fetch);
    const candidates = listed.value.results[0].candidates;
    const selected = [
      ...args,
      "--select",
      candidates[0].selectionToken,
      "--select",
      candidates[1].selectionToken,
    ];
    for (const change of ["login", "role", "body"]) {
      const changed = await run(selected, cwd, async (input, init) => {
        const response = await api.fetch(input, init);
        const route = new URL(input).pathname;
        if (change === "role" && route.endsWith("/reviews")) {
          const reviews = await response.json();
          return Response.json(reviews.filter(({ user }) => user.id !== 3));
        }
        if (route.endsWith("/issues/7")) {
          const issue = await response.json();
          if (change === "login") issue.user.login = "renamed";
          if (change === "body") issue.body = "Revised reproduction details";
          return Response.json(issue);
        }
        return response;
      });
      assert.equal(changed.code, 6, changed.stdout);
      assert.equal(changed.value.code, "selection_changed");
      assert.deepEqual(changed.value.stagedDraftPaths, []);
      assert.deepEqual(await readdir(cwd), []);
    }
  });
});

test("candidate-only discovery reports unavailable and bounded evidence sources", async () => {
  await withTemp(async (cwd) => {
    const api = githubApi(1, true);
    const result = await run(
      ["recognize-candidates", "--repo", "sample/project", "--prs", "42"],
      cwd,
      async (input, init) => {
        const path = new URL(input).pathname;
        if (path.endsWith("/comments") || path.endsWith("/issues/7"))
          return new Response("Fixture error body", { status: 404 });
        if (path.endsWith("/reviews"))
          return Response.json(
            Array.from({ length: 26 }, (_, id) => ({
              id: id + 100,
              state: "APPROVED",
              user: { id: 2, login: "reviewer" },
            })),
          );
        return api.fetch(input, init);
      },
    );
    assert.equal(result.code, 0, result.stdout);
    assert.deepEqual(result.value.results[0].coverage, {
      reviewCommentsUnavailable: true,
      reviewCommentsMayBeOmitted: true,
      linkedIssuesOmitted: false,
      candidateReviewsMayBeOmitted: true,
      candidateIssuesMayBeOmitted: false,
      candidateIssueLookupsUnavailable: 1,
    });
    assert.equal(result.value.results[0].candidates[0].evidenceRefs.length, 25);
    assert.doesNotMatch(result.stdout, /Fixture error body/);
  });
});

async function stageBatch(cwd) {
  return run(["recognize", ...repoFlags, "--mode", "stage-draft"], cwd, githubApi().fetch);
}

async function approve(cwd) {
  return run(["review-drafts", "--review", "review.json", "--approve", "--out-dir", "."], cwd);
}

async function run(argv, cwd, fetch = async () => assert.fail("review must stay offline")) {
  let stdout = "";
  let stderr = "";
  const code = await runCli([...argv, "--json"], {
    cwd,
    env: {},
    fetch,
    stdout: (text) => {
      stdout += text;
    },
    stderr: (text) => {
      stderr += text;
    },
  });
  return { code, stdout, stderr, value: JSON.parse(stdout) };
}

function githubApi(
  fileCount = 1,
  withCandidates = false,
  dualRole = false,
  repo = "sample/project",
) {
  const requests = [];
  return {
    requests,
    fetch: async (input, init) => {
      const url = new URL(input);
      assert.equal(url.origin, "https://api.github.com");
      assert.equal(init.method, "GET");
      requests.push(url.href);
      let value;
      const match = /\/pulls\/(\d+)$/.exec(url.pathname);
      if (match)
        value = {
          number: Number(match[1]),
          title: "Update parser",
          body: withCandidates ? "Closes #7." : "Improve parser input handling.",
          html_url: `https://github.com/${repo}/pull/${match[1]}`,
          merged_at: "2026-07-08T00:00:00Z",
          user: { id: 123456, login: "octocat" },
          labels: [],
        };
      else if (url.pathname.endsWith("/files")) {
        const start =
          (Number(url.searchParams.get("page")) - 1) * Number(url.searchParams.get("per_page"));
        value = Array.from({ length: fileCount }, (_, index) => ({
          filename: `src/parser-${index}.ts`,
          status: "modified",
        })).slice(start, start + Number(url.searchParams.get("per_page")));
      } else if (url.pathname.endsWith("/comments")) value = [];
      else if (url.pathname.endsWith("/reviews"))
        value = withCandidates
          ? [
              { id: 101, state: "APPROVED", user: { id: 2, login: "reviewer" } },
              ...(dualRole
                ? [
                    {
                      id: 102,
                      state: "COMMENTED",
                      user: { id: 3, login: "reporter" },
                      body: "REVIEW_BODY_MARKER",
                    },
                    { id: 103, state: "COMMENTED", user: { id: 4, login: "unselected" } },
                  ]
                : []),
            ]
          : [];
      else if (url.pathname.endsWith("/issues/7") && withCandidates)
        value = {
          number: 7,
          title: "Parser report",
          body: "ISSUE_BODY_MARKER",
          html_url: `https://github.com/${repo}/issues/7`,
          user: { id: 3, login: "reporter" },
        };
      else assert.fail(`Unexpected API route: ${url.pathname}`);
      return new Response(JSON.stringify(value), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

async function withTemp(callback) {
  const path = await mkdtemp(join(tmpdir(), "clarissimi-live-review-"));
  try {
    await callback(path);
  } finally {
    await rm(path, { recursive: true, force: true });
  }
}

test("live CLI persists assessing before POST and requires explicit retry after a disconnect", async () => {
  await withTemp(async (cwd) => {
    const args = [
      "recognize",
      "--repo",
      "sample/project",
      "--prs",
      "42",
      "--mode",
      "stage-draft",
      "--progress",
      "progress.json",
      "--provider",
      "openai-compatible",
      "--provider-model",
      "test-model",
      "--json",
    ];
    const progress = join(cwd, "progress.json");
    const api = githubApi();
    const atDispatch = [];
    async function invoke(...flags) {
      let stdout = "";
      const code = await runCli([...args, ...flags], {
        cwd,
        env: { CLARISSIMI_PROVIDER_TOKEN: "unit-token" },
        stdout: (text) => {
          stdout += text;
        },
        stderr: assert.fail,
        fetch: async (url, init) => {
          if (init.method === "GET") return api.fetch(url, init);
          atDispatch.push([
            init.method,
            JSON.parse(readFileSync(progress, "utf8")).entries[0].status,
          ]);
          throw new TypeError("provider disconnected");
        },
      });
      return { code, value: JSON.parse(stdout) };
    }
    const initial = await invoke();
    assert.equal(initial.code, 4);
    assert.deepEqual(atDispatch, [["POST", "assessing"]]);
    const saved = await readFile(progress, "utf8");
    assert.deepEqual(JSON.parse(saved).entries, [{ status: "assessing" }]);
    const reads = api.requests.length;
    const blocked = await invoke("--resume");
    assert.equal(blocked.code, 1);
    assert.match(blocked.value.message, /--retry-provider/);
    assert.equal(api.requests.length, reads);
    assert.equal(atDispatch.length, 1);
    assert.equal(await readFile(progress, "utf8"), saved);
    const retried = await invoke("--resume", "--retry-provider");
    assert.equal(retried.code, 4);
    assert.deepEqual(atDispatch, [
      ["POST", "assessing"],
      ["POST", "assessing"],
    ]);
    assert.equal(await readFile(progress, "utf8"), saved);
  });
});

test("offline resume restores missing ready bytes but never recreates a removed staged draft", async () => {
  await withTemp(async (cwd) => {
    const args = ["recognize", "--repo", "sample/project", "--prs", "42", "--mode", "stage-draft"];
    const existing = await run(args, cwd, githubApi().fetch);
    assert.equal(existing.code, 0, existing.stdout);
    const [path] = existing.value.stagedDraftPaths;
    await writeFile(path, "maintainer content");
    const progress = join(cwd, "progress.json");
    const batch = [...args, "--progress", progress];
    const conflict = await run(batch, cwd, githubApi().fetch);
    assert.equal(conflict.code, 1, conflict.stdout);
    const [ready] = JSON.parse(await readFile(progress, "utf8")).entries;
    assert.equal(ready.status, "ready");
    assert.equal(ready.filename, basename(path));
    assert.equal(createHash("sha256").update(ready.draft).digest("hex"), ready.sha256);
    const backup = join(cwd, "original.txt");
    await rename(path, backup);
    const offline = githubApi();
    const resume = () => run([...batch, "--resume"], cwd, offline.fetch);
    const restored = await resume();
    assert.equal(restored.code, 0, restored.stdout);
    assert.deepEqual(restored.value.stagedDraftPaths, [path]);
    assert.deepEqual(await readFile(path), Buffer.from(ready.draft, "utf8"));
    const staged = await readFile(progress, "utf8");
    assert.deepEqual(JSON.parse(staged).entries, [
      {
        status: "staged",
        filename: ready.filename,
        sha256: ready.sha256,
        collectionCoverage: ready.collectionCoverage,
      },
    ]);
    await rm(path);
    const missing = await resume();
    assert.equal(missing.code, 1, missing.stdout);
    assert.match(missing.value.message, /missing or differs from saved progress/);
    await assert.rejects(readFile(path), { code: "ENOENT" });
    assert.equal(await readFile(progress, "utf8"), staged);
    assert.equal(await readFile(backup, "utf8"), "maintainer content");
    assert.deepEqual(offline.requests, []);
  });
});
