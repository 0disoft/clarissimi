import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { runActionFromEnvironment } from "../dist/index.js";
import { runCli } from "../../cli/dist/index.js";

test("release-report uses the CLI's approved acknowledgments and only writes report artifacts", async (t) => {
  const { root, ledger, env } = await checkout(t);
  const records = [
    record(42, "11", "parser-owner", "sample/core"),
    record(42, "22", "reviewer", "sample/core"),
    record(43, "33", "outside-scope", "sample/core"),
    record(44, "44", "different-repo", "sample/docs"),
  ]
    .map((entry) => JSON.stringify(entry))
    .join("\n");
  await writeFile(ledger, records);
  const result = await run(env);
  assert.equal(result.code, 0);
  const summary = JSON.parse(result.stdout);
  assert.deepEqual(summary.releaseIncludedPullRequests, [42]);
  assert.deepEqual(summary.releasePendingPullRequests, [44]);
  assert.deepEqual(summary.releaseUnknownPullRequests, []);
  assert.equal(summary.releaseApprovedRecords, 2);
  assert.doesNotMatch(result.stdout, /Helped|outside-scope|different-repo/);
  assert.equal(await readFile(ledger, "utf8"), records);
  assert.equal(await readFile(join(root, "artifacts/report.json"), "utf8"), result.stdout);
  const outputs = await readFile(env.GITHUB_OUTPUT, "utf8");
  assert.match(outputs, /^release-included-pr-count=1$/m);
  assert.match(outputs, /^release-pending-pr-count=1$/m);
  assert.match(outputs, /^release-unknown-pr-count=0$/m);
  assert.match(outputs, /^release-approved-record-count=2$/m);
  assert.match(outputs, /^release-notes-path=.+thanks\.md$/m);
  assert.doesNotMatch(outputs, /^proposal-|^gate-passed=/m);
  const notes = await readFile(summary.releaseNotesPath, "utf8");
  assert.doesNotMatch(notes, /outside|different/);
  assert.ok((await readFile(env.GITHUB_STEP_SUMMARY, "utf8")).includes(notes));
  assert.equal(
    await runCli(
      ["release-notes", "--scope", env.INPUT_RELEASE_SCOPE_PATH, "--scope-prs", "--out", "cli.md"],
      { cwd: root, env: {}, stdout: () => {}, stderr: assert.fail },
    ),
    0,
  );
  assert.equal(notes, await readFile(join(root, "cli.md"), "utf8"));
});

test("release-report marks uncheckable PRs as unknown, returns failure, and produces no Markdown artifact", async (t) => {
  const { root, ledger, env } = await checkout(t);
  for (const [index, status] of ["missing", "invalid"].entries()) {
    if (status === "invalid") await writeFile(ledger, "PRIVATE_BROKEN_RECORD");
    const { code, stdout, stderr } = await run({
      ...env,
      INPUT_SUMMARY_PATH: `artifacts/report-${index}.json`,
    });
    assert.equal(code, 4);
    const summary = JSON.parse(stdout);
    assert.equal(summary.ledgerStatus, status);
    assert.deepEqual(summary.releaseUnknownPullRequests, [42, 44]);
    assert.deepEqual(summary.releasePendingPullRequests, []);
    assert.equal(summary.releaseNotesPath, undefined);
    assert.doesNotMatch(stdout + stderr, /PRIVATE_BROKEN_RECORD/);
    await assert.rejects(readFile(join(root, env.INPUT_RELEASE_NOTES_PATH)), { code: "ENOENT" });
  }
  assert.doesNotMatch(await readFile(env.GITHUB_STEP_SUMMARY, "utf8"), /# Release acknowledgments/);
});

test("release-report rejects wrong checkouts and unsafe or already existing files", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  const scope = join(root, env.INPUT_RELEASE_SCOPE_PATH);
  const aliases = join(root, "alias.json");
  await link(scope, aliases);
  assert.equal((await run({ ...env, INPUT_RELEASE_SCOPE_PATH: "alias.json" })).code, 1);
  await rm(aliases);
  assert.equal((await run({ ...env, GITHUB_REPOSITORY: "sample/docs" })).code, 1);
  assert.equal((await run({ ...env, INPUT_RELEASE_NOTES_PATH: "../outside.md" })).code, 1);
  assert.equal((await run({ ...env, INPUT_SUMMARY_PATH: env.INPUT_RELEASE_SCOPE_PATH })).code, 1);
  assert.equal((await run({ ...env, INPUT_SUMMARY_PATH: ".git/report.json" })).code, 1);
  const other = join(root, "other");
  await mkdir(other);
  await writeFile(scope, JSON.stringify(scopeDocument("../other")));
  assert.equal((await run(env)).code, 1);
  await assert.rejects(readFile(env.GITHUB_OUTPUT), { code: "ENOENT" });
});

test("a confirmed release scope works in the Action without passing the local decisions to it", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, JSON.stringify(record(42, "11", "parser-owner", "sample/core")));
  const base = "a".repeat(40);
  const head = "b".repeat(40);
  await writeFile(
    join(root, "review.json"),
    JSON.stringify({
      schemaVersion: "clarissimi.release-scope-review/v1",
      repository: "sample/core",
      base: { tag: "v1", sha: base },
      head: { tag: "v2", sha: head },
      comparison: { total: 1, inspected: 1, coverage: "complete" },
      commits: [{ sha: head, status: "unmatched", candidates: [] }],
      scopes: [],
    }),
  );
  let output = "";
  const io = {
    cwd: root,
    env: {},
    stdout: (part) => {
      output += part;
    },
    stderr: assert.fail,
  };
  assert.equal(
    await runCli(["release-scope-confirm", "--review", "review.json", "--template"], io),
    0,
  );
  const decisions = {
    ...JSON.parse(output),
    decisions: [
      { commit: head, action: "include", pullRequest: 42, reason: "Maintainer traced the merge." },
    ],
  };
  await writeFile(join(root, "decisions.json"), JSON.stringify(decisions));
  assert.equal(
    await runCli(
      [
        "release-scope-confirm",
        "--review",
        "review.json",
        "--decisions",
        "decisions.json",
        "--out-dir",
        "confirmed",
      ],
      io,
    ),
    0,
  );
  await rm(join(root, "confirmed/confirmed.json"));
  const result = await run({ ...env, INPUT_RELEASE_SCOPE_PATH: "confirmed/scope-001.json" });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout).releaseIncludedPullRequests, [42]);
  assert.match(
    await readFile(join(root, "artifacts/thanks.md"), "utf8"),
    /Helped validate the parser/,
  );
  assert.doesNotMatch(
    await readFile(env.GITHUB_STEP_SUMMARY, "utf8"),
    /Maintainer traced the merge/,
  );
});

test("the shared scope parser keeps date-based CLI selection and Action repository requirements", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  const path = join(root, env.INPUT_RELEASE_SCOPE_PATH);
  const scope = scopeDocument("..");
  delete scope.repositories[0].pullRequests;
  await writeFile(path, JSON.stringify(scope));
  const io = { cwd: root, env: {}, stdout: () => {}, stderr: assert.fail };
  assert.equal(
    await runCli(
      [
        "release-notes",
        "--scope",
        env.INPUT_RELEASE_SCOPE_PATH,
        "--from",
        "2026-12-01",
        "--until",
        "2026-12-31",
        "--out",
        "date.json",
      ],
      io,
    ),
    0,
  );
  assert.equal(
    JSON.parse(await readFile(join(root, "date.json"), "utf8")).schemaVersion,
    "clarissimi.release-notes/v1",
  );
  assert.equal((await run(env)).code, 1);
  scope.repositories[0].pullRequests = [42];
  scope.repositories.push({ path: "../another", repository: "sample/another", pullRequests: [44] });
  await writeFile(path, JSON.stringify(scope));
  const multiple = await run(env);
  assert.equal(multiple.code, 1);
  assert.match(multiple.stderr, /exactly one repository/);
});

async function run(env) {
  let stdout = "";
  let stderr = "";
  let calls = 0;
  const code = await runActionFromEnvironment(
    env,
    {
      stdout: (part) => {
        stdout += part;
      },
      stderr: (part) => {
        stderr += part;
      },
    },
    {
      fetch: async () => {
        calls += 1;
        throw new Error("Unexpected network");
      },
    },
  );
  assert.equal(calls, 0);
  return { code, stdout, stderr };
}

function scopeDocument(path) {
  return {
    schemaVersion: "clarissimi.release-scope/v1",
    repositories: [{ path, repository: "Sample/Core", pullRequests: [44, 42] }],
  };
}

async function checkout(t) {
  const root = await mkdtemp(join(tmpdir(), "clarissimi-release-report-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, ".clarissimi"));
  await mkdir(join(root, "scope"));
  await writeFile(join(root, "scope/scope-001.json"), JSON.stringify(scopeDocument("..")));
  return {
    root,
    ledger: join(root, ".clarissimi/contributions.jsonl"),
    env: {
      INPUT_MODE: "release-report",
      INPUT_RELEASE_SCOPE_PATH: "scope/scope-001.json",
      INPUT_RELEASE_NOTES_PATH: "artifacts/thanks.md",
      INPUT_SUMMARY_PATH: "artifacts/report.json",
      INPUT_CONFIG_PATH: "missing-config.ts",
      INPUT_PROVIDER: "openai-compatible",
      GITHUB_REPOSITORY: "sample/core",
      GITHUB_WORKSPACE: root,
      GITHUB_OUTPUT: join(root, "output.txt"),
      GITHUB_STEP_SUMMARY: join(root, "step.md"),
      GITHUB_EVENT_PATH: "missing-event.json",
    },
  };
}

function record(pullRequestNumber, id, login, repository) {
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
    publicRecognitionText: "Helped validate the parser.",
    suggestedBadge: "Contributor",
    confidence: 0.7,
    maintainerApprovalStatus: "approved",
    source: { repository, event: "merged_pull_request", pullRequestNumber },
  };
}
