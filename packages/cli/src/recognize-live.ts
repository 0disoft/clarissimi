import { join } from "node:path";

import {
  collectLiveMergedPullRequestEvidence,
  createGitHubApiClient,
  type GitHubContributorCandidate,
} from "@clarissimi/github";
import type { ContributionDraftProvider } from "@clarissimi/providers";
import { DRAFTS_DIR_PATH, draftReviewFilename, renderDraftReviewJson } from "@clarissimi/renderers";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { prepareCandidateDraft, writeCandidateDrafts } from "./candidate-drafts.js";
import { validateConfigFile } from "./config.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { recognizeCollectedEvidence } from "./fixture.js";
import { resolveFromCwd, writeTextFileExclusive, type CliIo } from "./io.js";
import { selectPullRequests } from "./live-pull-requests.js";
import {
  RecognitionProgressProviderError,
  RecognitionProgressWriteError,
  contentSha256,
  stageResumableBatch,
} from "./live-progress.js";
import {
  classifyRecognitionFailure,
  sanitizeAssessmentForCliOutput,
  writeFailure,
  writeOutput,
} from "./output.js";
import { assertConfigIsSeparateFromOutputs } from "./paths.js";
import { createRecognitionProvider, recognitionProviderSettings } from "./provider.js";

export async function runRecognizeLive(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  const selected = selectPullRequests(args);
  const stagedDraftPaths: string[] = [];
  let writing = false;
  try {
    const { config, path: configPath } = await validateConfigFile(
      io.cwd,
      getStringFlag(args, "config"),
    );
    const mode = getStringFlag(args, "mode") ?? config.mode ?? "dry-run";
    if (mode !== "dry-run" && mode !== "stage-draft")
      throw new CliUsageError("Live recognition supports dry-run or stage-draft.");
    if (mode === "dry-run" && args.flags.has("drafts-dir"))
      throw new CliUsageError("--drafts-dir requires --mode stage-draft.");
    const progressPath = getStringFlag(args, "progress");
    const resume = getBooleanFlag(args, "resume");
    const retryProvider = getBooleanFlag(args, "retry-provider");
    if (resume && progressPath === undefined)
      throw new CliUsageError("--resume requires --progress.");
    if (retryProvider && !resume) throw new CliUsageError("--retry-provider requires --resume.");
    if (progressPath !== undefined && mode !== "stage-draft")
      throw new CliUsageError("--progress requires --mode stage-draft.");
    const candidateIds = getRepeatedStringFlag(args, "candidate");
    if (candidateIds.length > 0) {
      if (mode !== "stage-draft" || selected.numbers.length !== 1 || progressPath !== undefined)
        throw new CliUsageError(
          "--candidate requires --mode stage-draft for one PR without --progress.",
        );
      if (candidateIds.length > 25 || new Set(candidateIds).size !== candidateIds.length)
        throw new CliUsageError("Select up to 25 unique GitHub account IDs with --candidate.");
    }
    const draftsDir = resolveFromCwd(io.cwd, getStringFlag(args, "drafts-dir") ?? DRAFTS_DIR_PATH);
    const allowPartialFiles = getBooleanFlag(args, "allow-partial");
    const env = io.env ?? process.env;
    const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
    const client = createGitHubApiClient({
      ...(token === undefined ? {} : { token }),
      ...(io.fetch === undefined ? {} : { fetch: io.fetch }),
      ...(progressPath === undefined ? {} : { transientReadRetries: 3 }),
    });
    const collect = (pullRequestNumber: number) =>
      collectLiveMergedPullRequestEvidence({
        client,
        repository: selected.repository,
        pullRequestNumber,
        allowPartialFiles,
        collectContributorCandidates: true,
      });
    if (candidateIds.length > 0) {
      const collected = await collect(selected.numbers[0]!);
      const discovered = new Map(
        collected.contributorCandidates?.map((candidate) => [candidate.contributor.id, candidate]),
      );
      const drafts = candidateIds.map((id) => {
        const candidate = discovered.get(id);
        if (candidate === undefined)
          throw new CliUsageError(
            "A selected GitHub account ID was not found in the collected candidates. Check live discovery and its coverage before retrying.",
          );
        const { filename, content } = prepareCandidateDraft(candidate, collected.evidence.source);
        return { id, candidate, path: join(draftsDir, filename), content };
      });
      await assertConfigIsSeparateFromOutputs(
        io.cwd,
        configPath,
        drafts.map((draft) => draft.path),
      );
      writing = true;
      await writeCandidateDrafts(drafts, stagedDraftPaths);
      writeOutput(
        io,
        args,
        {
          ok: true,
          command: "recognize",
          mode,
          fixtureKind: "live-github",
          repository: selected.repository,
          pullRequestNumber: collected.evidence.source.pullRequestNumber,
          collectionCoverage: collected.collectionCoverage,
          stagedCandidates: drafts.map(({ candidate, path }) => ({
            contributor: candidate.contributor,
            roles: candidate.roles,
            draftPath: path,
          })),
          stagedDraftPaths,
          publicOutputsRendered: false,
          message: "Selected candidate drafts staged. Review before approval.",
        },
        [
          `PR #${collected.evidence.source.pullRequestNumber} coverage: ${JSON.stringify(collected.collectionCoverage)}`,
          ...drafts.map(
            ({ id, candidate, path }) =>
              `Staged @${candidate.contributor.login} (account ID ${id}, ${candidate.roles.join(", ")}): ${path}`,
          ),
        ],
      );
      return CLI_EXIT_CODES.success;
    }
    const settings = recognitionProviderSettings(args, config);
    if (progressPath !== undefined) {
      let provider: ContributionDraftProvider | undefined;
      const candidates = new Map<number, readonly GitHubContributorCandidate[]>();
      const result = await stageResumableBatch({
        cwd: io.cwd,
        progressFile: resolveFromCwd(io.cwd, progressPath),
        configPath,
        resume,
        retryProvider,
        plan: {
          ...selected,
          draftsDir,
          allowPartialFiles,
          providerFingerprint: contentSha256(JSON.stringify(settings)),
        },
        async assess(number, markStarted) {
          const activeProvider = (provider ??= createRecognitionProvider(settings, io));
          const collected = await collect(number);
          const result = await recognizeCollectedEvidence(collected, "live-github", {
            id: activeProvider.id,
            async createAssessment(input) {
              await markStarted();
              try {
                return await activeProvider.createAssessment(input);
              } catch (error) {
                throw new RecognitionProgressProviderError(number, error);
              }
            },
          });
          candidates.set(number, collected.contributorCandidates ?? []);
          return {
            assessment: result.assessment,
            collectionCoverage: collected.collectionCoverage,
          };
        },
      });
      writeOutput(
        io,
        args,
        {
          ok: true,
          command: "recognize",
          mode,
          provider: settings.id,
          fixtureKind: "live-github",
          repository: selected.repository,
          ...result,
          results: result.results.map((item) => ({
            ...item,
            ...(candidates.has(item.pullRequestNumber)
              ? { contributorCandidates: candidates.get(item.pullRequestNumber) }
              : {}),
          })),
          publicOutputsRendered: false,
          message: "Selected drafts are staged and verified. Review before approval.",
        },
        [
          ...result.results.map(
            (item) =>
              `PR #${item.pullRequestNumber} coverage: ${JSON.stringify(item.collectionCoverage)}`,
          ),
          ...result.stagedDraftPaths.map((path) => `Staged draft: ${path}`),
          ...[...candidates].flatMap(([number, actors]) => describeCandidates(number, actors)),
        ],
      );
      return CLI_EXIT_CODES.success;
    }
    const provider = createRecognitionProvider(settings, io);
    const results = [];
    for (const pullRequestNumber of selected.numbers) {
      const collected = await collect(pullRequestNumber);
      const result = await recognizeCollectedEvidence(collected, "live-github", provider);
      results.push({
        pullRequestNumber,
        assessment: sanitizeAssessmentForCliOutput(result.assessment),
        redactionChanged: result.redactionChanged,
        redactionMatchCount: result.redactionMatchCount,
        collectionCoverage: collected.collectionCoverage,
        contributorCandidates: collected.contributorCandidates ?? [],
      });
    }
    if (mode === "stage-draft") {
      writing = true;
      for (const result of results) {
        const path = join(draftsDir, draftReviewFilename(result.assessment));
        await writeTextFileExclusive(path, renderDraftReviewJson(result.assessment));
        stagedDraftPaths.push(path);
      }
    }
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: "recognize",
        mode,
        provider: provider.id,
        fixtureKind: "live-github",
        repository: selected.repository,
        results,
        stagedDraftPaths,
        publicOutputsRendered: false,
        message:
          mode === "dry-run"
            ? "Live drafts created; no files written."
            : "Live drafts staged; review before approval.",
      },
      [
        `Pull requests: ${selected.numbers.join(", ")}`,
        ...results.map(
          (result) =>
            `PR #${result.pullRequestNumber} coverage: ${JSON.stringify(result.collectionCoverage)}`,
        ),
        ...stagedDraftPaths.map((path) => `Staged draft: ${path}`),
        ...results.flatMap((result) =>
          describeCandidates(result.pullRequestNumber, result.contributorCandidates),
        ),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    if (
      error instanceof RecognitionProgressWriteError ||
      error instanceof RecognitionProgressProviderError
    ) {
      writeFailure(io, args, "recognize", error);
      return error instanceof RecognitionProgressWriteError
        ? CLI_EXIT_CODES.writeFailure
        : classifyRecognitionFailure(error.cause);
    }
    if (stagedDraftPaths.length > 0) {
      writeOutput(
        io,
        args,
        {
          ok: false,
          command: "recognize",
          stagedDraftPaths,
          message:
            "Batch staging stopped; listed drafts were saved and existing files were preserved.",
        },
        stagedDraftPaths,
      );
    } else writeFailure(io, args, "recognize", error);
    return writing ? CLI_EXIT_CODES.writeFailure : classifyRecognitionFailure(error);
  }
}

function describeCandidates(
  number: number,
  candidates: readonly GitHubContributorCandidate[],
): string[] {
  return candidates.map(
    (candidate) =>
      `PR #${number} candidate: ${candidate.contributor.login} (${candidate.roles.join(", ")}, account ID ${candidate.contributor.id}); separate maintainer review required. ${candidate.evidenceRefs.map((ref) => ref.url ?? ref.id).join(" ")}`,
  );
}
