import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { canonicalJsonSha256 } from "@clarissimi/core";
import { runCli } from "../dist/index.js";

const repository = "sample/core";
const start = "<!-- clarissimi:acknowledgments:start -->";
const end = "<!-- clarissimi:acknowledgments:end -->";
const sha256 = (value) => createHash("sha256").update(value).digest("hex");

test("handoff pins report, section, scopes, and applied baseline and coverage policies", async (t) => {
  const { read, writeLedger, aggregate, verify } = await workspace(t);
  const previous = await aggregate("previous", ["--section"]);
  const baseline = await read("previous/report.json");
  assert.equal(previous.handoffPath, undefined);
  await writeLedger("Verified additional boundary cases.");
  const result = await aggregate("release", [
    "--handoff",
    "--baseline",
    "previous/report.json",
    "--baseline-sha256",
    sha256(baseline).toUpperCase(),
    "--require-comparable",
    "--require-confirmed-coverage",
  ]);
  const handoff = await read("release/handoff.json");
  const report = await read("release/report.json");
  const section = await read("release/acknowledgments.md");
  assert.match(result.handoffPath, /handoff\.json$/);
  assert.deepEqual(JSON.parse(handoff), {
    schemaVersion: "clarissimi.release-handoff/v1",
    status: "complete",
    reportSha256: sha256(report),
    acknowledgmentsSha256: sha256(section),
    scopes: [{ repository, scopeSha256: JSON.parse(report).repositories[0].scopeSha256 }],
    policies: {
      baselineSha256: sha256(baseline),
      requireComparable: true,
      requireConfirmedCoverage: true,
    },
    verification: {
      baselineComparison: "changed",
      baselineDigest: "matched",
      comparability: "pass",
      currentCoverage: "complete",
    },
  });
  const checked = await verify("release/handoff.json", ["--handoff-sha256", sha256(handoff)]);
  assert.equal(checked.handoffSha256, sha256(handoff));
  assert.deepEqual(checked.verification, JSON.parse(handoff).verification);
  await aggregate("legacy", ["--section"]);
  for (const file of ["report.json", "notes.md", "acknowledgments.md"])
    assert.equal(await read(`release/${file}`), await read(`legacy/${file}`));
});

test("handoff enforces requested policies before creating output", async (t) => {
  const { cwd, read, aggregate, confirm, run } = await workspace(t, { partial: true });
  await aggregate("previous", []);
  const pinned = sha256(await read("previous/report.json"));
  await writeFile(
    join(cwd, "previous/report.json"),
    (await read("previous/report.json")).replaceAll("\n", "\r\n"),
  );
  const mismatch = await aggregate(
    "mismatch",
    ["--handoff", "--baseline", "previous/report.json", "--baseline-sha256", pinned],
    6,
  );
  assert.equal(mismatch.code, "baseline_digest_mismatch");
  const coverage = await aggregate("coverage", ["--handoff", "--require-confirmed-coverage"], 6);
  assert.equal(coverage.code, "coverage_not_complete");

  await confirm("different", [44]);
  await run("release-notes-aggregate", [
    "--confirmed",
    "different/confirmed.json",
    "--out-dir",
    "different-report",
  ]);
  const scope = await aggregate(
    "scope",
    ["--handoff", "--baseline", "different-report/report.json", "--require-comparable"],
    6,
  );
  assert.equal(scope.code, "not_comparable");
  await rm(join(cwd, ".clarissimi/contributions.jsonl"));
  const ledger = await aggregate(
    "ledger",
    ["--handoff", "--baseline", "previous/report.json", "--require-comparable"],
    4,
  );
  assert.equal(ledger.code, "ledger_unavailable");
  const combined = await aggregate(
    "combined",
    [
      "--handoff",
      "--baseline",
      "different-report/report.json",
      "--require-comparable",
      "--require-confirmed-coverage",
    ],
    4,
  );
  assert.equal(combined.code, "ledger_unavailable");
  await assert.rejects(readdir(join(cwd, "combined")), { code: "ENOENT" });
  await aggregate("no-baseline", ["--handoff", "--require-comparable"], 1);
  await aggregate("no-handoff", ["--require-confirmed-coverage"], 1);
  for (const path of ["mismatch", "coverage", "scope", "ledger", "no-baseline", "no-handoff"])
    await assert.rejects(readdir(join(cwd, path)), { code: "ENOENT" });
});

test("verification and composition reject mixed, altered, and path-aliased artifacts", async (t) => {
  const { cwd, read, writeLedger, aggregate, verify, compose } = await workspace(t);
  await aggregate("first", ["--handoff"]);
  const trusted = await read("first/handoff.json");
  const originalReport = await read("first/report.json");
  const originalSection = await read("first/acknowledgments.md");
  await writeLedger("Added new parser coverage.");
  await aggregate("second", ["--handoff"]);
  await writeFile(join(cwd, "first/report.json"), await read("second/report.json"));
  assert.equal((await verify("first/handoff.json", [], 6)).code, "report_digest_mismatch");
  await writeFile(join(cwd, "first/report.json"), originalReport);
  await writeFile(join(cwd, "first/acknowledgments.md"), await read("second/acknowledgments.md"));
  assert.equal((await verify("first/handoff.json", [], 6)).code, "acknowledgments_digest_mismatch");
  await writeFile(join(cwd, "draft.md"), "Draft text\n");
  assert.equal(
    (await compose("first/handoff.json", "draft.md", "blocked.md", 6)).code,
    "acknowledgments_digest_mismatch",
  );
  await assert.rejects(read("blocked.md"), { code: "ENOENT" });
  await writeFile(join(cwd, "first/acknowledgments.md"), originalSection);

  const changed = JSON.parse(trusted);
  changed.scopes[0].scopeSha256 = "f".repeat(64);
  await writeFile(join(cwd, "first/handoff.json"), JSON.stringify(changed));
  assert.equal((await verify("first/handoff.json", [], 6)).code, "report_metadata_mismatch");
  await writeFile(join(cwd, "first/handoff.json"), trusted + "\n");
  assert.equal(
    (await verify("first/handoff.json", ["--handoff-sha256", sha256(trusted)], 6)).code,
    "handoff_digest_mismatch",
  );
  await verify("first/handoff.json");
  await link(join(cwd, "first/acknowledgments.md"), join(cwd, "alias.md"));
  await verify("first/handoff.json", [], 1);
});

test("composition preserves draft bytes, replaces only the marked section, and is idempotent", async (t) => {
  const { cwd, read, aggregate, compose, writeLedger } = await workspace(t, { partial: true });
  await aggregate("partial", ["--handoff"]);
  const manifest = "partial/handoff.json";
  const draft = [
    "\uFEFF# Changes",
    "",
    "인계 전 본문",
    "",
    "~~~md",
    "Release acknowledgments",
    "---",
    start,
    end,
    "~~~",
    "",
    "Tail without newline",
  ].join("\r\n");
  await writeFile(join(cwd, "draft.md"), draft);
  const result = await compose(manifest, "draft.md", "first.md");
  assert.equal(result.operation, "inserted");
  assert.equal(result.status, "partial");
  assert.equal(result.currentCoverage, "partial");
  const first = await read("first.md");
  const base = draft + "\r\n\r\n" + start + "\r\n";
  assert.equal(
    first,
    base + (await read("partial/acknowledgments.md")).replaceAll("\n", "\r\n") + end + "\r\n",
  );
  assert.match(first, /> Release recognition coverage is partial\./);
  assert.equal(await read("draft.md"), draft);
  assert.equal((await compose(manifest, "first.md", "second.md")).operation, "unchanged");
  assert.equal(await read("second.md"), first);
  await compose(manifest, "first.md", "first.md", 1);
  assert.equal(await read("first.md"), first);

  await writeLedger("Revised approved wording.");
  await aggregate("revised", ["--handoff"]);
  const suffix = "Existing suffix\nwith mixed newlines";
  await writeFile(join(cwd, "with-suffix.md"), first + suffix);
  assert.equal(
    (await compose("revised/handoff.json", "with-suffix.md", "revised.md")).operation,
    "replaced",
  );
  assert.equal(
    await read("revised.md"),
    base +
      (await read("revised/acknowledgments.md")).replaceAll("\n", "\r\n") +
      end +
      "\r\n" +
      suffix,
  );
  await writeFile(join(cwd, ".clarissimi/contributions.jsonl"), "");
  await aggregate("empty", ["--handoff"]);
  const empty = await compose("empty/handoff.json", "with-suffix.md", "empty.md");
  assert.equal(empty.status, "partial");
  assert.equal(await read("empty.md"), base + end + "\r\n" + suffix);
  await compose("empty/handoff.json", "draft.md", "empty-unmarked.md");
  assert.equal(await read("empty-unmarked.md"), draft);

  for (const invalid of [
    `${end}\n${start}\n`,
    `${start}\n${end}\n${start}\n${end}\n`,
    "## Release acknowledgments\n\nOld wording\n",
    "Release acknowledgments\n---\n\nOld wording\n",
    "\uFEFF# Changes\r\n\r\n  Release Acknowledgments  \r\n  ===\t",
    "~~~md\n",
  ]) {
    await writeFile(join(cwd, "invalid.md"), invalid);
    await compose(manifest, "invalid.md", "invalid-out.md", 1);
    await assert.rejects(read("invalid-out.md"), { code: "ENOENT" });
  }
});

test("composition leaves Setext examples alone and updates only the marked heading", async (t) => {
  const { cwd, read, aggregate, compose } = await workspace(t);
  await aggregate("handoff", ["--handoff"]);
  const prefix = [
    "<!--",
    "Release acknowledgments",
    "===",
    "-->",
    "",
    "How to write",
    "Release acknowledgments",
    "---",
    "",
    "Release acknowledgments",
    "",
    "---",
    "",
    start,
    "",
  ].join("\n");
  await writeFile(join(cwd, "draft.md"), prefix + "Release acknowledgments\n---\nOld\n" + end);
  const result = await compose("handoff/handoff.json", "draft.md", "out.md");
  assert.equal(result.operation, "replaced");
  assert.equal(await read("out.md"), prefix + (await read("handoff/acknowledgments.md")) + end);
});

async function workspace(t, { partial = false } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "clarissimi-release-handoff-"));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  const read = (file) => readFile(join(cwd, file), "utf8");
  async function run(command, args, expectedCode = 0) {
    let stdout = "";
    let calls = 0;
    const code = await runCli([command, ...args, "--json"], {
      cwd,
      env: {},
      stdout: (part) => {
        stdout += part;
      },
      stderr: assert.fail,
      fetch: async () => {
        calls += 1;
        throw new Error("Unexpected fetch");
      },
    });
    assert.equal(calls, 0);
    assert.equal(code, expectedCode, stdout);
    const result = JSON.parse(stdout);
    assert.equal(result.ok, expectedCode === 0);
    return result;
  }
  async function confirm(directory, pullRequests, incomplete = false) {
    const scope = {
      schemaVersion: "clarissimi.release-scope/v1",
      repositories: [{ path: "..", repository, pullRequests }],
    };
    await mkdir(join(cwd, directory));
    await writeFile(join(cwd, directory, "scope-001.json"), JSON.stringify(scope));
    await writeFile(
      join(cwd, directory, "confirmed.json"),
      JSON.stringify({
        schemaVersion: "clarissimi.release-scope-confirmation/v1",
        repository,
        base: { tag: "v1", sha: "a".repeat(40) },
        head: { tag: "v2", sha: "b".repeat(40) },
        reviewSha256: "c".repeat(64),
        comparison: {
          coverage: incomplete ? "commit_limit" : "complete",
          total: pullRequests.length + Number(incomplete),
          inspected: pullRequests.length,
        },
        status: incomplete ? "partial" : "complete",
        uninspectedCommits: Number(incomplete),
        unresolvedCommits: [],
        scopes: [{ file: "scope-001.json", scopeSha256: canonicalJsonSha256(scope), pullRequests }],
      }),
    );
  }
  function writeLedger(publicRecognitionText) {
    return writeFile(
      join(cwd, ".clarissimi/contributions.jsonl"),
      JSON.stringify({
        schemaVersion: "clarissimi.assessment/v1",
        contributor: {
          platform: "github",
          id: "22",
          login: "reviewer",
          profileUrl: "https://github.com/reviewer",
        },
        contributionType: "test",
        affectedArea: "Parser",
        impactLevel: "low",
        evidenceSummary: "Validated parser behavior.",
        evidenceRefs: [
          { kind: "pull_request", id: "42", url: "https://github.com/sample/core/pull/42" },
        ],
        publicRecognitionText,
        suggestedBadge: "Contributor",
        confidence: 0.7,
        maintainerApprovalStatus: "approved",
        source: { repository, event: "merged_pull_request", pullRequestNumber: 42 },
      }),
    );
  }
  await mkdir(join(cwd, ".clarissimi"));
  await confirm("confirmed", [42], partial);
  await writeLedger("Verified parser behavior.");
  return {
    cwd,
    read,
    run,
    confirm,
    writeLedger,
    aggregate: (out, options, code) =>
      run(
        "release-notes-aggregate",
        ["--confirmed", "confirmed/confirmed.json", "--out-dir", out, ...options],
        code,
      ),
    verify: (handoff, options = [], code) =>
      run("release-handoff-verify", ["--handoff", handoff, ...options], code),
    compose: (handoff, draft, out, code) =>
      run("release-draft-compose", ["--handoff", handoff, "--draft", draft, "--out", out], code),
  };
}

test("draft sync verifies the target, previews by default and exports only changed local Markdown", async (t) => {
  const { cwd, aggregate, read } = await workspace(t);
  const { handoffPath } = await aggregate("release", ["--handoff"]);
  const args = [
    "release-draft-sync",
    "--repo",
    repository,
    "--tag",
    "v2",
    "--handoff",
    handoffPath,
    "--json",
  ];
  const body = "Private opening\r\n" + start + "\r\nOld\r\n" + end + "\r\nPrivate footer";
  let remote = { id: 71, tag_name: "v2", draft: true, published_at: null, body };
  const listing = { ...remote };
  let matches = [listing];
  let calls = [];
  const sync = async (flags, expected = 0) => {
    let stdout = "";
    calls = [];
    const code = await runCli([...args, ...flags], {
      cwd,
      env: {},
      stdout: (part) => {
        stdout += part;
      },
      stderr: assert.fail,
      fetch: async (url, init) => {
        assert.equal(init.method, "GET");
        const prefix = "https://api.github.com/repos/sample/core/releases";
        assert.ok(url.startsWith(prefix));
        const path = url.slice(prefix.length);
        calls.push(path);
        if (path === "?per_page=20&page=1")
          return Response.json(Array.from({ length: 20 }, (_, i) => ({ tag_name: "other-" + i })));
        if (path === "?per_page=20&page=2") return Response.json(matches);
        assert.equal(path, "/71");
        return Response.json(remote);
      },
    });
    assert.equal(code, expected, stdout);
    assert.doesNotMatch(stdout, /Private opening|Private footer/);
    return JSON.parse(stdout);
  };
  const preview = await sync([]);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.operation, "replaced");
  assert.equal(preview.bodySha256, sha256(body));
  assert.equal(preview.remoteUpdated, false);
  assert.match(preview.preview, /Verified parser/);
  assert.equal(calls.length, 3);
  assert.deepEqual(await sync(["--dry-run"]), preview);
  const apply = ["--apply", "--out", "result.md", "--expected-body-sha256", preview.bodySha256];
  await sync(["--apply"], 1);
  assert.deepEqual(calls, []);
  await sync([...apply, "--dry-run"], 1);
  assert.deepEqual(calls, []);
  args[4] = "wrong";
  assert.equal((await sync([], 6)).code, "target_mismatch");
  assert.deepEqual(calls, []);
  args[4] = "v2";
  remote.body = "changed";
  assert.equal((await sync(apply, 6)).code, "body_digest_mismatch");
  await assert.rejects(read("result.md"), { code: "ENOENT" });
  remote.body = body;
  const saved = await sync([...apply, "--handoff-sha256", preview.handoffSha256]);
  const result = await read("result.md");
  assert.equal(sha256(result), saved.composedSha256);
  assert.ok(result.startsWith("Private opening\r\n" + start + "\r\n"));
  assert.ok(result.endsWith(end + "\r\nPrivate footer"));
  assert.doesNotMatch(result, /Old/);
  await sync(apply, 1);
  remote.body = result;
  const again = await sync([
    "--apply",
    "--out",
    "again.md",
    "--expected-body-sha256",
    sha256(result),
  ]);
  assert.equal(again.operation, "unchanged");
  assert.equal(again.outputPath, null);
  await assert.rejects(read("again.md"), { code: "ENOENT" });
  remote.body = null;
  assert.equal((await sync([])).operation, "inserted");
  remote.body = start;
  assert.equal((await sync([], 6)).code, "draft_conflict");
  remote.draft = false;
  assert.equal((await sync([], 6)).code, "draft_unavailable");
  for (const items of [[], [listing, listing], [{ ...listing, draft: false }]]) {
    matches = items;
    assert.equal((await sync([], 6)).code, "draft_unavailable");
    assert.ok(!calls.includes("/71"));
  }
  await writeFile(join(cwd, "release/acknowledgments.md"), "edited");
  await sync([], 6);
  assert.deepEqual(calls, []);
});

test("CR-only drafts replace existing markers once and preserve fenced examples", async (t) => {
  const { cwd, read, aggregate, compose } = await workspace(t);
  const { handoffPath } = await aggregate("release", ["--handoff"]);
  const section = (await read("release/acknowledgments.md")).replaceAll("\n", "\r");
  const prefix = ["Intro", "~~~md", start, "example", end, "~~~", ""].join("\r");
  const suffix = "\rFooter";
  await writeFile(join(cwd, "original.md"), prefix + start + "\rold\r" + end + suffix);
  assert.equal((await compose(handoffPath, "original.md", "first.md")).operation, "replaced");
  const expected = prefix + start + "\r" + section + end + suffix;
  assert.equal(await read("first.md"), expected);
  assert.equal((await compose(handoffPath, "first.md", "again.md")).operation, "unchanged");
  assert.equal(await read("again.md"), expected);
  await writeFile(join(cwd, "fenced.md"), prefix);
  assert.equal((await compose(handoffPath, "fenced.md", "inserted.md")).operation, "inserted");
  assert.equal(await read("inserted.md"), prefix + "\r" + start + "\r" + section + end + "\r");
});

test("Unicode in Markdown fences never exposes example markers to draft replacement", async (t) => {
  const { cwd, read, aggregate, compose } = await workspace(t);
  const { handoffPath } = await aggregate("release", ["--handoff"]);
  const section = await read("release/acknowledgments.md");
  for (const [index, opening] of [
    ["~~~md", "~~~\u00a0"],
    ["~~~md\u2028example"],
    ["~~~md\u2029example"],
  ].entries()) {
    const draft = [...opening, start, "example text", end, "~~~ \t", "Footer"].join("\n");
    const input = "draft-" + index + ".md";
    const output = "composed-" + index + ".md";
    await writeFile(join(cwd, input), draft);
    assert.equal((await compose(handoffPath, input, output)).operation, "inserted");
    assert.equal(await read(output), draft + "\n\n" + start + "\n" + section + end + "\n");
    assert.equal(
      (await compose(handoffPath, output, "again-" + index + ".md")).operation,
      "unchanged",
    );
  }
});
