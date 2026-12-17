import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import fs, { link, mkdir, mkdtemp, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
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
  for (const [index, status] of ["missing", "invalid", "unreadable"].entries()) {
    if (status === "invalid")
      await writeFile(
        ledger,
        JSON.stringify(record(42, "11", "parser-owner", "sample/core")) + "\nPRIVATE_BROKEN_RECORD",
      );
    if (status === "unreadable") await truncate(ledger, 32 * 1024 * 1024 + 1);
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
  assert.equal(
    await runCli(
      [
        "release-notes-aggregate",
        "--confirmed",
        "confirmed/confirmed.json",
        "--out-dir",
        "baseline",
      ],
      io,
    ),
    0,
  );
  await rm(join(root, "confirmed/confirmed.json"));
  const result = await run({
    ...env,
    INPUT_RELEASE_SCOPE_PATH: "confirmed/scope-001.json",
    INPUT_RELEASE_BASELINE_PATH: "baseline/report.json",
    INPUT_RELEASE_BASELINE_POLICY: "require-comparable",
  });
  assert.equal(result.code, 0);
  assert.deepEqual(JSON.parse(result.stdout).releaseIncludedPullRequests, [42]);
  assert.equal(JSON.parse(result.stdout).releaseComparison.status, "unchanged");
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

test("baseline comparison uses account identity and reports recognition and evidence changes on overlapping PRs", async (t) => {
  const { root, ledger, env } = await checkout(t);
  const original = [
    record(42, "11", "author", "sample/core"),
    record(42, "22", "removed", "sample/core"),
    record(44, "44", "old-scope", "sample/core"),
  ];
  original[0].evidenceRefs.push({
    kind: "issue",
    id: "ISSUE-5",
    url: "https://github.com/sample/core/issues/5",
  });
  const saveLedger = (records) =>
    writeFile(ledger, records.map((row) => JSON.stringify(row)).join("\n"));
  await saveLedger(original);
  const seeded = await run({ ...env, INPUT_RELEASE_SNAPSHOT_PATH: "artifacts/snapshot.json" });
  assert.equal(seeded.code, 0);
  const snapshotPath = JSON.parse(seeded.stdout).releaseSnapshotPath;
  const snapshot = await readFile(snapshotPath, "utf8");
  assert.match(snapshot, /clarissimi.release-recognition-report\/v1/);
  assert.doesNotMatch(snapshot, /Helped validate|ISSUE-5|author|old-scope/);

  const options = (suffix, policy = "require-comparable") => ({
    ...env,
    INPUT_RELEASE_BASELINE_PATH: "artifacts/snapshot.json",
    INPUT_RELEASE_BASELINE_POLICY: policy,
    INPUT_SUMMARY_PATH: `artifacts/summary-${suffix}.json`,
    INPUT_RELEASE_NOTES_PATH: `artifacts/notes-${suffix}.md`,
  });
  const renamed = structuredClone(original);
  renamed[0].contributor = {
    platform: "github",
    id: "11",
    login: "renamed",
    profileUrl: "https://github.com/renamed",
  };
  renamed[0].evidenceRefs.reverse();
  renamed.push(record(99, "99", "unrelated", "sample/core"));
  await saveLedger(renamed);
  const same = await run(options("same"));
  assert.equal(same.code, 0);
  assert.equal(JSON.parse(same.stdout).releaseComparison.status, "unchanged");

  renamed[0].publicRecognitionText = "Expanded the parser regression checks.";
  renamed[0].evidenceRefs[0].id = "ISSUE-6";
  renamed[0].evidenceRefs[0].url = "https://github.com/sample/core/issues/6";
  renamed[1] = record(42, "55", "added", "sample/core");
  await saveLedger(renamed);
  const updated = await run({
    ...options("updated"),
    INPUT_RELEASE_SNAPSHOT_PATH: "artifacts/updated-snapshot.json",
  });
  assert.equal(updated.code, 0);
  const changed = JSON.parse(updated.stdout).releaseComparison;
  assert.equal(changed.status, "changed");
  assert.equal(changed.currentScopeSha256, changed.baselineScopeSha256);
  assert.deepEqual(changed.approvalChanges, [
    {
      pullRequestNumber: 42,
      added: 1,
      removed: 1,
      recognitionChanged: 1,
      evidenceChanged: 1,
    },
  ]);
  let cliOutput = "";
  assert.equal(
    await runCli(
      [
        "release-report-diff",
        "--baseline",
        snapshotPath,
        "--current",
        JSON.parse(updated.stdout).releaseSnapshotPath,
        "--json",
      ],
      {
        cwd: root,
        env: {},
        stdout: (part) => {
          cliOutput += part;
        },
        stderr: assert.fail,
        fetch: assert.fail,
      },
    ),
    0,
  );
  assert.deepEqual(JSON.parse(cliOutput).repositories[0].comparison, changed);

  const newScope = scopeDocument("..");
  newScope.repositories[0].pullRequests = [45, 42];
  await writeFile(join(root, env.INPUT_RELEASE_SCOPE_PATH), JSON.stringify(newScope));
  const reportOnly = await run(options("different-report", "report"));
  assert.equal(reportOnly.code, 0);
  const required = await run(options("different-required"));
  assert.equal(required.code, 6);
  const different = JSON.parse(required.stdout).releaseComparison;
  assert.equal(different.status, "scope_changed");
  assert.deepEqual(different.addedPullRequests, [45]);
  assert.deepEqual(different.removedPullRequests, [44]);
  assert.deepEqual(different.approvalChanges, changed.approvalChanges);
  assert.equal(different.unverifiedPullRequests.length, 0);
  assert.equal(JSON.parse(required.stdout).ok, false);
  assert.match(
    await readFile(env.GITHUB_OUTPUT, "utf8"),
    /^release-comparison-status=scope_changed$/m,
  );
  assert.match(
    await readFile(env.GITHUB_STEP_SUMMARY, "utf8"),
    /\| Baseline comparison \| scope_changed \|/,
  );
  assert.equal(await readFile(snapshotPath, "utf8"), snapshot);
});

test("baseline comparison keeps unverifiable data distinct from approval removals and rejects unsafe paths", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  const fields = {
    ...env,
    INPUT_SUMMARY_PATH: "",
    INPUT_RELEASE_NOTES_PATH: "",
    INPUT_RELEASE_BASELINE_PATH: "baseline.json",
  };
  const missing = await run(fields);
  assert.equal(missing.code, 0);
  assert.equal(JSON.parse(missing.stdout).releaseComparison.reason, "baseline_unavailable");
  const strict = { ...fields, INPUT_RELEASE_BASELINE_POLICY: "require-comparable" };
  assert.equal((await run(strict)).code, 6);
  assert.equal((await run({ ...strict, INPUT_RELEASE_BASELINE_PATH: "" })).code, 1);
  assert.equal((await run({ ...fields, INPUT_RELEASE_BASELINE_PATH: "../baseline.json" })).code, 1);
  assert.equal((await run({ ...fields, INPUT_RELEASE_SNAPSHOT_PATH: "baseline.json" })).code, 1);
  assert.equal(
    (
      await run({
        ...fields,
        INPUT_RELEASE_SNAPSHOT_PATH: "same.json",
        INPUT_SUMMARY_PATH: "same.json",
      })
    ).code,
    1,
  );
  assert.equal(
    (
      await run({
        ...fields,
        INPUT_RELEASE_SNAPSHOT_PATH: "collision.json",
        INPUT_RELEASE_NOTES_PATH: "collision.json/notes.md",
      })
    ).code,
    1,
  );
  await assert.rejects(readFile(join(root, "collision.json")), { code: "ENOENT" });
  const file = join(root, "baseline.json");
  await writeFile(file, "{PRIVATE_REPORT_TEXT}");
  const invalid = await run(strict);
  assert.equal(invalid.code, 6);
  assert.equal(JSON.parse(invalid.stdout).releaseComparison.reason, "baseline_invalid");
  assert.doesNotMatch(invalid.stdout + invalid.stderr, /PRIVATE_REPORT_TEXT/);
  const alias = join(root, "alias.json");
  await link(file, alias);
  assert.equal((await run({ ...fields, INPUT_RELEASE_BASELINE_PATH: "alias.json" })).code, 1);
  await rm(alias);
  await rm(file);

  const unknownLedger = await run({
    ...fields,
    INPUT_RELEASE_BASELINE_PATH: "",
    INPUT_RELEASE_SNAPSHOT_PATH: "baseline.json",
    GITHUB_WORKSPACE: root,
  });
  assert.equal(unknownLedger.code, 0);
  const baseline = JSON.parse(await readFile(file, "utf8"));
  const tampered = structuredClone(baseline);
  tampered.repositories[0].scopeSha256 = "f".repeat(64);
  await writeFile(file, JSON.stringify(tampered));
  assert.equal(JSON.parse((await run(strict)).stdout).releaseComparison.reason, "baseline_invalid");
  await writeFile(file, JSON.stringify(baseline));
  await rm(ledger);
  const currentUnknown = await run(strict);
  assert.equal(currentUnknown.code, 4);
  const comparison = JSON.parse(currentUnknown.stdout).releaseComparison;
  assert.equal(comparison.reason, "ledger_unavailable");
  assert.deepEqual(comparison.unverifiedPullRequests, [42, 44]);
  assert.deepEqual(comparison.approvalChanges, []);
});

test("baseline SHA-256 pins the exact file before the Action compares approvals", async (t) => {
  const { root, ledger, env } = await checkout(t);
  const contribution = record(42, "11", "parser-owner", "sample/core");
  await writeFile(ledger, JSON.stringify(contribution));
  const reportEnv = { ...env, INPUT_SUMMARY_PATH: "", INPUT_RELEASE_NOTES_PATH: "" };
  assert.equal((await run({ ...reportEnv, INPUT_RELEASE_SNAPSHOT_PATH: "snapshot.json" })).code, 0);
  const snapshot = await readFile(join(root, "snapshot.json"), "utf8");
  const raw = "\uFEFF" + snapshot.replaceAll("\n", "\r\n");
  const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
  const path = join(root, "baseline.json");
  await writeFile(path, raw);
  const inputs = {
    ...reportEnv,
    INPUT_RELEASE_BASELINE_PATH: "baseline.json",
    INPUT_RELEASE_BASELINE_SHA256: digest(raw).toUpperCase(),
    INPUT_RELEASE_BASELINE_POLICY: "require-comparable",
  };
  const pinned = await run(inputs);
  assert.equal(pinned.code, 0, pinned.stderr);
  assert.equal(JSON.parse(pinned.stdout).releaseComparison.status, "unchanged");

  await writeFile(
    ledger,
    JSON.stringify({
      ...contribution,
      publicRecognitionText: "Verified parser behavior for this release.",
    }),
  );
  const changed = await run({ ...inputs, INPUT_RELEASE_SNAPSHOT_PATH: "current.json" });
  assert.equal(changed.code, 0, changed.stderr);
  assert.equal(
    JSON.parse(changed.stdout).releaseComparison.approvalChanges[0].recognitionChanged,
    1,
  );
  async function compareOffline(expected, baselineDigest) {
    let stdout = "";
    const code = await runCli(
      [
        "release-report-diff",
        "--baseline",
        "baseline.json",
        "--current",
        "current.json",
        "--repo",
        "SAMPLE/CORE",
        "--require-comparable",
        "--baseline-sha256",
        baselineDigest,
        "--json",
      ],
      {
        cwd: root,
        env: {},
        stdout: (part) => {
          stdout += part;
        },
        stderr: assert.fail,
        fetch: assert.fail,
      },
    );
    assert.equal(code, expected.code, stdout);
    const offline = JSON.parse(stdout);
    assert.equal(offline.ok, JSON.parse(expected.stdout).ok);
    assert.deepEqual(
      offline.repositories[0].comparison,
      JSON.parse(expected.stdout).releaseComparison,
    );
  }
  await compareOffline(changed, digest(raw));

  // The JSON data remains equivalent after rewriting its bytes.
  await writeFile(path, snapshot);
  const mismatch = await run(inputs);
  assert.equal(mismatch.code, 6);
  const comparison = JSON.parse(mismatch.stdout).releaseComparison;
  assert.equal(comparison.status, "unverified");
  assert.equal(comparison.reason, "baseline_digest_mismatch");
  assert.deepEqual(comparison.approvalChanges, []);
  assert.deepEqual(comparison.unverifiedPullRequests, [42, 44]);
  await compareOffline(mismatch, digest(raw));
  const advisory = await run({ ...inputs, INPUT_RELEASE_BASELINE_POLICY: "report" });
  assert.equal(advisory.code, 0);
  assert.deepEqual(JSON.parse(advisory.stdout).releaseComparison, comparison);
  assert.match(
    await readFile(env.GITHUB_OUTPUT, "utf8"),
    /^release-comparison-status=unverified$/m,
  );
  assert.match(await readFile(env.GITHUB_STEP_SUMMARY, "utf8"), /baseline_digest_mismatch/);
  assert.doesNotMatch(mismatch.stdout + mismatch.stderr, new RegExp(digest(raw), "i"));

  const malformed = "{PRIVATE_BASELINE_BYTES}";
  await writeFile(path, malformed);
  assert.equal(
    JSON.parse((await run(inputs)).stdout).releaseComparison.reason,
    "baseline_digest_mismatch",
  );
  const badJson = await run({ ...inputs, INPUT_RELEASE_BASELINE_SHA256: digest(malformed) });
  assert.equal(badJson.code, 6);
  assert.equal(JSON.parse(badJson.stdout).releaseComparison.reason, "baseline_invalid");
  assert.doesNotMatch(badJson.stdout + badJson.stderr, /PRIVATE_BASELINE_BYTES/);
  await compareOffline(badJson, digest(malformed));
  assert.equal((await run({ ...inputs, INPUT_RELEASE_BASELINE_PATH: "" })).code, 1);
  assert.equal((await run({ ...inputs, INPUT_RELEASE_BASELINE_SHA256: "not-a-digest" })).code, 1);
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

test("release-report composes a separate offline draft and returns only its metadata", async (t) => {
  const { root, ledger, env } = await checkout(t);
  const body = "Private draft notes\r\n";
  await writeFile(join(root, "input.md"), body);
  await writeFile(ledger, JSON.stringify(record(42, "11", "writer", "sample/core")));
  const inputs = {
    ...env,
    INPUT_RELEASE_DRAFT_PATH: "input.md",
    INPUT_RELEASE_COMPOSED_PATH: "artifacts/composed.md",
  };
  const result = await run(inputs);
  assert.equal(result.code, 0, result.stderr);
  const summary = JSON.parse(result.stdout);
  const output = await readFile(summary.releaseComposedPath, "utf8");
  assert.equal(await readFile(join(root, "input.md"), "utf8"), body);
  assert.ok(output.startsWith(body));
  assert.match(output, /Release recognition coverage is partial/);
  assert.match(output, /writer/);
  assert.equal(summary.releaseDraftOperation, "inserted");
  assert.equal(summary.releaseComposedSha256, createHash("sha256").update(output).digest("hex"));
  const runner = await readFile(env.GITHUB_OUTPUT, "utf8");
  assert.ok(runner.includes("release-composed-path=" + summary.releaseComposedPath));
  assert.ok(runner.includes("release-composed-sha256=" + summary.releaseComposedSha256));
  assert.ok(runner.includes("release-draft-operation=inserted"));
  assert.doesNotMatch(
    result.stdout + runner + (await readFile(env.GITHUB_STEP_SUMMARY, "utf8")),
    /Private draft notes/,
  );
  const second = await run({
    ...inputs,
    INPUT_SUMMARY_PATH: "",
    INPUT_RELEASE_NOTES_PATH: "",
    INPUT_RELEASE_DRAFT_PATH: "artifacts/composed.md",
    INPUT_RELEASE_COMPOSED_PATH: "again.md",
  });
  assert.equal(second.code, 0, second.stderr);
  assert.equal(JSON.parse(second.stdout).releaseDraftOperation, "unchanged");
  assert.equal(await readFile(join(root, "again.md"), "utf8"), output);
});
test("draft artifacts reject ambiguous inputs, overlaps and missing pairs before writing", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  await writeFile(join(root, "bad.md"), "<!-- clarissimi:acknowledgments:start -->");
  for (const [input, out] of [
    ["bad.md", "out.md"],
    ["../outside.md", "out.md"],
    ["bad.md", ""],
    ["", "out.md"],
    ["bad.md", "artifacts/thanks.md"],
    ["bad.md", "bad.md"],
  ]) {
    const result = await run({
      ...env,
      INPUT_RELEASE_DRAFT_PATH: input,
      INPUT_RELEASE_COMPOSED_PATH: out,
    });
    assert.equal(result.code, 1, result.stderr);
  }
  await assert.rejects(readFile(join(root, "out.md")), { code: "ENOENT" });
  await assert.rejects(readFile(join(root, "artifacts/thanks.md")), { code: "ENOENT" });
});

test("release-report rejects nested notes and summary before creating a snapshot", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  const result = await run({
    ...env,
    INPUT_RELEASE_SNAPSHOT_PATH: "snapshot.json",
    INPUT_SUMMARY_PATH: "artifacts/thanks.md/report.json",
  });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /separate file paths/);
  await assert.rejects(readFile(join(root, "snapshot.json")), { code: "ENOENT" });
  await assert.rejects(readFile(join(root, env.INPUT_RELEASE_NOTES_PATH)), { code: "ENOENT" });
});

for (const collision of [false, true]) {
  test(
    "release-report rolls back earlier artifacts on " +
      (collision ? "concurrent summary creation" : "partial summary write"),
    async (t) => {
      const { root, ledger, env } = await checkout(t);
      await writeFile(ledger, "");
      env.INPUT_RELEASE_SNAPSHOT_PATH = "snapshot.json";
      const summary = join(root, env.INPUT_SUMMARY_PATH);
      const openFile = fs.open;
      const mock = t.mock.method(fs, "open", async (path, ...args) => {
        if (path !== summary) return openFile(path, ...args);
        if (collision) await writeFile(summary, "other writer", { flag: "wx" });
        const file = await openFile(path, ...args);
        const write = file.writeFile.bind(file);
        t.mock.method(file, "writeFile", async () => {
          await write("partial");
          throw Object.assign(new Error("ENOSPC during summary"), { code: "ENOSPC" });
        });
        return file;
      });
      syncBuiltinESMExports();
      try {
        const result = await run(env);
        assert.equal(result.code, 4);
        assert.match(result.stderr, collision ? /EEXIST/ : /ENOSPC/);
      } finally {
        mock.mock.restore();
        syncBuiltinESMExports();
      }
      for (const path of [
        env.INPUT_RELEASE_NOTES_PATH,
        env.INPUT_RELEASE_SNAPSHOT_PATH,
        env.GITHUB_OUTPUT,
        env.GITHUB_STEP_SUMMARY,
      ]) {
        await assert.rejects(readFile(resolve(root, path)), { code: "ENOENT" });
      }
      if (collision) {
        assert.equal(await readFile(summary, "utf8"), "other writer");
        return;
      }
      await assert.rejects(readFile(summary), { code: "ENOENT" });
      assert.equal((await run(env)).code, 0);
    },
  );
}

test("release-report rollback preserves a replacement at an already written notes path", async (t) => {
  const { root, ledger, env } = await checkout(t);
  await writeFile(ledger, "");
  env.INPUT_RELEASE_SNAPSHOT_PATH = "snapshot.json";
  const notes = join(root, env.INPUT_RELEASE_NOTES_PATH);
  const summary = join(root, env.INPUT_SUMMARY_PATH);
  const replacement = join(root, "replacement.md");
  await writeFile(replacement, "other run");
  const openFile = fs.open;
  const mock = t.mock.method(fs, "open", async (path, ...args) => {
    if (path !== summary) return openFile(path, ...args);
    await fs.rename(replacement, notes);
    throw Object.assign(new Error("ENOSPC opening summary"), { code: "ENOSPC" });
  });
  syncBuiltinESMExports();
  try {
    const result = await run(env);
    assert.equal(result.code, 4);
    assert.match(result.stderr, /ENOSPC opening summary/);
    assert.equal(result.stdout, "");
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal(await readFile(notes, "utf8"), "other run");
  for (const path of [
    join(root, env.INPUT_RELEASE_SNAPSHOT_PATH),
    summary,
    env.GITHUB_OUTPUT,
    env.GITHUB_STEP_SUMMARY,
  ]) {
    await assert.rejects(readFile(path), { code: "ENOENT" });
  }
});
