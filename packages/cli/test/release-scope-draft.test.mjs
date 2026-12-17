import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { collectGitHubReleaseRange, GitHubApiClientError } from "@clarissimi/github";

import { runCli } from "../dist/index.js";

const base = sha(1000);
const annotation = sha(2000);
const names = ["--repo", "Sample/Core", "--from-tag", "release/v1", "--to-tag", "v2+stable"];

test("release scope pins tags and creates renderer-compatible parts of at most 25 PRs", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 30 }, (_, index) => sha(index + 1));
  const api = fixture(commits, (commit, index) => {
    if (index === 0) return [pull(1, commit), pull(2, commit)];
    if (index === 1) return [pull(1, sha(999))];
    if (index === 2) return [pull(1, null), pull(2, commit, "fork/core")];
    if (index === 3) return [pull(3, commit), ...Array.from({ length: 20 }, () => pull(4, null))];
    return [pull(30 - index, commit)];
  });
  const { code, result } = await command(
    cwd,
    ["release-scope", ...names, "--out-dir", "scopes"],
    api.fetch,
  );
  assert.equal(code, 0);
  assert.equal(result.commitsNeedingReview, 4);
  assert.deepEqual(await readdir(join(cwd, "scopes")), [
    "review.json",
    "scope-001.json",
    "scope-002.json",
  ]);
  const review = JSON.parse(await readFile(result.reviewPath, "utf8"));
  assert.deepEqual(review.base, { tag: "release/v1", sha: base });
  assert.deepEqual(review.head, { tag: "v2+stable", sha: commits.at(-1) });
  assert.deepEqual(review.comparison, { coverage: "complete", total: 30, inspected: 30 });
  assert.deepEqual(
    review.commits.slice(0, 4).map(({ status }) => status),
    ["ambiguous", "merge_commit_not_observed", "unmatched", "association_limit"],
  );
  assert.deepEqual(review.commits[0].candidates, [1, 2]);
  assert.deepEqual(
    review.scopes.map(({ pullRequests }) => pullRequests.length),
    [25, 1],
  );
  assert.equal(api.requests.length, 35);
  assert.ok(api.requests.includes(`/compare/${base}...${commits.at(-1)}?per_page=25&page=2`));
  for (const [index, scope] of result.scopePaths.entries()) {
    const notes = await command(cwd, [
      "release-notes",
      "--scope",
      scope,
      "--scope-prs",
      "--out",
      `notes-${index}.json`,
    ]);
    assert.equal(notes.code, 0);
    assert.deepEqual(notes.result.selection[0].pullRequests, review.scopes[index].pullRequests);
  }
});

test("release scope discloses the 100-commit cutoff and leaves existing directories untouched", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 101 }, (_, index) => sha(index + 1));
  const api = fixture(commits, () => []);
  const args = ["release-scope", ...names, "--out-dir", "limited"];
  const { code, result } = await command(cwd, args, api.fetch);
  assert.equal(code, 0);
  assert.deepEqual(result.comparison, { coverage: "commit_limit", total: 101, inspected: 100 });
  assert.deepEqual(result.scopePaths, []);
  assert.equal(api.requests.length, 107);
  assert.equal((await command(cwd, args)).code, 1);
  assert.equal(
    (await command(cwd, ["release-scope", ...names.slice(0, -1), "../unsafe", "--out-dir", "bad"]))
      .code,
    1,
  );
  assert.deepEqual(await readdir(join(cwd, "limited")), ["review.json"]);
});

test("release scope rejects diverged comparisons, malformed pages, and nonexact tag refs before writing", async (t) => {
  const cwd = await checkout(t);
  for (const [scenario, options, expectedCode] of [
    ["diverged", { status: "diverged" }, 6],
    ["duplicate", { duplicate: true }, 6],
    ["wrong-ref", { wrongRef: true }, 4],
  ]) {
    const api = fixture(
      [sha(1), sha(2)],
      () => assert.fail("Must not query associations"),
      options,
    );
    const { code } = await command(
      cwd,
      ["release-scope", ...names, "--out-dir", scenario],
      api.fetch,
    );
    assert.equal(code, expectedCode);
  }
  assert.deepEqual(await readdir(cwd), [".clarissimi"]);
});

test("identical tags resolve only once and emit a complete empty comparison", async (t) => {
  const cwd = await checkout(t);
  const api = fixture([], () => assert.fail("Must not query associations"));
  const { code, result } = await command(
    cwd,
    [
      "release-scope",
      "--repo",
      "sample/core",
      "--from-tag",
      "release/v1",
      "--to-tag",
      "release/v1",
      "--out-dir",
      "same",
    ],
    api.fetch,
  );
  assert.equal(code, 0);
  assert.deepEqual(result.comparison, { coverage: "complete", total: 0, inspected: 0 });
  assert.equal(api.requests.length, 2);
});

test("tag collection bounds 100 associations to three requests in flight and retains comparison order", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 100 }, (_, index) => sha(index + 1));
  let active = 0;
  let peak = 0;
  const finished = [];
  const thirdFinished = Promise.withResolvers();
  const api = fixture(commits, async (commit, index) => {
    peak = Math.max(peak, ++active);
    if (index < 2) await thirdFinished.promise;
    finished.push(commit);
    if (index === 2) thirdFinished.resolve();
    active -= 1;
    return [pull(index + 1, commit)];
  });
  const { code, result } = await command(
    cwd,
    ["release-scope", ...names, "--out-dir", "parallel"],
    api.fetch,
  );
  assert.equal(code, 0);
  assert.equal(peak, 3);
  assert.equal(finished[0], commits[2]);
  assert.equal(api.requests.length, 107);
  const report = JSON.parse(await readFile(result.reviewPath, "utf8"));
  assert.deepEqual(
    report.commits.map(({ sha }) => sha),
    commits,
  );
  assert.deepEqual(
    report.scopes.flatMap(({ pullRequests }) => pullRequests),
    commits.map((_, i) => i + 1),
  );
});

test("rate limiting stops new association reads, checkpoints in-flight successes, and resumes only unfinished commits", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 7 }, (_, index) => sha(index + 1));
  const started = Promise.withResolvers();
  const releasePeers = Promise.withResolvers();
  const receivedLimit = Promise.withResolvers();
  const api = fixture(commits, async (commit, index) => {
    if (index === 2) started.resolve();
    await started.promise;
    if (index === 1) {
      receivedLimit.resolve();
      return Response.json({ message: "private upstream details" }, { status: 429 });
    }
    await releasePeers.promise;
    return [pull(index + 1, commit)];
  });
  const args = ["release-scope", ...names, "--out-dir", "scopes", "--progress", "progress.json"];
  const first = command(cwd, args, api.fetch);
  await Promise.race([
    receivedLimit.promise,
    first.then(() => assert.fail("Collection finished before receiving the rate limit")),
  ]);
  await setImmediate();
  releasePeers.resolve();
  const failed = await first;
  assert.equal(failed.code, 4);
  assert.match(failed.result.message, /rate limit/i);
  assert.deepEqual(associationReads(api), commits.slice(0, 3));
  assert.deepEqual(await readdir(cwd), [".clarissimi", "progress.json"]);
  const text = await readFile(join(cwd, "progress.json"), "utf8");
  assert.ok(!text.includes("private upstream details"));
  const journal = JSON.parse(text);
  assert.equal(journal.schemaVersion, "clarissimi.release-scope-progress/v1");
  assert.equal(journal.base, base);
  assert.equal(journal.head, commits.at(-1));
  assert.deepEqual(journal.pages, [{ total: commits.length, commits }]);
  assert.deepEqual(journal.associations.map(({ sha }) => sha).sort(), [commits[0], commits[2]]);
  assert.deepEqual(journal.lastFailures, [
    { step: { kind: "association", commit: commits[1] }, code: "rate_limited" },
  ]);

  const resume = fixture(commits, (commit, index) => [pull(index + 1, commit)]);
  const found = await command(cwd, [...args, "--resume"], resume.fetch);
  assert.equal(found.code, 0);
  assert.equal(resume.requests.length, 8);
  assert.deepEqual(
    associationReads(resume),
    commits.filter((_, i) => i !== 0 && i !== 2),
  );
  const saved = JSON.parse(await readFile(join(cwd, "progress.json"), "utf8"));
  assert.deepEqual(saved.lastFailures, []);
  assert.equal(saved.associations.length, commits.length);
  const baseline = fixture(commits, (commit, index) => [pull(index + 1, commit)]);
  const oneOff = await command(
    cwd,
    ["release-scope", ...names, "--out-dir", "one-off"],
    baseline.fetch,
  );
  assert.equal(oneOff.code, 0);
  assert.equal(
    await readFile(found.result.reviewPath, "utf8"),
    await readFile(oneOff.result.reviewPath, "utf8"),
  );
  assert.equal(
    await readFile(found.result.scopePaths[0], "utf8"),
    await readFile(oneOff.result.scopePaths[0], "utf8"),
  );
});

test("a comparison failure retains the validated prefix, detects moved tags, and supports explicit pinned resume", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 30 }, (_, index) => sha(index + 1));
  const args = ["release-scope", ...names, "--out-dir", "scopes", "--progress", "progress.json"];
  const malformed = fixture(commits, assert.fail, { incompletePage: 2 });
  const first = await command(cwd, args, malformed.fetch);
  assert.equal(first.code, 6);
  const journal = () => readFile(join(cwd, "progress.json"), "utf8").then(JSON.parse);
  assert.deepEqual((await journal()).pages, [{ total: 30, commits: commits.slice(0, 25) }]);
  assert.deepEqual((await journal()).lastFailures, [
    { step: { kind: "comparison", page: 2 }, code: "incomplete_response" },
  ]);
  const changed = fixture(commits, assert.fail, { liveHead: sha(900) });
  const blocked = await command(cwd, [...args, "--resume"], changed.fetch);
  assert.equal(blocked.code, 6);
  assert.match(blocked.result.message, /tag moved.*--use-pinned-tags/i);
  assert.equal(changed.requests.length, 3);
  assert.equal((await journal()).head, commits.at(-1));
  assert.deepEqual((await journal()).lastFailures, [
    { step: { kind: "tag", endpoint: "head" }, code: "tags_moved" },
  ]);

  const pinned = fixture(commits, (commit, index) => [pull(index + 1, commit)], {
    liveHead: sha(900),
  });
  const resumed = await command(cwd, [...args, "--resume", "--use-pinned-tags"], pinned.fetch);
  assert.equal(resumed.code, 0);
  assert.equal(pinned.requests.length, 31);
  assert.equal(pinned.requests[0], `/compare/${base}...${commits.at(-1)}?per_page=25&page=2`);
  assert.equal((await journal()).pages.length, 2);
  const report = JSON.parse(await readFile(resumed.result.reviewPath, "utf8"));
  assert.equal(report.head.sha, commits.at(-1));
  assert.equal(report.commits.length, 30);
  const completed = await command(cwd, [
    "release-scope",
    ...names,
    "--out-dir",
    "regenerated",
    "--progress",
    "progress.json",
    "--resume",
    "--use-pinned-tags",
  ]);
  assert.equal(completed.code, 0);
  assert.equal(
    await readFile(completed.result.reviewPath, "utf8"),
    await readFile(resumed.result.reviewPath, "utf8"),
  );
});

test("association timeouts and malformed responses remain distinct retryable journal entries", async (t) => {
  const cwd = await checkout(t);
  const commits = [sha(1), sha(2), sha(3)];
  const args = ["release-scope", ...names, "--out-dir", "scopes", "--progress", "progress.json"];
  const api = fixture(commits, (commit, index) => {
    if (index === 0) throw new GitHubApiClientError("timeout", "GitHub API request timed out.");
    if (index === 1) return Response.json({ unexpected: "private details" });
    return [pull(index + 1, commit)];
  });
  assert.equal((await command(cwd, args, api.fetch)).code, 4);
  const journal = JSON.parse(await readFile(join(cwd, "progress.json"), "utf8"));
  assert.deepEqual(
    journal.lastFailures.sort((a, b) => a.step.commit.localeCompare(b.step.commit)),
    [
      { step: { kind: "association", commit: commits[0] }, code: "timeout" },
      { step: { kind: "association", commit: commits[1] }, code: "incomplete_response" },
    ],
  );
  assert.deepEqual(
    journal.associations.map(({ sha }) => sha),
    [commits[2]],
  );
  const resume = fixture(commits, () => []);
  assert.equal(
    (await command(cwd, [...args, "--resume", "--use-pinned-tags"], resume.fetch)).code,
    0,
  );
  assert.deepEqual(associationReads(resume), commits.slice(0, 2));
});

test("tag scope progress rejects mismatched, malformed, and protected files before GitHub reads", async (t) => {
  const cwd = await checkout(t);
  const args = ["release-scope", ...names, "--out-dir", "scopes"];
  const file = join(cwd, "progress.json");
  const commits = [sha(1)];
  const api = fixture(commits, () => []);
  assert.equal((await command(cwd, [...args, "--progress", "progress.json"], api.fetch)).code, 0);
  const original = await readFile(file, "utf8");
  const journal = JSON.parse(original);
  const differentOutput = [...args.slice(0, -1), "another"];
  for (const extra of [
    ["--resume"],
    ["--progress", "missing.json", "--resume"],
    ["--progress", "progress.json"],
    ["--progress", "progress.json", "--use-pinned-tags"],
    ["--progress", "another/part.json"],
    ["--progress", ".git/tag-progress.json"],
    ["--progress", ".clarissimi/contributions.jsonl"],
    ["--progress", ".clarissimi/contributions.jsonl.lock"],
  ]) {
    assert.equal((await command(cwd, [...differentOutput, ...extra])).code, 1, extra.join(" "));
  }
  assert.equal(await readFile(file, "utf8"), original);
  const changedArgs = differentOutput.with(6, "different-tag");
  assert.equal(
    (await command(cwd, [...changedArgs, "--progress", "progress.json", "--resume"])).code,
    1,
  );
  for (const malformed of [
    { ...journal, schemaVersion: "clarissimi.release-progress/v1" },
    { ...journal, pages: [{ total: 2, commits: [commits[0], commits[0]] }] },
    { ...journal, associations: [{ sha: sha(2), status: "unmatched", candidates: [] }] },
    { ...journal, head: null },
  ]) {
    await writeFile(file, JSON.stringify(malformed));
    assert.equal(
      (await command(cwd, [...differentOutput, "--progress", "progress.json", "--resume"])).code,
      1,
    );
  }
  await writeFile(file, original);
  await link(file, join(cwd, "hardlink.json"));
  assert.equal(
    (await command(cwd, [...differentOutput, "--progress", "hardlink.json", "--resume"])).code,
    1,
  );
  assert.equal(await readFile(file, "utf8"), original);
});

function associationReads(api) {
  return api.requests.flatMap((route) => {
    const commit = /^\/commits\/([a-f0-9]{40})\/pulls\?/.exec(route)?.[1];
    return commit === undefined ? [] : [commit];
  });
}

function sha(index) {
  return index.toString(16).padStart(40, "0");
}

function pull(number, mergeCommit, repository = "sample/core") {
  return {
    number,
    base: { repo: { full_name: repository } },
    merged_at: mergeCommit === null ? null : "2026-12-01T00:00:00Z",
    merge_commit_sha: mergeCommit,
  };
}

async function checkout(t) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-release-scope-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, ".clarissimi"));
  await writeFile(join(cwd, ".clarissimi", "contributions.jsonl"), "");
  return cwd;
}

function fixture(commits, associations, options = {}) {
  const requests = [];
  return {
    requests,
    async fetch(input, init) {
      const url = new URL(input);
      assert.equal(init.method, "GET");
      assert.equal(url.origin, "https://api.github.com");
      const prefix = "/repos/sample/core";
      assert.ok(url.pathname.startsWith(prefix));
      const route = url.pathname.slice(prefix.length);
      requests.push(route + url.search);
      if (route === "/git/ref/tags/release/v1")
        return Response.json({
          ref: options.wrongRef ? "refs/heads/release/v1" : "refs/tags/release/v1",
          object: { type: "tag", sha: annotation },
        });
      if (route === `/git/tags/${annotation}`)
        return Response.json({ sha: annotation, object: { type: "commit", sha: base } });
      if (route === "/git/ref/tags/v2%2Bstable")
        return Response.json({
          ref: "refs/tags/v2+stable",
          object: { type: "commit", sha: options.liveHead ?? commits.at(-1) },
        });
      if (route === `/compare/${base}...${commits.at(-1)}`) {
        const size = Number(url.searchParams.get("per_page"));
        const page = Number(url.searchParams.get("page"));
        assert.equal(size, 25);
        return Response.json({
          status: options.status ?? "ahead",
          merge_base_commit: { sha: base },
          total_commits: commits.length,
          commits: (options.duplicate
            ? [commits[0], commits[0]]
            : commits.slice(
                (page - 1) * size,
                page * size - (options.incompletePage === page ? size : 0),
              )
          ).map((sha) => ({ sha })),
        });
      }
      const commit = /^\/commits\/([a-f0-9]{40})\/pulls$/.exec(route)?.[1];
      assert.ok(commits.includes(commit));
      assert.equal(url.search, "?per_page=21&page=1");
      const result = await associations(commit, commits.indexOf(commit));
      return result instanceof Response ? result : Response.json(result);
    },
  };
}

async function command(cwd, args, fetch) {
  let stdout = "";
  let networkCalls = 0;
  const code = await runCli([...args, "--json"], {
    cwd,
    env: {},
    fetch:
      fetch ??
      (async () => {
        networkCalls += 1;
        throw new Error("Unexpected network");
      }),
    stdout: (part) => {
      stdout += part;
    },
    stderr: assert.fail,
  });
  assert.equal(networkCalls, 0);
  return { code, result: JSON.parse(stdout) };
}

const largeArgs = ["release-scope", ...names, "--all-pages", "--work-dir", "range"];

test("pinned range resumes 501 commits across segment boundaries and confirms one PR union", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 501 }, (_, i) => sha(i + 1));
  const lookup = (commit, index) => [pull((index % 103) + 1, index === 0 ? commits[400] : commit)];
  const api = fixture(commits, lookup);
  const interrupted = await command(cwd, [...largeArgs, "--request-budget", "130"], api.fetch);
  assert.equal(interrupted.code, 4, JSON.stringify(interrupted.result));
  assert.equal(api.requests.length, 130);
  const progressPath = join(cwd, "range/progress.json");
  const saved = JSON.parse(await readFile(progressPath, "utf8"));
  assert.equal(saved.pages.length, 21);
  assert.equal(saved.associations.length, 106);
  assert.deepEqual(await readdir(join(cwd, "range")), ["progress.json"]);
  const resume = [...largeArgs, "--resume"];
  const moved = fixture(commits, lookup, { liveHead: sha(999) });
  assert.equal((await command(cwd, resume, moved.fetch)).code, 6);
  assert.equal(moved.requests.length, 3);
  const current = fixture(commits, lookup);
  const { code, result } = await command(cwd, [...resume, "--use-pinned-tags"], current.fetch);
  assert.equal(code, 0, JSON.stringify(result));
  assert.equal(current.requests.length, 395);
  assert.equal(new Set([...api.requests, ...current.requests]).size, 525);
  assert.equal(result.commitsNeedingReview, 0);
  assert.equal(result.suggestedPullRequests, 103);
  assert.deepEqual(result.comparison, { total: 501, inspected: 501, coverage: "complete" });
  const doc = JSON.parse(await readFile(result.reviewPath, "utf8"));
  assert.deepEqual(
    doc.segments.map((s) => s.offset),
    [0, 100, 200, 300, 400, 500],
  );
  assert.deepEqual(
    doc.segments.flatMap((s) => s.commits.map((c) => c.sha)),
    commits,
  );
  const confirm = ["release-scope-confirm", "--review", result.reviewPath];
  const template = await command(cwd, [...confirm, "--template"]);
  assert.equal(template.code, 0, JSON.stringify(template.result));
  template.result.decisions = commits
    .slice(0, 101)
    .map((commit) => ({ commit, action: "include", pullRequest: 1, reason: "Same PR" }));
  await writeFile(join(cwd, "decisions.json"), JSON.stringify(template.result));
  const confirmed = await command(cwd, [
    ...confirm,
    "--decisions",
    "decisions.json",
    "--out-dir",
    "confirmed",
  ]);
  assert.equal(confirmed.code, 0, JSON.stringify(confirmed.result));
  assert.equal(confirmed.result.status, "complete");
  assert.equal(confirmed.result.scopePaths.length, 5);
  const aggregate = [
    "release-notes-aggregate",
    "--confirmed",
    confirmed.result.confirmationPath,
    "--out-dir",
    "notes",
  ];
  const notes = await command(cwd, aggregate);
  assert.equal(notes.code, 0, JSON.stringify(notes.result));
  const report = JSON.parse(await readFile(notes.result.reportPath, "utf8"));
  assert.equal(report.repositories[0].pullRequests.length, 103);
  assert.equal(report.confirmations.length, 1);
  doc.segments.reverse();
  await writeFile(result.reviewPath, JSON.stringify(doc));
  assert.equal((await command(cwd, [...confirm, "--template"])).code, 1);
});

test("all pages refuses missing or repeated SHAs and modified saved order", async (t) => {
  const cwd = await checkout(t);
  const commits = Array.from({ length: 101 }, (_, i) => sha(i + 1));
  for (const flags of [
    ["--request-budget", "0"],
    ["--request-budget", "1051"],
    ["--out-dir", "other"],
    ["--progress", "old"],
  ])
    assert.equal((await command(cwd, [...largeArgs, ...flags])).code, 1);
  const api = fixture(commits, () => [], { incompletePage: 5 });
  assert.notEqual((await command(cwd, largeArgs, api.fetch)).code, 0);

  const resume = [...largeArgs, "--resume"];
  const first = fixture(commits, () => []);
  assert.equal(
    (
      await command(cwd, resume, async (input, init) => {
        if (new URL(input).pathname.includes("/compare/"))
          return Response.json({
            status: "ahead",
            merge_base_commit: { sha: base },
            total_commits: 101,
            commits: [{ sha: commits[0] }],
          });
        return first.fetch(input, init);
      })
    ).code,
    6,
  );
  const path = join(cwd, "range/progress.json");
  const doc = JSON.parse(await readFile(path, "utf8"));
  doc.pages.reverse();
  await writeFile(path, JSON.stringify(doc));
  assert.equal((await command(cwd, resume)).code, 1);
});

test("range comparison never claims full coverage beyond its 1000 commit ceiling", async () => {
  for (const count of [100, 500, 1000, 1001]) {
    const commits = Array.from({ length: count }, (_, i) => sha(i + 3000));
    const result = await collectGitHubReleaseRange(
      {
        async resolveTag(repo, tag) {
          return tag === "start" ? base : commits.at(-1);
        },
        async compareCommits(repo, left, right, page) {
          assert.equal(left, base);
          assert.equal(right, commits.at(-1));
          return {
            status: "ahead",
            mergeBase: base,
            total: count,
            commits: commits.slice((page - 1) * 25, page * 25),
          };
        },
        async listAssociatedPullRequests() {
          return { pulls: [], truncated: false };
        },
      },
      "sample/core",
      "start",
      "end",
      { allPages: true },
    );
    assert.deepEqual(result.comparison, {
      total: count,
      inspected: Math.min(count, 1000),
      coverage: count > 1000 ? "commit_limit" : "complete",
    });
  }
});

test("unresolved range commits keep confirmation and aggregate coverage partial", async (t) => {
  const cwd = await checkout(t);
  const api = fixture(
    Array.from({ length: 102 }, (_, i) => sha(i + 1)),
    (commit, i) => (i === 0 ? [pull(1, commit)] : []),
  );
  const review = await command(cwd, largeArgs, api.fetch);
  assert.equal(review.code, 0);
  const confirm = ["release-scope-confirm", "--review", review.result.reviewPath];
  const template = await command(cwd, [...confirm, "--template"]);
  await writeFile(join(cwd, "decisions.json"), JSON.stringify(template.result));
  const confirmed = await command(cwd, [
    ...confirm,
    "--decisions",
    "decisions.json",
    "--out-dir",
    "partial",
  ]);
  assert.equal(confirmed.result.status, "partial");
  assert.equal(confirmed.result.unresolvedCommits, 101);
  const path = confirmed.result.confirmationPath;
  const aggregate = ["release-notes-aggregate", "--confirmed", path, "--out-dir", "notes"];
  const notes = await command(cwd, aggregate);
  assert.equal(notes.result.status, "partial");
  assert.equal(notes.result.partialConfirmations, 1);
  const document = JSON.parse(await readFile(path, "utf8"));
  document.unresolvedCommits = [];
  document.status = "complete";
  await writeFile(path, JSON.stringify(document));
  assert.equal((await command(cwd, [...aggregate.slice(0, -1), "other"])).code, 1);
});
