import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

function providerClaimEvidenceLinks(index) {
  return [
    {
      field: "evidenceSummary",
      text: "Added regression coverage based on test evidence.",
      evidenceRefIndexes: [index],
    },
    {
      field: "publicRecognitionText",
      text: "Added regression coverage for the parser.",
      evidenceRefIndexes: [index],
    },
  ];
}

import { GitHubEvidenceCollectionError } from "../../github/dist/index.js";
import { OpenAiCompatibleProviderError, createFakeAssessment } from "../../providers/dist/index.js";
import {
  ActionUsageError,
  resolveGitHubEventPayload,
  runActionDryRun,
  runActionFromEnvironment,
} from "../dist/index.js";

function githubFixture(overrides = {}) {
  return {
    repository: {
      fullName: "sample/project",
    },
    pullRequest: {
      number: 42,
      title: "Add parser regression coverage",
      body: "Adds a failing parser case and keeps it covered.",
      htmlUrl: "https://github.com/sample/project/pull/42",
      mergedAt: "2026-07-08T00:00:00.000Z",
      user: {
        id: 123456,
        login: "octocat",
        htmlUrl: "https://github.com/octocat",
      },
      labels: [
        {
          name: "tests",
        },
      ],
      changedFiles: [
        {
          filename: "tests/parser.spec.ts",
          status: "added",
          additions: 32,
          deletions: 0,
          patchExcerpt: 'test("parses nested input", () => {})',
        },
      ],
      mergeCommitSha: "abc123def4567890",
      ...overrides,
    },
  };
}

function pullRequestEvent(overrides = {}) {
  return {
    repository: {
      full_name: "sample/project",
    },
    pull_request: {
      number: 42,
      title: "Add parser regression coverage",
      body: "Adds a failing parser case and keeps it covered.",
      html_url: "https://github.com/sample/project/pull/42",
      merged_at: "2026-07-08T00:00:00.000Z",
      merge_commit_sha: "abc123def4567890",
      user: {
        id: 123456,
        login: "octocat",
        html_url: "https://github.com/octocat",
      },
      labels: [
        {
          name: "tests",
        },
      ],
      ...overrides,
    },
  };
}

class FakeLiveGitHubClient {
  calls = [];

  async getPullRequest(input) {
    this.calls.push(["getPullRequest", input]);
    return {
      number: 42,
      title: "Add parser regression coverage for #7",
      body: "Live collector body closes #8.",
      htmlUrl: "https://github.com/sample/project/pull/42",
      mergedAt: "2026-07-08T00:00:00.000Z",
      mergeCommitSha: "abc123def4567890",
      user: {
        id: 123456,
        login: "octocat",
        htmlUrl: "https://github.com/octocat",
      },
      labels: [
        {
          name: "tests",
        },
      ],
    };
  }

  async listPullRequestFiles(input) {
    this.calls.push(["listPullRequestFiles", input]);
    return [
      {
        filename: "tests/parser.spec.ts",
        status: "added",
        additions: 32,
        deletions: 0,
        patch: 'test("parses nested input", () => {})',
      },
    ];
  }

  async listPullRequestReviewComments(input) {
    this.calls.push(["listPullRequestReviewComments", input]);
    return [
      {
        id: 9001,
        body: "LIVE_REVIEW_BODY_SENTINEL",
        htmlUrl: "https://github.com/sample/project/pull/42#discussion_r9001",
        path: "tests/parser.spec.ts",
        diffHunk: "@@ -0,0 +1,12 @@",
      },
    ];
  }
}

async function withTempDir(callback) {
  const dir = await mkdtemp(join(tmpdir(), "clarissimi-action-"));
  try {
    return await callback(dir);
  } finally {
    await rm(dir, { force: true, recursive: true });
  }
}

test("creates a dry-run summary from a GitHub fixture path", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");

    const summary = await runActionDryRun({
      githubFixturePath: fixturePath,
    });

    assert.equal(summary.ok, true);
    assert.equal(summary.mode, "dry-run");
    assert.equal(summary.inputSource, "github_fixture");
    assert.equal(summary.draftCount, 1);
    assert.equal(summary.proposedEntryCount, 0);
    assert.equal(summary.publicOutputsRendered, false);
    assert.equal(summary.assessment.contributor.login, "octocat");
    assert.equal(JSON.stringify(summary).includes("Adds a failing parser case"), false);
    assert.equal(JSON.stringify(summary).includes("parses nested input"), false);
  });
});

test("dry-run summary selects public fields and rejects sensitive narrative text", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const syntheticToken = `ghp_${"a".repeat(20)}`;
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");

    const summary = await runActionDryRun({
      githubFixturePath: fixturePath,
      provider: {
        id: "test-provider",
        async createAssessment(input) {
          return { ...createFakeAssessment(input), diagnostic: syntheticToken };
        },
      },
    });
    assert.equal(JSON.stringify(summary).includes(syntheticToken), false);

    await assert.rejects(
      () =>
        runActionDryRun({
          githubFixturePath: fixturePath,
          provider: {
            id: "test-provider",
            async createAssessment(input) {
              return {
                ...createFakeAssessment(input),
                publicRecognitionText: `Recognized with ${syntheticToken}.`,
              };
            },
          },
        }),
      (error) => {
        assert.equal(error.issues?.[0]?.path, "$.publicRecognitionText");
        assert.equal(JSON.stringify(error).includes(syntheticToken), false);
        return true;
      },
    );
  });
});

test("maps a merged pull request event from GITHUB_EVENT_PATH", async () => {
  await withTempDir(async (dir) => {
    const eventPath = join(dir, "event.json");
    await writeFile(eventPath, JSON.stringify(pullRequestEvent()), "utf8");

    const summary = await runActionDryRun({
      eventPath,
    });

    assert.equal(summary.inputSource, "github_event_path");
    assert.equal(summary.draftCount, 1);
    assert.equal(summary.assessment.source.repository, "sample/project");
    assert.equal(summary.assessment.source.pullRequestNumber, 42);
  });
});

test("rejects malformed required merged pull request event fields before collection", () => {
  const cases = [
    [{ number: "42" }, "$.pullRequest.number"],
    [{ title: null }, "$.pullRequest.title"],
    [{ user: { id: {}, login: "octocat" } }, "$.pullRequest.user.id"],
    [{ user: { id: 123456, login: null } }, "$.pullRequest.user.login"],
  ];

  for (const [overrides, expectedField] of cases) {
    assert.throws(
      () => resolveGitHubEventPayload(pullRequestEvent(overrides)),
      (error) => error instanceof GitHubEvidenceCollectionError && error.field === expectedField,
    );
  }
});

test("uses an injected live GitHub collector for merged pull request events", async () => {
  await withTempDir(async (dir) => {
    const eventPath = join(dir, "event.json");
    const liveGitHubClient = new FakeLiveGitHubClient();
    await writeFile(eventPath, JSON.stringify(pullRequestEvent()), "utf8");

    const summary = await runActionDryRun({
      eventPath,
      liveGitHubClient,
    });

    assert.equal(summary.inputSource, "github_event_path");
    assert.equal(summary.draftCount, 1);
    assert.deepEqual(
      liveGitHubClient.calls.map((call) => call[0]),
      ["getPullRequest", "listPullRequestFiles", "listPullRequestReviewComments"],
    );
    assert.equal(
      summary.assessment.evidenceRefs.some((ref) => ref.kind === "review"),
      true,
    );
    assert.equal(
      summary.assessment.evidenceRefs.some((ref) => ref.kind === "issue"),
      true,
    );
    assert.equal(JSON.stringify(summary).includes("LIVE_REVIEW_BODY_SENTINEL"), false);
    assert.equal(JSON.stringify(summary).includes("@@ -0,0 +1,12 @@"), false);
  });
});

test("maps the repository merged pull request event fixture", async () => {
  const eventPath = join(process.cwd(), "fixtures", "github-pull-request-merged-event.json");
  const eventText = await readFile(eventPath, "utf8");
  const summary = await runActionDryRun({
    eventPath,
  });

  assert.equal(summary.inputSource, "github_event_path");
  assert.equal(summary.draftCount, 1);
  assert.equal(summary.assessment.source.repository, "sample/project");
  assert.equal(JSON.stringify(summary).includes(JSON.parse(eventText).pull_request.body), false);
});

test("environment runner accepts GITHUB_EVENT_PATH", async () => {
  const eventPath = join(process.cwd(), "fixtures", "github-pull-request-merged-event.json");
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      GITHUB_EVENT_PATH: eventPath,
      INPUT_MODE: "dry-run",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 0);
  assert.equal(stderr, "");
  assert.equal(JSON.parse(stdout).inputSource, "github_event_path");
});

test("environment runner gates an explicit INPUT_EVENT_PATH and writes gate outputs", async () => {
  await withTempDir(async (dir) => {
    const headSha = "a".repeat(40);
    const eventPath = join(dir, "pull-request-event.json");
    const outputPath = join(dir, "github-output.txt");
    await writeFile(
      eventPath,
      JSON.stringify(pullRequestEvent({ head: { sha: headSha } })),
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_OUTPUT: outputPath,
        GITHUB_TOKEN: "unit-token",
        INPUT_EVENT_PATH: eventPath,
        INPUT_GATE_MODE: "required",
        INPUT_MODE: "gate",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        sourceCommentClient: {
          async listPullRequestComments() {
            return {
              complete: true,
              comments: [
                {
                  id: 1,
                  url: "https://github.com/sample/project/pull/42#issuecomment-1",
                  body: [
                    "<!-- clarissimi:review-decision:v1",
                    JSON.stringify({
                      schemaVersion: "clarissimi.review-decision/v1",
                      repository: "sample/project",
                      pullRequestNumber: 42,
                      headSha,
                      decision: "approved",
                      reason: "Maintainer reviewed the current revision.",
                    }),
                    "-->",
                    "",
                    "Clarissimi decision: approved.",
                  ].join("\n"),
                  authorLogin: "maintainer",
                  authorType: "User",
                  authorAssociation: "OWNER",
                },
              ],
            };
          },
          async getRepositoryPermission() {
            return "write";
          },
          async createPullRequestComment() {
            throw new Error("not used");
          },
          async updatePullRequestComment() {
            throw new Error("not used");
          },
          async deletePullRequestComment() {
            throw new Error("not used");
          },
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).gateDecision, "approved");
    const outputs = await readFile(outputPath, "utf8");
    assert.match(outputs, /^gate-mode=required$/m);
    assert.match(outputs, /^gate-passed=true$/m);
    assert.match(outputs, /^gate-decision=approved$/m);
  });
});

test("environment runner can use the OpenAI-compatible provider when explicitly selected", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const requests = [];
    await writeFile(
      fixturePath,
      JSON.stringify(
        githubFixture({
          pullRequest: {
            ...githubFixture().pullRequest,
            body: "Maintainer person@example.com confirmed the regression.",
          },
        }),
      ),
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_PROVIDER: "openai-compatible",
        INPUT_PROVIDER_MODEL: "clarissimi-test-model",
        INPUT_PROVIDER_ENDPOINT: "http://127.0.0.1:11434/v1/chat/completions",
        INPUT_PROVIDER_ENDPOINT_TRUST: "private-network",
        INPUT_PROVIDER_THINKING: "disabled",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        fetch: async (url, init) => {
          requests.push({
            url: String(url),
            body: JSON.parse(init.body),
          });
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    contributionType: "test",
                    affectedArea: "parser regression coverage",
                    impactLevel: "medium",
                    evidenceSummary: "Added regression coverage based on test evidence.",
                    suggestedBadge: "Regression Shield",
                    publicRecognitionText: "Added regression coverage for the parser.",
                    claimEvidenceLinks: providerClaimEvidenceLinks(2),
                    confidence: 0.8,
                  }),
                },
              },
            ],
          });
        },
      },
    );
    const parsed = JSON.parse(stdout);

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(
      parsed.assessment.publicRecognitionText,
      "Added regression coverage for the parser.",
    );
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "http://127.0.0.1:11434/v1/chat/completions");
    assert.deepEqual(requests[0].body.thinking, { type: "disabled" });
    assert.equal(JSON.stringify(requests[0].body).includes("person@example.com"), false);
  });
});

test("environment runner can use OpenAI-compatible provider values from JSON config-path", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const configDir = join(dir, ".clarissimi");
    const requests = [];
    await mkdir(configDir, { recursive: true });
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    await writeFile(
      join(configDir, "config.json"),
      JSON.stringify({
        provider: "openai-compatible",
        providerModel: "action-config-model",
        providerEndpoint: "http://127.0.0.1:11434/v1/chat/completions",
        providerEndpointTrust: "private-network",
        providerThinking: "disabled",
      }),
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_WORKSPACE: dir,
        INPUT_CONFIG_PATH: ".clarissimi/config.json",
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        fetch: async (url, init) => {
          requests.push({
            url: String(url),
            body: JSON.parse(init.body),
          });
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    contributionType: "test",
                    affectedArea: "parser regression coverage",
                    impactLevel: "medium",
                    evidenceSummary: "Added regression coverage based on test evidence.",
                    suggestedBadge: "Regression Shield",
                    publicRecognitionText: "Added regression coverage for the parser.",
                    claimEvidenceLinks: providerClaimEvidenceLinks(2),
                    confidence: 0.8,
                  }),
                },
              },
            ],
          });
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).approvalStatus, "draft");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(requests[0].body.model, "action-config-model");
    assert.deepEqual(requests[0].body.thinking, { type: "disabled" });
  });
});

test("environment runner can use provider values from TypeScript config-path", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const requests = [];
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    await writeFile(
      join(dir, "clarissimi.config.ts"),
      [
        'import type { ClarissimiConfig } from "@clarissimi/schemas";',
        "const config = {",
        '  provider: "openai-compatible",',
        '  providerModel: "action-ts-config-model",',
        '  providerThinking: "disabled",',
        "} satisfies ClarissimiConfig;",
        "export default config;",
        "",
      ].join("\n"),
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_WORKSPACE: dir,
        INPUT_CONFIG_PATH: "clarissimi.config.ts",
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        fetch: async (url, init) => {
          requests.push({
            url: String(url),
            body: JSON.parse(init.body),
          });
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    contributionType: "test",
                    affectedArea: "parser regression coverage",
                    impactLevel: "medium",
                    evidenceSummary: "Added regression coverage based on test evidence.",
                    suggestedBadge: "Regression Shield",
                    publicRecognitionText: "Added regression coverage for the parser.",
                    claimEvidenceLinks: providerClaimEvidenceLinks(2),
                    confidence: 0.8,
                  }),
                },
              },
            ],
          });
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model, "action-ts-config-model");
    assert.equal(JSON.parse(stdout).mode, "dry-run");
  });
});

test("environment runner lets explicit provider inputs override config-path values", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const configDir = join(dir, ".clarissimi");
    const requests = [];
    await mkdir(configDir, { recursive: true });
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    await writeFile(
      join(configDir, "config.json"),
      JSON.stringify({
        provider: "fake",
        providerModel: "config-model",
      }),
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_WORKSPACE: dir,
        INPUT_CONFIG_PATH: ".clarissimi/config.json",
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_PROVIDER: "openai-compatible",
        INPUT_PROVIDER_MODEL: "explicit-model",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        fetch: async (url, init) => {
          requests.push({
            url: String(url),
            body: JSON.parse(init.body),
          });
          return jsonResponse({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    contributionType: "test",
                    affectedArea: "parser regression coverage",
                    impactLevel: "medium",
                    evidenceSummary: "Added regression coverage based on test evidence.",
                    suggestedBadge: "Regression Shield",
                    publicRecognitionText: "Added regression coverage for the parser.",
                    claimEvidenceLinks: providerClaimEvidenceLinks(2),
                    confidence: 0.8,
                  }),
                },
              },
            ],
          });
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).approvalStatus, "draft");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].body.model, "explicit-model");
  });
});

test("environment runner rejects unsupported provider thinking values", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_PROVIDER: "openai-compatible",
        INPUT_PROVIDER_MODEL: "clarissimi-test-model",
        INPUT_PROVIDER_THINKING: "enabled",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr.includes("INPUT_PROVIDER_THINKING"), true);
  });
});

test("environment runner requires a provider token for OpenAI-compatible provider", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_PROVIDER: "openai-compatible",
        INPUT_PROVIDER_MODEL: "clarissimi-test-model",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr.includes("CLARISSIMI_PROVIDER_TOKEN"), true);
  });
});

test("environment runner ignores blank optional inputs and writes GitHub outputs", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const outputPath = join(dir, "github-output.txt");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_OUTPUT: outputPath,
        INPUT_EVENT_PATH: "",
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );
    const outputText = await readFile(outputPath, "utf8");

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).draftCount, 1);
    assert.equal(outputText.includes("draft-count=1"), true);
    assert.equal(outputText.includes("input-source=github_fixture"), true);
  });
});

test("environment runner writes a sanitized JSON summary artifact inside the workspace", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const outputPath = join(dir, "github-output.txt");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_OUTPUT: outputPath,
        GITHUB_WORKSPACE: dir,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_SUMMARY_PATH: "artifacts/clarissimi-summary.json",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );
    const outputText = await readFile(outputPath, "utf8");
    const summaryJsonPath = join(dir, "artifacts", "clarissimi-summary.json");
    const summaryText = await readFile(summaryJsonPath, "utf8");
    const summary = JSON.parse(summaryText);

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).draftCount, 1);
    assert.equal(summary.draftCount, 1);
    assert.equal(outputText.includes(`summary-json-path=${summaryJsonPath}`), true);
    assert.equal(summaryText.includes("Adds a failing parser case"), false);
    assert.equal(summaryText.includes("parses nested input"), false);
  });
});

for (const summaryPath of [".", "artifacts", "parent-file/summary.json"]) {
  test(`environment runner rejects a non-file summary destination before drafting: ${summaryPath}`, async () => {
    await withTempDir(async (dir) => {
      const fixturePath = join(dir, "github-fixture.json");
      await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
      await mkdir(join(dir, "artifacts"));
      await writeFile(join(dir, "parent-file"), "preserve parent file\n", "utf8");
      let calls = 0;
      let stdout = "";
      let stderr = "";
      const exitCode = await runActionFromEnvironment(
        {
          GITHUB_WORKSPACE: dir,
          INPUT_GITHUB_FIXTURE: fixturePath,
          INPUT_MODE: "dry-run",
          INPUT_SUMMARY_PATH: summaryPath,
        },
        {
          stdout: (value) => {
            stdout += value;
          },
          stderr: (value) => {
            stderr += value;
          },
        },
        {
          provider: {
            id: "summary-preflight-test",
            async createAssessment(input) {
              calls += 1;
              return createFakeAssessment(input);
            },
          },
        },
      );

      assert.equal(calls, 0, stderr);
      assert.equal(exitCode, 1, stderr);
      assert.equal(stdout, "");
      assert.match(stderr, /INPUT_SUMMARY_PATH must point to a file/);
      assert.equal(await readFile(join(dir, "parent-file"), "utf8"), "preserve parent file\n");
      assert.equal(await readFile(fixturePath, "utf8"), JSON.stringify(githubFixture()));
    });
  });
}

test("environment runner accepts an in-workspace summary folder whose name starts with two dots", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stderr = "";
    const env = {
      GITHUB_WORKSPACE: dir,
      INPUT_GITHUB_FIXTURE: fixturePath,
      INPUT_MODE: "dry-run",
      INPUT_SUMMARY_PATH: "..reports/summary.json",
    };
    for (let run = 0; run < 2; run += 1) {
      const exitCode = await runActionFromEnvironment(env, {
        stdout: () => {},
        stderr: (value) => {
          stderr += value;
        },
      });

      assert.equal(exitCode, 0, stderr);
      assert.equal(stderr, "");
      const summary = JSON.parse(await readFile(join(dir, "..reports", "summary.json"), "utf8"));
      assert.equal(summary.mode, "dry-run");
      assert.equal(summary.draftCount, 1);
    }
  });
});

test("environment runner rejects summary artifact paths outside the workspace before provider calls", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const requests = [];
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_WORKSPACE: dir,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
        INPUT_PROVIDER: "openai-compatible",
        INPUT_PROVIDER_MODEL: "clarissimi-test-model",
        INPUT_SUMMARY_PATH: "../clarissimi-summary.json",
        CLARISSIMI_PROVIDER_TOKEN: "unit-token",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        fetch: async () => {
          requests.push("provider-call");
          return jsonResponse({});
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "INPUT_SUMMARY_PATH must stay inside GITHUB_WORKSPACE.\n");
    assert.deepEqual(requests, []);
  });
});

test("environment runner rejects summary artifact paths through workspace symlinks", async () => {
  await withTempDir(async (dir) => {
    const outsideDir = await mkdtemp(join(tmpdir(), "clarissimi-summary-outside-"));
    try {
      const fixturePath = join(dir, "github-fixture.json");
      await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
      await symlink(outsideDir, join(dir, "artifact-link"), "junction");
      let stderr = "";

      const exitCode = await runActionFromEnvironment(
        {
          GITHUB_WORKSPACE: dir,
          INPUT_GITHUB_FIXTURE: fixturePath,
          INPUT_MODE: "dry-run",
          INPUT_SUMMARY_PATH: "artifact-link/summary.json",
        },
        {
          stdout: () => {},
          stderr: (value) => {
            stderr += value;
          },
        },
      );

      assert.equal(exitCode, 1);
      assert.match(stderr, /must not traverse symbolic links/);
      await assert.rejects(() => readFile(join(outsideDir, "summary.json")));
    } finally {
      await rm(outsideDir, { force: true, recursive: true });
    }
  });
});

function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(body);
    },
  };
}

test("environment runner writes a bounded GitHub step summary", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const summaryPath = join(dir, "step-summary.md");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_STEP_SUMMARY: summaryPath,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );
    const summaryText = await readFile(summaryPath, "utf8");

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).draftCount, 1);
    assert.equal(summaryText.includes("## Clarissimi dry-run summary"), true);
    assert.equal(summaryText.includes("| Drafts | 1 |"), true);
    assert.equal(summaryText.includes("| Input source | github_fixture |"), true);
    assert.equal(summaryText.includes("Adds a failing parser case"), false);
    assert.equal(summaryText.includes("parses nested input"), false);
  });
});

test("environment runner writes structured provider quality failures without raw output", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const summaryPath = join(dir, "step-summary.md");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_STEP_SUMMARY: summaryPath,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: () => {},
        stderr: (value) => {
          stderr += value;
        },
      },
      {
        provider: {
          id: "quality-failure-fixture",
          async createAssessment() {
            throw new OpenAiCompatibleProviderError(
              "invalid_assessment",
              "OpenAI-compatible provider produced an invalid contribution assessment.",
              [
                {
                  path: "$.publicRecognitionText",
                  code: "public_ranking_language",
                  message: "RAW_PROVIDER_OUTPUT_SENTINEL",
                },
                {
                  path: "$.impactLevel",
                  code: "provider_result_high_impact_support_missing",
                  message: "RAW_PROVIDER_SECRET_SENTINEL",
                },
              ],
            );
          },
        },
      },
    );
    const summaryText = await readFile(summaryPath, "utf8");

    assert.equal(exitCode, 4);
    assert.match(stderr, /invalid contribution assessment/);
    assert.equal(summaryText.includes("## Clarissimi provider result rejected"), true);
    assert.equal(summaryText.includes("public_ranking_language"), true);
    assert.equal(summaryText.includes("$.publicRecognitionText"), true);
    assert.equal(summaryText.includes("provider_result_high_impact_support_missing"), true);
    assert.equal(summaryText.includes("RAW_PROVIDER_OUTPUT_SENTINEL"), false);
    assert.equal(summaryText.includes("RAW_PROVIDER_SECRET_SENTINEL"), false);
  });
});

test("environment runner prefers explicit fixture over implicit GitHub event path", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const eventPath = join(dir, "event.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    await writeFile(eventPath, JSON.stringify(pullRequestEvent()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_EVENT_PATH: eventPath,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).inputSource, "github_fixture");
  });
});

test("environment runner returns usage failure for missing input source", async () => {
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      INPUT_MODE: "dry-run",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(stdout, "");
  assert.equal(stderr, "The action skeleton requires GITHUB_EVENT_PATH or INPUT_GITHUB_FIXTURE.\n");
});

test("environment runner returns usage failure for unsupported mode", async () => {
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      INPUT_GITHUB_FIXTURE: "unused.json",
      INPUT_MODE: "execute",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(stdout, "");
  assert.equal(stderr, "Unsupported action mode: execute.\n");
});

test("environment runner rejects unsupported Markdown summary inputs", async () => {
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      INPUT_MODE: "dry-run",
      INPUT_MARKDOWN_SUMMARY: "grid",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(stdout, "");
  assert.equal(stderr, "INPUT_MARKDOWN_SUMMARY supports only none, table, or gallery.\n");
});

test("environment runner rejects invalid automation contributor input", async () => {
  let stderr = "";
  const exitCode = await runActionFromEnvironment(
    {
      INPUT_INCLUDE_AUTOMATION_CONTRIBUTORS: "sometimes",
      INPUT_MODE: "dry-run",
    },
    {
      stdout: () => {},
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(
    stderr.includes("INPUT_INCLUDE_AUTOMATION_CONTRIBUTORS supports only true or false."),
    true,
  );
});

test("environment runner validates unsupported mode before resolving provider credentials", async () => {
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      INPUT_GITHUB_FIXTURE: "unused.json",
      INPUT_MODE: "execute",
      INPUT_PROVIDER: "openai-compatible",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(stdout, "");
  assert.equal(stderr, "Unsupported action mode: execute.\n");
});

test("environment runner validates unsupported mode before loading config-path", async () => {
  await withTempDir(async (dir) => {
    await writeFile(
      join(dir, "clarissimi.config.ts"),
      'throw new Error("CONFIG_SHOULD_NOT_LOAD");\nexport default { provider: "fake" };\n',
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_WORKSPACE: dir,
        INPUT_CONFIG_PATH: "clarissimi.config.ts",
        INPUT_GITHUB_FIXTURE: "unused.json",
        INPUT_MODE: "execute",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "Unsupported action mode: execute.\n");
  });
});

test("promote-draft skips provider config and rejects draft paths outside the inbox", async () => {
  await withTempDir(async (dir) => {
    await writeFile(
      join(dir, "clarissimi.config.ts"),
      'throw new Error("CONFIG_SHOULD_NOT_LOAD");\nexport default { provider: "fake" };\n',
      "utf8",
    );
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_TOKEN: "test-token",
        GITHUB_WORKSPACE: dir,
        INPUT_CONFIG_PATH: "clarissimi.config.ts",
        INPUT_DRAFT_PATH: "../approved.json",
        INPUT_MODE: "promote-draft",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "INPUT_DRAFT_PATH must point inside .clarissimi/drafts/.\n");
  });
});

test("promote-draft rejects event and fixture inputs", async () => {
  let stdout = "";
  let stderr = "";

  const exitCode = await runActionFromEnvironment(
    {
      INPUT_DRAFT_PATH: ".clarissimi/drafts/approved.json",
      INPUT_GITHUB_FIXTURE: "fixture.json",
      INPUT_MODE: "promote-draft",
    },
    {
      stdout: (value) => {
        stdout += value;
      },
      stderr: (value) => {
        stderr += value;
      },
    },
  );

  assert.equal(exitCode, 1);
  assert.equal(stdout, "");
  assert.equal(
    stderr,
    "promote-draft accepts draft-path instead of event-path or github-fixture.\n",
  );
});

test("environment runner requires a GitHub token before propose mode writes outputs", async () => {
  await withTempDir(async (dir) => {
    const outputPath = join(dir, "github-output.txt");
    const summaryPath = join(dir, "step-summary.md");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        INPUT_GITHUB_FIXTURE: "unused.json",
        INPUT_MODE: "propose",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "GITHUB_TOKEN is required for write modes.\n");
    await assert.rejects(() => readFile(outputPath, "utf8"));
    await assert.rejects(() => readFile(summaryPath, "utf8"));
  });
});

test("environment runner defaults to propose mode", async () => {
  await withTempDir(async (dir) => {
    const outputPath = join(dir, "github-output.txt");
    const summaryPath = join(dir, "step-summary.md");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_OUTPUT: outputPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        INPUT_GITHUB_FIXTURE: "unused.json",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "GITHUB_TOKEN is required for write modes.\n");
    await assert.rejects(() => readFile(outputPath, "utf8"));
    await assert.rejects(() => readFile(summaryPath, "utf8"));
  });
});

test("environment runner returns usage failure for explicit source conflict", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    const eventPath = join(dir, "event.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    await writeFile(eventPath, JSON.stringify(pullRequestEvent()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        INPUT_EVENT_PATH: eventPath,
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, "Use only one action input source: eventPath or githubFixturePath.\n");
  });
});

test("environment runner returns unexpected failure for malformed event JSON", async () => {
  await withTempDir(async (dir) => {
    const eventPath = join(dir, "event.json");
    await writeFile(eventPath, "{", "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_EVENT_PATH: eventPath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 4);
    assert.equal(stdout, "");
    assert.equal(stderr.includes("JSON"), true);
  });
});

test("skips an unmerged pull request event without drafting", async () => {
  await withTempDir(async (dir) => {
    const eventPath = join(dir, "event.json");
    await writeFile(eventPath, JSON.stringify(pullRequestEvent({ merged_at: null })), "utf8");

    const summary = await runActionDryRun({
      eventPath,
    });

    assert.equal(summary.draftCount, 0);
    assert.equal(summary.skippedEntryCount, 1);
    assert.equal(summary.approvalStatus, null);
  });
});

test("environment runner treats unmerged pull request events as skipped success", async () => {
  await withTempDir(async (dir) => {
    const eventPath = join(dir, "event.json");
    const summaryPath = join(dir, "step-summary.md");
    await writeFile(eventPath, JSON.stringify(pullRequestEvent({ merged_at: null })), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        GITHUB_EVENT_PATH: eventPath,
        GITHUB_STEP_SUMMARY: summaryPath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );
    const parsed = JSON.parse(stdout);
    const summaryText = await readFile(summaryPath, "utf8");

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(parsed.draftCount, 0);
    assert.equal(parsed.skippedEntryCount, 1);
    assert.equal(parsed.skippedReason, "GitHub pull request event is not a merged pull request.");
    assert.equal(
      summaryText.includes(
        "| Skipped reason | GitHub pull request event is not a merged pull request. |",
      ),
      true,
    );
  });
});

test("rejects non-dry-run modes in the action skeleton", async () => {
  await assert.rejects(
    () =>
      runActionDryRun({
        mode: "propose",
        githubFixturePath: "unused.json",
      }),
    ActionUsageError,
  );
});

test("environment runner writes JSON summary and returns success", async () => {
  await withTempDir(async (dir) => {
    const fixturePath = join(dir, "github-fixture.json");
    await writeFile(fixturePath, JSON.stringify(githubFixture()), "utf8");
    let stdout = "";
    let stderr = "";

    const exitCode = await runActionFromEnvironment(
      {
        INPUT_GITHUB_FIXTURE: fixturePath,
        INPUT_MODE: "dry-run",
      },
      {
        stdout: (value) => {
          stdout += value;
        },
        stderr: (value) => {
          stderr += value;
        },
      },
    );

    assert.equal(exitCode, 0);
    assert.equal(stderr, "");
    assert.equal(JSON.parse(stdout).draftCount, 1);
  });
});
