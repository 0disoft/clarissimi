import { join } from "node:path";
import {
  GitHubApiClientError,
  parseExplicitEvidence,
  collectExplicitEvidence,
  mergedPullRequestSource,
} from "@clarissimi/github";
import { isPullRequestNumber } from "@clarissimi/schemas";
import { CliUsageError, getStringFlag, type ParsedArgs } from "./args.js";
import { prepareLinkedDraft } from "./candidate-drafts.js";
import { CLI_EXIT_CODES } from "./exit-codes.js";
import type { CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import { observeReleaseInventory, recognitionStatus } from "./release-inventory.js";
import {
  releaseInbox,
  stageUnrecordedDrafts,
  ReleaseSelectionChangedError,
} from "./release-staging.js";
import { loadReleaseWork } from "./release-work.js";

const command = "recognition-link";

export async function runRecognitionLink(args: ParsedArgs, io: CliIo) {
  const work = getStringFlag(args, "work-dir");
  const repository = getStringFlag(args, "repo")?.toLowerCase() ?? "";
  const accountId = getStringFlag(args, "account-id") ?? "";
  const pr = getStringFlag(args, "pr") ?? "";
  const pullRequestNumber = Number(pr);
  const ref = parseExplicitEvidence(repository, getStringFlag(args, "evidence") ?? "");
  if (
    args.positionals.length ||
    !work ||
    !ref ||
    !/^([1-9]\d*)$/.test(accountId) ||
    !Number.isSafeInteger(Number(accountId)) ||
    !isPullRequestNumber(pullRequestNumber) ||
    String(pullRequestNumber) !== pr ||
    Number(ref.id) === pullRequestNumber
  )
    throw new CliUsageError(
      "Supply a work directory, repository, PR number, numeric account ID and a different public issue or PR URL in the same repository.",
    );
  const source = { repository, pullRequestNumber, event: "merged_pull_request" as const };
  let writing = false;
  try {
    const { scope } = await loadReleaseWork(io, work);
    const repo = scope.repositories.find(
      (r) => r.repository === repository && r.pullRequests.includes(pullRequestNumber),
    );
    if (!repo) throw new CliUsageError("The PR must belong to this confirmed release.");
    const inbox = await releaseInbox(repo);
    const current = recognitionStatus(await observeReleaseInventory(repo.root), {
      source,
      contributor: { platform: "github", id: accountId },
    });
    if (current.status !== "unrecorded")
      throw new ReleaseSelectionChangedError(`Cannot link this contribution: ${current.status}.`);
    const verified = await collectExplicitEvidence(source, accountId, ref, io.fetch);
    if (!verified)
      throw new ReleaseSelectionChangedError(
        "Check the merged target PR, public evidence URL and evidence author account ID.",
      );
    const { contributor, mergedAt } = verified;
    const verifiedSource = mergedPullRequestSource(repository, pullRequestNumber, mergedAt);
    const { filename, content } = prepareLinkedDraft(contributor, verifiedSource, ref);
    const path = join(inbox, filename);
    const stagedDraftPaths: string[] = [];
    writing = true;
    await stageUnrecordedDrafts(
      repo,
      inbox,
      [{ source: verifiedSource, contributor }],
      [{ path, content }],
      stagedDraftPaths,
    );
    writeOutput(
      io,
      args,
      {
        ok: true,
        command,
        repository,
        pullRequestNumber,
        accountId,
        evidence: ref.url,
        stagedDraftPaths,
        message: "Staged a linked draft. Review its relevance before approval.",
      },
      [path],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof CliUsageError) throw error;
    writeFailure(io, args, command, error);
    if (error instanceof GitHubApiClientError) return CLI_EXIT_CODES.providerFailure;
    return error instanceof ReleaseSelectionChangedError || !writing
      ? CLI_EXIT_CODES.policyRejection
      : CLI_EXIT_CODES.writeFailure;
  }
}
