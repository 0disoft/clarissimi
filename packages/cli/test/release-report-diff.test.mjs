import assert from "node:assert/strict";
import { link, mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildReleaseReportRepository } from "@clarissimi/renderers";
import { runCli } from "../dist/index.js";

const baseline = "baseline.json";
const current = "current.json";
const command = ["release-report-diff", "--baseline", baseline, "--current", current];

test("offline diff separates repository and PR selection changes from approval changes and coverage", async (t) => {
  const cwd = await workspace(t);
  const unknown = "sample/unknown";
  const shared = "sample/shared";
  const before = snapshot(
    [
      repository("sample/removed", [11]),
      repository(unknown, [1, 2], "missing"),
      repository(shared, [4, 3, 2], "valid", [
        record(shared, 2, "11", "Old wording", "issue-1"),
        record(shared, 4, "12", "Old scope", "issue-2"),
      ]),
    ],
    [coverage("sample/coverage-only", 0, 0, "partial"), coverage(shared, 2, 3)],
  );
  const after = snapshot(
    [
      repository(unknown, [2, 3], "invalid"),
      repository(shared, [2, 3, 5], "valid", [
        record(shared, 2, "11", "New wording", "issue-2"),
        record(shared, 5, "13", "New scope", "issue-3"),
      ]),
      repository("sample/added", [12]),
    ],
    [coverage(shared, 0, 1)],
  );
  await save(cwd, baseline, before);
  await save(cwd, current, after);

  const { code, stdout } = await run(cwd, [...command, "--json"]);
  assert.equal(code, 0);
  const diff = JSON.parse(stdout);
  assert.equal(diff.schemaVersion, "clarissimi.release-report-diff/v1");
  assert.equal(diff.status, "partial");
  assert.deepEqual(
    diff.repositories.map(({ repository, comparison }) => [repository, comparison.status]),
    [
      ["sample/added", "repository_added"],
      ["sample/coverage-only", "no_selection"],
      ["sample/removed", "repository_removed"],
      [shared, "scope_changed"],
      [unknown, "unverified"],
    ],
  );
  const [added, noSelection, removed, compared, unverified] = diff.repositories;
  assert.deepEqual(added.comparison.addedPullRequests, [12]);
  assert.deepEqual(added.comparison.approvalChanges, []);
  assert.deepEqual(removed.comparison.removedPullRequests, [11]);
  assert.deepEqual(removed.comparison.approvalChanges, []);
  assert.equal(noSelection.baselineConfirmations[0].status, "partial");
  assert.deepEqual(compared.comparison.addedPullRequests, [5]);
  assert.deepEqual(compared.comparison.removedPullRequests, [4]);
  assert.deepEqual(compared.comparison.approvalChanges, [
    {
      pullRequestNumber: 2,
      added: 0,
      removed: 0,
      recognitionChanged: 1,
      evidenceChanged: 1,
    },
  ]);
  assert.equal(unverified.baselineLedgerStatus, "missing");
  assert.equal(unverified.currentLedgerStatus, "invalid");
  assert.equal(unverified.comparison.reason, "ledger_unavailable");
  assert.deepEqual(unverified.comparison.unverifiedPullRequests, [2]);
  assert.deepEqual(unverified.comparison.approvalChanges, []);
  assert.doesNotMatch(stdout, /Old wording|New wording|RAW_UNRECOGNIZED_FIELD/);

  const human = await run(cwd, command);
  assert.equal(human.code, 0);
  assert.match(
    human.stdout,
    /Baseline ledger is missing\. Restore the canonical contribution ledger/,
  );
  assert.match(
    human.stdout,
    /Current ledger is invalid\. Validate and correct the canonical contribution ledger/,
  );
  assert.match(human.stdout, /2 unresolved and 3 uninspected commits/);
  assert.match(human.stdout, /Review and confirm the unresolved commit decisions/);
  assert.match(human.stdout, /Inspect the missing range/);
  assert.match(human.stdout, /Review the incomplete tag comparison/);
  assert.equal(await readFile(join(cwd, baseline), "utf8"), JSON.stringify(before));
  assert.equal(await readFile(join(cwd, current), "utf8"), JSON.stringify(after));
  assert.deepEqual((await readdir(cwd)).sort(), [baseline, current]);
});

test("snapshot comparisons remain complete without confirmation metadata and sort PR selections", async (t) => {
  const cwd = await workspace(t);
  const before = snapshot([repository("sample/core", [2, 1])]);
  const after = structuredClone(before);
  after.repositories[0].pullRequests.reverse();
  await save(cwd, baseline, before);
  await save(cwd, current, after);
  const response = await run(cwd, [...command, "--json"]);
  assert.equal(response.code, 0);
  const diff = JSON.parse(response.stdout);
  assert.equal(diff.status, "unchanged");
  assert.equal(diff.repositories[0].baselineConfirmations, null);
  assert.equal(diff.repositories[0].currentConfirmations, null);
  assert.equal(diff.repositories[0].comparison.status, "unchanged");
  assert.match(
    (await run(cwd, command)).stdout,
    /Baseline snapshot has no tag confirmation coverage/,
  );

  await save(cwd, current, snapshot([repository("sample/core", [1, 3])]));
  const changed = JSON.parse((await run(cwd, [...command, "--json"])).stdout);
  assert.equal(changed.status, "changed");
  assert.equal(changed.repositories[0].comparison.status, "scope_changed");
});

test("invalid and inaccessible report inputs are usage errors without echoing their contents", async (t) => {
  const cwd = await workspace(t);
  const valid = snapshot([repository("sample/core", [1])]);
  await save(cwd, baseline, valid);
  const jsonArgs = [...command, "--json"];
  assert.match((await rejected(cwd, jsonArgs)).message, /Current report.*32 MiB/);
  await mkdir(join(cwd, current));
  assert.match((await rejected(cwd, jsonArgs)).message, /Current report.*32 MiB/);
  await rm(join(cwd, current), { recursive: true });
  await writeFile(join(cwd, current), "{PRIVATE_UNPARSEABLE_INPUT}");
  assert.doesNotMatch((await rejected(cwd, jsonArgs)).message, /PRIVATE_UNPARSEABLE_INPUT/);
  await save(cwd, current, valid);
  await link(join(cwd, current), join(cwd, "linked.json"));
  assert.match((await rejected(cwd, jsonArgs)).message, /Current report.*32 MiB/);
  await rm(join(cwd, "linked.json"));
  await truncate(join(cwd, current), 32 * 1024 * 1024 + 1);
  assert.match((await rejected(cwd, jsonArgs)).message, /Current report.*32 MiB/);

  const badScope = structuredClone(valid);
  badScope.repositories[0].scopeSha256 = "f".repeat(64);
  await save(cwd, current, badScope);
  assert.match((await rejected(cwd, jsonArgs)).message, /Current report.*scope SHA-256/);
  await save(cwd, baseline, badScope);
  await save(cwd, current, valid);
  assert.match((await rejected(cwd, jsonArgs)).message, /Baseline report.*scope SHA-256/);
  await save(cwd, baseline, valid);
  await save(cwd, current, {
    ...valid,
    confirmations: [coverage("sample/core", 1, 0, "complete")],
  });
  assert.match(
    (await rejected(cwd, jsonArgs)).message,
    /valid clarissimi.release-recognition-report\/v1/,
  );
});

function snapshot(repositories, confirmations) {
  return {
    schemaVersion: "clarissimi.release-recognition-report/v1",
    repositories,
    ...(confirmations === undefined ? {} : { confirmations }),
    acknowledgments: [{ entries: ["RAW_UNRECOGNIZED_FIELD"] }],
  };
}

function repository(name, prs, status = "valid", records = []) {
  return buildReleaseReportRepository(name, prs, status, records);
}

function record(repository, pullRequestNumber, id, publicRecognitionText, evidence) {
  return {
    source: { repository, pullRequestNumber, event: "merged_pull_request" },
    contributor: { platform: "github", id },
    contributionType: "code",
    publicRecognitionText,
    evidenceRefs: [{ kind: "issue", id: evidence }],
  };
}

function coverage(repository, unresolvedCommits, uninspectedCommits, status = "partial") {
  return {
    repository,
    base: { tag: "v1", sha: "a".repeat(40) },
    head: { tag: "v2", sha: "b".repeat(40) },
    reviewSha256: "c".repeat(64),
    status,
    unresolvedCommits,
    uninspectedCommits,
  };
}

async function workspace(t) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-release-diff-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

function save(cwd, name, report) {
  return writeFile(join(cwd, name), JSON.stringify(report));
}

async function rejected(cwd, args) {
  const result = await run(cwd, args);
  assert.equal(result.code, 1);
  const value = JSON.parse(result.stdout);
  assert.equal(value.ok, false);
  return value;
}

async function run(cwd, args) {
  let stdout = "";
  let calls = 0;
  const code = await runCli(args, {
    cwd,
    env: {},
    stdout: (part) => {
      stdout += part;
    },
    stderr: assert.fail,
    fetch: async () => {
      calls += 1;
      throw new Error("unexpected network");
    },
  });
  assert.equal(calls, 0);
  return { code, stdout };
}
