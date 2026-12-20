import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readFile, readdir, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  assessCurrentReleaseCoverage,
  buildReleaseReportRepository,
  compareSavedReleaseReports,
  hasValidReleaseReportScope,
  selectReleaseReportRecords,
} from "@clarissimi/renderers";
import { parseReleaseReportForComparison } from "@clarissimi/schemas";
import { runCli } from "../dist/index.js";

const baseline = "baseline.json";
const current = "current.json";
const command = ["release-report-diff", "--baseline", baseline, "--current", current];

test("mixed-case repository selectors preserve approvals through snapshot parsing and diff", () => {
  const name = "Sample/Core";
  const approval = record("sample/CORE", 42, "12", "Thanks", "issue-7");
  const selected = selectReleaseReportRecords(
    [
      approval,
      record("other/core", 42, "13", "Other", "issue-8"),
      record(name, 43, "14", "Outside", "issue-9"),
    ],
    name,
    [42],
  );
  assert.deepEqual(selected, [approval]);
  const row = repository(name, [42], "valid", selected);
  assert.deepEqual(row, repository("sample/core", [42], "valid", [approval]));
  assert.ok(hasValidReleaseReportScope(row));
  const before = parseReleaseReportForComparison(snapshot([repository("sample/core", [42])]));
  const after = parseReleaseReportForComparison(snapshot([row]));
  assert.ok(before && after);
  const diff = compareSavedReleaseReports(before, after, name);
  assert.equal(diff.status, "changed");
  assert.equal(diff.repositories[0].comparison.approvalChanges[0].added, 1);
  const removed = compareSavedReleaseReports(
    after,
    { repositories: [], confirmations: null },
    name,
  );
  assert.deepEqual(assessCurrentReleaseCoverage(removed, name).repositories, [
    { repository: "sample/core", status: "unknown", ranges: [] },
  ]);
});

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
  assert.equal("verification" in diff, false);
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

test("offline comparability validates selected scope and distinguishes baseline and current failures", async (t) => {
  const cwd = await workspace(t);
  const core = "sample/core";
  const docs = "sample/docs";
  const before = snapshot([repository(core, [1]), repository(docs, [3])]);
  const after = snapshot([repository(core, [1]), repository(docs, [3], "missing")]);
  const strict = ["--require-comparable"];
  const selected = [...strict, "--repo", "SAMPLE/CORE"];
  await save(cwd, baseline, before);
  await save(cwd, current, after);
  const all = await verify(cwd, strict, 4);
  assert.equal(all.verification.comparability, "ledger_unavailable");
  const scoped = await verify(cwd, selected, 0);
  assert.deepEqual(scoped.verification, { comparability: "pass" });
  assert.deepEqual(
    scoped.repositories.map(({ repository }) => repository),
    [core],
  );

  await save(cwd, current, snapshot([repository(core, [1, 2])]));
  const changedScope = await verify(cwd, selected, 6);
  assert.equal(changedScope.verification.comparability, "not_comparable");
  assert.equal(changedScope.repositories[0].comparison.status, "scope_changed");

  await save(cwd, baseline, snapshot([repository(docs, [3])]));
  const absent = await verify(cwd, selected, 6);
  assert.equal(absent.repositories[0].comparison.reason, "repository_not_reported");
  assert.deepEqual(absent.repositories[0].comparison.approvalChanges, []);

  await rm(join(cwd, baseline));
  const unavailable = await verify(cwd, selected, 6);
  assert.equal(unavailable.verification.baselineIssue, "baseline_unavailable");
  assert.equal(unavailable.repositories[0].comparison.reason, "baseline_unavailable");

  await link(join(cwd, current), join(cwd, baseline));
  assert.match(
    (await rejected(cwd, [...command, ...selected, "--json"])).message,
    /Baseline report.*regular JSON file/,
  );
  await rm(join(cwd, baseline));

  const invalid = structuredClone(before);
  invalid.repositories[0].scopeSha256 = "f".repeat(64);
  await save(cwd, baseline, invalid);
  assert.equal((await verify(cwd, selected, 6)).verification.baselineIssue, "baseline_invalid");

  await save(cwd, baseline, snapshot([], [coverage(core, 0, 0, "complete")]));
  await save(cwd, current, snapshot([], [coverage(core, 0, 0, "complete")]));
  const coverageOnly = await verify(cwd, selected, 6);
  assert.equal(coverageOnly.repositories[0].comparison.status, "no_selection");
});

test("an optional baseline pin checks raw bytes before decoding and is advisory on its own", async (t) => {
  const cwd = await workspace(t);
  const report = snapshot([repository("sample/core", [1])]);
  const json = JSON.stringify(report, null, 2);
  const raw = "\uFEFF" + json.replaceAll("\n", "\r\n");
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const pin = ["--baseline-sha256", digest(raw).toUpperCase()];
  const strict = [...pin, "--require-comparable"];
  await writeFile(join(cwd, baseline), raw);
  await save(cwd, current, report);
  assert.deepEqual((await verify(cwd, strict, 0)).verification, {
    baselineDigest: "matched",
    comparability: "pass",
  });

  await writeFile(join(cwd, baseline), json);
  const mismatch = await verify(cwd, pin, 0);
  assert.equal(mismatch.status, "partial");
  assert.deepEqual(mismatch.verification, {
    baselineDigest: "mismatch",
    baselineIssue: "baseline_digest_mismatch",
  });
  assert.equal(mismatch.repositories[0].comparison.reason, "baseline_digest_mismatch");
  assert.deepEqual(mismatch.repositories[0].comparison.approvalChanges, []);
  assert.equal((await verify(cwd, strict, 6)).verification.comparability, "not_comparable");

  const malformed = "{PRIVATE_BASELINE_BYTES}";
  await writeFile(join(cwd, baseline), malformed);
  assert.equal((await verify(cwd, strict, 6)).verification.baselineDigest, "mismatch");
  const badJson = await verify(
    cwd,
    ["--baseline-sha256", digest(malformed), "--require-comparable"],
    6,
  );
  assert.equal(badJson.verification.baselineDigest, "matched");
  assert.equal(badJson.verification.baselineIssue, "baseline_invalid");
  assert.doesNotMatch(JSON.stringify(badJson), /PRIVATE_BASELINE_BYTES/);
  assert.match(
    (await rejected(cwd, [...command, "--baseline-sha256", "invalid", "--json"])).message,
    /64-character hexadecimal digest/,
  );
});

test("current coverage distinguishes unknown reports and keeps ranges per repository and direction", async (t) => {
  const cwd = await workspace(t);
  const core = "sample/core";
  const docs = "sample/docs";
  const baseOnly = "sample/old";
  const complete = coverage(core, 0, 0, "complete");
  const { base, head } = complete;
  const currentRepo = repository(core, [1]);
  const required = ["--require-confirmed-coverage"];
  await save(
    cwd,
    baseline,
    snapshot([currentRepo, repository(baseOnly, [4])], [coverage(core, 2, 0)]),
  );

  for (const confirmations of [undefined, []]) {
    await save(cwd, current, snapshot([currentRepo], confirmations));
    const unknown = await verify(cwd, required, 6);
    assert.deepEqual(unknown.verification.currentCoverage, {
      status: "unknown",
      repositories: [{ repository: core, status: "unknown", ranges: [] }],
    });
  }
  const absent = await verify(cwd, [...required, "--repo", baseOnly], 6);
  assert.deepEqual(absent.verification.currentCoverage.repositories, [
    { repository: baseOnly, status: "unknown", ranges: [] },
  ]);

  await save(cwd, current, snapshot([currentRepo], [complete]));
  assert.equal((await verify(cwd, required, 0)).verification.currentCoverage.status, "complete");
  await save(cwd, current, snapshot([], [complete]));
  assert.equal((await verify(cwd, required, 0)).verification.currentCoverage.status, "complete");

  await save(
    cwd,
    current,
    snapshot(
      [currentRepo],
      [
        complete,
        coverage(core, 0, 1),
        { ...complete, base: head, head: base },
        coverage(docs, 0, 0, "complete"),
      ],
    ),
  );
  const partial = await verify(cwd, required, 6);
  assert.deepEqual(partial.verification.currentCoverage, {
    status: "partial",
    repositories: [
      {
        repository: core,
        status: "partial",
        ranges: [
          { baseSha: base.sha, headSha: head.sha, status: "partial" },
          { baseSha: head.sha, headSha: base.sha, status: "complete" },
        ],
      },
      {
        repository: docs,
        status: "complete",
        ranges: [{ baseSha: base.sha, headSha: head.sha, status: "complete" }],
      },
    ],
  });
  assert.equal(
    (await verify(cwd, [...required, "--repo", docs], 0)).verification.currentCoverage.status,
    "complete",
  );
  const human = await run(cwd, [...command, ...required]);
  assert.equal(human.code, 6);
  assert.match(human.stdout, /Required current tag coverage is partial/);
});

test("required comparison prioritizes an unavailable ledger over scope and coverage failures", async (t) => {
  const cwd = await workspace(t);
  const first = "sample/first";
  const last = "sample/last";
  const required = ["--require-comparable", "--require-confirmed-coverage"];
  await save(cwd, baseline, snapshot([repository(first, [1]), repository(last, [2])]));
  for (const missing of [first, last]) {
    const other = missing === first ? last : first;
    await save(
      cwd,
      current,
      snapshot([repository(other, [3]), repository(missing, [4], "missing")]),
    );
    const result = await verify(cwd, required, 4);
    assert.equal(result.verification.comparability, "ledger_unavailable");
    assert.equal(result.verification.currentCoverage.status, "unknown");
    const selected = await verify(cwd, [...required, "--repo", other], 6);
    assert.equal(selected.verification.comparability, "not_comparable");
  }
  await save(cwd, current, snapshot([], [coverage(first, 0, 0, "complete")]));
  await save(cwd, baseline, snapshot([]));
  const empty = await verify(cwd, required, 6);
  assert.equal(empty.verification.comparability, "not_comparable");
  assert.equal(empty.verification.currentCoverage.status, "complete");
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

async function verify(cwd, flags, expectedCode) {
  const result = await run(cwd, [...command, ...flags, "--json"]);
  assert.equal(result.code, expectedCode, result.stdout);
  const value = JSON.parse(result.stdout);
  assert.equal(value.ok, expectedCode === 0);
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
