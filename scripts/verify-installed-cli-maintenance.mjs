import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, mkdir, readFile, readdir, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

export function installedCliInvoker(cli, runCommand, cwd) {
  return async (command, args, expectedExitCode = 0, nodeArgs = []) => {
    const result = await runCommand(
      process.execPath,
      [...nodeArgs, cli, command, ...args, "--json"],
      {
        cwd,
        expectedExitCode,
      },
    );
    const value = JSON.parse(result.stdout);
    if (
      result.stderr !== "" ||
      value.ok !== (expectedExitCode === 0) ||
      value.command !== command
    ) {
      throw new Error(`Installed CLI ${command} did not return its expected result contract.`);
    }
    return value;
  };
}

export async function verifyInstalledCliMaintenance({
  installedCli,
  baselineCli,
  repoRoot,
  tempRoot,
  runCommand,
}) {
  const fixture = pathToFileURL(join(repoRoot, "fixtures", "standalone-candidate-fetch.mjs")).href;
  const repositories =
    baselineCli === undefined ? ["current-approval"] : ["current-approval", "baseline-approval"];
  const publishedRecords = [];
  for (const name of repositories) {
    const cwd = join(tempRoot, name);
    await mkdir(cwd);
    const current = installedCliInvoker(installedCli, runCommand, cwd);
    const baseline =
      baselineCli === undefined ? undefined : installedCliInvoker(baselineCli, runCommand, cwd);
    const manifestPath = join(cwd, "current-review.json");
    const baselineManifestPath = join(cwd, "baseline-review.json");
    const htmlPath = join(cwd, "review.html");
    const ledgerPath = join(cwd, ".clarissimi", "contributions.jsonl");
    const discoveryFlags = ["--repo", "sample/project", "--prs", "42"];
    const {
      results: [discovery],
    } = await current("recognize-candidates", discoveryFlags, 0, ["--import", fixture]);
    assert.deepEqual(
      discovery.candidates.map(({ contributor }) => contributor.id),
      ["22", "33"],
    );
    const staged = await current(
      "recognize-candidates",
      [
        ...discoveryFlags,
        ...discovery.candidates.flatMap(({ selectionToken }) => ["--select", selectionToken]),
      ],
      0,
      ["--import", fixture],
    );
    const legacy = await current(
      "recognize",
      [
        ...discoveryFlags,
        "--mode",
        "stage-draft",
        "--drafts-dir",
        "legacy-inbox",
        "--candidate",
        "22",
        "--candidate=33",
      ],
      0,
      ["--import", fixture],
    );
    assert.equal(legacy.publicOutputsRendered, false);
    for (const [index, path] of staged.stagedDraftPaths.entries()) {
      const legacyPath = legacy.stagedDraftPaths[index];
      assert.equal(basename(path), basename(legacyPath));
      assert.deepEqual(await readFile(path), await readFile(legacyPath));
    }
    assert.equal((await readdir(dirname(staged.stagedDraftPaths[0]))).length, 2);
    const reporterDraft = staged.stagedDraftPaths[1];
    const reporter = JSON.parse(await readFile(reporterDraft, "utf8"));
    assert.equal(reporter.contributor.id, "33");
    await writeFile(
      reporterDraft,
      `${JSON.stringify({ ...reporter, contributionType: "bug_report" })}\n`,
      "utf8",
    );

    const reviewArgs = [
      "--review",
      manifestPath,
      ...staged.stagedDraftPaths.flatMap((path) => ["--draft", basename(path)]),
    ];
    const { manifest } = await current("review-drafts", reviewArgs);
    assert.equal(manifest.schemaVersion, "clarissimi.review-batch/v1");
    assert.equal(manifest.entries.length, 2);
    assert.ok(
      manifest.entries.every(({ assessment }) => assessment.maintainerApprovalStatus === "draft"),
    );
    if (baseline !== undefined) {
      await baseline("review-drafts", ["--review", baselineManifestPath]);
      assert.deepEqual(await readFile(baselineManifestPath), await readFile(manifestPath));
    }

    const approvalManifest =
      baseline !== undefined && name === "current-approval" ? baselineManifestPath : manifestPath;
    const rendered = await current("render-review", [
      "--review",
      approvalManifest,
      "--out",
      htmlPath,
    ]);
    assert.equal(rendered.drafts, 2);
    const html = await readFile(htmlPath, "utf8");
    for (const entry of manifest.entries) {
      assert.ok(html.includes(entry.assessment.publicRecognitionText));
      assert.ok(html.includes(entry.contentSha256));
      for (const evidence of entry.assessment.evidenceRefs) assert.ok(html.includes(evidence.url));
    }
    await assert.rejects(access(ledgerPath), { code: "ENOENT" });

    const interactivePath = join(cwd, "interactive.html");
    await current("render-review", [
      "--review",
      approvalManifest,
      "--out",
      interactivePath,
      "--interactive",
    ]);
    assert.match(await readFile(interactivePath, "utf8"), /Download decisions/);
    const decisionsPath = join(cwd, "decisions.json");
    await writeFile(
      decisionsPath,
      JSON.stringify({
        schemaVersion: "clarissimi.review-decisions/v1",
        entries: manifest.entries.map(({ filename, contentSha256 }, index) => ({
          filename,
          contentSha256,
          decision: index === 0 ? "request_changes" : "defer",
        })),
      }),
    );
    const held = await current("review-drafts", [
      "--review",
      approvalManifest,
      "--approve",
      "--decisions",
      decisionsPath,
    ]);
    assert.equal(held.imported, 0);
    assert.deepEqual(held.changesRequested, [manifest.entries[0].filename]);
    assert.deepEqual(held.deferred, [manifest.entries[1].filename]);
    await assert.rejects(access(ledgerPath), { code: "ENOENT" });

    const approve = name === "baseline-approval" ? baseline : current;
    assert.equal(
      (
        await approve("review-drafts", [
          "--review",
          approvalManifest,
          "--approve",
          "--out-dir",
          ".",
        ])
      ).imported,
      2,
    );
    const ledger = await readFile(ledgerPath, "utf8");
    const rows = ledger
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(rows.map(({ contributor }) => contributor.id).sort(), ["22", "33"]);
    assert.deepEqual(
      rows.map(({ publicRecognitionText }) => publicRecognitionText).sort(),
      manifest.entries.map(({ assessment }) => assessment.publicRecognitionText).sort(),
    );
    publishedRecords.push(ledger);
    for (const cli of baseline === undefined ? [current] : [current, baseline]) {
      const checked = await cli("rebuild", ["--out-dir", ".", "--check"]);
      assert.equal(checked.checked, true);
      assert.equal(checked.checkedFiles.length, 3);
    }

    await verifyProposalAndWorkspace(current, cwd, ledgerPath, ledger);
    await verifyInstalledReleaseReview(current, cwd, fixture, ledgerPath, ledger);
    await verifyInstalledScopeConfirmation({
      invoke: current,
      installedCli,
      runCommand,
      cwd,
      fixture,
    });
  }
  assert.ok(publishedRecords.every((ledger) => ledger === publishedRecords[0]));
}

async function verifyInstalledReleaseReview(invoke, cwd, fixture, ledgerPath, ledger) {
  const secondRoot = join(cwd, "docs checkout");
  const secondLedger = join(secondRoot, ".clarissimi", "contributions.jsonl");
  await mkdir(dirname(secondLedger), { recursive: true });
  await writeFile(secondLedger, "", "utf8");
  const scopePath = join(cwd, "release-scope.json");
  await writeFile(
    scopePath,
    JSON.stringify({
      schemaVersion: "clarissimi.release-scope/v1",
      repositories: [
        { path: ".", repository: "sample/project", pullRequests: [42] },
        { path: "docs checkout", repository: "sample/docs", pullRequests: [42] },
      ],
    }),
    "utf8",
  );
  const planPath = join(cwd, "release-plan.json");
  const scope = ["--scope", scopePath];
  const plan = await invoke("release-plan", [...scope, "--out", planPath], 0, [
    "--import",
    fixture,
  ]);
  assert.equal(plan.schemaVersion, "clarissimi.release-plan/v1");
  assert.deepEqual(JSON.parse(await readFile(planPath, "utf8")), plan);
  const [main, docs] = plan.repositories;
  assert.equal(
    main.pullRequests[0].entries.find(({ accountId }) => accountId === "22").status,
    "recorded",
  );
  const pick = docs.pullRequests[0].entries.find(({ accountId }) => accountId === "22");
  assert.equal(pick.status, "unrecorded");
  const selected = [
    ...scope,
    "--from-plan",
    planPath,
    "--repo",
    "sample/docs",
    "--candidate",
    "42:22",
  ];
  const staged = await invoke("release-plan", selected, 0, ["--import", fixture]);
  assert.deepEqual(staged.stagedDraftPaths.map(dirname), [
    await realpath(join(secondRoot, ".clarissimi", "drafts")),
  ]);
  const draft = JSON.parse(await readFile(staged.stagedDraftPaths[0], "utf8"));
  assert.equal(draft.contributor.id, "22");
  assert.equal(draft.maintainerApprovalStatus, "draft");
  assert.equal(
    (await invoke("release-plan", selected, 6, ["--import", fixture])).code,
    "selection_changed",
  );
  const progress = [
    ...scope,
    "--from-plan",
    planPath,
    "--repo",
    "sample/docs",
    "--candidate",
    "42:33",
    "--progress",
    join(cwd, "release-progress.json"),
  ];
  const journal = await invoke("release-plan", progress, 0, ["--import", fixture]);
  assert.deepEqual(journal.reusedDraftPaths, []);
  const resumed = await invoke("release-plan", [...progress, "--resume"], 0, ["--import", fixture]);
  assert.deepEqual(resumed.reusedDraftPaths, journal.stagedDraftPaths);
  assert.deepEqual(resumed.stagedDraftPaths, journal.stagedDraftPaths);
  assert.equal(
    JSON.parse(await readFile(resumed.progressFile, "utf8")).schemaVersion,
    "clarissimi.release-progress/v1",
  );
  const notesPath = join(cwd, "release-thanks.md");
  const notes = await invoke("release-notes", [
    ...scope,
    "--from",
    "2026-07-01",
    "--until",
    "2026-08-01",
    "--out",
    notesPath,
  ]);
  assert.equal(notes.included, 2);
  const rendered = await readFile(notesPath, "utf8");
  assert.match(rendered, /reviewer.*github\.com\/sample\/project\/pull\/42#pullrequestreview-101/);
  assert.match(rendered, /reporter.*github\.com\/sample\/project\/issues\/7/);
  assert.doesNotMatch(rendered, /sample\/docs#42/);
  const selectedNotesPath = join(cwd, "selected-release-thanks.json");
  const selectedNotes = await invoke("release-notes", [
    ...scope,
    "--scope-prs",
    "--out",
    selectedNotesPath,
  ]);
  assert.equal(selectedNotes.included, 2);
  const document = JSON.parse(await readFile(selectedNotesPath, "utf8"));
  assert.equal(document.schemaVersion, "clarissimi.release-notes/v2");
  assert.equal(document.window, null);
  assert.deepEqual(document.selection, [
    { repository: "sample/docs", pullRequests: [42] },
    { repository: "sample/project", pullRequests: [42] },
  ]);
  assert.equal(await readFile(secondLedger, "utf8"), "");
  assert.equal(await readFile(ledgerPath, "utf8"), ledger);
}

async function verifyInstalledScopeConfirmation({
  invoke,
  installedCli,
  runCommand,
  cwd,
  fixture,
}) {
  const progressPath = join(cwd, "tag-progress.json");
  const decisionsPath = join(cwd, "decisions.json");
  const baseSha = "a".repeat(40);
  const headSha = "b".repeat(40);
  await writeFile(
    progressPath,
    JSON.stringify({
      schemaVersion: "clarissimi.release-scope-progress/v1",
      repository: "sample/project",
      fromTag: "v1",
      toTag: "v2",
      base: baseSha,
      head: headSha,
      pages: [{ total: 1, commits: [headSha] }],
      associations: [{ sha: headSha, status: "unmatched", candidates: [] }],
      lastFailures: [],
    }),
  );
  const { reviewPath, commitsNeedingReview, scopePaths } = await invoke(
    "release-scope",
    [
      "--repo",
      "sample/project",
      "--from-tag",
      "v1",
      "--to-tag",
      "v2",
      "--out-dir",
      join(cwd, "reviewed-scope"),
      "--progress",
      progressPath,
      "--resume",
      "--use-pinned-tags",
    ],
    0,
    ["--import", fixture],
  );
  assert.equal(commitsNeedingReview, 1);
  assert.deepEqual(scopePaths, []);
  const output = await runCommand(
    process.execPath,
    [installedCli, "release-scope-confirm", "--review", reviewPath, "--template"],
    { cwd },
  );
  assert.equal(output.stderr, "");
  const template = JSON.parse(output.stdout);
  assert.deepEqual(template, {
    schemaVersion: "clarissimi.release-scope-decisions/v1",
    reviewSha256: createHash("sha256")
      .update(await readFile(reviewPath))
      .digest("hex"),
    decisions: [],
  });
  await writeFile(
    decisionsPath,
    JSON.stringify({
      ...template,
      decisions: [
        {
          commit: headSha,
          action: "include",
          pullRequest: 42,
          reason: "Reviewed the merged fixture.",
        },
      ],
    }),
  );
  const confirmed = await invoke("release-scope-confirm", [
    "--review",
    reviewPath,
    "--decisions",
    decisionsPath,
    "--out-dir",
    join(cwd, "confirmed"),
  ]);
  assert.equal(confirmed.status, "complete");
  assert.equal(confirmed.confirmedPullRequests, 1);
  assert.equal(
    JSON.parse(await readFile(confirmed.confirmationPath, "utf8")).reviewSha256,
    template.reviewSha256,
  );
  const confirmedNotes = await invoke("release-notes", [
    "--scope",
    confirmed.scopePaths[0],
    "--scope-prs",
    "--out",
    join(cwd, "confirmed-thanks.json"),
  ]);
  assert.equal(confirmedNotes.included, 2);
  const progress = join(cwd, "confirmed-plan-progress.json");
  const planArgs = ["--confirmed", confirmed.confirmationPath, "--plan-progress", progress];
  const planned = await invoke(
    "release-plan",
    [...planArgs, "--out-dir", join(cwd, "confirmed-plan")],
    0,
    ["--import", fixture],
  );
  assert.equal(planned.schemaVersion, "clarissimi.confirmed-release-plan/v1");
  assert.deepEqual(planned.unqueried, []);
  assert.equal(planned.parts[0].scopePath, confirmed.scopePaths[0]);
  const part = JSON.parse(await readFile(planned.parts[0].planPath, "utf8"));
  assert.equal(part.schemaVersion, "clarissimi.release-plan/v1");
  assert.equal(part.repositories[0].pullRequests[0].pullRequestNumber, 42);
  const resumed = await invoke(
    "release-plan",
    [...planArgs, "--resume", "--out-dir", join(cwd, "resumed-confirmed-plan")],
    0,
    ["--import", "data:text/javascript,globalThis.fetch=()=>{throw Error('Unexpected network')}"],
  );
  assert.deepEqual(resumed.repositories, planned.repositories);
  const aggregate = await invoke("release-notes-aggregate", [
    "--confirmed",
    confirmed.confirmationPath,
    "--out-dir",
    join(cwd, "aggregate-release-report"),
    "--handoff",
    "--require-confirmed-coverage",
  ]);
  assert.equal(aggregate.status, "complete");
  assert.equal(aggregate.included, 2);
  const report = JSON.parse(await readFile(aggregate.reportPath, "utf8"));
  assert.equal(report.schemaVersion, "clarissimi.release-recognition-report/v1");
  assert.deepEqual(report.repositories[0].pullRequests, [42]);
  assert.match(await readFile(aggregate.notesPath, "utf8"), /Coverage: \*\*complete\*\*/);
  const section = await readFile(aggregate.sectionPath, "utf8");
  assert.match(section, /^## Release acknowledgments\n/);
  assert.equal(section.match(/\[Evidence 1\]/g)?.length, 2);
  assert.doesNotMatch(section, /Coverage|Selected pull requests/);
  const handoffFlags = [
    "--handoff",
    aggregate.handoffPath,
    "--handoff-sha256",
    createHash("sha256")
      .update(await readFile(aggregate.handoffPath))
      .digest("hex"),
  ];
  const work = join(cwd, "managed-work");
  const all = ["--confirmed", confirmed.confirmationPath, "--all-batches", "--work-dir", work];
  const managed = await invoke("release-plan", [...all, "--stats", "--concurrency", "3"], 0, [
    "--import",
    fixture,
  ]);
  assert.equal(managed.completedBatches, 1);
  assert.ok(managed.stats.requests > 0);
  const reused = await invoke("release-plan", [...all, "--resume", "--stats"], 0, [
    "--import",
    "data:text/javascript,globalThis.fetch=()=>{throw Error('Unexpected network')}",
  ]);
  assert.equal(reused.batches[0].reused, true);
  assert.equal(reused.stats.requests, 0);
  const gaps = await invoke("recognition-gaps", ["--work-dir", work], 0, [
    "--import",
    "data:text/javascript,globalThis.fetch=()=>{throw Error('Unexpected network')}",
  ]);
  assert.equal(gaps.schemaVersion, "clarissimi.recognition-gaps/v1");
  assert.deepEqual(gaps.incomplete, []);
  const status = await invoke("release-status", ["--work-dir", work, ...handoffFlags]);
  assert.equal(status.handoff, "verified");
  assert.equal(status.nextBatch, null);
  const checked = await invoke("release-handoff-verify", handoffFlags);
  assert.equal(checked.verification.currentCoverage, "complete");
  const draft = join(cwd, "release-draft.md");
  const draftBody = "# Changes\n\nExisting launch notes.\n";
  await writeFile(draft, draftBody, "utf8");
  const draftFixture =
    "data:text/javascript," +
    encodeURIComponent(
      "globalThis.fetch=async(url,init)=>{if(init.method!=='GET')throw Error('Expected a read');const draft={id:42,tag_name:'v2',draft:true,published_at:null,body:" +
        JSON.stringify(draftBody) +
        "};return Response.json(String(url).endsWith('/42')?draft:[draft])}",
    );
  const syncFlags = [...handoffFlags, "--repo", "sample/project", "--tag", "v2"];
  const preview = await invoke("release-draft-sync", syncFlags, 0, ["--import", draftFixture]);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.remoteUpdated, false);
  const local = await invoke(
    "release-draft-sync",
    [
      ...syncFlags,
      "--apply",
      "--expected-body-sha256",
      preview.bodySha256,
      "--out",
      join(cwd, "synced-release.md"),
    ],
    0,
    ["--import", draftFixture],
  );
  const composed = await invoke("release-draft-compose", [
    ...handoffFlags,
    "--draft",
    draft,
    "--out",
    join(cwd, "composed-release.md"),
  ]);
  assert.equal(composed.operation, "inserted");
  assert.equal(await readFile(draft, "utf8"), draftBody);
  const merged = await readFile(composed.outputPath, "utf8");
  assert.equal(await readFile(local.outputPath, "utf8"), merged);
  assert.ok(merged.startsWith(draftBody));
  assert.ok(merged.includes(section));
  const repeated = await invoke("release-draft-compose", [
    ...handoffFlags,
    "--draft",
    composed.outputPath,
    "--out",
    join(cwd, "repeated-release.md"),
  ]);
  assert.equal(repeated.operation, "unchanged");
  assert.equal(await readFile(repeated.outputPath, "utf8"), merged);
  const diff = await invoke(
    "release-report-diff",
    ["--baseline", aggregate.reportPath, "--current", aggregate.reportPath],
    0,
    ["--import", fixture],
  );
  assert.equal(diff.schemaVersion, "clarissimi.release-report-diff/v1");
  assert.equal(diff.status, "unchanged");
  assert.equal(diff.repositories[0].comparison.status, "unchanged");
  assert.equal(diff.repositories[0].baselineConfirmations[0].status, "complete");
  assert.equal("verification" in diff, false);
  const verified = await invoke("release-report-diff", [
    "--baseline",
    aggregate.reportPath,
    "--current",
    aggregate.reportPath,
    "--repo",
    "sample/project",
    "--baseline-sha256",
    createHash("sha256")
      .update(await readFile(aggregate.reportPath))
      .digest("hex"),
    "--require-comparable",
    "--require-confirmed-coverage",
  ]);
  assert.equal(verified.verification.baselineDigest, "matched");
  assert.equal(verified.verification.comparability, "pass");
  assert.equal(verified.verification.currentCoverage.status, "complete");
}

async function verifyProposalAndWorkspace(invoke, cwd, ledgerPath, ledger) {
  const configPath = join(cwd, ".all-contributorsrc");
  const config = {
    projectOwner: "sample",
    projectName: "project",
    files: ["README.md"],
    contributors: [
      { login: "existing", name: "Existing", contributions: ["doc"] },
      {
        login: "old-reviewer",
        profile: "https://github.com/old-reviewer",
        name: "Reviewer",
        contributions: ["test"],
      },
    ],
  };
  const configText = `${JSON.stringify(config, null, 2)}\n`;
  await writeFile(configPath, configText, "utf8");
  const proposalPath = join(cwd, "proposal.json");
  const exported = await invoke("export-all-contributors", ["--out", proposalPath]);
  assert.deepEqual(
    exported.unmapped.map(({ login }) => login),
    ["reviewer"],
  );
  assert.equal(exported.added, 1);
  const { contributors, ...settings } = JSON.parse(await readFile(proposalPath, "utf8"));
  assert.deepEqual({ ...settings, contributors: contributors.slice(0, 2) }, config);
  assert.equal(contributors[2].login, "reporter");
  assert.deepEqual(contributors[2].contributions, ["bug"]);
  assert.equal(await readFile(configPath, "utf8"), configText);

  const reviewed = await invoke("export-all-contributors", ["--review"]);
  assert.equal(reviewed.proposalPath, null);
  const { accountId, pullRequestNumber, contentSha256 } = reviewed.review.records.find(
    ({ login }) => login === "reviewer",
  );
  const decisionsPath = join(cwd, "decisions.json");
  const decision = {
    accountId,
    pullRequestNumber,
    contentSha256,
    type: "review",
    targetLogin: "old-reviewer",
  };
  const writeDecisions = (entry) =>
    writeFile(
      decisionsPath,
      JSON.stringify({
        schemaVersion: "clarissimi.all-contributors-decisions/v1",
        repository: "sample/project",
        decisions: [entry],
      }),
      "utf8",
    );
  await writeDecisions(decision);
  const mappedPath = join(cwd, "mapped.json");
  const applied = await invoke("export-all-contributors", [
    "--decisions",
    decisionsPath,
    "--out",
    mappedPath,
  ]);
  assert.deepEqual(applied.review.conflicts, []);
  assert.deepEqual(applied.unmapped, []);
  const mapped = JSON.parse(await readFile(mappedPath, "utf8"));
  assert.deepEqual(mapped.contributors[1], {
    ...config.contributors[1],
    login: "reviewer",
    profile: "https://github.com/reviewer",
    contributions: ["test", "review"],
  });
  await writeDecisions({ ...decision, contentSha256: "0".repeat(64) });
  const blockedPath = join(cwd, "blocked.json");
  const blocked = await invoke(
    "export-all-contributors",
    ["--decisions", decisionsPath, "--out", blockedPath],
    6,
  );
  assert.equal(blocked.review.conflicts[0].reason, "record_changed");
  await assert.rejects(access(blockedPath), { code: "ENOENT" });
  assert.equal(await readFile(configPath, "utf8"), configText);

  const status = await invoke("workspace-status", ["--repo", ".", "--consistent"]);
  assert.equal(status.schemaVersion, "clarissimi.workspace-status/v1");
  assert.equal(status.repositories[0].outputs.status, "current");
  assert.equal(status.repositories[0].inbox.approved, 2);
  assert.equal(status.repositories[0].inbox.pending, 0);
  await writeFile(join(cwd, "CONTRIBUTORS.md"), "stale output\n", "utf8");
  const drift = await invoke("workspace-status", ["--repo", ".", "--consistent"], 8);
  assert.deepEqual(drift.repositories[0].outputs.staleFiles, ["CONTRIBUTORS.md"]);
  assert.equal(await readFile(ledgerPath, "utf8"), ledger);
  const names = await readdir(cwd, { recursive: true });
  assert.ok(!names.some((name) => /(?:\.clarissimi-(?:tmp|backup)|\.lock)$/.test(name)));
}
