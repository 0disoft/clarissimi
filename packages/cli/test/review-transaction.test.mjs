import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

import { checkExternalDraftApproval } from "@clarissimi/core";
import { RENDERED_OUTPUT_PATHS, renderRecognitionOutputs } from "@clarissimi/renderers";

import { runCli } from "../dist/index.js";

test("batch approval restores every output and draft when the ledger replacement fails", async (t) => {
  const temporary = await fs.mkdtemp(join(tmpdir(), "clarissimi-review-transaction-"));
  try {
    const cwd = await fs.realpath(temporary);
    const record = JSON.parse(
      await fs.readFile(new URL("../../../fixtures/approved-draft.json", import.meta.url), "utf8"),
    );
    const initial = renderRecognitionOutputs([record]);
    const outputs = Object.entries(RENDERED_OUTPUT_PATHS).map(([kind, relativePath]) => ({
      path: join(cwd, relativePath),
      content: initial[kind],
    }));
    for (const { path, content } of outputs) {
      await fs.mkdir(dirname(path), { recursive: true });
      await fs.writeFile(path, content, "utf8");
    }
    const ledger = join(cwd, RENDERED_OUTPUT_PATHS.contributionsJsonl);
    const draftDir = join(cwd, ".clarissimi", "drafts");
    await fs.mkdir(draftDir);
    const drafts = [43, 44].map((number) => ({
      path: join(draftDir, `pr-${number}.json`),
      content: JSON.stringify({
        ...record,
        source: { ...record.source, pullRequestNumber: number },
        maintainerApprovalStatus: "draft",
      }),
    }));
    for (const { path, content } of drafts) await fs.writeFile(path, content, "utf8");

    const manifestPath = join(cwd, "review.json");
    const review = ["review-drafts", "--review", manifestPath];
    const approval = [...review, "--approve"];
    const prepared = await run(review, cwd);
    assert.equal(prepared.code, 0, prepared.result.message);
    assert.equal(prepared.result.manifest.entries.length, drafts.length);
    const manifest = await fs.readFile(manifestPath, "utf8");

    const decisions = join(cwd, "decisions.json");
    await fs.writeFile(
      decisions,
      JSON.stringify({
        schemaVersion: "clarissimi.review-decisions/v1",
        entries: prepared.result.manifest.entries.map(({ filename, contentSha256 }, index) => ({
          filename,
          contentSha256,
          decision: index === 0 ? "approve" : "defer",
        })),
      }),
    );
    const rename = fs.rename;
    const replaced = [];
    const failure = "Injected canonical ledger replacement failure.";
    const renameMock = t.mock.method(fs, "rename", async (from, to) => {
      if (from.endsWith(".clarissimi-tmp")) {
        replaced.push(to);
        if (to === ledger) throw new Error(failure);
      }
      await rename(from, to);
    });
    syncBuiltinESMExports();
    try {
      const partial = await run([...approval, "--decisions", decisions], cwd);
      assert.equal(partial.code, 7);
      assert.equal(partial.result.message, failure);
      assert.equal(replaced.at(-1), ledger);
      assert.deepEqual(replaced.toSorted(), [...outputs, drafts[0]].map(({ path }) => path).sort());
      for (const { path, content } of [...outputs, ...drafts])
        assert.equal(await fs.readFile(path, "utf8"), content, path);
      replaced.length = 0;
      const rejected = await run(approval, cwd);
      assert.equal(rejected.code, 7);
      assert.equal(rejected.result.ok, false);
      assert.equal(rejected.result.message, failure);
    } finally {
      renameMock.mock.restore();
      syncBuiltinESMExports();
    }

    assert.equal(replaced.at(-1), ledger);
    assert.deepEqual(replaced.toSorted(), [...outputs, ...drafts].map(({ path }) => path).sort());
    for (const { path, content } of [...outputs, ...drafts])
      assert.equal(await fs.readFile(path, "utf8"), content, path);
    assert.equal(await fs.readFile(manifestPath, "utf8"), manifest);
    await assert.rejects(fs.stat(`${ledger}.lock`), { code: "ENOENT" });

    const resumed = await run(approval, cwd);
    assert.equal(resumed.code, 0, resumed.result.message);
    assert.equal(resumed.result.imported, 2);
    const ledgerText = await fs.readFile(ledger, "utf8");
    assert.deepEqual(
      ledgerText
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line).source.pullRequestNumber),
      [42, 43, 44],
    );
    for (const { path } of drafts) {
      const approved = JSON.parse(await fs.readFile(path, "utf8"));
      assert.equal(approved.maintainerApprovalStatus, "approved");
      assert.equal(checkExternalDraftApproval(approved), "valid");
    }
  } finally {
    await fs.rm(temporary, { recursive: true, force: true });
  }
});

async function run(argv, cwd) {
  let stdout = "";
  let stderr = "";
  const code = await runCli([...argv, "--json"], {
    cwd,
    env: {},
    stdout: (value) => (stdout += value),
    stderr: (value) => (stderr += value),
  });
  assert.equal(stderr, "");
  return { code, result: JSON.parse(stdout) };
}
