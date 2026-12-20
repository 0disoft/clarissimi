import {
  prepareEvidenceExcerpt,
  prepareEvidenceForProvider,
  type EvidenceItemInput,
} from "@clarissimi/core";
import { validateContributorIdentity } from "@clarissimi/schemas";

import {
  collectGitHubContributor,
  collectMergedPullRequestEvidence,
  GitHubEvidenceCollectionError,
  mergedPullRequestSource,
} from "./merged-pr.js";
import { discoverContributorCandidates } from "./contributor-candidates.js";
import type {
  CollectedGitHubEvidence,
  GitHubChangedFileFixture,
  GitHubCollectionCoverage,
  GitHubMergedPullRequestFixture,
} from "./types.js";

const DEFAULT_REVIEW_COMMENT_LIMIT = 25;
const DEFAULT_LINKED_ISSUE_LIMIT = 25;
const DEFAULT_CHANGED_FILE_LIMIT = 100;
const REPOSITORY_NAME_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

interface LiveGitHubLookupInput {
  readonly repository: string;
  readonly pullRequestNumber: number;
  readonly reviewCommentLimit?: number;
  readonly linkedIssueLimit?: number;
}

export interface LiveGitHubMergedPullRequestInput extends LiveGitHubLookupInput {
  readonly client: LiveGitHubClient;
  readonly allowPartialFiles?: boolean;
  readonly collectContributorCandidates?: boolean;
}

export type LiveGitHubCandidateClient = Pick<
  LiveGitHubClient,
  "getPullRequest" | "listPullRequestReviewComments" | "listPullRequestReviews" | "getIssue"
>;

export interface LiveGitHubClient {
  getPullRequest(input: LiveGitHubPullRequestLookup): Promise<LiveGitHubPullRequest>;
  listPullRequestFiles(
    input: LiveGitHubPullRequestLookup,
    limit?: number,
    allowPartial?: boolean,
  ): Promise<readonly LiveGitHubPullRequestFile[]>;
  listPullRequestReviewComments(
    input: LiveGitHubPullRequestLookup,
    limit?: number,
  ): Promise<readonly LiveGitHubReviewComment[]>;
  listPullRequestReviews?(
    input: LiveGitHubPullRequestLookup,
    limit: number,
  ): Promise<readonly LiveGitHubReview[]>;
  getIssue?(input: {
    readonly repository: string;
    readonly issueNumber: number;
    readonly publicOnly?: boolean;
  }): Promise<LiveGitHubIssue>;
}

export interface LiveGitHubReview {
  readonly id: number | string;
  readonly state: string;
  readonly body?: string | null;
  readonly htmlUrl?: string | null;
  readonly user?: LiveGitHubActor | null;
}

export interface LiveGitHubIssue {
  readonly number: number;
  readonly title: string;
  readonly body?: string | null;
  readonly htmlUrl: string;
  readonly user?: LiveGitHubActor | null;
  readonly isPullRequest: boolean;
}

export interface LiveGitHubPullRequestLookup {
  readonly repository: string;
  readonly pullRequestNumber: number;
}

export interface LiveGitHubPullRequest {
  readonly number: number;
  readonly title: string;
  readonly body?: string | null;
  readonly htmlUrl: string;
  readonly mergedAt?: string | null;
  readonly mergeCommitSha?: string | null;
  readonly user: LiveGitHubActor;
  readonly labels?: readonly LiveGitHubLabel[];
}

export interface LiveGitHubActor {
  readonly id: number | string;
  readonly login: string;
  readonly htmlUrl?: string | null;
  readonly kind?: "human" | "bot";
}

export interface LiveGitHubLabel {
  readonly name: string;
}

export interface LiveGitHubPullRequestFile {
  readonly filename: string;
  readonly status?: string | null;
  readonly additions?: number | null;
  readonly deletions?: number | null;
  readonly patch?: string | null;
}

export interface LiveGitHubReviewComment {
  readonly id: number | string;
  readonly body?: string | null;
  readonly htmlUrl?: string | null;
  readonly path?: string | null;
  readonly diffHunk?: string | null;
  readonly user?: LiveGitHubActor | null;
}

export class LiveGitHubCollectionError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "LiveGitHubCollectionError";
    this.code = code;
  }
}

export async function collectLiveMergedPullRequestEvidence(
  input: LiveGitHubMergedPullRequestInput,
): Promise<CollectedGitHubEvidence & { readonly collectionCoverage: GitHubCollectionCoverage }> {
  const { lookup, pullRequest } = await getMergedPullRequest(input);

  const reviewCommentLimit = input.reviewCommentLimit ?? DEFAULT_REVIEW_COMMENT_LIMIT;
  const [files, reviewComments] = await Promise.all([
    input.client.listPullRequestFiles(
      lookup,
      DEFAULT_CHANGED_FILE_LIMIT + (input.allowPartialFiles === true ? 1 : 0),
      input.allowPartialFiles,
    ),
    reviewCommentLimit === 0
      ? Promise.resolve([])
      : input.client.listPullRequestReviewComments(lookup, reviewCommentLimit),
  ]);

  if (files.length > DEFAULT_CHANGED_FILE_LIMIT && input.allowPartialFiles !== true) {
    throw new LiveGitHubCollectionError(
      "changed_file_limit",
      `Live GitHub collector changed files must not exceed ${DEFAULT_CHANGED_FILE_LIMIT} items.`,
    );
  }

  const fixture = toMergedPullRequestFixture(
    input.repository,
    pullRequest,
    files.slice(0, DEFAULT_CHANGED_FILE_LIMIT),
  );
  const collected = collectMergedPullRequestEvidence(fixture);
  const linkedIssueLimit = input.linkedIssueLimit ?? DEFAULT_LINKED_ISSUE_LIMIT;
  const linkedIssues = buildLinkedIssueItems(pullRequest, input.repository, linkedIssueLimit + 1);
  const discovery =
    input.collectContributorCandidates === true
      ? await discoverContributorCandidates({
          client: input.client,
          lookup,
          author: collected.contributor,
          reviewComments: reviewComments.slice(0, reviewCommentLimit),
          linkedIssues: linkedIssues.slice(0, linkedIssueLimit),
        })
      : undefined;
  const collectionCoverage = {
    changedFilesCollected: Math.min(files.length, DEFAULT_CHANGED_FILE_LIMIT),
    changedFilesOmittedAtLeast: Math.max(0, files.length - DEFAULT_CHANGED_FILE_LIMIT),
    reviewCommentsMayBeOmitted:
      reviewCommentLimit === 0 || reviewComments.length >= reviewCommentLimit,
    linkedIssuesOmitted: linkedIssues.length > linkedIssueLimit,
    ...discovery?.coverage,
  };
  const extraItems = [
    ...linkedIssues.slice(0, linkedIssueLimit),
    ...buildReviewCommentItems(reviewComments, reviewCommentLimit),
  ];
  const discoveredItems = discovery?.evidenceItems ?? [];
  const enriched = new Map(discoveredItems.map((item) => [`${item.kind}:${item.id}`, item]));
  const items = dedupeEvidenceItems([
    ...[...collected.evidence.items, ...extraItems].map(
      (item) => enriched.get(`${item.kind}:${item.id}`) ?? item,
    ),
    ...discoveredItems,
  ]);

  return {
    contributor: collected.contributor,
    collectionCoverage,
    ...(discovery === undefined ? {} : { contributorCandidates: discovery.candidates }),
    evidence: {
      source: collected.evidence.source,
      items: items.map((item) =>
        item.kind === "pull_request" ? { ...item, metadata: { collectionCoverage } } : item,
      ),
    },
  };
}

export async function collectLivePullRequestCandidates(
  input: LiveGitHubLookupInput & { readonly client: LiveGitHubCandidateClient },
) {
  const { lookup, pullRequest } = await getMergedPullRequest(input);
  const author = collectGitHubContributor(toActorFixture(pullRequest.user));
  const source = mergedPullRequestSource(
    lookup.repository,
    lookup.pullRequestNumber,
    normalizeOptionalString(pullRequest.mergedAt),
  );
  const commentLimit = input.reviewCommentLimit ?? DEFAULT_REVIEW_COMMENT_LIMIT;
  let comments: readonly LiveGitHubReviewComment[] = [];
  let reviewCommentsUnavailable = false;
  if (commentLimit > 0) {
    try {
      comments = await input.client.listPullRequestReviewComments(lookup, commentLimit + 1);
    } catch {
      reviewCommentsUnavailable = true;
    }
  }
  const issueLimit = input.linkedIssueLimit ?? DEFAULT_LINKED_ISSUE_LIMIT;
  const issues = buildLinkedIssueItems(pullRequest, lookup.repository, issueLimit + 1);
  const discovery = await discoverContributorCandidates({
    client: input.client,
    lookup,
    author,
    reviewComments: comments.slice(0, commentLimit),
    linkedIssues: issues.slice(0, issueLimit),
  });
  const evidenceItems: EvidenceItemInput[] = [
    ...comments.slice(0, commentLimit).map((comment): EvidenceItemInput => ({
      kind: "review",
      id: `review-comment:${comment.id}`,
      ...prepareEvidenceExcerpt(comment.body ?? undefined),
    })),
    ...discovery.evidenceItems,
  ];
  return {
    source,
    author:
      validateContributorIdentity(author).ok &&
      !prepareEvidenceForProvider({
        source,
        items: [
          { kind: "pull_request", id: author.id, title: author.login, url: author.profileUrl },
        ],
      }).redactionReport.changed
        ? author
        : null,
    candidates: discovery.candidates,
    evidenceItems,
    coverage: {
      reviewCommentsUnavailable,
      reviewCommentsMayBeOmitted:
        reviewCommentsUnavailable || commentLimit === 0 || comments.length > commentLimit,
      linkedIssuesOmitted: issues.length > issueLimit,
      ...discovery.coverage,
    },
  };
}

async function getMergedPullRequest(
  input: LiveGitHubLookupInput & { readonly client: Pick<LiveGitHubClient, "getPullRequest"> },
) {
  validateLiveInput(input);
  const lookup = { repository: input.repository, pullRequestNumber: input.pullRequestNumber };
  const pullRequest = await input.client.getPullRequest(lookup);
  if (pullRequest.number !== lookup.pullRequestNumber) {
    throw new LiveGitHubCollectionError(
      "pull_request_number_mismatch",
      "Live GitHub collector received a pull request for a different number.",
    );
  }
  if (normalizeOptionalString(pullRequest.mergedAt) === undefined) {
    throw new LiveGitHubCollectionError(
      "pull_request_not_merged",
      "Live GitHub collector requires a merged pull request.",
    );
  }
  return { lookup, pullRequest };
}

function toMergedPullRequestFixture(
  repository: string,
  pullRequest: LiveGitHubPullRequest,
  files: readonly LiveGitHubPullRequestFile[],
): GitHubMergedPullRequestFixture {
  const fixture: GitHubMergedPullRequestFixture = {
    repository: {
      fullName: repository,
    },
    pullRequest: {
      number: pullRequest.number,
      title: pullRequest.title,
      htmlUrl: pullRequest.htmlUrl,
      mergedAt: normalizeRequiredString(pullRequest.mergedAt, "pullRequest.mergedAt"),
      user: toActorFixture(pullRequest.user),
      labels: (pullRequest.labels ?? []).map((label) => ({ name: label.name })),
      changedFiles: files.map(toChangedFileFixture),
    },
  };

  assignOptional(fixture.pullRequest, "body", pullRequest.body ?? undefined);
  assignOptional(
    fixture.pullRequest,
    "mergeCommitSha",
    normalizeOptionalString(pullRequest.mergeCommitSha),
  );

  return fixture;
}

function toActorFixture(
  actor: LiveGitHubActor,
): GitHubMergedPullRequestFixture["pullRequest"]["user"] {
  const fixture: GitHubMergedPullRequestFixture["pullRequest"]["user"] = {
    id: actor.id,
    login: actor.login,
  };
  assignOptional(fixture, "htmlUrl", normalizeOptionalString(actor.htmlUrl));
  assignOptional(fixture, "kind", actor.kind);
  return fixture;
}

function toChangedFileFixture(file: LiveGitHubPullRequestFile): GitHubChangedFileFixture {
  const changedFile: GitHubChangedFileFixture = {
    filename: file.filename,
  };

  assignOptional(changedFile, "status", normalizeOptionalString(file.status));
  assignOptional(changedFile, "additions", normalizeOptionalNonNegativeInteger(file.additions));
  assignOptional(changedFile, "deletions", normalizeOptionalNonNegativeInteger(file.deletions));
  // The shared fixture collector redacts the complete patch before bounding it.
  assignOptional(changedFile, "patchExcerpt", file.patch ?? undefined);
  return changedFile;
}

function buildLinkedIssueItems(
  pullRequest: LiveGitHubPullRequest,
  repository: string,
  limit: number,
): EvidenceItemInput[] {
  const references = collectLinkedIssueRefs(
    `${pullRequest.title}\n${pullRequest.body ?? ""}`,
    repository,
    limit,
  );

  return references.map((reference) => {
    const separator = reference.lastIndexOf("#");
    const issueRepository = separator === 0 ? repository : reference.slice(0, separator);
    const issueNumber = reference.slice(separator + 1);
    return {
      kind: "issue",
      id: reference,
      title: `Linked issue candidate ${reference}`,
      url: `https://github.com/${issueRepository}/issues/${issueNumber}`,
    };
  });
}

function collectLinkedIssueRefs(
  value: string,
  repository: string,
  limit: number,
): readonly string[] {
  const refs: string[] = [];
  const seen = new Set<string>();
  const pattern =
    /(?:^|[\s([:{,;])([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#([1-9][0-9]{0,8})\b|\bhttps:\/\/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)\/issues\/([1-9][0-9]{0,8})\/?(?=[#?]|[,;:](?:https:\/\/github\.com\/|(?:[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)?#[1-9][0-9]{0,8}\b)|[.,;:!*]*(?:$|[\s)>\]]))/gi;
  let match: RegExpExecArray | null;

  while (refs.length < limit && (match = pattern.exec(value)) !== null) {
    const qualifiedRepository = match[1] ?? match[3];
    const number = match[2] ?? match[4];
    if (number === undefined) {
      continue;
    }
    const ref =
      qualifiedRepository === undefined ||
      qualifiedRepository.toLowerCase() === repository.toLowerCase()
        ? `#${number}`
        : `${qualifiedRepository}#${number}`;
    const key = ref.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      refs.push(ref);
    }
  }

  return refs;
}

function buildReviewCommentItems(
  comments: readonly LiveGitHubReviewComment[],
  limit: number,
): EvidenceItemInput[] {
  return comments.slice(0, limit).map((comment) => {
    const id = `review-comment:${String(comment.id)}`;
    const path = normalizeOptionalString(comment.path);
    const title = path === undefined ? `Review comment ${comment.id}` : `Review comment on ${path}`;
    const item: EvidenceItemInput = {
      kind: "review",
      id,
      title,
    };

    assignOptional(
      item,
      "url",
      normalizeOptionalHttpsUrl(comment.htmlUrl, "reviewComment.htmlUrl"),
    );
    Object.assign(item, prepareEvidenceExcerpt(comment.body ?? undefined));
    return item;
  });
}

function validateLiveInput(input: LiveGitHubLookupInput): void {
  if (!REPOSITORY_NAME_PATTERN.test(input.repository)) {
    throw new LiveGitHubCollectionError(
      "invalid_repository",
      "Live GitHub collector repository must use owner/name format.",
    );
  }

  if (!Number.isInteger(input.pullRequestNumber) || input.pullRequestNumber <= 0) {
    throw new LiveGitHubCollectionError(
      "invalid_pull_request_number",
      "Live GitHub collector pull request number must be a positive integer.",
    );
  }

  validateLimit(input.reviewCommentLimit, "review_comment_limit");
  validateLimit(input.linkedIssueLimit, "linked_issue_limit");
}

function validateLimit(value: number | undefined, code: string): void {
  if (value === undefined) {
    return;
  }

  if (!Number.isInteger(value) || value < 0 || value > 100) {
    throw new LiveGitHubCollectionError(
      code,
      "Live GitHub collector limits must be integers between 0 and 100.",
    );
  }
}

function normalizeRequiredString(value: string | null | undefined, field: string): string {
  const normalized = normalizeOptionalString(value);
  if (normalized === undefined) {
    throw new GitHubEvidenceCollectionError(field, `${field} must be a non-empty string.`);
  }

  return normalized;
}

function normalizeOptionalString(value: string | null | undefined): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized.length === 0 ? undefined : normalized;
}

function normalizeOptionalHttpsUrl(
  value: string | null | undefined,
  field: string,
): string | undefined {
  const normalized = normalizeOptionalString(value);
  if (normalized === undefined) {
    return undefined;
  }

  try {
    const parsed = new URL(normalized);
    if (parsed.protocol !== "https:") {
      throw new GitHubEvidenceCollectionError(field, `${field} must use https.`);
    }
  } catch (error) {
    if (error instanceof GitHubEvidenceCollectionError) {
      throw error;
    }

    throw new GitHubEvidenceCollectionError(field, `${field} must be a valid URL.`);
  }

  return normalized;
}

function normalizeOptionalNonNegativeInteger(value: number | null | undefined): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (!Number.isInteger(value) || value < 0) {
    throw new GitHubEvidenceCollectionError(
      "pullRequest.changedFiles[]",
      "Changed file additions and deletions must be non-negative integers when provided.",
    );
  }

  return value;
}

function dedupeEvidenceItems(items: readonly EvidenceItemInput[]): EvidenceItemInput[] {
  const seen = new Set<string>();
  const deduped: EvidenceItemInput[] = [];

  for (const item of items) {
    const key = `${item.kind}:${item.id}`;
    if (seen.has(key)) {
      continue;
    }

    seen.add(key);
    deduped.push(item);
  }

  return deduped;
}

function assignOptional<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): void {
  if (value !== undefined) {
    target[key] = value;
  }
}
