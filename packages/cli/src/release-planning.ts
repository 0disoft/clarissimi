import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  GitHubApiClientError,
  LiveGitHubCollectionError,
  type GitHubContributorCandidate,
  type LiveGitHubClient,
} from "@clarissimi/github";
import type {
  ContributorIdentity,
  EvidenceRef,
  RecognitionSource,
  ReleasePlanCandidate,
} from "@clarissimi/schemas";

import { getBooleanFlag, type ParsedArgs } from "./args.js";
import { collectCandidateSelections } from "./candidate-discovery.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { pathKey } from "./paths.js";
import {
  describeInventory,
  observeReleaseInventory,
  recognitionStatus,
} from "./release-inventory.js";
import type { ReleaseCollection } from "./release-collection.js";
import type { ReleaseRepository } from "./release-scope.js";
import { RELEASE_PLAN_SCHEMA } from "./saved-release-plan.js";

export const RELEASE_PLAN_COMMAND = "release-plan";
export type PlannedRepository = Awaited<ReturnType<typeof planReleaseRepository>>;

const EXIT_PRIORITY = [
  CLI_EXIT_CODES.writeFailure,
  CLI_EXIT_CODES.invalidLedger,
  CLI_EXIT_CODES.policyRejection,
  CLI_EXIT_CODES.providerFailure,
] as const;

export interface ReleaseActor {
  readonly source: RecognitionSource;
  readonly contributor: ContributorIdentity;
  readonly roles: readonly ("author" | GitHubContributorCandidate["roles"][number])[];
  readonly evidenceRefs: readonly EvidenceRef[];
  readonly candidate: GitHubContributorCandidate | null;
  readonly selectionToken: string;
}

export interface CandidatePlanCheckpoint {
  read(repository: string, pullRequestNumber: number): readonly ReleasePlanCandidate[] | undefined;
  save(
    repository: string,
    pullRequestNumber: number,
    candidates: readonly ReleasePlanCandidate[],
  ): Promise<void>;
}

export function releasePlanReport(
  scopePath: string,
  planPath: string | null,
  repositories: readonly PlannedRepository[],
) {
  const exitCode = releasePlanningExitCode(repositories);
  const report = {
    ok: exitCode === CLI_EXIT_CODES.success,
    command: RELEASE_PLAN_COMMAND,
    schemaVersion: RELEASE_PLAN_SCHEMA,
    scopePath,
    planPath,
    repositories,
    message: `Checked release recognition in ${repositories.length} ${repositories.length === 1 ? "repository" : "repositories"}.`,
  };
  return { report, exitCode };
}

export function releasePlanningExitCode(repositories: readonly PlannedRepository[]): CliExitCode {
  return (
    EXIT_PRIORITY.find((code) => repositories.some((repo) => repo.exitCode === code)) ??
    CLI_EXIT_CODES.success
  );
}

export function renderPlannedRepositories(repositories: readonly PlannedRepository[]) {
  return repositories.flatMap(({ root, repository, ledger, inbox, pullRequests }) => [
    `${repository} (${root}) — ledger ${ledger.status}, inbox ${inbox.status}`,
    ...pullRequests.flatMap(({ pullRequestNumber, status, entries, reason }) => [
      `  PR #${pullRequestNumber}: ${status}${reason === undefined ? "" : ` (${reason})`}`,
      ...entries.map((entry) => {
        const statusLine = `    @${entry.login} (${entry.roles.join(", ")}): ${entry.status}`;
        if (entry.status === "pending_review")
          return `${statusLine} — ${entry.drafts.map(({ filename }) => JSON.stringify(filename)).join(", ")}`;
        return entry.selectionToken === undefined
          ? statusLine
          : `${statusLine} — --candidate ${pullRequestNumber}:${entry.accountId} with --from-plan, or --select ${entry.selectionToken}`;
      }),
    ]),
  ]);
}

export async function planReleaseRepository(
  repo: ReleaseRepository,
  collection: ReleaseCollection,
  checkpoint?: CandidatePlanCheckpoint,
) {
  const inventory = await observeReleaseInventory(repo.root);
  const local = describeInventory(inventory);
  const pullRequests = [];
  for await (const [pullRequestNumber, lookup] of collection.orderedReads(
    repo.pullRequests,
    (number) => readPlanCandidates(repo, number, collection.client, checkpoint),
  )) {
    const { candidates, cached, ...result } = lookup;
    if (!cached && result.status === "complete")
      await checkpoint?.save(repo.repository, pullRequestNumber, candidates);
    pullRequests.push({
      pullRequestNumber,
      ...result,
      entries: candidates.map(({ accountId, login, roles, evidenceRefs, selectionToken }) => {
        const recognition = recognitionStatus(inventory, {
          source: { repository: repo.repository, event: "merged_pull_request", pullRequestNumber },
          contributor: { platform: "github", id: accountId },
        });
        return {
          accountId,
          login,
          roles,
          evidenceRefs,
          ...recognition,
          selectionToken: recognition.status === "unrecorded" ? selectionToken : undefined,
        };
      }),
    });
  }
  return {
    ...repo,
    ...local,
    pullRequests,
    exitCode:
      local.exitCode ||
      (pullRequests.some(({ status }) => status === "unavailable")
        ? CLI_EXIT_CODES.providerFailure
        : CLI_EXIT_CODES.success),
  };
}

const completeCoverage = {
  reviewCommentsUnavailable: false,
  reviewCommentsMayBeOmitted: false,
  linkedIssuesOmitted: false,
  candidateReviewsMayBeOmitted: false,
  candidateIssuesMayBeOmitted: false,
  candidateIssueLookupsUnavailable: 0,
  authorUnavailable: false,
} satisfies NonNullable<Awaited<ReturnType<typeof readReleasePullRequest>>["coverage"]>;

async function readPlanCandidates(
  repo: ReleaseRepository,
  pullRequestNumber: number,
  client: LiveGitHubClient,
  checkpoint?: CandidatePlanCheckpoint,
) {
  const saved = checkpoint?.read(repo.repository, pullRequestNumber);
  if (saved !== undefined)
    return {
      status: "complete" as const,
      coverage: completeCoverage,
      reason: undefined,
      candidates: saved,
      cached: true,
    };
  const { actors, ...result } = await readReleasePullRequest(repo, pullRequestNumber, client);
  const candidates = actors.map(({ contributor, roles, evidenceRefs, selectionToken }) => ({
    accountId: contributor.id,
    login: contributor.login,
    roles,
    evidenceRefs,
    selectionToken,
  }));
  return { ...result, candidates, cached: false };
}

export async function readReleasePullRequest(
  repo: ReleaseRepository,
  number: number,
  client: LiveGitHubClient,
) {
  try {
    const { source, author, candidates, coverage } = await collectCandidateSelections(
      client,
      repo.repository,
      number,
    );
    const actors: ReleaseActor[] = candidates.map((candidate) => ({
      source,
      candidate,
      contributor: candidate.contributor,
      roles: candidate.roles,
      evidenceRefs: candidate.evidenceRefs,
      selectionToken: releaseToken(repo, source, { candidate: candidate.selectionToken }),
    }));
    if (author !== null)
      actors.unshift({
        source,
        contributor: author,
        roles: ["author"],
        candidate: null,
        evidenceRefs: [
          {
            kind: "pull_request",
            id: String(number),
            url: `https://github.com/${repo.repository}/pull/${number}`,
          },
        ],
        selectionToken: releaseToken(repo, source, { author }),
      });
    return {
      status:
        author === null || Object.values(coverage).some(Boolean)
          ? ("partial" as const)
          : ("complete" as const),
      coverage: { ...coverage, authorUnavailable: author === null },
      reason: undefined,
      actors,
    };
  } catch (error) {
    const reason =
      error instanceof GitHubApiClientError || error instanceof LiveGitHubCollectionError
        ? error.code
        : "collection_failed";
    return { status: "unavailable" as const, coverage: null, reason, actors: [] as ReleaseActor[] };
  }
}

export function releaseToken(
  repo: ReleaseRepository,
  source: RecognitionSource,
  identity: { author: ContributorIdentity } | { candidate: string },
) {
  const digest = canonicalJsonSha256({
    schema: RELEASE_PLAN_SCHEMA,
    root: pathKey(repo.root),
    source,
    identity,
  });
  return `${repo.repository}#${source.pullRequestNumber}:${digest}`;
}

export function reportOutput(io: CliIo, args: ParsedArgs, ok: boolean): CliIo {
  return ok || getBooleanFlag(args, "json") ? io : { ...io, stdout: io.stderr };
}
