import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { canonicalJsonSha256 } from "@clarissimi/core";
import { runCli } from "../dist/index.js";

test("release-scope-confirm records manual decisions and emits reusable, hashed v1 scope parts", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 29 }, (_, index) => matched(index + 1, index + 10));
  commits[1] = matched(2, 10);
  commits[2] = { sha: sha(3), status: "unmatched", candidates: [] };
  commits[3] = { sha: sha(4), status: "ambiguous", candidates: [700, 900] };
  const review = reviewFor(commits);
  await writeFile(join(cwd, "review.json"), `\uFEFF${JSON.stringify(review)}\r\n`);
  const original = await readFile(join(cwd, "review.json"));
  const { code, value: template } = await command(cwd, [
    "release-scope-confirm",
    "--review",
    "review.json",
    "--template",
  ]);
  assert.equal(code, 0);
  assert.deepEqual(template, {
    schemaVersion: "clarissimi.release-scope-decisions/v1",
    reviewSha256: createHash("sha256").update(original).digest("hex"),
    decisions: [],
  });
  const decisions = [
    { commit: sha(4), action: "include", pullRequest: 900, reason: "Confirmed the backport PR." },
    {
      commit: sha(3),
      action: "include",
      pullRequest: 111,
      reason: "Traced the squash merge manually.",
    },
    { commit: sha(2), action: "exclude", reason: "Already represented by the first commit." },
    { commit: sha(5), action: "exclude", reason: "This PR was left out of the release." },
  ];
  await writeFile(join(cwd, "decisions.json"), JSON.stringify({ ...template, decisions }));
  const confirmed = await confirm(cwd, "confirmed");
  assert.equal(confirmed.code, 0);
  assert.equal(confirmed.value.status, "complete");
  assert.equal(confirmed.value.unresolvedCommits, 0);
  assert.equal(confirmed.value.confirmedPullRequests, 27);
  const manifest = JSON.parse(await readFile(confirmed.value.confirmationPath, "utf8"));
  assert.equal(manifest.schemaVersion, "clarissimi.release-scope-confirmation/v1");
  assert.equal(manifest.reviewSha256, template.reviewSha256);
  assert.deepEqual(manifest.base, review.base);
  assert.deepEqual(manifest.head, review.head);
  assert.deepEqual(
    manifest.decisions,
    decisions.toSorted((left, right) => left.commit.localeCompare(right.commit)),
  );
  assert.deepEqual(
    manifest.scopes.map(({ pullRequests }) => pullRequests.length),
    [25, 2],
  );
  const selection = manifest.scopes.flatMap(({ pullRequests }) => pullRequests);
  assert.deepEqual(selection.slice(-2), [111, 900]);
  assert.ok(selection.includes(10));
  assert.ok(!selection.includes(14));
  assert.deepEqual(await readFile(join(cwd, "review.json")), original);
  for (const [index, path] of confirmed.value.scopePaths.entries()) {
    const scope = JSON.parse(await readFile(path, "utf8"));
    assert.equal(scope.schemaVersion, "clarissimi.release-scope/v1");
    assert.equal(manifest.scopes[index].scopeSha256, canonicalJsonSha256(scope));
    const result = await command(cwd, [
      "release-notes",
      "--scope",
      path,
      "--scope-prs",
      "--out",
      `notes-${index}.json`,
    ]);
    assert.equal(result.code, 0);
    assert.deepEqual(result.value.selection[0].pullRequests, manifest.scopes[index].pullRequests);
  }
  const planned = await command(
    cwd,
    ["release-plan", "--scope", confirmed.value.scopePaths[1]],
    async (url) => {
      const path = new URL(url).pathname;
      const number = Number(/\/pulls\/(\d+)/.exec(path)?.[1]);
      assert.ok([111, 900].includes(number));
      return Response.json(
        path.endsWith(`/pulls/${number}`)
          ? {
              number,
              title: "Merge fixture",
              html_url: `https://github.com/sample/core/pull/${number}`,
              merged_at: "2026-12-01T00:00:00Z",
              user: { id: 5, login: "author" },
              labels: [],
            }
          : [],
      );
    },
  );
  assert.equal(planned.code, 0);
  assert.deepEqual(
    planned.value.repositories[0].pullRequests.map(({ pullRequestNumber }) => pullRequestNumber),
    [111, 900],
  );
  assert.equal((await confirm(cwd, "confirmed")).code, 1);
  assert.equal((await confirm(cwd, "confirmed-again")).code, 0);
  assert.equal(
    await readFile(join(cwd, "confirmed-again/confirmed.json"), "utf8"),
    await readFile(confirmed.value.confirmationPath, "utf8"),
  );
});

test("release-scope-confirm preserves unresolved and uninspected coverage even with zero confirmed PRs", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 100 }, (_, index) => ({
    sha: sha(index + 1),
    status: "unmatched",
    candidates: [],
  }));
  const review = {
    ...reviewFor(commits),
    head: { tag: "v2", sha: sha(109) },
    comparison: { total: 109, inspected: 100, coverage: "commit_limit" },
  };
  const template = await writeReviewAndTemplate(cwd, review);
  await writeFile(
    join(cwd, "decisions.json"),
    JSON.stringify({
      ...template,
      decisions: [{ commit: sha(1), action: "exclude", reason: "Confirmed a direct commit." }],
    }),
  );
  const result = await confirm(cwd, "partial");
  assert.equal(result.code, 0);
  assert.equal(result.value.status, "partial");
  assert.equal(result.value.uninspectedCommits, 9);
  assert.equal(result.value.unresolvedCommits, 99);
  assert.deepEqual(result.value.scopePaths, []);
  const manifest = JSON.parse(await readFile(result.value.confirmationPath, "utf8"));
  assert.deepEqual(manifest.unresolvedCommits, commits.slice(1));
  assert.deepEqual(await readdir(join(cwd, "partial")), ["confirmed.json"]);

  await writeFile(
    join(cwd, "decisions.json"),
    JSON.stringify({
      ...template,
      decisions: commits.map(({ sha }) => ({
        commit: sha,
        action: "exclude",
        reason: "Confirmed a direct commit.",
      })),
    }),
  );
  const uninspectedOnly = await confirm(cwd, "uninspected");
  assert.equal(uninspectedOnly.value.status, "partial");
  assert.equal(uninspectedOnly.value.unresolvedCommits, 0);
  assert.equal(uninspectedOnly.value.uninspectedCommits, 9);

  const completeTemplate = await writeReviewAndTemplate(cwd, reviewFor(commits));
  await writeFile(join(cwd, "decisions.json"), JSON.stringify(completeTemplate));
  const unresolvedOnly = await confirm(cwd, "unresolved");
  assert.equal(unresolvedOnly.value.status, "partial");
  assert.equal(unresolvedOnly.value.unresolvedCommits, 100);
  assert.equal(unresolvedOnly.value.uninspectedCommits, 0);
});

test("release-scope-confirm rejects stale, unsupported, duplicated, and undocumented decisions before writing", async (t) => {
  const cwd = await checkout(t);
  const review = reviewFor([matched(1, 42)]);
  const template = await writeReviewAndTemplate(cwd, review);
  const decision = {
    commit: sha(1),
    action: "include",
    pullRequest: 44,
    reason: "Maintainer checked it.",
  };
  for (const [name, input, message] of [
    ["duplicate", { ...template, decisions: [decision, decision] }, /unique commit decisions/],
    [
      "unknown",
      { ...template, decisions: [{ ...decision, commit: sha(2) }] },
      /commit in the review/,
    ],
    ["no-reason", { ...template, decisions: [{ ...decision, reason: " " }] }, /reason for each/],
    ["no-pr", { ...template, decisions: [{ ...decision, pullRequest: 0 }] }, /commit decisions/],
  ]) {
    await writeFile(join(cwd, "decisions.json"), JSON.stringify(input));
    const result = await confirm(cwd, name);
    assert.equal(result.code, 1);
    assert.match(result.value.message, message);
    await assert.rejects(readFile(join(cwd, name, "confirmed.json")), { code: "ENOENT" });
  }
  await writeFile(join(cwd, "decisions.json"), JSON.stringify(template));
  await writeFile(join(cwd, "review.json"), JSON.stringify(review, null, 2));
  const stale = await confirm(cwd, "stale");
  assert.equal(stale.code, 1);
  assert.match(stale.value.message, /review file SHA-256/);
  const inconsistent = { ...review, scopes: [{ file: "scope-001.json", pullRequests: [43] }] };
  await writeFile(join(cwd, "review.json"), JSON.stringify(inconsistent));
  const invalid = await confirm(cwd, "inconsistent");
  assert.equal(invalid.code, 1);
  assert.match(invalid.value.message, /consistent clarissimi.release-scope-review/);
  assert.deepEqual(await readdir(cwd), [".clarissimi", "decisions.json", "review.json"]);
});

async function checkout(t) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-confirm-scope-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, ".clarissimi"));
  await writeFile(join(cwd, ".clarissimi/contributions.jsonl"), "");
  return cwd;
}

function sha(value) {
  return value.toString(16).padStart(40, "0");
}

function matched(commit, pullRequest) {
  return { sha: sha(commit), status: "matched", candidates: [pullRequest] };
}

function reviewFor(commits) {
  const suggestions = [
    ...new Set(
      commits.filter(({ status }) => status === "matched").flatMap(({ candidates }) => candidates),
    ),
  ].sort((left, right) => left - right);
  const scopes = [];
  for (let offset = 0; offset < suggestions.length; offset += 25)
    scopes.push({
      file: `scope-${String(offset / 25 + 1).padStart(3, "0")}.json`,
      pullRequests: suggestions.slice(offset, offset + 25),
    });
  return {
    schemaVersion: "clarissimi.release-scope-review/v1",
    repository: "sample/core",
    base: { tag: "v1", sha: sha(0) },
    head: { tag: "v2", sha: commits.at(-1).sha },
    comparison: { total: commits.length, inspected: commits.length, coverage: "complete" },
    commits,
    scopes,
  };
}

async function writeReviewAndTemplate(cwd, review) {
  await writeFile(join(cwd, "review.json"), JSON.stringify(review));
  const result = await command(cwd, [
    "release-scope-confirm",
    "--review",
    "review.json",
    "--template",
  ]);
  assert.equal(result.code, 0);
  return result.value;
}

function confirm(cwd, outDir) {
  return command(cwd, [
    "release-scope-confirm",
    "--review",
    "review.json",
    "--decisions",
    "decisions.json",
    "--out-dir",
    outDir,
  ]);
}

async function command(cwd, args, fetch) {
  let stdout = "";
  let unexpectedRequests = 0;
  const code = await runCli([...args, "--json"], {
    cwd,
    env: {},
    fetch:
      fetch ??
      (async () => {
        unexpectedRequests += 1;
        throw new Error("Unexpected GitHub request");
      }),
    stdout: (part) => {
      stdout += part;
    },
    stderr: assert.fail,
  });
  assert.equal(unexpectedRequests, 0);
  return { code, value: JSON.parse(stdout) };
}
