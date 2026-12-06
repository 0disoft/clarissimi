import assert from "node:assert/strict";
import test from "node:test";

import { collectLiveMergedPullRequestEvidence, createGitHubApiClient } from "../dist/index.js";

test("blank GitHub bodies retain the PR, reviews and linked issue during live recognition", async () => {
  const repository = "sample/project";
  const pullRequestNumber = 42;
  const responses = new Map([
    [
      "/pulls/42",
      {
        number: pullRequestNumber,
        title: "Resolve parser failure in #7",
        body: "",
        html_url: `https://github.com/${repository}/pull/42`,
        merged_at: "2026-07-08T00:00:00Z",
        user: { id: 11, login: "author" },
      },
    ],
    ["/pulls/42/files", [{ filename: "src/parser.ts" }]],
    ["/pulls/42/comments", [{ id: 201, body: "", user: { id: 23, login: "commenter" } }]],
    [
      "/pulls/42/reviews",
      [
        { id: 101, body: "", state: "APPROVED", user: { id: 22, login: "reviewer" } },
        {
          id: 102,
          body: "Checked parser output.",
          state: "COMMENTED",
          user: { id: 24, login: "reviewer2" },
        },
      ],
    ],
    [
      "/issues/7",
      {
        number: 7,
        title: "Parser failure",
        body: " \n",
        html_url: `https://github.com/${repository}/issues/7`,
        user: { id: 33, login: "reporter" },
      },
    ],
  ]);
  const client = createGitHubApiClient({
    fetch: async (input) => {
      const path = new URL(input).pathname.slice(`/repos/${repository}`.length);
      assert.ok(responses.has(path));
      return Response.json(responses.get(path));
    },
  });
  const collected = await collectLiveMergedPullRequestEvidence({
    client,
    repository,
    pullRequestNumber,
    collectContributorCandidates: true,
  });
  assert.deepEqual(
    collected.contributorCandidates.map(({ contributor }) => contributor.id),
    ["23", "22", "24", "33"],
  );
  assert.equal(collected.collectionCoverage.candidateReviewsMayBeOmitted, false);
  assert.equal(collected.collectionCoverage.candidateIssueLookupsUnavailable, 0);
  assert.equal(
    collected.evidence.items.find(({ kind }) => kind === "pull_request").excerpt,
    undefined,
  );
  assert.equal(collected.evidence.items.find(({ id }) => id === "review:101").excerpt, undefined);
});
