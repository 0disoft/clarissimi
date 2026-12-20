import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { createDraftApprovalSnapshot } from "@clarissimi/core";

import { inspectReviewInbox } from "../dist/review-batch.js";
import { runCli } from "../dist/index.js";
import { observeWorkspaceComparison } from "../dist/workspace-observation.js";

test("All Contributors proposal preserves existing settings, people, and linked types", async () => {
  await withTemp(async (cwd) => {
    const config = {
      projectOwner: "example",
      projectName: "project",
      files: ["README.md", "docs/thanks.md"],
      types: JSON.parse(
        '{"custom":{"description":"Special"},"__proto__":{"description":"Keep this too"}}',
      ),
      contributors: [
        {
          login: "ALICE",
          name: "Alice Example",
          avatar_url: "https://example.test/alice.png",
          profile: "https://example.test/alice",
          contributions: ["custom", { type: "bug", url: "https://example.test/12" }],
        },
        { login: "existing", name: "Existing", contributions: ["design"] },
      ],
    };
    const original = `${JSON.stringify(config)}\n`;
    await writeFile(join(cwd, ".all-contributorsrc"), original);
    await writeFile(join(cwd, "README.md"), "Existing README\n");
    await putLedger(cwd, [
      record("alice", "1", 1, "bug_report"),
      record("alice", "1", 2, "documentation"),
      record("alice", "1", 3, "release_validation"),
      record("bob", "2", 4, "test"),
      record("casey", "3", 5, "other"),
      record("outsider", "4", 6, "test", { repository: "elsewhere/project" }),
    ]);
    const canonical = await readFile(join(cwd, ".clarissimi/contributions.jsonl"));
    const result = await run(cwd, "export-all-contributors", "--out", "proposal.json");
    assert.equal(result.code, 0, result.stdout);
    assert.equal(result.value.repository, "example/project");
    assert.equal(result.value.added, 1);
    assert.equal(result.value.updated, 1);
    assert.equal(result.value.mappedTypes.accessibility, "a11y");
    assert.deepEqual(result.value.unmapped, [
      { login: "alice", contributionTypes: ["release_validation"] },
      { login: "casey", contributionTypes: ["other"] },
    ]);
    const contents = await readFile(join(cwd, "proposal.json"), "utf8");
    assert.deepEqual(JSON.parse(contents), {
      ...config,
      contributors: [
        {
          ...config.contributors[0],
          contributions: [...config.contributors[0].contributions, "doc"],
        },
        config.contributors[1],
        {
          login: "bob",
          name: "bob",
          avatar_url: "https://avatars.githubusercontent.com/u/2?v=4",
          profile: "https://github.com/bob",
          contributions: ["test"],
        },
      ],
    });
    assert.equal((await run(cwd, "export-all-contributors", "--out", "proposal.json")).code, 7);
    assert.equal(await readFile(join(cwd, "proposal.json"), "utf8"), contents);
    assert.equal(await readFile(join(cwd, ".all-contributorsrc"), "utf8"), original);
    assert.equal(await readFile(join(cwd, "README.md"), "utf8"), "Existing README\n");
    assert.deepEqual(await readFile(join(cwd, ".clarissimi/contributions.jsonl")), canonical);
  });
});

test("All Contributors can reuse a .github proposal with explicit scope and decisions", async () => {
  await withTemp(async (cwd) => {
    const repository = "example/.github";
    await putLedger(cwd, [record("alice", "1", 1, "test", { repository })]);
    const command = "export-all-contributors";
    const first = await run(cwd, command, "--out", "first.json");
    assert.equal(first.code, 0, first.stdout);
    assert.equal(first.value.added, 1);
    await setDecisions(cwd, [], repository);
    const next = await run(
      cwd,
      command,
      "--repo",
      repository,
      "--all-contributorsrc",
      "first.json",
      "--decisions",
      "decisions.json",
      "--out",
      "next.json",
    );
    assert.equal(next.code, 0, next.stdout);
    assert.equal(next.value.repository, repository);
    assert.deepEqual(next.value.review.changes, []);
    assert.deepEqual(
      await readFile(join(cwd, "next.json")),
      await readFile(join(cwd, "first.json")),
    );
    for (const invalid of ["example/.", "example/..", "example/.github/extra"]) {
      const result = await run(cwd, command, "--review", "--repo", invalid);
      assert.equal(result.code, 1);
      assert.match(result.value.message, /owner\/name/);
    }
  });
});

test("All Contributors scopes shared ledgers, filters automation, and refuses ambiguous logins", async () => {
  await withTemp(async (cwd) => {
    const alice = record("alice", "1", 1, "example");
    await putLedger(cwd, [
      alice,
      record("another", "2", 2, "bug_fix", { repository: "elsewhere/project" }),
      record("robot[bot]", "3", 3, "maintenance", { kind: "bot" }),
    ]);
    const exportArgs = ["export-all-contributors", "--out", "proposal.json"];
    const ambiguous = await run(cwd, ...exportArgs);
    assert.equal(ambiguous.code, 1);
    assert.match(ambiguous.value.message, /multi-repository/);
    const filtered = await run(
      cwd,
      ...exportArgs,
      "--repo=Example/Project",
      "--exclude-automation-contributors",
    );
    assert.equal(filtered.code, 0, filtered.stdout);
    const proposal = JSON.parse(await readFile(join(cwd, "proposal.json"), "utf8"));
    assert.equal(proposal.projectOwner, "Example");
    assert.equal(proposal.projectName, "Project");
    assert.deepEqual(
      proposal.contributors.map(({ login }) => login),
      ["alice"],
    );
    await assert.rejects(readFile(join(cwd, ".all-contributorsrc")), { code: "ENOENT" });

    await putLedger(cwd, [alice, record("ALICE", "4", 4, "test")]);
    const collision = await run(cwd, "export-all-contributors", "--out", "conflict.json");
    assert.equal(collision.code, 1);
    assert.match(collision.value.message, /ambiguous contributor login/);
    await assert.rejects(readFile(join(cwd, "conflict.json")), { code: "ENOENT" });
  });
});

test("All Contributors rejects invalid input and direct writes to the selected config", async () => {
  await withTemp(async (cwd) => {
    await putLedger(cwd, [record("alice", "1", 1)]);
    const source = '{"repoType":"gitlab","contributors":[]}\n';
    await writeFile(join(cwd, "config.json"), source);
    const flags = ["export-all-contributors", "--all-contributorsrc", "config.json"];
    assert.equal((await run(cwd, ...flags, "--out", "config.json")).code, 1);
    assert.equal((await run(cwd, ...flags, "--out", "proposal.json")).code, 2);
    await writeFile(join(cwd, ".clarissimi/contributions.jsonl"), "broken ledger\n");
    assert.equal((await run(cwd, "export-all-contributors", "--out", "proposal.json")).code, 3);
    assert.equal(await readFile(join(cwd, "config.json"), "utf8"), source);
    await assert.rejects(readFile(join(cwd, "proposal.json")), { code: "ENOENT" });
  });
});

test("All Contributors binds explicit types and login renames to reviewed ledger records", async () => {
  await withTemp(async (cwd) => {
    const config = {
      projectOwner: "example",
      projectName: "project",
      types: { triage: { symbol: "!" } },
      contributors: [
        {
          login: "former",
          name: "Maintainer Name",
          profile: "https://github.com/Former/",
          avatar_url: "https://example.test/keep.png",
          contributions: [{ type: "bug", url: "https://example.test/7" }],
        },
      ],
    };
    await writeFile(join(cwd, ".all-contributorsrc"), JSON.stringify(config));
    await putLedger(cwd, [
      record("renamed", "1", 42, "other"),
      record("reporter", "2", 42, "other"),
      record("testdoc", "3", 41, "test"),
      record("testdoc", "3", 43, "documentation"),
    ]);
    const before = await snapshot(cwd);
    const preview = await run(cwd, "export-all-contributors", "--review");
    assert.equal(preview.code, 0, preview.stdout);
    assert.equal(preview.value.proposalPath, null);
    assert.equal(preview.value.review.schemaVersion, "clarissimi.all-contributors-review/v1");
    assert.deepEqual(await snapshot(cwd), before);
    const legacy = await run(cwd, "export-all-contributors", "--out", "default.json");
    assert.equal(legacy.value.review, undefined);
    assert.equal(
      (await run(cwd, "export-all-contributors", "--review", "--out", "preview.json")).code,
      0,
    );
    assert.deepEqual(
      await readFile(join(cwd, "preview.json")),
      await readFile(join(cwd, "default.json")),
    );

    const reviewer = preview.value.review.records.find(({ accountId }) => accountId === "1");
    const tester = preview.value.review.records.find(
      ({ accountId, pullRequestNumber }) => accountId === "3" && pullRequestNumber === 41,
    );
    await setDecisions(cwd, [
      decisionFor(reviewer, { type: "review", targetLogin: "FORMER" }),
      decisionFor(tester, { type: "triage" }),
    ]);
    const saved = await run(
      cwd,
      "export-all-contributors",
      "--decisions",
      "decisions.json",
      "--out",
      "confirmed.json",
    );
    assert.equal(saved.code, 0, saved.stdout);
    assert.deepEqual(saved.value.review.conflicts, []);
    assert.deepEqual(saved.value.unmapped, [{ login: "reporter", contributionTypes: ["other"] }]);
    assert.deepEqual(saved.value.review.changes, [
      {
        action: "update",
        login: "renamed",
        previousLogin: "former",
        contributionsAdded: ["review"],
      },
      { action: "add", login: "testdoc", contributionsAdded: ["doc", "triage"] },
    ]);
    const proposal = JSON.parse(await readFile(join(cwd, "confirmed.json"), "utf8"));
    assert.deepEqual(proposal.contributors[0], {
      ...config.contributors[0],
      login: "renamed",
      profile: "https://github.com/renamed",
      contributions: [...config.contributors[0].contributions, "review"],
    });
    assert.deepEqual(proposal.contributors[1].contributions, ["doc", "triage"]);
    for (const [path, bytes] of before) assert.deepEqual(await readFile(path), bytes);
  });
});

test("All Contributors reviews stale, missing, and ambiguous decisions without saving a proposal", async () => {
  await withTemp(async (cwd) => {
    const reviewed = record("renamed", "1", 42, "other");
    const other = record("another", "2", 43, "test");
    await putLedger(cwd, [reviewed, other]);
    await writeFile(
      join(cwd, ".all-contributorsrc"),
      JSON.stringify({ contributors: [{ login: "former", contributions: ["doc"] }] }),
    );
    const { value } = await run(cwd, "export-all-contributors", "--review");
    const byId = new Map(value.review.records.map((item) => [item.accountId, item]));
    const args = [
      "export-all-contributors",
      "--decisions",
      "decisions.json",
      "--out",
      "blocked.json",
    ];
    const first = decisionFor(byId.get("1"), { targetLogin: "former" });
    const second = decisionFor(byId.get("2"), { targetLogin: "former" });
    for (const [entries, reason] of [
      [[first, second], "conflicting_target"],
      [[{ ...first, targetLogin: "absent" }], "missing_target"],
      [[{ ...first, type: "typo" }], "unknown_type"],
      [[{ ...first, pullRequestNumber: 123 }], "record_missing"],
    ]) {
      await setDecisions(cwd, entries);
      const blocked = await run(cwd, ...args);
      assert.equal(blocked.code, 6, blocked.stdout);
      assert.equal(blocked.value.proposalPath, null);
      assert.ok(blocked.value.review.conflicts.every((conflict) => conflict.reason === reason));
      await assert.rejects(readFile(join(cwd, "blocked.json")), { code: "ENOENT" });
    }
    await setDecisions(cwd, [first]);
    await putLedger(cwd, [reviewed, other, record("renamed-again", "1", 44, "other")]);
    const newer = await run(cwd, ...args);
    assert.equal(newer.code, 6, newer.stdout);
    assert.equal(newer.value.review.conflicts[0].reason, "login_changed");
    await putLedger(cwd, [
      { ...reviewed, publicRecognitionText: "Updated recognition text." },
      other,
    ]);
    const stale = await run(cwd, ...args);
    assert.equal(stale.code, 6, stale.stdout);
    assert.deepEqual(stale.value.review.conflicts, [
      { accountId: "1", pullRequestNumber: 42, reason: "record_changed" },
    ]);
    await assert.rejects(readFile(join(cwd, "blocked.json")), { code: "ENOENT" });

    await setDecisions(cwd, [first, first]);
    assert.equal((await run(cwd, ...args)).code, 2);
    await setDecisions(cwd, [first], "other/project");
    assert.equal((await run(cwd, ...args)).code, 2);
    assert.equal(
      (
        await run(
          cwd,
          "export-all-contributors",
          "--decisions",
          "decisions.json",
          "--out",
          "decisions.json",
        )
      ).code,
      1,
    );
  });
});

function decisionFor({ accountId, pullRequestNumber, contentSha256 }, selection) {
  return { accountId, pullRequestNumber, contentSha256, ...selection };
}

async function setDecisions(cwd, decisions, repository = "example/project") {
  await writeFile(
    join(cwd, "decisions.json"),
    JSON.stringify({
      schemaVersion: "clarissimi.all-contributors-decisions/v1",
      repository,
      decisions,
    }),
  );
}

test("workspace report isolates findings across repos and leaves every checked file intact", async () => {
  await withTemp(async (cwd) => {
    const clean = join(cwd, "clean repo");
    const drift = join(cwd, "drift");
    const broken = join(cwd, "broken");
    const pending = { ...record("alice", "1", 2), maintainerApprovalStatus: "draft" };
    const approved = {
      ...pending,
      maintainerApprovalStatus: "approved",
      approvalSnapshot: createDraftApprovalSnapshot(pending, "2026-12-06T00:00:00.000Z"),
    };
    for (const root of [clean, drift, broken]) await putLedger(root, [record("alice", "1", 1)]);
    await writeFile(join(clean, ".clarissimi/config.json"), '{"markdownSummary":"table"}\n');
    for (const root of [clean, drift]) {
      const rebuild = await run(root, "rebuild", "--out-dir", ".");
      assert.equal(rebuild.code, 0, rebuild.stdout);
    }
    await rm(join(drift, ".clarissimi/static/contributions.json"));
    await mkdir(join(drift, ".clarissimi/drafts"), { recursive: true });
    await writeFile(join(drift, ".clarissimi/drafts/pending.json"), JSON.stringify(pending));
    await writeFile(join(drift, ".clarissimi/drafts/approved.json"), JSON.stringify(approved));
    await writeFile(
      join(drift, ".clarissimi/drafts/edited.json"),
      JSON.stringify({ ...approved, suggestedBadge: "Edited" }),
    );
    await writeFile(join(drift, ".clarissimi/drafts/broken.json"), "corrupt");
    await writeFile(join(broken, ".clarissimi/contributions.jsonl"), "BROKEN_LEDGER_TEXT");
    const before = await snapshot(cwd);

    const result = await run(
      cwd,
      "workspace-status",
      "--repo",
      "broken",
      "--repo=drift",
      "--repo",
      clean,
    );
    assert.equal(result.code, 3, result.stdout);
    assert.equal(result.value.schemaVersion, "clarissimi.workspace-status/v1");
    assert.equal(result.value.ok, false);
    assert.doesNotMatch(result.stdout, /BROKEN_LEDGER_TEXT/);
    const [bad, stale, valid] = result.value.repositories;
    assert.equal(bad.ledger.status, "invalid");
    assert.equal(bad.outputs.status, "blocked");
    assert.equal(stale.outputs.status, "drift");
    assert.deepEqual(stale.outputs.staleFiles, [".clarissimi/static/contributions.json"]);
    assert.deepEqual(stale.inbox, {
      status: "invalid",
      pending: 1,
      approved: 1,
      invalid: ["broken.json", "edited.json"],
    });
    assert.equal(stale.exitCode, 6);
    assert.equal(stale.nextActions.length, 3);
    assert.equal(valid.ok, true);
    assert.deepEqual(valid.ledger, { status: "valid", records: 1 });
    assert.equal(valid.config.status, "valid");
    assert.equal(valid.inbox.status, "missing");
    assert.deepEqual(await snapshot(cwd), before);
  });
});

test("workspace status never evaluates TypeScript config and keeps other checks active", async () => {
  await withTemp(async (cwd) => {
    const root = join(cwd, "typed");
    await putLedger(root, [record("alice", "1", 1)]);
    const marker = join(root, "configured.txt");
    await writeFile(
      join(root, "clarissimi.config.ts"),
      `import { writeFileSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(marker)}, 'ran');\nexport default {};\n`,
    );
    const blocked = await run(cwd, "workspace-status", "--repo", root);
    assert.equal(blocked.code, 2, blocked.stdout);
    const [entry] = blocked.value.repositories;
    assert.equal(entry.ledger.status, "valid");
    assert.equal(entry.config.status, "typescript");
    assert.equal(entry.outputs.status, "blocked");
    assert.equal(entry.inbox.status, "missing");
    await assert.rejects(readFile(marker), { code: "ENOENT" });

    assert.equal((await run(root, "validate-config")).code, 0);
    assert.equal(await readFile(marker, "utf8"), "ran");
  });
});

test("workspace status reports drift, missing ledgers, and missing roots with existing exit meanings", async () => {
  await withTemp(async (cwd) => {
    const root = join(cwd, "repo");
    await putLedger(root, [record("alice", "1", 1)]);
    const drift = await run(cwd, "workspace-status", "--repo", root);
    assert.equal(drift.code, 8, drift.stdout);
    assert.equal(drift.value.repositories[0].outputs.staleFiles.length, 3);
    assert.equal(
      (await run(cwd, "workspace-status", "--repo", "repo", "--repo", resolve(root))).code,
      1,
    );
    assert.equal(
      (await run(cwd, "workspace-status", "--repo", "https://github.com/example/project")).code,
      1,
    );
    assert.equal((await run(cwd, "workspace-status", "--repo", root, "--repo", "missing")).code, 7);
    await rm(join(root, ".clarissimi/contributions.jsonl"));
    const missing = await run(cwd, "workspace-status", "--repo", "repo");
    assert.equal(missing.code, 3);
    assert.equal(missing.value.repositories[0].ledger.status, "missing");
    assert.deepEqual(await readdir(join(root, ".clarissimi")), []);
  });
});

test("consistent workspace status reserves drift for an observation without a writer lock", async () => {
  await withTemp(async (cwd) => {
    await putLedger(cwd, [record("alice", "1", 1)]);
    const lock = join(cwd, ".clarissimi/contributions.jsonl.lock");
    await writeFile(lock, "existing writer lock\n");
    const before = await snapshot(cwd);

    const ordinary = await run(cwd, "workspace-status", "--repo", ".");
    assert.equal(ordinary.code, 8, ordinary.stdout);
    assert.equal(ordinary.value.repositories[0].outputs.status, "drift");
    assert.equal(Object.hasOwn(ordinary.value.repositories[0].outputs, "attempts"), false);

    const detailed = await run(cwd, "workspace-status", "--repo", ".", "--consistent");
    assert.equal(detailed.code, 7, detailed.stdout);
    assert.deepEqual(detailed.value.repositories[0].outputs, { status: "unstable", attempts: 2 });
    assert.match(detailed.value.repositories[0].nextActions[0], /active write/);
    assert.deepEqual(await snapshot(cwd), before);

    await rm(lock);
    const stable = await run(cwd, "workspace-status", "--repo", ".", "--consistent");
    assert.equal(stable.code, 8, stable.stdout);
    assert.equal(stable.value.repositories[0].outputs.attempts, 1);
    assert.deepEqual(
      stable.value.repositories[0].outputs.staleFiles,
      ordinary.value.repositories[0].outputs.staleFiles,
    );
  });
});

test("workspace observation retries once when an output changes during comparison", async () => {
  await withTemp(async (cwd) => {
    await putLedger(cwd, [record("alice", "1", 1)]);
    const output = join(cwd, "CONTRIBUTORS.md");
    await writeFile(output, "old bytes\n");
    let attempts = 0;
    const inspected = await observeWorkspaceComparison(cwd, async (compare) => {
      assert.equal(compare, true);
      attempts += 1;
      if (attempts === 1) await writeFile(output, "updated output has different bytes\n");
      return attempts === 1 ? "old result" : "new result";
    });
    assert.deepEqual(inspected, { status: "stable", attempts: 2, result: "new result" });
  });
});

test("workspace observation detects repeated config and ledger changes within its retry budget", async () => {
  await withTemp(async (cwd) => {
    const ledger = join(cwd, ".clarissimi/contributions.jsonl");
    await putLedger(cwd, [record("alice", "1", 1)]);
    let attempts = 0;
    const inspected = await observeWorkspaceComparison(cwd, async () => {
      attempts += 1;
      if (attempts === 1)
        await writeFile(join(cwd, ".clarissimi/config.json"), '{"markdownSummary":"table"}\n');
      else await writeFile(ledger, "updated ledger bytes\n");
      return attempts;
    });
    assert.deepEqual(inspected, { status: "unstable", attempts: 2, result: 2 });
  });
});

function record(login, id, number, type = "test", { repository = "example/project", kind } = {}) {
  return {
    schemaVersion: "clarissimi.assessment/v1",
    contributor: {
      platform: "github",
      id,
      login,
      profileUrl: `https://github.com/${login}`,
      ...(kind === undefined ? {} : { kind }),
    },
    contributionType: type,
    affectedArea: "Parser",
    impactLevel: "low",
    evidenceSummary: "The solution was observed in the pull request.",
    evidenceRefs: [
      {
        kind: "pull_request",
        id: `PR-${number}`,
        url: `https://github.com/${repository}/pull/${number}`,
      },
    ],
    suggestedBadge: "Contributor",
    publicRecognitionText: "Contributed to the parser.",
    confidence: 0.8,
    maintainerApprovalStatus: "approved",
    source: {
      repository,
      event: "merged_pull_request",
      pullRequestNumber: number,
      mergedAt: "2026-07-08T00:00:00.000Z",
    },
  };
}

async function putLedger(root, records) {
  const dir = join(root, ".clarissimi");
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, "contributions.jsonl"),
    `${records.map((record) => JSON.stringify(record)).join("\n")}\n`,
  );
}

async function snapshot(root) {
  const files = (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) =>
    entry.isFile(),
  );
  return new Map(
    await Promise.all(
      files.map(async (entry) => {
        const path = join(entry.parentPath, entry.name);
        return [path, await readFile(path)];
      }),
    ),
  );
}

async function run(cwd, ...args) {
  let stdout = "";
  let stderr = "";
  const code = await runCli([...args, "--json"], {
    cwd,
    env: {},
    fetch: () => assert.fail("maintenance commands must not query remote services"),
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

async function withTemp(task) {
  const root = await mkdtemp(join(tmpdir(), "clarissimi-maintenance-"));
  try {
    await task(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("invalid UTF-8 inside a ledger string cannot pass validation or be exported as replacement text", async () => {
  await withTemp(async (cwd) => {
    const item = record("alice", "1", 1);
    await putLedger(cwd, [item]);
    const path = join(cwd, ".clarissimi/contributions.jsonl");
    const bytes = await readFile(path);
    const offset = bytes.indexOf(item.publicRecognitionText);
    assert.ok(offset >= 0);
    bytes[offset] = 0xff;
    await writeFile(path, bytes);
    const result = await run(cwd, "validate-ledger");
    assert.equal(result.code, 3);
    assert.match(result.value.message, /UTF-8/);
    assert.equal((await run(cwd, "rebuild", "--out-dir", "export")).code, 3);
    await assert.rejects(readFile(join(cwd, "export/.clarissimi/contributions.jsonl")), {
      code: "ENOENT",
    });
    assert.deepEqual(await readFile(path), bytes);
  });
});

test("byte comparisons distinguish literal replacement text from malformed output bytes", async () => {
  await withTemp(async (cwd) => {
    const item = record("alice", "1", 1);
    item.publicRecognitionText = "Documented the replacement character \uFFFD.";
    await putLedger(cwd, [item]);
    const check = () => run(cwd, "rebuild", "--out-dir", ".", "--check");
    assert.equal((await run(cwd, "rebuild", "--out-dir", ".")).code, 0);
    assert.equal((await check()).code, 0);
    const path = join(cwd, "CONTRIBUTORS.md");
    const original = await readFile(path);
    const pos = original.indexOf("\uFFFD");
    assert.ok(pos >= 0);
    const changed = Buffer.concat([
      original.subarray(0, pos),
      Buffer.from([0xff]),
      original.subarray(pos + 3),
    ]);
    assert.equal(changed.toString("utf8"), original.toString("utf8"));
    await writeFile(path, changed);
    const result = await check();
    assert.equal(result.code, 8);
    assert.match(result.value.message, /CONTRIBUTORS\.md/);
    const status = await run(cwd, "workspace-status", "--repo", ".");
    assert.equal(status.code, 8);
    assert.deepEqual(status.value.repositories[0].outputs.staleFiles, ["CONTRIBUTORS.md"]);
    assert.deepEqual(await readFile(path), changed);
  });
});

test("inbox scans preserve observation order and isolate failures across read batches", async () => {
  await withTemp(async (cwd) => {
    const names = Array.from({ length: 19 }, (_, i) => String(i).padStart(2, "0") + ".json");
    for (const [index, name] of names.entries()) {
      const draft = { ...record("alice", "1", index + 1), maintainerApprovalStatus: "draft" };
      await writeFile(
        join(cwd, name),
        index === 7 || index === 16 ? "invalid" : JSON.stringify(draft),
      );
    }
    const observed = [];
    const result = await inspectReviewInbox(cwd, (name, assessment, approval) => {
      observed.push([name, assessment.source.pullRequestNumber, approval]);
    });
    assert.deepEqual(result, {
      status: "invalid",
      pending: 17,
      approved: 0,
      invalid: ["07.json", "16.json"],
    });
    assert.deepEqual(
      observed,
      names.flatMap((name, i) => (i === 7 || i === 16 ? [] : [[name, i + 1, "draft"]])),
    );
  });
});
