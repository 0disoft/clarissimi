import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  collectLivePullRequestCandidates,
  createGitHubApiClient,
  type LiveGitHubCandidateClient,
} from "@clarissimi/github";
import { stableStringify } from "@clarissimi/renderers";

import type { CliIo } from "./io.js";

export function createCandidateGitHubClient(io: CliIo) {
  const env = io.env ?? process.env;
  const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
  return createGitHubApiClient({
    ...(token === undefined ? {} : { token }),
    ...(io.fetch === undefined ? {} : { fetch: io.fetch }),
  });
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
