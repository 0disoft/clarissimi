import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { ReviewGateError, runActionFromEnvironment, runActionReviewGate } from "../dist/index.js";

const headSha = "a".repeat(40);

test("advisory gate reports a missing decision without blocking", async () => {
  await withEvent(async (eventPath) => {
    const summary = await runActionReviewGate({
      eventPath,
      gateMode: "advisory",
      commentClient: commentClient([]),
    });
    assert.equal(summary.gatePassed, false);
    assert.equal(summary.gateDecision, null);
  });
});

test("required gate accepts one trusted decision for the current head", async () => {
  await withEvent(async (eventPath) => {
    const summary = await runActionReviewGate({
      eventPath,
      gateMode: "required",
      commentClient: commentClient([decisionComment({ headSha })]),
    });
    assert.equal(summary.gatePassed, true);
    assert.equal(summary.gateDecision, "approved");
  });
});

test("required gate rejects a member who currently has only read access", async () => {
  await withEvent(async (eventPath) => {
    await assert.rejects(
      () =>
        runActionReviewGate({
          eventPath,
          gateMode: "required",
          commentClient: commentClient(
            [decisionComment({ headSha, authorAssociation: "MEMBER" })],
            "read",
          ),
        }),
      (error) => error instanceof ReviewGateError && error.code === "review_decision_required",
    );
  });
});

test("required gate fails closed when current permission lookup is unavailable", async () => {
  await withEvent(async (eventPath) => {
    const missingMethod = commentClient([decisionComment({ headSha })]);
    delete missingMethod.getRepositoryPermission;
    await assert.rejects(
      () => runActionReviewGate({ eventPath, gateMode: "required", commentClient: missingMethod }),
      (error) => error instanceof ReviewGateError && error.code === "review_decision_required",
    );

    const client = commentClient([decisionComment({ headSha })]);
    client.getRepositoryPermission = async () => {
      throw new Error("lookup unavailable");
    };
    await assert.rejects(
      () => runActionReviewGate({ eventPath, gateMode: "required", commentClient: client }),
      (error) => error instanceof ReviewGateError && error.code === "review_decision_required",
    );
  });
});

test("required gate accepts skip and visible audit text after a case-insensitive repository match", async () => {
  await withEvent(async (eventPath) => {
    const comment = decisionComment({ headSha, decision: "skip", repository: "Example/Project" });
    comment.body += "\n\nClarissimi decision: skip this PR from recognition.";
    const summary = await runActionReviewGate({
      eventPath,
      gateMode: "required",
      commentClient: commentClient([comment]),
    });
    assert.equal(summary.gatePassed, true);
    assert.equal(summary.gateDecision, "skip");
  });
});

test("required gate rejects missing stale untrusted and duplicate decisions", async () => {
  await withEvent(async (eventPath) => {
    for (const comments of [
      [],
      [decisionComment({ headSha: "b".repeat(40) })],
      [decisionComment({ headSha, authorAssociation: "CONTRIBUTOR" })],
      [decisionComment({ headSha }), decisionComment({ id: 2, headSha, decision: "skip" })],
    ]) {
      await assert.rejects(
        () =>
          runActionReviewGate({
            eventPath,
            gateMode: "required",
            commentClient: commentClient(comments),
          }),
        (error) => error instanceof ReviewGateError && error.code === "review_decision_required",
      );
    }
  });
});

for (const finalPageSize of [99, 100]) {
  test(`required gate accepts a visible approval only after a complete scan (final page: ${finalPageSize})`, async () => {
    await withEvent(async (eventPath, dir) => {
      const commentsPath = "/repos/example/project/issues/42/comments";
      const permissionPath = "/repos/example/project/collaborators/maintainer/permission";
      const outputPath = join(dir, "github-output.txt");
      const requests = [];
      let stdout = "";
      let stderr = "";
      const code = await runActionFromEnvironment(
        {
          INPUT_MODE: "gate",
          INPUT_GATE_MODE: "required",
          GITHUB_EVENT_PATH: eventPath,
          GITHUB_TOKEN: "unit-token",
          GITHUB_OUTPUT: outputPath,
        },
        {
          stdout: (value) => (stdout += value),
          stderr: (value) => (stderr += value),
        },
        {
          fetch: async (input, init) => {
            const url = new URL(input);
            const page = Number(url.searchParams.get("page"));
            const pageSize = Number(url.searchParams.get("per_page"));
            requests.push([init.method, url.pathname, page, pageSize]);
            if (url.pathname === permissionPath) return Response.json({ permission: "write" });
            assert.equal(url.pathname, commentsPath);
            const size = page === 10 ? finalPageSize : 100;
            return Response.json(
              Array.from({ length: size }, (_, index) => {
                const id = (page - 1) * 100 + index + 1;
                return {
                  id,
                  html_url: `https://github.com/example/project/pull/42#issuecomment-${id}`,
                  body: id === 1 ? decisionComment({ headSha }).body : "Discussion",
                  user: { login: "maintainer", type: "User" },
                  author_association: "OWNER",
                };
              }),
            );
          },
        },
      );

      const expected = Array.from({ length: 10 }, (_, index) => [
        "GET",
        commentsPath,
        index + 1,
        100,
      ]);
      if (finalPageSize === 99) {
        expected.push(["GET", permissionPath, 0, 0]);
        assert.equal(code, 0, stderr);
        assert.equal(stderr, "");
        assert.equal(JSON.parse(stdout).gateDecision, "approved");
        assert.match(await readFile(outputPath, "utf8"), /^gate-passed=true$/m);
      } else {
        assert.equal(code, 4);
        assert.equal(stdout, "");
        assert.match(stderr, /could not complete the bounded review comment scan/);
        await assert.rejects(stat(outputPath), { code: "ENOENT" });
      }
      assert.deepEqual(requests, expected);
    });
  });
}

function decisionComment({
  id = 1,
  headSha: decisionHeadSha,
  decision = "approved",
  authorAssociation = "OWNER",
  repository = "example/project",
}) {
  return {
    id,
    url: `https://github.com/example/project/pull/42#issuecomment-${id}`,
    body: [
      "<!-- clarissimi:review-decision:v1",
      JSON.stringify({
        schemaVersion: "clarissimi.review-decision/v1",
        repository,
        pullRequestNumber: 42,
        headSha: decisionHeadSha,
        decision,
        reason: "Maintainer reviewed the current PR revision.",
      }),
      "-->",
    ].join("\n"),
    authorLogin: "maintainer",
    authorType: "User",
    authorAssociation,
  };
}

function commentClient(comments, permission = "write") {
  return {
    async listPullRequestComments() {
      return { comments, complete: true };
    },
    async getRepositoryPermission({ repository, username }) {
      assert.equal(repository, "example/project");
      assert.equal(username, "maintainer");
      return permission;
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
  };
}

async function withEvent(run) {
  const dir = await mkdtemp(join(tmpdir(), "clarissimi-review-gate-"));
  try {
    const eventPath = join(dir, "event.json");
    await writeFile(
      eventPath,
      JSON.stringify({
        repository: { full_name: "example/project" },
        pull_request: { number: 42, head: { sha: headSha } },
      }),
      "utf8",
    );
    await run(eventPath, dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
