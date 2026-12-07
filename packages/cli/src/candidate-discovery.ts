import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  collectLivePullRequestCandidates,
  createGitHubApiClient,
  type LiveGitHubCandidateClient,
  type LiveGitHubClient,
} from "@clarissimi/github";
import { stableStringify } from "@clarissimi/renderers";

import type { CliIo } from "./io.js";

export function createCandidateGitHubClient(
  io: CliIo,
  reuseRecognitionReads = false,
): LiveGitHubClient {
  const env = io.env ?? process.env;
  const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
  const client = createGitHubApiClient({
    ...(token === undefined ? {} : { token }),
    ...(io.fetch === undefined ? {} : { fetch: io.fetch }),
  });
  if (!reuseRecognitionReads) return client;

  const listReviews = client.listPullRequestReviews?.bind(client);
  const getIssue = client.getIssue?.bind(client);
  return {
    ...client,
    getPullRequest: reuseRead(client.getPullRequest.bind(client)),
    listPullRequestReviewComments: reuseRead(client.listPullRequestReviewComments.bind(client)),
    ...(listReviews === undefined ? {} : { listPullRequestReviews: reuseRead(listReviews) }),
    ...(getIssue === undefined ? {} : { getIssue: reuseRead(getIssue) }),
  };
}

function reuseRead<Args extends unknown[], Result>(read: (...args: Args) => Promise<Result>) {
  const requests = new Map<string, Promise<Result>>();
  return (...args: Args): Promise<Result> => {
    const key = JSON.stringify(args);
    const existing = requests.get(key);
    if (existing !== undefined) return existing;
    const pending = read(...args).catch((error: unknown) => {
      requests.delete(key);
      throw error;
    });
    requests.set(key, pending);
    return pending;
  };
}

export async function collectCandidateSelections(
  client: LiveGitHubCandidateClient,
  repository: string,
  pullRequestNumber: number,
) {
  return toSelectionList(
    await collectLivePullRequestCandidates({
      client,
      repository: repository.toLowerCase(),
      pullRequestNumber,
    }),
  );
}

function toSelectionList(result: Awaited<ReturnType<typeof collectLivePullRequestCandidates>>) {
  const { candidates, source, author, coverage, evidenceItems } = result;
  const excerpts = new Map(evidenceItems.map((item) => [`${item.kind}:${item.id}`, item.excerpt]));
  return {
    source,
    author,
    coverage,
    candidates: candidates.map((candidate) => {
      const evidence = candidate.evidenceRefs
        .map((ref) =>
          stableStringify({
            ref,
            excerpt: excerpts.get(`${ref.kind}:${ref.id}`),
          }),
        )
        .sort();
      const selectionToken = canonicalJsonSha256({
        version: 1,
        source,
        contributor: candidate.contributor,
        roles: [...candidate.roles].sort(),
        evidence,
      });
      return { ...candidate, selectionToken };
    }),
  };
}
