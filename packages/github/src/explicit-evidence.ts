import { prepareEvidenceForProvider } from "@clarissimi/core";
import {
  isGitHubRepository,
  isPullRequestNumber,
  validateContributorIdentity,
  type EvidenceRef,
  type RecognitionSource,
} from "@clarissimi/schemas";
import { createGitHubApiClient } from "./api-client.js";
import { collectGitHubContributor } from "./merged-pr.js";

export function parseExplicitEvidence(repository: string, url: string): EvidenceRef | undefined {
  const match = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/(issues|pull)\/([1-9]\d*)$/.exec(url);
  if (
    !match ||
    !isGitHubRepository(repository) ||
    match[1]?.toLowerCase() !== repository.toLowerCase() ||
    !isPullRequestNumber(Number(match[3]))
  )
    return undefined;
  const kind = match[2] === "issues" ? "issue" : "pull_request";
  return {
    kind,
    id: String(match[3]),
    url: url.toLowerCase(),
    title: `${kind === "issue" ? "Issue" : "PR"} #${match[3]}`,
  };
}

export async function verifyExplicitEvidence(
  source: RecognitionSource,
  accountId: string,
  ref: EvidenceRef,
  fetchImpl: typeof fetch = fetch,
) {
  return (await collectExplicitEvidence(source, accountId, ref, fetchImpl))?.contributor;
}

export async function collectExplicitEvidence(
  source: RecognitionSource,
  accountId: string,
  ref: EvidenceRef,
  fetchImpl: typeof fetch = fetch,
) {
  const { repository, pullRequestNumber } = source;
  const client = createGitHubApiClient({ fetch: fetchImpl });
  const target = await client.getPullRequest({ repository, pullRequestNumber });
  if (
    target.number !== pullRequestNumber ||
    !target.mergedAt ||
    target.htmlUrl.toLowerCase() !==
      `https://github.com/${repository.toLowerCase()}/pull/${pullRequestNumber}`
  )
    return undefined;
  const issue = await client.getIssue?.({
    repository,
    issueNumber: Number(ref.id),
    publicOnly: true,
  });
  if (
    !issue ||
    issue.number !== Number(ref.id) ||
    issue.htmlUrl.toLowerCase() !== ref.url?.toLowerCase() ||
    issue.isPullRequest !== (ref.kind === "pull_request") ||
    !issue.user ||
    String(issue.user.id) !== accountId
  )
    return undefined;
  const { id, login, kind } = issue.user;
  const contributor = collectGitHubContributor({ id, login, ...(kind ? { kind } : {}) });
  if (
    !validateContributorIdentity(contributor).ok ||
    prepareEvidenceForProvider({
      source,
      items: [
        ref,
        { kind: ref.kind, id: accountId, title: contributor.login, url: contributor.profileUrl },
      ],
    }).redactionReport.changed
  )
    return undefined;
  return { contributor, mergedAt: target.mergedAt };
}
