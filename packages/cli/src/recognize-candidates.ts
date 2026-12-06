import { join } from "node:path";

import { DRAFTS_DIR_PATH } from "@clarissimi/renderers";

import {
  CliUsageError,
  getBooleanFlag,
  getRepeatedStringFlag,
  getStringFlag,
  type ParsedArgs,
} from "./args.js";
import { collectCandidateSelections, createCandidateGitHubClient } from "./candidate-discovery.js";
import { prepareCandidateDraft, writeCandidateDrafts } from "./candidate-drafts.js";
import { CLI_EXIT_CODES, type CliExitCode } from "./exit-codes.js";
import { resolveFromCwd, type CliIo } from "./io.js";
import { selectPullRequests } from "./live-pull-requests.js";
import { classifyRecognitionFailure, writeFailure, writeOutput } from "./output.js";

const COMMAND = "recognize-candidates";

export async function runRecognizeCandidates(args: ParsedArgs, io: CliIo): Promise<CliExitCode> {
  if (args.positionals.length > 0)
    throw new CliUsageError(`${COMMAND} does not accept positional arguments.`);
  const { repository, numbers } = selectPullRequests(args);
  const selections = getRepeatedStringFlag(args, "select");
  const draftsDirFlag = getStringFlag(args, "drafts-dir");
  if (selections.length === 0 && draftsDirFlag !== undefined)
    throw new CliUsageError("--drafts-dir requires --select.");
  if (
    selections.length > 0 &&
    (numbers.length !== 1 ||
      selections.length > 25 ||
      new Set(selections).size !== selections.length ||
      selections.some((value) => !/^[a-f0-9]{64}$/.test(value)))
  )
    throw new CliUsageError(
      "Use up to 25 unique selection tokens from the candidate list for one PR.",
    );

  const client = createCandidateGitHubClient(io);
  const stagedDraftPaths: string[] = [];
  let writing = false;
  try {
    const results = [];
    for (const pullRequestNumber of numbers) {
      const { source, coverage, candidates } = await collectCandidateSelections(
        client,
        repository,
        pullRequestNumber,
      );
      results.push({ source, coverage, candidates });
    }

    if (selections.length === 0) {
      writeOutput(
        io,
        args,
        {
          ok: true,
          command: COMMAND,
          repository,
          results,
          message:
            "Candidate discovery complete. Use a selection token to stage a draft for review.",
        },
        results.flatMap(({ source, coverage, candidates }) => [
          `PR #${source.pullRequestNumber} coverage: ${JSON.stringify(coverage)}`,
          ...candidates.map(
            ({ contributor, roles, evidenceRefs, selectionToken }) =>
              `@${contributor.login} (${roles.join(", ")}, account ID ${contributor.id})\n  --select ${selectionToken}\n  ${evidenceRefs.map((ref) => ref.url ?? ref.id).join(" ")}`,
          ),
        ]),
      );
      return CLI_EXIT_CODES.success;
    }

    const { source, coverage, candidates } = results[0]!;
    const byToken = new Map(candidates.map((candidate) => [candidate.selectionToken, candidate]));
    const selected = selections.map((selection) => byToken.get(selection));
    if (selected.some((candidate) => candidate === undefined)) {
      writeOutput(failureOutput(io, args), args, {
        ok: false,
        command: COMMAND,
        code: "selection_changed",
        source,
        coverage,
        stagedDraftPaths,
        message:
          "A selection no longer matches the observed candidate evidence. List candidates again before staging.",
      });
      return CLI_EXIT_CODES.policyRejection;
    }

    const draftsDir = resolveFromCwd(io.cwd, draftsDirFlag ?? DRAFTS_DIR_PATH);
    const drafts = selected.map((candidate) => {
      const { filename, content } = prepareCandidateDraft(candidate!, source);
      return { path: join(draftsDir, filename), content };
    });
    writing = true;
    await writeCandidateDrafts(drafts, stagedDraftPaths);
    writeOutput(
      io,
      args,
      {
        ok: true,
        command: COMMAND,
        source,
        coverage,
        stagedDraftPaths,
        message: "Selected candidate drafts staged. Review before approval.",
      },
      stagedDraftPaths.map((path) => `Staged draft: ${path}`),
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (stagedDraftPaths.length === 0) writeFailure(io, args, COMMAND, error);
    else
      writeOutput(
        failureOutput(io, args),
        args,
        {
          ok: false,
          command: COMMAND,
          stagedDraftPaths,
          message:
            "Candidate staging stopped. Listed drafts were saved and existing files were preserved.",
        },
        stagedDraftPaths,
      );
    return writing ? CLI_EXIT_CODES.writeFailure : classifyRecognitionFailure(error);
  }
}

function failureOutput(io: CliIo, args: ParsedArgs): CliIo {
  return getBooleanFlag(args, "json") ? io : { ...io, stdout: io.stderr };
}
