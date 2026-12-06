import { extname, join } from "node:path";

import { canonicalJsonSha256 } from "@clarissimi/core";
import {
  collectLiveMergedPullRequestEvidence,
  GitHubApiClientError,
  LiveGitHubCollectionError,
  type GitHubContributorCandidate,
  type LiveGitHubClient,
} from "@clarissimi/github";
import {
  CONTRIBUTIONS_JSONL_PATH,
  DRAFTS_DIR_PATH,
  RendererValidationError,
  draftReviewFilename,
  renderDraftReviewJson,
  renderPrettyJson,
} from "@clarissimi/renderers";
import type { ContributorIdentity, EvidenceRef, RecognitionSource } from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { collectCandidateSelections, createCandidateGitHubClient } from "./candidate-discovery.js";
import { prepareCandidateDraft, writeCandidateDrafts } from "./candidate-drafts.js";
import { validateConfigFile } from "./config.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { recognizeCollectedEvidence } from "./fixture.js";
import { canonicalFilePath, writeTextFileExclusive, type CliIo } from "./io.js";
import { withLedgerOutputLocks } from "./ledger.js";
import { MAX_LIVE_PULL_REQUESTS } from "./live-pull-requests.js";
import { classifyRecognitionFailure, writeFailure, writeOutput } from "./output.js";
import { pathKey } from "./paths.js";
import { createRecognitionProvider, recognitionProviderSettings } from "./provider.js";
import {
  describeInventory,
  observeReleaseInventory,
  readReleaseInventory,
  recognitionStatus,
} from "./release-inventory.js";
import {
  isWithinDirectory,
  readReleaseScope,
  releaseOutputPath,
  type ReleaseRepository,
} from "./release-scope.js";

const COMMAND = "release-plan";
const SCHEMA = "clarissimi.release-plan/v1";
const RECHECK_MESSAGE =
  "A selection is no longer eligible. Refresh the release plan and review the current recognition status before staging.";
const EXIT_PRIORITY = [
  CLI_EXIT_CODES.writeFailure,
  CLI_EXIT_CODES.invalidLedger,
  CLI_EXIT_CODES.policyRejection,
  CLI_EXIT_CODES.providerFailure,
] as const;

interface ReleaseActor {
  readonly source: RecognitionSource;
  readonly contributor: ContributorIdentity;
  readonly roles: readonly ("author" | GitHubContributorCandidate["roles"][number])[];
  readonly evidenceRefs: readonly EvidenceRef[];
  readonly candidate: GitHubContributorCandidate | null;
  readonly selectionToken: string;
}

class ReleaseSelectionChangedError extends Error {}

export async function runReleasePlan(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const scope = await readReleaseScope(args, io, true);
  const selections = getRepeatedStringFlag(args, "select");
  const out = getStringFlag(args, "out");
  if (selections.length > 0 && out !== undefined)
    throw new CliUsageError("Use --out for planning or --select for staging.");
  if (out !== undefined && extname(out).toLowerCase() !== ".json")
    throw new CliUsageError("Save a release plan to a .json file.");
  const client = createCandidateGitHubClient(io);
  if (selections.length > 0)
    return stageReleaseSelection(args, io, scope.repositories, client, selections);

  try {
    const planPath = out === undefined ? null : await releaseOutputPath(out, io, scope);
    const repositories: Awaited<ReturnType<typeof planReleaseRepository>>[] = [];
    for (const repo of scope.repositories) {
      repositories.push(await planReleaseRepository(repo, client));
    }
    const exitCode =
      EXIT_PRIORITY.find((code) => repositories.some((repo) => repo.exitCode === code)) ??
      CLI_EXIT_CODES.success;
    const report = {
      ok: exitCode === CLI_EXIT_CODES.success,
      command: COMMAND,
      schemaVersion: SCHEMA,
      scopePath: scope.scopePath,
      planPath,
      repositories,
      message: `Checked release recognition in ${repositories.length} ${repositories.length === 1 ? "repository" : "repositories"}.`,
    };
    if (planPath !== null) await writeTextFileExclusive(planPath, renderPrettyJson(report));
    writeOutput(reportOutput(io, args, report.ok), args, report, [
      ...(planPath === null ? [] : [`Saved release plan: ${planPath}`]),
      ...repositories.flatMap(({ root, repository, ledger, inbox, pullRequests }) => [
        `${repository} (${root}) — ledger ${ledger.status}, inbox ${inbox.status}`,
        ...pullRequests.flatMap(({ pullRequestNumber, status, entries, reason }) => [
          `  PR #${pullRequestNumber}: ${status}${reason === undefined ? "" : ` (${reason})`}`,
          ...entries.map(
            ({ login, roles, status: entryStatus, selectionToken }) =>
              `    @${login} (${roles.join(", ")}): ${entryStatus}${selectionToken === undefined ? "" : ` — --select ${selectionToken}`}`,
          ),
        ]),
      ]),
    ]);
    return exitCode;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function planReleaseRepository(repo: ReleaseRepository, client: LiveGitHubClient) {
  const inventory = await observeReleaseInventory(repo.root);
  const local = describeInventory(inventory);
  const pullRequests = [];
  for (const pullRequestNumber of repo.pullRequests) {
    const { actors, ...result } = await readReleasePullRequest(repo, pullRequestNumber, client);
    pullRequests.push({
      pullRequestNumber,
      ...result,
      entries: actors.map((actor) => {
        const {
          contributor: { id, login },
          roles,
          evidenceRefs,
          selectionToken,
        } = actor;
        const recognition = recognitionStatus(inventory, actor);
        return {
          accountId: id,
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

async function readReleasePullRequest(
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

async function stageReleaseSelection(
  args: ParsedArgs,
  io: CliIo,
  repositories: readonly ReleaseRepository[],
  client: LiveGitHubClient,
  selections: readonly string[],
): Promise<CliExitCode> {
  const { repo, numbers } = selectedPullRequests(repositories, selections);
  const stagedDraftPaths: string[] = [];
  let writing = false;
  try {
    const inventory = await observeReleaseInventory(repo.root);
    const available = new Map<string, ReleaseActor>();
    for (const number of numbers) {
      const { actors } = await readReleasePullRequest(repo, number, client);
      for (const actor of actors) available.set(actor.selectionToken, actor);
    }
    const selected = selections.map((token) => {
      const actor = available.get(token);
      if (actor === undefined || recognitionStatus(inventory, actor).status !== "unrecorded")
        throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
      return actor;
    });

    const inbox = await canonicalFilePath(join(repo.root, DRAFTS_DIR_PATH));
    if (!isWithinDirectory(repo.root, inbox) || pathKey(repo.root) === pathKey(inbox))
      throw new CliUsageError(
        "Release staging requires the standard inbox within the selected checkout.",
      );
    const drafts = await prepareReleaseDrafts(repo, client, selected, inbox, args, io);
    writing = true;
    await withLedgerOutputLocks(
      join(repo.root, CONTRIBUTIONS_JSONL_PATH),
      undefined,
      async (read) => {
        const current = await readReleaseInventory(repo.root, read);
        if (
          selected.some((actor) => recognitionStatus(current, actor).status !== "unrecorded") ||
          pathKey(await canonicalFilePath(join(repo.root, DRAFTS_DIR_PATH))) !== pathKey(inbox)
        )
          throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
        await writeCandidateDrafts(drafts, stagedDraftPaths);
      },
    );
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        repository: repo.repository,
        root: repo.root,
        stagedDraftPaths,
        message: "Selected release drafts staged. Review the inbox before approval.",
      },
      stagedDraftPaths,
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    if (error instanceof ReleaseSelectionChangedError) {
      writeOutput(reportOutput(io, args, false), args, {
        ok: false,
        command: COMMAND,
        code: "selection_changed",
        stagedDraftPaths,
        message: error.message,
      });
      return CLI_EXIT_CODES.policyRejection;
    }
    if (stagedDraftPaths.length === 0) writeFailure(io, args, COMMAND, error);
    else
      writeOutput(
        reportOutput(io, args, false),
        args,
        {
          ok: false,
          command: COMMAND,
          stagedDraftPaths,
          message:
            "Release staging stopped. Listed drafts were saved and existing files were preserved.",
        },
        stagedDraftPaths,
      );
    if (writing && error instanceof RendererValidationError) return CLI_EXIT_CODES.invalidLedger;
    return writing ? CLI_EXIT_CODES.writeFailure : classifyRecognitionFailure(error);
  }
}

function selectedPullRequests(
  repositories: readonly ReleaseRepository[],
  selections: readonly string[],
) {
  if (selections.length > MAX_LIVE_PULL_REQUESTS || new Set(selections).size !== selections.length)
    throw new CliUsageError("Select up to 25 distinct release tokens.");
  const selected = selections.map((token) => {
    const parts = /^([^#]+)#([1-9]\d*):[a-f0-9]{64}$/.exec(token);
    const repo = repositories.find(({ repository }) => repository === parts?.[1]);
    const number = Number(parts?.[2]);
    if (repo === undefined || !repo.pullRequests.includes(number))
      throw new CliUsageError("Select release tokens for PRs in the supplied scope.");
    return { repo, number };
  });
  const repo = selected[0]!.repo;
  if (selected.some((selection) => selection.repo !== repo))
    throw new CliUsageError("Stage release selections for one local repository per invocation.");
  return { repo, numbers: [...new Set(selected.map(({ number }) => number))] };
}

async function prepareReleaseDrafts(
  repo: ReleaseRepository,
  client: LiveGitHubClient,
  actors: readonly ReleaseActor[],
  inbox: string,
  args: ParsedArgs,
  io: CliIo,
) {
  const drafts: { path: string; content: string }[] = [];
  let provider: ReturnType<typeof createRecognitionProvider> | undefined;
  for (const actor of actors) {
    if (actor.candidate !== null) {
      const { filename, content } = prepareCandidateDraft(actor.candidate, actor.source);
      drafts.push({ path: join(inbox, filename), content });
      continue;
    }
    const collected = await collectLiveMergedPullRequestEvidence({
      client,
      repository: repo.repository,
      pullRequestNumber: actor.source.pullRequestNumber,
      collectContributorCandidates: true,
    });
    if (
      releaseToken(repo, collected.evidence.source, { author: collected.contributor }) !==
      actor.selectionToken
    )
      throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
    if (provider === undefined) {
      const { config } = await validateConfigFile(repo.root, undefined, { allowTypeScript: false });
      provider = createRecognitionProvider(recognitionProviderSettings(args, config), io);
    }
    const { assessment } = await recognizeCollectedEvidence(collected, "live-github", provider);
    if (
      releaseToken(repo, assessment.source, { author: assessment.contributor }) !==
      actor.selectionToken
    )
      throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
    drafts.push({
      path: join(inbox, draftReviewFilename(assessment)),
      content: renderDraftReviewJson(assessment),
    });
  }
  return drafts;
}

function releaseToken(
  repo: ReleaseRepository,
  source: RecognitionSource,
  identity: { author: ContributorIdentity } | { candidate: string },
) {
  const digest = canonicalJsonSha256({
    schema: SCHEMA,
    root: pathKey(repo.root),
    source,
    identity,
  });
  return `${repo.repository}#${source.pullRequestNumber}:${digest}`;
}

function reportOutput(io: CliIo, args: ParsedArgs, ok: boolean): CliIo {
  return ok || getBooleanFlag(args, "json") ? io : { ...io, stdout: io.stderr };
}
