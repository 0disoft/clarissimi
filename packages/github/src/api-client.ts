import type {
  LiveGitHubActor,
  LiveGitHubClient,
  LiveGitHubPullRequest,
  LiveGitHubPullRequestFile,
  LiveGitHubPullRequestLookup,
  LiveGitHubReviewComment,
  LiveGitHubReview,
  LiveGitHubIssue,
} from "./live.js";
import { isGitHubRepository } from "@clarissimi/schemas";
import {
  MAX_TAG_OBJECTS,
  RELEASE_ASSOCIATION_LIMIT,
  RELEASE_COMPARE_PAGE_SIZE,
  RELEASE_REQUEST_LIMIT,
  RANGE_REQUEST_LIMIT,
  isGitHubTagName,
  type GitHubReleaseClient,
} from "./release-range.js";

const DEFAULT_GITHUB_API_URL = "https://api.github.com";
const DEFAULT_PAGE_SIZE = 100;
const MAX_LIST_PAGES = 10;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

export type GitHubApiClientErrorCode =
  | "invalid_options"
  | "permission_denied"
  | "not_found"
  | "rate_limited"
  | "server_error"
  | "request_failed"
  | "network_error"
  | "timeout"
  | "response_too_large"
  | "unexpected_response";

export interface GitHubApiClientOptions {
  readonly token?: string;
  readonly apiUrl?: string;
  readonly fetch?: typeof fetch;
  readonly timeoutMs?: number;
  readonly maxResponseBytes?: number;
  readonly transientReadRetries?: number;
}

export class GitHubApiClientError extends Error {
  readonly code: GitHubApiClientErrorCode;
  readonly retryable: boolean;

  constructor(code: GitHubApiClientErrorCode, message: string) {
    super(message);
    this.name = "GitHubApiClientError";
    this.code = code;
    this.retryable = isRetryableCode(code);
  }
}

function createReadTransport(options: GitHubApiClientOptions) {
  const apiUrl = normalizeApiUrl(options.apiUrl);
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = positiveIntegerOption(
    options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    "timeoutMs",
  );
  const maxResponseBytes = positiveIntegerOption(
    options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES,
    "maxResponseBytes",
  );
  let retriesRemaining = options.transientReadRetries ?? 0;
  if (!Number.isInteger(retriesRemaining) || retriesRemaining < 0 || retriesRemaining > 3) {
    throw new GitHubApiClientError(
      "invalid_options",
      "Transient read retries must be between 0 and 3.",
    );
  }
  const request = async (url: string, publicOnly = false): Promise<unknown> => {
    const token = publicOnly ? undefined : options.token;
    const read = () => requestJson(fetchImpl, token, url, timeoutMs, maxResponseBytes);
    try {
      return await read();
    } catch (error) {
      if (
        retriesRemaining === 0 ||
        !(error instanceof GitHubApiClientError) ||
        !error.retryable ||
        error.code === "rate_limited"
      )
        throw error;
      retriesRemaining -= 1;
      return read();
    }
  };

  return { apiUrl, request };
}

export function createGitHubApiClient(options: GitHubApiClientOptions = {}): LiveGitHubClient {
  const { apiUrl, request } = createReadTransport(options);
  return {
    async getPullRequest(input: LiveGitHubPullRequestLookup): Promise<LiveGitHubPullRequest> {
      const response = await request(
        `${apiUrl}/repos/${input.repository}/pulls/${input.pullRequestNumber}`,
      );
      return parsePullRequest(response);
    },

    async listPullRequestFiles(
      input: LiveGitHubPullRequestLookup,
      limit = DEFAULT_PAGE_SIZE,
      allowPartial = false,
    ): Promise<readonly LiveGitHubPullRequestFile[]> {
      const response = await requestPaginatedArray(
        request,
        `${apiUrl}/repos/${input.repository}/pulls/${input.pullRequestNumber}/files`,
        "GitHub pull request files response must be an array.",
        limit,
        allowPartial,
      );

      return response.map(parsePullRequestFile);
    },

    async listPullRequestReviewComments(
      input: LiveGitHubPullRequestLookup,
      limit?: number,
    ): Promise<readonly LiveGitHubReviewComment[]> {
      if (limit === 0) return [];
      const response = await requestPaginatedArray(
        request,
        `${apiUrl}/repos/${input.repository}/pulls/${input.pullRequestNumber}/comments`,
        "GitHub pull request review comments response must be an array.",
        limit ?? MAX_LIST_PAGES * DEFAULT_PAGE_SIZE,
        limit !== undefined,
      );

      return response.map(parseReviewComment);
    },
    async listPullRequestReviews(input, limit): Promise<readonly LiveGitHubReview[]> {
      if (limit === 0) return [];
      const response = await requestPaginatedArray(
        request,
        `${apiUrl}/repos/${input.repository}/pulls/${input.pullRequestNumber}/reviews`,
        "GitHub reviews response must be an array.",
        limit,
        true,
      );
      return response.map(parseReview);
    },
    async getIssue(input): Promise<LiveGitHubIssue> {
      const response = await request(
        `${apiUrl}/repos/${input.repository}/issues/${input.issueNumber}`,
        input.publicOnly,
      );
      return parseIssue(response);
    },
  };
}

export function createGitHubReleaseClient(
  options: GitHubApiClientOptions & { readonly rangeBudget?: number } = {},
): GitHubReleaseClient {
  const fetchImpl = options.fetch ?? fetch;
  let requestsRemaining = options.rangeBudget ?? RELEASE_REQUEST_LIMIT;
  if (
    !Number.isSafeInteger(requestsRemaining) ||
    requestsRemaining < 1 ||
    requestsRemaining > RANGE_REQUEST_LIMIT
  )
    throw new GitHubApiClientError("invalid_options", "Invalid release request budget.");
  const { apiUrl, request } = createReadTransport({
    ...options,
    async fetch(input, init) {
      if (requestsRemaining === 0)
        throw new GitHubApiClientError(
          "request_failed",
          "GitHub release request budget exhausted.",
        );
      requestsRemaining -= 1;
      return fetchImpl(input, init);
    },
  });
  const repoUrl = (repository: string) => {
    if (!isGitHubRepository(repository))
      throw new GitHubApiClientError("invalid_options", "Use a GitHub owner/name repository.");
    return `${apiUrl}/repos/${repository}`;
  };
  return {
    async resolveTag(repository, tag) {
      if (!isGitHubTagName(tag))
        throw new GitHubApiClientError("invalid_options", "Use an exact GitHub tag name.");
      const repo = repoUrl(repository);
      const encodedTag = tag.split("/").map(encodeURIComponent).join("/");
      let response = await request(`${repo}/git/ref/tags/${encodedTag}`);
      assertRecord(response, "tag reference");
      if (response.ref !== `refs/tags/${tag}`)
        throw releaseResponseError("GitHub did not return the exact requested tag ref.");
      for (let depth = 0; depth <= MAX_TAG_OBJECTS; depth += 1) {
        assertRecord(response.object, "tag target");
        const sha = releaseCommitSha(response.object.sha);
        if (response.object.type === "commit") return sha;
        if (response.object.type !== "tag" || depth === MAX_TAG_OBJECTS)
          throw releaseResponseError(
            "GitHub tag must resolve to a commit within four tag objects.",
          );
        response = await request(`${repo}/git/tags/${sha}`);
        assertRecord(response, "annotated tag");
        if (response.sha !== sha)
          throw releaseResponseError("GitHub did not return the requested annotated tag.");
      }
      throw releaseResponseError("GitHub tag did not resolve to a commit.");
    },
    async compareCommits(repository, base, head, page) {
      positiveIntegerOption(page, "compare page");
      const range = `${releaseCommitSha(base)}...${releaseCommitSha(head)}`;
      const response = await request(
        `${repoUrl(repository)}/compare/${range}?per_page=${RELEASE_COMPARE_PAGE_SIZE}&page=${page}`,
      );
      assertRecord(response, "commit comparison");
      assertRecord(response.merge_base_commit, "merge base");
      if (!Array.isArray(response.commits) || response.commits.length > RELEASE_COMPARE_PAGE_SIZE)
        throw releaseResponseError("GitHub returned an invalid comparison page.");
      return {
        status: expectString(response.status, "status"),
        mergeBase: releaseCommitSha(response.merge_base_commit.sha),
        total: releaseCount(response.total_commits),
        commits: response.commits.map((commit: unknown) => {
          assertRecord(commit, "comparison commit");
          return releaseCommitSha(commit.sha);
        }),
      };
    },
    async listAssociatedPullRequests(repository, commit) {
      const response = await request(
        `${repoUrl(repository)}/commits/${releaseCommitSha(commit)}/pulls?per_page=${RELEASE_ASSOCIATION_LIMIT + 1}&page=1`,
      );
      if (!Array.isArray(response))
        throw releaseResponseError("GitHub commit associations must be an array.");
      const truncated = response.length > RELEASE_ASSOCIATION_LIMIT;
      const pulls = response.slice(0, RELEASE_ASSOCIATION_LIMIT).map((pull: unknown) => {
        assertRecord(pull, "associated pull request");
        assertRecord(pull.base, "associated pull request base");
        assertRecord(pull.base.repo, "associated pull request base repository");
        const repository = pull.base.repo.full_name;
        const number = releaseCount(pull.number);
        if (!isGitHubRepository(repository) || number === 0)
          throw releaseResponseError("GitHub returned an invalid associated PR identity.");
        const mergedAt = pull.merged_at === null ? null : expectString(pull.merged_at, "merged_at");
        return {
          number,
          repository: repository.toLowerCase(),
          mergeCommit: mergedAt === null ? null : releaseCommitSha(pull.merge_commit_sha),
        };
      });
      return { pulls, truncated };
    },
  };
}

// Drafts require the releases list. The by-tag endpoint only returns published releases.
export async function readGitHubReleaseDraft(
  repository: string,
  tag: string,
  options: GitHubApiClientOptions,
) {
  if (!isGitHubRepository(repository) || !isGitHubTagName(tag))
    throw new GitHubApiClientError("invalid_options", "Invalid release repository or tag.");
  const { apiUrl, request } = createReadTransport(options);
  const url = apiUrl + "/repos/" + repository + "/releases";
  const size = 20;
  let id: number | undefined;
  for (let page = 1; page <= 50; page++) {
    const entries = await request(url + "?per_page=" + size + "&page=" + page);
    if (!Array.isArray(entries) || entries.length > size)
      throw releaseResponseError("Invalid release listing.");
    for (const entry of entries as unknown[]) {
      assertRecord(entry, "release");
      if (entry.tag_name !== tag) continue;
      if (entry.draft !== true || entry.published_at !== null || id !== undefined) return undefined;
      id = positiveIntegerOption(expectNumber(entry.id, "release.id"), "release ID");
      if (!Number.isSafeInteger(id)) throw releaseResponseError("Invalid release ID.");
    }
    if (entries.length < size) break;
    if (page === 50)
      throw releaseResponseError(
        "Release listing reached the page limit before verifying a unique draft.",
      );
  }
  if (id === undefined) return undefined;
  const draft = await request(url + "/" + id);
  assertRecord(draft, "release draft");
  if (
    draft.id !== id ||
    draft.tag_name !== tag ||
    draft.draft !== true ||
    draft.published_at !== null
  )
    return undefined;
  if (draft.body !== null && typeof draft.body !== "string")
    throw releaseResponseError("Expected a release body.");
  return { id, body: draft.body ?? "" };
}

function releaseResponseError(message: string) {
  return new GitHubApiClientError("unexpected_response", message);
}

function releaseCommitSha(value: unknown): string {
  if (typeof value !== "string" || !/^[a-f0-9]{40}$/.test(value))
    throw releaseResponseError("GitHub returned an invalid commit or tag object SHA.");
  return value;
}

function releaseCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw releaseResponseError("GitHub returned an invalid comparison or association count.");
  return value;
}

async function requestPaginatedArray(
  request: (url: string) => Promise<unknown>,
  baseUrl: string,
  invalidResponseMessage: string,
  maxItems = MAX_LIST_PAGES * DEFAULT_PAGE_SIZE,
  partial = false,
): Promise<readonly unknown[]> {
  positiveIntegerOption(maxItems, "listLimit");
  const entries: unknown[] = [];

  for (let page = 1; page <= MAX_LIST_PAGES; page += 1) {
    const pageSize = partial ? Math.min(DEFAULT_PAGE_SIZE, maxItems) : DEFAULT_PAGE_SIZE;
    const response = await request(`${baseUrl}?per_page=${pageSize}&page=${page}`);
    if (!Array.isArray(response)) {
      throw new GitHubApiClientError("unexpected_response", invalidResponseMessage);
    }

    entries.push(...(partial ? response.slice(0, maxItems - entries.length) : response));
    if (partial && entries.length >= maxItems) return entries;
    if (entries.length > maxItems) {
      throw new GitHubApiClientError(
        "response_too_large",
        `GitHub list response exceeded ${maxItems} items.`,
      );
    }
    if (response.length < pageSize) {
      return entries;
    }
  }

  throw new GitHubApiClientError(
    "response_too_large",
    `GitHub list response exceeded ${MAX_LIST_PAGES * DEFAULT_PAGE_SIZE} items.`,
  );
}

async function requestJson(
  fetchImpl: typeof fetch,
  token: string | undefined,
  url: string,
  timeoutMs: number,
  maxResponseBytes: number,
): Promise<unknown> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  const normalizedToken = token?.trim();
  if (normalizedToken !== undefined && normalizedToken.length > 0) {
    headers.Authorization = `Bearer ${normalizedToken}`;
  }

  let failedResponse: Response | undefined;
  try {
    return await withTimeout(timeoutMs, async (signal) => {
      const response = await fetchImpl(url, {
        method: "GET",
        headers,
        signal,
      });
      // Keep HTTP retry semantics if the error body disconnects or times out.
      if (!response.ok) failedResponse = response;
      const text = await readBoundedResponseText(response, maxResponseBytes);
      const body = parseOptionalJson(text);
      if (response.ok) {
        return body;
      }

      throw mapGitHubApiError(response, body);
    });
  } catch (error) {
    if (error instanceof GitHubApiClientError) {
      throw error;
    }
    if (failedResponse !== undefined) throw mapGitHubApiError(failedResponse, undefined);
    if (error instanceof RequestTimeoutError) {
      throw new GitHubApiClientError("timeout", "GitHub API request timed out.");
    }
    throw new GitHubApiClientError("network_error", "GitHub API request failed before a response.");
  }
}

function parsePullRequest(value: unknown): LiveGitHubPullRequest {
  assertRecord(value, "pull request");
  assertRecord(value.user, "pull request user");

  const user: LiveGitHubPullRequest["user"] = {
    id: expectStringOrNumber(value.user.id, "user.id"),
    login: expectString(value.user.login, "user.login"),
  };
  assignOptional(
    user,
    "htmlUrl",
    expectOptionalNullableString(value.user.html_url, "user.html_url"),
  );
  assignOptional(user, "kind", parseGitHubActorKind(value.user.type, "user.type"));

  const pullRequest: LiveGitHubPullRequest = {
    number: expectNumber(value.number, "number"),
    title: expectString(value.title, "title"),
    htmlUrl: expectString(value.html_url, "html_url"),
    user,
    labels: parseLabels(value.labels),
  };

  assignOptional(pullRequest, "body", expectOptionalNullableText(value.body, "body"));
  assignOptional(
    pullRequest,
    "mergedAt",
    expectOptionalNullableString(value.merged_at, "merged_at"),
  );
  assignOptional(
    pullRequest,
    "mergeCommitSha",
    expectOptionalNullableString(value.merge_commit_sha, "merge_commit_sha"),
  );

  return pullRequest;
}

function parsePullRequestFile(value: unknown): LiveGitHubPullRequestFile {
  assertRecord(value, "pull request file");

  const file: LiveGitHubPullRequestFile = {
    filename: expectString(value.filename, "filename"),
  };

  assignOptional(file, "status", expectOptionalNullableString(value.status, "status"));
  assignOptional(file, "additions", expectOptionalNullableNumber(value.additions, "additions"));
  assignOptional(file, "deletions", expectOptionalNullableNumber(value.deletions, "deletions"));
  assignOptional(file, "patch", expectOptionalNullableString(value.patch, "patch"));
  return file;
}

function parseReviewComment(value: unknown): LiveGitHubReviewComment {
  assertRecord(value, "review comment");
  const comment: LiveGitHubReviewComment = {
    id: expectStringOrNumber(value.id, "id"),
  };

  assignOptional(comment, "body", expectOptionalNullableText(value.body, "body"));
  assignOptional(comment, "htmlUrl", expectOptionalNullableString(value.html_url, "html_url"));
  assignOptional(comment, "path", expectOptionalNullableString(value.path, "path"));
  assignOptional(comment, "diffHunk", expectOptionalNullableString(value.diff_hunk, "diff_hunk"));

  if (isRecord(value.user)) {
    const user: LiveGitHubActor = {
      id: expectStringOrNumber(value.user.id, "user.id"),
      login: expectString(value.user.login, "user.login"),
    };
    assignOptional(
      user,
      "htmlUrl",
      expectOptionalNullableString(value.user.html_url, "user.html_url"),
    );
    assignOptional(user, "kind", parseGitHubActorKind(value.user.type, "user.type"));
    assignOptional(comment, "user", user);
  }

  return comment;
}

function parseReview(value: unknown): LiveGitHubReview {
  assertRecord(value, "review");
  const state = expectString(value.state, "review.state");
  if (!["APPROVED", "CHANGES_REQUESTED", "COMMENTED", "DISMISSED", "PENDING"].includes(state)) {
    throw new GitHubApiClientError("unexpected_response", "Unexpected review state.");
  }
  const review: LiveGitHubReview = { id: expectStringOrNumber(value.id, "review.id"), state };
  assignOptional(review, "body", expectOptionalNullableText(value.body, "review.body"));
  assignOptional(
    review,
    "htmlUrl",
    expectOptionalNullableString(value.html_url, "review.html_url"),
  );
  if (isRecord(value.user)) assignOptional(review, "user", parseActor(value.user));
  return review;
}

function parseIssue(value: unknown): LiveGitHubIssue {
  assertRecord(value, "issue");
  const issue: LiveGitHubIssue = {
    number: expectNumber(value.number, "issue.number"),
    title: expectString(value.title, "issue.title"),
    htmlUrl: expectString(value.html_url, "issue.html_url"),
    isPullRequest: isRecord(value.pull_request),
  };
  assignOptional(issue, "body", expectOptionalNullableText(value.body, "issue.body"));
  if (isRecord(value.user)) assignOptional(issue, "user", parseActor(value.user));
  return issue;
}

function parseActor(value: Record<string, unknown>): LiveGitHubActor {
  const actor: LiveGitHubActor = {
    id: expectStringOrNumber(value.id, "user.id"),
    login: expectString(value.login, "user.login"),
  };
  assignOptional(actor, "htmlUrl", expectOptionalNullableString(value.html_url, "user.html_url"));
  assignOptional(actor, "kind", parseGitHubActorKind(value.type, "user.type"));
  return actor;
}

function parseGitHubActorKind(value: unknown, path: string): LiveGitHubActor["kind"] {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (value === "Bot") {
    return "bot";
  }

  if (value === "User" || value === "Organization") {
    return "human";
  }

  throw new GitHubApiClientError(
    "unexpected_response",
    `${path} must be Bot, User, or Organization.`,
  );
}

function parseLabels(value: unknown): readonly { readonly name: string }[] {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new GitHubApiClientError("unexpected_response", "Pull request labels must be an array.");
  }

  return value.map((entry) => {
    assertRecord(entry, "label");
    return {
      name: expectString(entry.name, "label.name"),
    };
  });
}

function mapGitHubApiError(response: Response, body: unknown): GitHubApiClientError {
  const status = response.status;
  // The body may contain private diagnostics; use it only for classification.
  const message = githubMessage(body);
  if (
    status === 429 ||
    (status === 403 &&
      (response.headers?.get?.("x-ratelimit-remaining") === "0" ||
        Boolean(response.headers?.get?.("retry-after")?.trim()) ||
        /\bsecondary rate limit\b/i.test(message)))
  ) {
    return new GitHubApiClientError(
      "rate_limited",
      `GitHub API rate limit exceeded (HTTP ${status}). Retry after the rate limit resets.`,
    );
  }

  if (status === 401 || status === 403) {
    return new GitHubApiClientError(
      "permission_denied",
      `GitHub API permission denied (HTTP ${status}). Check token permissions and repository access.`,
    );
  }

  if (status === 404) {
    return new GitHubApiClientError(
      "not_found",
      `GitHub API resource not found (HTTP ${status}). Check the repository and resource number.`,
    );
  }

  if (status >= 500) {
    return new GitHubApiClientError(
      "server_error",
      `GitHub API server error (HTTP ${status}). Retry later.`,
    );
  }

  return new GitHubApiClientError(
    "request_failed",
    `GitHub API request rejected (HTTP ${status}). Check request parameters.`,
  );
}

async function readBoundedResponseText(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers?.get?.("content-length");
  if (contentLength !== null && contentLength !== undefined) {
    const declaredBytes = Number(contentLength);
    if (Number.isFinite(declaredBytes) && declaredBytes > maxBytes) {
      void response.body?.cancel().catch(() => {});
      throw new GitHubApiClientError(
        "response_too_large",
        `GitHub API response exceeded ${maxBytes} bytes.`,
      );
    }
  }

  if (response.body === null || response.body === undefined) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new GitHubApiClientError(
        "response_too_large",
        `GitHub API response exceeded ${maxBytes} bytes.`,
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        return text + decoder.decode();
      }
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        void reader.cancel().catch(() => {});
        throw new GitHubApiClientError(
          "response_too_large",
          `GitHub API response exceeded ${maxBytes} bytes.`,
        );
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
}

async function withTimeout<T>(
  timeoutMs: number,
  task: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RequestTimeoutError());
    }, timeoutMs);
  });
  try {
    return await Promise.race([task(controller.signal), timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

class RequestTimeoutError extends Error {}

function positiveIntegerOption(value: number, name: string): number {
  if (!Number.isInteger(value) || value <= 0) {
    throw new GitHubApiClientError(
      "invalid_options",
      `GitHub API client ${name} must be a positive integer.`,
    );
  }
  return value;
}

function isRetryableCode(code: GitHubApiClientErrorCode): boolean {
  return ["rate_limited", "server_error", "network_error", "timeout"].includes(code);
}

function normalizeApiUrl(value: string | undefined): string {
  const normalized = value?.trim().replace(/\/+$/g, "");
  if (normalized === undefined || normalized.length === 0) {
    return DEFAULT_GITHUB_API_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(normalized);
  } catch {
    throw new GitHubApiClientError(
      "invalid_options",
      "GitHub API URL must be a valid HTTPS base URL.",
    );
  }
  if (
    parsed.protocol !== "https:" ||
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== ""
  ) {
    throw new GitHubApiClientError(
      "invalid_options",
      "GitHub API URL must use HTTPS and must not include credentials, a query, or a fragment.",
    );
  }

  return parsed.href.replace(/\/+$/g, "");
}

function parseOptionalJson(text: string): unknown {
  if (text.trim().length === 0) {
    return {};
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return {
      message: text,
    };
  }
}

function githubMessage(value: unknown): string {
  if (isRecord(value) && typeof value.message === "string") {
    return value.message;
  }

  return "GitHub API request failed.";
}

function expectString(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new GitHubApiClientError(
      "unexpected_response",
      `GitHub API response field ${field} must be a non-empty string.`,
    );
  }

  return value;
}

function expectOptionalNullableString(value: unknown, field: string): string | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  return expectString(value, field);
}

function expectOptionalNullableText(value: unknown, field: string): string | null | undefined {
  return typeof value === "string" ? value : expectOptionalNullableString(value, field);
}

function expectNumber(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) {
    throw new GitHubApiClientError(
      "unexpected_response",
      `GitHub API response field ${field} must be an integer.`,
    );
  }

  return value;
}

function expectOptionalNullableNumber(value: unknown, field: string): number | null | undefined {
  if (value === undefined || value === null) {
    return value;
  }

  return expectNumber(value, field);
}

function expectStringOrNumber(value: unknown, field: string): string | number {
  if (typeof value !== "string" && typeof value !== "number") {
    throw new GitHubApiClientError(
      "unexpected_response",
      `GitHub API response field ${field} must be a string or number.`,
    );
  }

  return value;
}

function assertRecord(value: unknown, name: string): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    throw new GitHubApiClientError(
      "unexpected_response",
      `GitHub API ${name} response must be an object.`,
    );
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
