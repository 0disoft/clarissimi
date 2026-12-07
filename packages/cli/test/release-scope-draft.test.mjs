import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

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
          object: { type: "commit", sha: commits.at(-1) },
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
            : commits.slice((page - 1) * size, page * size)
          ).map((sha) => ({ sha })),
        });
      }
      const commit = /^\/commits\/([a-f0-9]{40})\/pulls$/.exec(route)?.[1];
      assert.ok(commits.includes(commit));
      assert.equal(url.search, "?per_page=21&page=1");
      return Response.json(associations(commit, commits.indexOf(commit)));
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
