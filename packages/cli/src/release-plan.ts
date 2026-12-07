import { extname, join } from "node:path";

import { collectLiveMergedPullRequestEvidence, type LiveGitHubClient } from "@clarissimi/github";
import {
  CONTRIBUTIONS_JSONL_PATH,
  DRAFTS_DIR_PATH,
  RendererValidationError,
  draftReviewFilename,
  renderDraftReviewJson,
  renderPrettyJson,
  toDraftReviewRecord,
} from "@clarissimi/renderers";
import type { ContributionAssessment } from "@clarissimi/schemas";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { createCandidateGitHubClient } from "./candidate-discovery.js";
import {
  candidateDraftFilename,
  prepareCandidateDraft,
  writeCandidateDrafts,
} from "./candidate-drafts.js";
import { validateConfigFile } from "./config.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { recognizeCollectedEvidence } from "./fixture.js";
import { canonicalFilePath, resolveFromCwd, writeTextFileExclusive, type CliIo } from "./io.js";
import { withLedgerOutputLocks } from "./ledger.js";
import { MAX_LIVE_PULL_REQUESTS } from "./live-pull-requests.js";
import { classifyRecognitionFailure, writeFailure, writeOutput } from "./output.js";
import { pathKey, pathsReferToSameFile } from "./paths.js";
import {
  MAX_DRAFT_BYTES,
  contentSha256,
  parseProgressJson,
  readRegularFile,
} from "./progress-files.js";
import { createRecognitionProvider, recognitionProviderSettings } from "./provider.js";
import {
  observeReleaseInventory,
  readReleaseInventory,
  recognitionStatus,
} from "./release-inventory.js";
import { runConfirmedReleasePlan } from "./release-plan-confirmed.js";
import {
  RELEASE_PLAN_COMMAND as COMMAND,
  planReleaseRepository,
  readReleasePullRequest,
  releasePlanReport,
  releaseToken,
  renderPlannedRepositories,
  reportOutput,
  type PlannedRepository,
  type ReleaseActor,
} from "./release-planning.js";
import {
  ReleaseProgressWriteError,
  withReleaseProgress,
  type ReleaseDraftReceipt,
  type ReleaseProgress,
  type ReleaseProgressSelection,
} from "./release-progress.js";
import {
  isWithinDirectory,
  readReleaseScope,
  releaseOutputPath,
  type ReleaseRepository,
} from "./release-scope.js";
import { readSavedReleaseSelections, type ReleaseSelection } from "./saved-release-plan.js";

const RECHECK_MESSAGE =
  "A selection is no longer eligible. Refresh the release plan and review the current recognition status before staging.";

class ReleaseSelectionChangedError extends Error {}

type ReleaseScope = Awaited<ReturnType<typeof readReleaseScope>>;
type Inventory = Awaited<ReturnType<typeof observeReleaseInventory>>;

interface ReleaseProgressOptions {
  readonly path: string;
  readonly resume: boolean;
  readonly retryProvider: boolean;
}

export async function runReleasePlan(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const confirmed = getRepeatedStringFlag(args, "confirmed");
  if (confirmed.length > 0) return runConfirmedReleasePlan(args, io, confirmed);
  if (getStringFlag(args, "plan-progress") !== undefined)
    throw new CliUsageError("--plan-progress requires --confirmed.");
  if (getStringFlag(args, "out-dir") !== undefined || getStringFlag(args, "batch") !== undefined)
    throw new CliUsageError("--out-dir and --batch require --confirmed.");
  const scope = await readReleaseScope(args, io, true);
  const tokens = getRepeatedStringFlag(args, "select");
  const fromPlan = getStringFlag(args, "from-plan");
  const repository = getStringFlag(args, "repo");
  const candidates = getRepeatedStringFlag(args, "candidate");
  const out = getStringFlag(args, "out");
  if (fromPlan === undefined && (repository !== undefined || candidates.length > 0))
    throw new CliUsageError("--repo and --candidate require --from-plan.");
  if (fromPlan !== undefined && (out !== undefined || tokens.length > 0))
    throw new CliUsageError("Use --from-plan without --out or --select.");
  if (tokens.length > 0 && out !== undefined)
    throw new CliUsageError("Use --out for planning or --select for staging.");
  if (out !== undefined && extname(out).toLowerCase() !== ".json")
    throw new CliUsageError("Save a release plan to a .json file.");
  const selections =
    fromPlan === undefined
      ? tokens.map((token) => ({ token }))
      : await readSavedReleaseSelections(
          resolveFromCwd(io.cwd, fromPlan),
          scope,
          repository,
          candidates,
        );
  const progressPath = getStringFlag(args, "progress");
  const resume = getBooleanFlag(args, "resume");
  const retryProvider = getBooleanFlag(args, "retry-provider");
  if (resume && progressPath === undefined)
    throw new CliUsageError("--resume requires --progress.");
  if (retryProvider && !resume) throw new CliUsageError("--retry-provider requires --resume.");
  if (progressPath !== undefined && selections.length === 0)
    throw new CliUsageError("--progress requires release selections to stage.");
  const progress =
    progressPath === undefined
      ? undefined
      : {
          path: await resolveProgressPath(progressPath, io, scope, fromPlan),
          resume,
          retryProvider,
        };
  const client = createCandidateGitHubClient(io, selections.length > 0);
  if (selections.length > 0)
    return stageReleaseSelection(args, io, scope, client, selections, progress);

  try {
    const planPath = out === undefined ? null : await releaseOutputPath(out, io, scope);
    const repositories: PlannedRepository[] = [];
    for (const repo of scope.repositories) {
      repositories.push(await planReleaseRepository(repo, client));
    }
    const { report, exitCode } = releasePlanReport(scope.scopePath, planPath, repositories);
    if (planPath !== null) await writeTextFileExclusive(planPath, renderPrettyJson(report));
    writeOutput(reportOutput(io, args, report.ok), args, report, [
      ...(planPath === null ? [] : [`Saved release plan: ${planPath}`]),
      ...renderPlannedRepositories(repositories),
    ]);
    return exitCode;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, COMMAND, error);
    return CLI_EXIT_CODES.writeFailure;
  }
}

async function stageReleaseSelection(
  args: ParsedArgs,
  io: CliIo,
  scope: ReleaseScope,
  client: LiveGitHubClient,
  selections: readonly ReleaseSelection[],
  progress: ReleaseProgressOptions | undefined,
): Promise<CliExitCode> {
  const { repo, targets } = selectedPullRequests(scope.repositories, selections);
  const stagedDraftPaths: string[] = [];
  const reusedDraftPaths: string[] = [];
  let writing = false;
  try {
    const findActor = releaseActorLookup(repo, client);
    const inbox = await canonicalFilePath(join(repo.root, DRAFTS_DIR_PATH));
    if (!isWithinDirectory(repo.root, inbox) || pathKey(repo.root) === pathKey(inbox))
      throw new CliUsageError(
        "Release staging requires the standard inbox within the selected checkout.",
      );
    const prepare = releaseDraftPreparer(repo, client, args, io);
    const stage = async (
      actors: readonly ReleaseActor[],
      drafts: readonly { path: string; content: string }[],
    ) => {
      writing = true;
      await withLedgerOutputLocks(
        join(repo.root, CONTRIBUTIONS_JSONL_PATH),
        undefined,
        async (read) => {
          const current = await readReleaseInventory(repo.root, read);
          if (
            actors.some((actor) => recognitionStatus(current, actor).status !== "unrecorded") ||
            pathKey(await canonicalFilePath(join(repo.root, DRAFTS_DIR_PATH))) !== pathKey(inbox)
          )
            throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
          await writeCandidateDrafts(drafts, stagedDraftPaths);
        },
      );
      writing = false;
    };
    if (progress === undefined) {
      const inventory = await observeReleaseInventory(repo.root);
      const actors = await findActor(targets, inventory);
      const drafts = [];
      for (const actor of actors) {
        const { filename, content } = await prepare(actor);
        drafts.push({ path: join(inbox, filename), content });
      }
      await stage(actors, drafts);
    } else {
      await withReleaseProgress(
        progress.path,
        {
          scopePath: scope.scopePath,
          repository: repo.repository,
          root: repo.root,
          inbox,
          selections: targets,
        },
        progress.resume,
        (journal) =>
          stageReleaseWithProgress({
            repo,
            inbox,
            targets,
            journal,
            retryProvider: progress.retryProvider,
            findActor,
            prepare,
            stage,
            stagedDraftPaths,
            reusedDraftPaths,
          }),
      );
    }
    const progressResult =
      progress === undefined ? {} : { progressFile: progress.path, reusedDraftPaths };
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        repository: repo.repository,
        root: repo.root,
        stagedDraftPaths,
        ...progressResult,
        message: "Selected release drafts staged. Review the inbox before approval.",
      },
      progress === undefined
        ? stagedDraftPaths
        : [
            ...stagedDraftPaths,
            `Verified existing drafts: ${reusedDraftPaths.length}`,
            `Release progress: ${progress.path}`,
          ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    const progressResult =
      progress === undefined ? {} : { progressFile: progress.path, reusedDraftPaths };
    if (error instanceof ReleaseSelectionChangedError) {
      writeOutput(reportOutput(io, args, false), args, {
        ok: false,
        command: COMMAND,
        code: "selection_changed",
        stagedDraftPaths,
        ...progressResult,
        message: error.message,
      });
      return CLI_EXIT_CODES.policyRejection;
    }
    if (stagedDraftPaths.length === 0 && progress === undefined)
      writeFailure(io, args, COMMAND, error);
    else
      writeOutput(
        reportOutput(io, args, false),
        args,
        {
          ok: false,
          command: COMMAND,
          stagedDraftPaths,
          ...progressResult,
          message:
            progress === undefined
              ? "Release staging stopped. Listed drafts were saved and existing files were preserved."
              : error instanceof Error
                ? error.message
                : "Release staging stopped.",
        },
        stagedDraftPaths,
      );
    if (writing && error instanceof RendererValidationError) return CLI_EXIT_CODES.invalidLedger;
    return writing || error instanceof ReleaseProgressWriteError
      ? CLI_EXIT_CODES.writeFailure
      : classifyRecognitionFailure(error);
  }
}

function selectedPullRequests(
  repositories: readonly ReleaseRepository[],
  selections: readonly ReleaseSelection[],
) {
  if (
    selections.length > MAX_LIVE_PULL_REQUESTS ||
    new Set(selections.map(({ token }) => token)).size !== selections.length
  )
    throw new CliUsageError("Select up to 25 distinct release tokens.");
  const selected = selections.map((selection) => {
    const parts = /^([^#]+)#([1-9]\d*):[a-f0-9]{64}$/.exec(selection.token);
    const repo = repositories.find(({ repository }) => repository === parts?.[1]);
    const number = Number(parts?.[2]);
    if (repo === undefined || !repo.pullRequests.includes(number))
      throw new CliUsageError("Select release tokens for PRs in the supplied scope.");
    return { repo, target: { ...selection, number } };
  });
  const repo = selected[0]!.repo;
  if (selected.some((selection) => selection.repo !== repo))
    throw new CliUsageError("Stage release selections for one local repository per invocation.");
  return { repo, targets: selected.map(({ target }) => target) };
}

function releaseActorLookup(repo: ReleaseRepository, client: LiveGitHubClient) {
  const available = new Map<number, Map<string, ReleaseActor>>();
  return async (targets: readonly ReleaseProgressSelection[], inventory: Inventory) => {
    for (const { number } of targets) {
      if (available.has(number)) continue;
      const { actors } = await readReleasePullRequest(repo, number, client);
      available.set(number, new Map(actors.map((actor) => [actor.selectionToken, actor])));
    }
    return targets.map(({ token, number, accountId }) => {
      const actor = available.get(number)?.get(token);
      if (
        actor === undefined ||
        (accountId !== undefined && actor.contributor.id !== accountId) ||
        recognitionStatus(inventory, actor).status !== "unrecorded"
      )
        throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
      return actor;
    });
  };
}

function releaseDraftPreparer(
  repo: ReleaseRepository,
  client: LiveGitHubClient,
  args: ParsedArgs,
  io: CliIo,
) {
  let configured:
    | {
        provider: ReturnType<typeof createRecognitionProvider>;
        fingerprint: string;
      }
    | undefined;
  return async (actor: ReleaseActor, beforeProvider?: (fingerprint: string) => Promise<void>) => {
    if (actor.candidate !== null) return prepareCandidateDraft(actor.candidate, actor.source);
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
    if (configured === undefined) {
      const { config } = await validateConfigFile(repo.root, undefined, { allowTypeScript: false });
      const settings = recognitionProviderSettings(args, config);
      configured = {
        provider: createRecognitionProvider(settings, io),
        fingerprint: contentSha256(JSON.stringify(settings)),
      };
    }
    const { provider, fingerprint } = configured;
    const { assessment } = await recognizeCollectedEvidence(
      collected,
      "live-github",
      beforeProvider === undefined
        ? provider
        : {
            id: provider.id,
            async createAssessment(input) {
              await beforeProvider(fingerprint);
              return provider.createAssessment(input);
            },
          },
    );
    if (
      releaseToken(repo, assessment.source, { author: assessment.contributor }) !==
      actor.selectionToken
    )
      throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
    return {
      filename: draftReviewFilename(assessment),
      content: renderDraftReviewJson(assessment),
    };
  };
}

async function stageReleaseWithProgress(options: {
  readonly repo: ReleaseRepository;
  readonly inbox: string;
  readonly targets: readonly ReleaseProgressSelection[];
  readonly journal: ReleaseProgress;
  readonly retryProvider: boolean;
  readonly findActor: ReturnType<typeof releaseActorLookup>;
  readonly prepare: ReturnType<typeof releaseDraftPreparer>;
  readonly stage: (
    actors: readonly ReleaseActor[],
    drafts: readonly { path: string; content: string }[],
  ) => Promise<void>;
  readonly stagedDraftPaths: string[];
  readonly reusedDraftPaths: string[];
}) {
  const { repo, inbox, targets, journal, stagedDraftPaths, reusedDraftPaths } = options;
  let inventory: Inventory | undefined;
  for (const [index, target] of targets.entries()) {
    const entry = journal.entries[index]!;
    if (entry.status === "ready" || entry.status === "staged") {
      const path = join(inbox, entry.filename);
      if (pathKey(await canonicalFilePath(join(repo.root, DRAFTS_DIR_PATH))) !== pathKey(inbox))
        throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
      const existing = await readRegularFile(path, MAX_DRAFT_BYTES);
      if (entry.status === "staged" || existing !== undefined) {
        verifyReleaseDraft(existing, entry, repo, target);
        stagedDraftPaths.push(path);
        reusedDraftPaths.push(path);
        if (entry.status === "ready") await journal.persist(index, stagedReceipt(entry));
        continue;
      }
    }
    if (entry.status === "assessing" && !options.retryProvider)
      throw new CliUsageError(
        `The provider result for PR #${target.number} is unknown. Pass --retry-provider with --resume to allow another call.`,
      );
    inventory ??= await observeReleaseInventory(repo.root);
    const [actor] = await options.findActor([target], inventory);
    const selected = actor!;
    const draft =
      entry.status === "ready"
        ? { filename: entry.filename, content: entry.draft }
        : await options.prepare(selected, (fingerprint) =>
            journal.markAssessing(index, fingerprint),
          );
    const receipt =
      entry.status === "ready"
        ? entry
        : {
            filename: draft.filename,
            accountId: selected.contributor.id,
            sha256: contentSha256(draft.content),
          };
    if (entry.status === "ready") {
      const saved = verifyReleaseDraft(draft.content, receipt, repo, target);
      const matches =
        selected.candidate === null
          ? draft.filename === draftReviewFilename(saved) &&
            releaseToken(repo, saved.source, { author: saved.contributor }) === target.token
          : draft.filename === candidateDraftFilename(saved) &&
            draft.content === prepareCandidateDraft(selected.candidate, selected.source).content;
      if (!matches || receipt.accountId !== selected.contributor.id)
        throw new ReleaseSelectionChangedError(RECHECK_MESSAGE);
    } else {
      verifyReleaseDraft(draft.content, receipt, repo, target);
      await journal.persist(index, { ...receipt, status: "ready", draft: draft.content });
    }
    await options.stage(
      [selected],
      [{ path: join(inbox, draft.filename), content: draft.content }],
    );
    await journal.persist(index, stagedReceipt(receipt));
  }
}

function stagedReceipt({ filename, sha256, accountId }: ReleaseDraftReceipt) {
  return { status: "staged" as const, filename, sha256, accountId };
}

function verifyReleaseDraft(
  text: string | undefined,
  receipt: ReleaseDraftReceipt,
  repo: ReleaseRepository,
  target: ReleaseProgressSelection,
): ContributionAssessment {
  if (
    text === undefined ||
    Buffer.byteLength(text) > MAX_DRAFT_BYTES ||
    contentSha256(text) !== receipt.sha256
  )
    throw new CliUsageError(
      `Draft for PR #${target.number} is missing or differs from saved release progress.`,
    );
  const draft = toDraftReviewRecord(parseProgressJson(text));
  if (
    draft.source.repository.toLowerCase() !== repo.repository ||
    draft.source.pullRequestNumber !== target.number ||
    draft.contributor.id !== receipt.accountId ||
    (target.accountId !== undefined && target.accountId !== receipt.accountId) ||
    (draftReviewFilename(draft) !== receipt.filename &&
      candidateDraftFilename(draft) !== receipt.filename) ||
    renderDraftReviewJson(draft) !== text
  )
    throw new CliUsageError(
      `Saved draft does not match the selected account and PR #${target.number}.`,
    );
  return draft;
}

async function resolveProgressPath(
  requested: string,
  io: CliIo,
  scope: ReleaseScope,
  fromPlan: string | undefined,
) {
  const path = await releaseOutputPath(requested, io, scope);
  const lock = `${path}.lock`;
  await releaseOutputPath(lock, io, scope);
  const protectedPaths = scope.repositories.map(({ root }) =>
    join(root, `${CONTRIBUTIONS_JSONL_PATH}.lock`),
  );
  if (fromPlan !== undefined) protectedPaths.push(resolveFromCwd(io.cwd, fromPlan));
  for (const protectedPath of protectedPaths) {
    if (
      (await pathsReferToSameFile(path, protectedPath)) ||
      (await pathsReferToSameFile(lock, protectedPath))
    )
      throw new CliUsageError(
        "Save release progress separately from the saved plan and ledger locks.",
      );
  }
  return path;
}
