import { GitHubApiClientError, isGitHubTagName, readGitHubReleaseDraft } from "@clarissimi/github";
import { composeReleaseDraft } from "@clarissimi/renderers";
import { isGitHubRepository, MAX_RELEASE_REPORT_BYTES } from "@clarissimi/schemas";
import { CliUsageError, getBooleanFlag, getStringFlag, type ParsedArgs } from "./args.js";
import { CLI_EXIT_CODES } from "./exit-codes.js";
import { ExclusiveFileExistsError, writeTextFileExclusive, type CliIo } from "./io.js";
import { writeFailure, writeOutput } from "./output.js";
import { contentSha256 } from "./progress-files.js";
import { draftOutputPath } from "./release-draft-compose.js";
import {
  readVerifiedHandoff,
  ReleaseHandoffPolicyError,
  writeReleaseHandoffFailure,
} from "./release-handoff.js";
import { readExpectedSha256 } from "./release-report-verification.js";

const command = "release-draft-sync";

export async function runReleaseDraftSync(args: ParsedArgs, io: CliIo) {
  const repository = getStringFlag(args, "repo")?.toLowerCase();
  const tag = getStringFlag(args, "tag");
  const out = getStringFlag(args, "out");
  const apply = getBooleanFlag(args, "apply");
  const expected = readExpectedSha256(args, "expected-body-sha256");
  if (
    !isGitHubRepository(repository) ||
    !isGitHubTagName(tag) ||
    (apply && getBooleanFlag(args, "dry-run")) ||
    apply !== (out !== undefined) ||
    apply !== (expected !== undefined)
  )
    throw new CliUsageError(
      "Use --repo and --tag with --handoff. For local export use --apply --expected-body-sha256 <digest> --out <new.md> instead of --dry-run.",
    );
  try {
    const { manifest, section, handoffSha256, hasTarget } = await readVerifiedHandoff(args, io);
    if (!hasTarget(repository, tag))
      throw new ReleaseHandoffPolicyError(
        "target_mismatch",
        "The handoff does not confirm this repository and head tag.",
      );
    const output = out === undefined ? undefined : await draftOutputPath(out, io);
    const env = io.env ?? process.env;
    const token = env.GITHUB_TOKEN ?? env.GH_TOKEN;
    const draft = await readGitHubReleaseDraft(repository, tag, {
      ...(token ? { token } : {}),
      ...(io.fetch ? { fetch: io.fetch } : {}),
    });
    if (!draft)
      throw new ReleaseHandoffPolicyError(
        "draft_unavailable",
        "No unique unpublished draft is visible for this tag. Check draft access and publication status.",
      );
    const bodySha256 = contentSha256(draft.body);
    if (expected !== undefined && expected !== bodySha256)
      throw new ReleaseHandoffPolicyError(
        "body_digest_mismatch",
        "The release body changed. Preview the current draft again.",
      );
    const composed = composeReleaseDraft(draft.body, section);
    if (!composed.ok) throw new ReleaseHandoffPolicyError("draft_conflict", composed.message);
    if (Buffer.byteLength(composed.body) > MAX_RELEASE_REPORT_BYTES)
      throw new CliUsageError("The composed draft exceeds 32 MiB.");
    const changed = composed.operation !== "unchanged";
    const outputPath = changed && output !== undefined ? output : null;
    if (outputPath !== null) await writeTextFileExclusive(outputPath, composed.body);
    const message =
      outputPath !== null
        ? `Saved local Markdown: ${outputPath}. GitHub was not changed.`
        : changed
          ? "Preview only. GitHub was not changed."
          : "Draft already matches. No file written.";
    writeOutput(
      io,
      args,
      {
        ok: true,
        command,
        repository,
        tag,
        releaseId: draft.id,
        operation: composed.operation,
        dryRun: !apply,
        remoteUpdated: false,
        bodySha256,
        composedSha256: contentSha256(composed.body),
        handoffSha256,
        status: manifest.status,
        outputPath,
        preview: changed ? section : null,
        message,
      },
      [
        `${repository} ${tag}: ${composed.operation}. Coverage: ${manifest.status}.`,
        `Body SHA-256: ${bodySha256}`,
        `Handoff SHA-256: ${handoffSha256}`,
        ...(changed ? [section || "The managed acknowledgment section will be emptied."] : []),
      ],
    );
    return CLI_EXIT_CODES.success;
  } catch (error) {
    if (error instanceof ExclusiveFileExistsError)
      throw new CliUsageError("--out must name a new Markdown file.");
    if (error instanceof GitHubApiClientError) {
      writeFailure(io, args, command, error);
      return CLI_EXIT_CODES.providerFailure;
    }
    return writeReleaseHandoffFailure(io, args, command, error);
  }
}
