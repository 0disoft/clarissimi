# CLI Tool

- Status: Draft
- Repository Type: cli-tool

## Purpose

The Clarissimi CLI gives maintainers a local, reviewable way to validate configuration, validate the
recognition ledger, run fixture-based recognition, import agent-authored recognition drafts, rebuild
derived outputs, and inspect maintainer-only analytics.

The CLI is an orchestration shell. It must not own domain policy that belongs in schemas, core,
redaction, providers, or renderers.

## MVP Commands

Live collection and batch review are available in CLI `1.1.0`. The v1.2.0 development version adds
explicit selection within a shared draft inbox. The v1.3.0 development version adds resumable
live draft staging. The v1.4.0 development version adds selected contributor drafts and a local
HTML review page. The v1.5.0 development version adds All Contributors export and multi-repository
status. The v1.6.0 development version adds optional concurrent write detection to workspace status.

```sh
clarissimi recognize --pr https://github.com/owner/project/pull/42 --mode dry-run --json
clarissimi recognize --repo owner/project --prs 42,43 --mode stage-draft
clarissimi review-drafts --review .clarissimi/review.json
# Read the saved manifest, including recognition text, evidence links and hashes.
clarissimi review-drafts --review .clarissimi/review.json --approve --out-dir .
```

The live path uses `GITHUB_TOKEN`, then `GH_TOKEN`, when set; public PRs also work without a token
within GitHub's unauthenticated limits. Only merged PRs on `github.com` are accepted, up to 25 per
call. No repository is checked out and no GitHub resource is written. `dry-run` writes nothing;
`stage-draft` creates inbox files exclusively. If a later file already exists, earlier saved paths
are reported so partial progress is visible. Existing drafts are never overwritten.

Large PRs fail by default. `--allow-partial` explicitly collects up to 100 files, reports a lower
bound for omitted files, and includes coverage in provider evidence. Review comment counts at
their limit are reported as possibly incomplete. Absence of the flag retains the strict behavior.

Use a local progress file to continue staging a batch after an interruption. Repeat the original
options on resume.

```sh
clarissimi recognize --repo owner/project --prs 42,43 --mode stage-draft --progress batch.json
clarissimi recognize --repo owner/project --prs 42,43 --mode stage-draft --progress batch.json --resume
```

Resume verifies finished drafts before continuing. Finish staging before editing or approving
those drafts. A conflicting draft can be preserved under a different filename before resuming.
If a provider call ended without a saved result, review the prior call before adding
`--retry-provider`. A force-stopped process can leave a progress lock. Follow the
[local lock recovery procedure](../ops/backup-and-restore.md) before proceeding.

The review manifest is created outside the inbox and cannot overwrite an existing file. It
contains sanitized review records, not raw evidence excerpts. Review at most 25 pending drafts;
previously approved drafts with valid snapshots are skipped. Edit the inbox drafts and generate a
new manifest when prose needs changes. `--approve` checks both current and reviewed content hashes
and publishes the whole selected batch in one rendering/atomic replacement pass. One mismatch,
invalid record, duplicate ledger identity, or output conflict rejects the import. This local
explicit maintainer approval does not replace GitHub's Action permission or SHA review checks.

To select up to 25 pending drafts from the same inbox, repeat `--draft` with each JSON filename.
Add `--drafts-dir <path>` for a custom inbox. Approve the resulting manifest using the same command
shown above, with the chosen manifest path.

```sh
clarissimi review-drafts --review .clarissimi/selected-review.json --draft first.json --draft second.json
```

Live results also include `contributorCandidates`: inline reviewers, submitted-review authors, and
linked-issue reporters, merged by stable account ID with roles and evidence links. Pending reviews,
deleted accounts, and the PR author are excluded from this additional list. Up to 25 submitted
reviews and 10 linked issues are queried per PR. `collectionCoverage` reports missing APIs,
inaccessible issues, and exceeded candidate limits. Use the account IDs shown in live recognition
output to stage the people you want to review. The CLI refreshes discovery when staging.

```sh
clarissimi recognize --repo owner/project --prs 42 --mode dry-run --json
clarissimi recognize --repo owner/project --prs 42 --mode stage-draft --candidate 123 --candidate 456 --json
# Replace the filenames with the basenames listed in stagedDraftPaths.
clarissimi review-drafts --review .clarissimi/candidate-review.json --draft first.json --draft second.json
clarissimi render-review --review .clarissimi/candidate-review.json --out .clarissimi/candidate-review.html
# Open candidate-review.html in a browser, then approve the saved JSON if the drafts are ready.
clarissimi review-drafts --review .clarissimi/candidate-review.json --approve --out-dir .
```

`--candidate` accepts up to 25 distinct IDs for one live merged PR. Each selected account gets
one draft with the evidence for its observed roles. The CLI writes only those drafts and uses no
model provider for this step. The draft starts with general contribution type `other` and impact
`low`. Confirm the classification, wording, and claims before approving. When editing either
`evidenceSummary` or `publicRecognitionText`, update its `claimEvidenceLinks` to match, then save
a fresh manifest and render that review again. Use a separate invocation for the author's draft
or for resumable live staging.

To approve part of a review, open the interactive page and choose **Approve**, **Defer** or
**Request changes** for each draft. Use the filter to find undecided items. Download the
complete `decisions.json` before reloading the page. Use the downloaded file's actual path.

```sh
clarissimi render-review --review .clarissimi/candidate-review.json --interactive --out review.html
clarissimi review-drafts --review .clarissimi/candidate-review.json --approve --decisions decisions.json
```

The CLI imports approved entries together. Deferred and revision-requested drafts stay in the
inbox. Keep the decisions file for follow-up. Generate a fresh review for the remaining drafts
after editing or importing a selection. Omitting `--decisions` approves the whole review.

The HTML shows the saved snapshot with the proposed wording alongside the evidence and hashes.
Page loading requires no server or internet connection. Clicking an evidence link opens the
source separately. Save the page and manifest among your local review files. Approval still checks
the current inbox drafts. See the live command output for evidence collection limits.

For candidate discovery alone, list candidates with `recognize-candidates`. Copy a selection token
from the result to stage that candidate for review. Use `--select` more than once for the same PR.

```sh
clarissimi recognize-candidates --repo owner/project --prs 42 --json
clarissimi recognize-candidates --repo owner/project --prs 42 --select <selection-token>
```

The listing only reads PR, review, and linked-issue data. Its coverage shows unavailable or
bounded sources. Staging checks that each selected account, role, and observed evidence still
match. If a token is stale, list candidates again and review the result before staging.

### Release recognition and acknowledgments

Draft PR scopes from exact GitHub tags before planning a release.

```sh
clarissimi release-scope --repo owner/core --from-tag v1.0.0 --to-tag v1.1.0 --out-dir release-review --progress tag-progress.json
# To continue after a failed or interrupted collection, repeat with --resume.
clarissimi release-scope --repo owner/core --from-tag v1.0.0 --to-tag v1.1.0 --out-dir release-review --progress tag-progress.json --resume
```

For longer ranges, use a new work directory. This mode compares up to 1,000 commits.
After a request failure or budget stop, repeat the first command with `--resume`.
Review all segments together before editing the generated decisions.

```sh
clarissimi release-scope --repo owner/core --from-tag v1.0.0 --to-tag v1.1.0 --all-pages --work-dir range --request-budget 600
clarissimi release-scope-confirm --review range/review/review.json --template > decisions.json
clarissimi release-scope-confirm --review range/review/review.json --decisions decisions.json --out-dir confirmed
clarissimi release-notes-aggregate --confirmed confirmed/confirmed.json --out-dir notes
```

Progress is optional. When a tag moves, resume with `--use-pinned-tags` to keep the saved SHAs,
or use a fresh progress file to collect the new range. After a forced stop, check the owner in
`tag-progress.json.lock` has exited before removing the leftover lock. Keep progress local.

```sh
clarissimi release-scope --repo owner/core --from-tag v1.0.0 --to-tag v1.1.0 --out-dir release-review
clarissimi release-scope-confirm --review release-review/review.json --template > decisions.json
```

Read `release-review/review.json` and edit the `decisions` array in `decisions.json`. For each
commit you resolve, use its full SHA as `commit`. Set `action` to `include` with a `pullRequest`
number, or to `exclude` to omit the commit. Supply a `reason` in both cases.

```sh
clarissimi release-scope-confirm --review release-review/review.json --decisions decisions.json --out-dir confirmed
clarissimi release-plan --scope confirmed/scope-001.json --out recognition-plan.json
```

`confirmed/confirmed.json` records the pinned tags, explicit decisions, remaining coverage gaps,
and hashes of the generated v1 scope parts. Each `scope-NNN.json` holds at most 25 PRs and also
works with `release-notes --scope-prs` or the Action's `release-report` mode. Use `--checkout`
when the local repository differs from the current directory. The output directory must be new
and its parent must exist.

Plan candidates across confirmed scopes in one batch:

```sh
clarissimi release-plan --confirmed confirmed/confirmed.json --confirmed docs-release/confirmed.json --out-dir plan-batch-1
clarissimi release-plan --confirmed confirmed/confirmed.json --confirmed docs-release/confirmed.json --batch 2 --out-dir plan-batch-2
```

Use the second command when the first index reports a second batch. Each batch checks up to
25 distinct repository and PR pairs in repository and PR-number order. Read `index.json` for
candidate details, PRs outside the batch, and the scope/plan file pairs. Stage a candidate by
passing its part's `scopePath` and `planPath` to `release-plan --scope ... --from-plan ...`
with `--repo` and `--candidate`. The original scope part and its new v1 plan are used together.

To checkpoint completed GitHub lookups, add `--plan-progress` to the batch. After an interruption,
use the same confirmation files, batch, and checkpoint with `--resume`. Supply a new output
directory if the original already exists.

```sh
clarissimi release-plan --confirmed confirmed/confirmed.json --out-dir plan-batch-1 --plan-progress local/plan-batch-1.json
clarissimi release-plan --confirmed confirmed/confirmed.json --out-dir plan-batch-1-resumed --plan-progress local/plan-batch-1.json --resume
```

Resume retries missing, partial, and unavailable lookups and rereads the local ledger and inbox.
Staging always rechecks live GitHub evidence. For a fresh candidate plan, omit the checkpoint
or choose a new file.

To plan all batches in order, choose a new local work directory. Run the last command after
an interruption or incomplete lookup. Repeat the same confirmation arguments in the same order.

```sh
clarissimi release-plan --confirmed confirmed/confirmed.json --all-batches --work-dir .release
clarissimi release-status --work-dir .release
clarissimi release-plan --confirmed confirmed/confirmed.json --all-batches --work-dir .release --resume
```

Each batch index lists the scope and plan paths to use for staging. Keep the directory local
because it contains candidate metadata and absolute paths. Status checks current drafts and
approved records offline. Add `--review review.json` to compare a pending review with its drafts
or `--handoff release-report/handoff.json` to detect a report that has fallen behind the ledger.
Use a fresh work directory to refresh completed GitHub lookups.

Inspect candidate gaps locally. To see deferred or revision-requested drafts, provide the
review manifest and its exported decisions together. To stage missing evidence, verify the
connection yourself and use the public issue or PR author's numeric GitHub ID.

```sh
clarissimi recognition-gaps --work-dir .release --json
clarissimi recognition-gaps --work-dir .release --review review.json --decisions decisions.json
clarissimi recognition-link --work-dir .release --repo owner/core --pr 42 --account-id 123456 --evidence https://github.com/owner/core/issues/7
```

The link creates an ordinary draft in the target checkout. Review it with `review-drafts`
before approving it. The gap report is private maintainer data. A missing PR lookup can
hide additional people even when every known account has already been recognized.

Combine split scopes or multiple checkouts by repeating `--confirmed`:

```sh
clarissimi release-notes-aggregate --confirmed confirmed/confirmed.json --confirmed docs-release/confirmed.json --out-dir release-report
```

The command verifies the saved scope hashes and writes `notes.md` and `report.json`. It reports
unknown recognition for unreadable ledgers and keeps uninspected or unresolved commits visible.
The report can serve as a release-report Action baseline for its selected repository.

Compare two saved aggregate reports or Action snapshots before running the workflow again.

```sh
clarissimi release-report-diff --baseline previous/report.json --current release-report/report.json
clarissimi release-report-diff --baseline previous/report.json --current release-report/report.json --json
```

The comparison is local. It shows changes to the selected repositories and PRs, approval
changes on shared PRs, and follow-up steps when a ledger or tag comparison is incomplete.

Replay the Action's required comparison for one repository and pin the exact baseline file.
Use a digest recorded when you accepted the baseline.

```sh
clarissimi release-report-diff --baseline previous/report.json --current release-report/report.json \
  --repo owner/name --baseline-sha256 "$BASELINE_SHA256" --require-comparable
```

Add `--require-confirmed-coverage` to require complete tag confirmations in the current
report. An Action snapshot can pass comparability and still have unknown tag coverage.
Use an aggregate made from confirmed scopes to enforce both policies.

### Add approved acknowledgments to a release draft

Generate a release handoff from confirmed scopes. Use the optional baseline flags when you
have a trusted report from an earlier run.

```sh
clarissimi release-notes-aggregate --confirmed confirmed/confirmed.json --out-dir release-report \
  --handoff --baseline previous/report.json --baseline-sha256 "$BASELINE_SHA256" \
  --require-comparable --require-confirmed-coverage
clarissimi release-handoff-verify --handoff release-report/handoff.json
```

Keep `handoff.json`, `report.json`, and `acknowledgments.md` together. Obtain the manifest
through a trusted run or transfer its SHA-256 through a trusted channel and use
`--handoff-sha256` during verification and composition.

To preview an unpublished GitHub release, provide a token with draft visibility through
`GITHUB_TOKEN` or `GH_TOKEN`. Use the exact repository and head tag from the handoff.
Review the preview and substitute both printed digests in the second command.

```sh
clarissimi release-draft-sync --repo owner/core --tag v1.1.0 --handoff release-report/handoff.json --dry-run
clarissimi release-draft-sync --repo owner/core --tag v1.1.0 --handoff release-report/handoff.json --handoff-sha256 "$HANDOFF_SHA" --apply --expected-body-sha256 "$BODY_SHA" --out reviewed-release.md
```

The CLI only reads GitHub. `--apply` saves a changed local draft. Review the file before
copying it into your release workflow. If the remote draft has changed since export,
preview it again. An unchanged result creates no file. See the
[GitHub release API](https://docs.github.com/en/rest/releases/releases#list-releases)
for draft access requirements.

Save the existing release draft body as Markdown and create a separate composed copy.

```sh
clarissimi release-draft-compose --handoff release-report/handoff.json \
  --draft current-draft.md --out draft-with-acknowledgments.md
```

On later runs, pass the composed file as the input to replace its marked section. To take over
an existing acknowledgments section, wrap it in these two standalone comment lines.

```markdown
<!-- clarissimi:acknowledgments:start -->
<!-- clarissimi:acknowledgments:end -->
```

To prepare a combined draft in CI, pass the existing Release Drafter step's `body` output
through an environment variable. Review the new Markdown file before updating the release.

```yaml
- name: Prepare release draft text
  shell: bash
  env:
    DRAFT_BODY: ${{ steps.draft.outputs.body }}
  run: |
    printf '%s' "$DRAFT_BODY" > current-draft.md
    clarissimi release-draft-compose --handoff release-report/handoff.json \
      --draft current-draft.md --out draft-with-acknowledgments.md
```

See [Release Drafter's draft workflow](https://github.com/release-drafter/release-drafter/blob/main/README.md).

Create a scope JSON file with the local checkout and GitHub name for each repository. Relative
paths start at the scope file. List merged PRs for planning or PR-scoped acknowledgments.
Date-based acknowledgments also accept a scope with no PR lists.

```json
{
  "schemaVersion": "clarissimi.release-scope/v1",
  "repositories": [
    { "path": "./core", "repository": "owner/core", "pullRequests": [42, 43] },
    { "path": "./docs", "repository": "owner/docs", "pullRequests": [18] }
  ]
}
```

To speed up planning, try `clarissimi release-plan --scope release-scope.json --concurrency 3 --stats`.
The same options work with confirmed plans and managed batches. Use 1 for serial GitHub
reads and up to 6 for parallel reads. Omit both options when staging drafts.

```sh
clarissimi release-plan --scope release-scope.json --out recognition-plan.json --concurrency 3 --stats
clarissimi release-plan --scope release-scope.json --from-plan recognition-plan.json --repo owner/core --candidate 42:123456
clarissimi release-notes --scope release-scope.json --scope-prs --out thanks.md
clarissimi release-notes --scope release-scope.json --from 2026-07-01 --until 2026-08-01 --out monthly-thanks.md
```

The plan checks recorded, pending, unrecorded, and unknown recognition per observed account and
PR. For a saved plan, repeat `--candidate <pr:account-id>` for each unrecorded account in one
repository. You can also repeat `--select <selectionToken>` to select entries directly. Each selected
item is checked again before staging in that repository's standard inbox. Review the generated
drafts with `review-drafts` from that checkout. A missing or
unreadable ledger makes unconfirmed results unknown. `partial` PR coverage can include observed
entries even when some review or issue reads could not be completed.

Add `--progress <local-path>` to either staging form to save progress by candidate. To resume,
repeat the same selections and add `--resume`. Finished drafts are checked locally and skipped.
A draft saved to progress before the inbox write can be recovered without generating it again.
If a provider call may have run before interruption, inspect the progress and use
`--retry-provider` with `--resume` to permit another call. A force-stopped writer can leave a
lock. Use the [local lock recovery procedure](../ops/backup-and-restore.md) before resuming.

Use `--scope-prs` to include approved records for the listed PRs. Without a date window this
includes approved records that have no merge date. Add both dates to narrow the PR selection to
the UTC window. The date window includes the `--from` date and ends before the `--until` date.
When a window applies, records without merge dates are listed separately. Use `.md` or `.json` to
choose the file format.

### All Contributors export and workspace status

```sh
clarissimi export-all-contributors --out .clarissimi/all-contributors.proposed.json --json
clarissimi workspace-status --repo . --repo ../another-repo --consistent --json
```

The export uses `.all-contributorsrc` when present. Pass `--all-contributorsrc <path>` to choose a
different file and `--repo <owner/name>` to select a repository from a shared ledger without a
configured project. Review the proposed configuration file and the reported unmapped types before
applying the proposal to `.all-contributorsrc`. Existing people, display names, profiles, linked
contributions, and custom settings are preserved. Entries match by case-insensitive GitHub login.
Confirm renamed accounts in the proposal. Records with only unmapped categories are reported for
manual review. The neutral `other` category used for v1.4.0 candidate drafts also needs this review.
See the [All Contributors format](https://allcontributors.org/en/configuration/reference/options/)
and [type reference](https://allcontributors.org/en/project/specification/emoji-key/).

To review external mapping decisions, first run `clarissimi export-all-contributors --review --json`
and copy `accountId`, `pullRequestNumber`, and `contentSha256` from `review.records`. Save your
decisions in a separate JSON file. A decision can set `type`, select an existing `targetLogin` that
should become the current GitHub login, or both. Use a row with the current ledger login when
choosing a rename. `review.changes` previews adds and updates, and `review.conflicts` identifies
decisions that need to be resolved before a proposal can be saved.

```json
{
  "schemaVersion": "clarissimi.all-contributors-decisions/v1",
  "repository": "owner/project",
  "decisions": [
    {
      "accountId": "123",
      "pullRequestNumber": 42,
      "contentSha256": "<copy from review.records>",
      "type": "review",
      "targetLogin": "previous-login"
    }
  ]
}
```

```sh
clarissimi export-all-contributors --decisions decisions.json --json
clarissimi export-all-contributors --decisions decisions.json --out .clarissimi/all-contributors.proposed.json
```

`workspace-status` checks the standard ledger and output paths and reports draft counts and invalid
filenames for up to 25 explicitly selected directories. It respects JSON display settings. For a
TypeScript configuration, the report identifies the blocked output comparison and still checks the
ledger and inbox. Each repository has its own result and next actions. With `--consistent`, the
command checks the observed files and writer lock before and after the comparison, retries once
when it sees a write, and reports `unstable` if it still cannot compare a stable view. Draft counts
are read separately. If the result is unstable, rerun after the write completes.

- `clarissimi help`
- `clarissimi --help`
- `clarissimi validate-config`
- `clarissimi validate-ledger`
- `clarissimi recognize (--fixture <path> | --github-fixture <path>) --mode dry-run [--config <path>]`
- `clarissimi recognize-candidates (--pr <url> | --repo <owner/name> --prs <numbers>) [--select <token> ...]`
- `clarissimi stage-draft --draft <path>`
- `clarissimi render-review --review <path> --out <path.html> [--interactive]`
- `clarissimi approve-draft --draft <path>`
- `clarissimi import-draft --draft <path>`
- `clarissimi rebuild`
- `clarissimi render-page --out-dir <path>`
- `clarissimi export-all-contributors --out <proposal.json>`
- `clarissimi release-plan --scope <path> [--out <plan.json> | --select <token> ... | --from-plan <plan.json> --repo <owner/name> --candidate <pr:account-id> ...]`
- `clarissimi release-plan --confirmed <confirmed.json> ... --out-dir <new-directory> [--batch <number>] [--plan-progress <path> [--resume]]`
- Release staging accepts `--progress <path> [--resume [--retry-provider]]`.
- `clarissimi release-notes --scope <path> (--from <date> --until <date> | --scope-prs [--from <date> --until <date>]) --out <notes.md|notes.json>`
- `clarissimi workspace-status --repo <path> [--repo <path> ...] [--consistent]`
- `clarissimi analytics recent-share`
- `clarissimi completion <bash|zsh|fish|powershell>`

Fixture-first behavior is acceptable for the first implementation. `--fixture` accepts Clarissimi's
internal evidence fixture shape. `--github-fixture` accepts a GitHub-shaped merged pull request
fixture and routes it through `packages/github` without live GitHub API access.

The fixture-first CLI implements these commands locally without GitHub API access or live provider
credentials.

`import-draft` is the agent-assisted path: a maintainer can ask Codex, Claude Code, Grok, OpenCode,
or another already-running AI coding agent to inspect a PR and produce a Clarissimi assessment JSON
document. The CLI validates that document and records it only when it carries a manually approved
maintainer status.

`stage-draft` is the review-inbox path: the same agent-authored JSON can be validated and copied to
`.clarissimi/drafts/` while it still has `maintainerApprovalStatus: "draft"`. The staged copy strips
raw evidence excerpts and does not preserve AI/provider provenance. Maintainers can review and edit
that file, run `approve-draft` to mark it approved, and then pass it to `import-draft`.

`approve-draft` is the maintainer approval helper. It rewrites a selected draft file as a sanitized
approved assessment, but it does not import the record, rebuild public outputs, call providers, or
create GitHub pull requests.

`analytics recent-share` is a maintainer-only local report. It calculates recent recognition-weight
share from approved ledger records and writes only to stdout. It must not be treated as public
contributor ranking output.

`completion` writes a deterministic Bash, Zsh, fish, or PowerShell completion program to stdout.
It does not install files, inspect the repository or environment, enumerate paths, or make network
requests. See [`shell-completion.md`](shell-completion.md) for session setup examples.

`render-page` writes one static `index.html` from the approved ledger. The command requires an
explicit output directory, includes evidence-linked human, bot, and AI-agent recognition by default,
and supports the existing display-only automation opt-out. It does not deploy the page, call a
provider, fetch GitHub data, or modify the ledger.

The public ledger format is documented in [`ledger-format.md`](ledger-format.md). The ledger stores
PR numbers in `source.pullRequestNumber`, PR URLs in `evidenceRefs`, and no public contributor
scores, average scores, ranks, or leaderboard fields.

If the current agent delegates drafting to another LLM, it may wrap the assessment in
`clarissimi.draft-envelope/v1`. Clarissimi accepts the wrapper but records only the validated
assessment in public outputs.

## Output Contract

- Human output should be concise and reviewable.
- JSON output must be machine-readable and must not expose raw provider output by default.
- Errors must avoid leaking secrets, raw diffs, raw comments, or private environment values.

## Config Contract

The CLI should support:

- `clarissimi.config.ts`
- `.clarissimi/config.json`

Config precedence, defaults, and schema versioning are owned by `packages/schemas`.

The current CLI validates either `clarissimi.config.ts` or `.clarissimi/config.json`. If both
default config files exist, the CLI fails closed and requires `--config <path>` so maintainers do
not accidentally switch provider or mode settings during migration. TypeScript config files must
export a default config object and still must not contain provider tokens or GitHub tokens.

## Review Blockers

- A command changes without updating help, examples, output, and exit-code expectations.
- JSON output exposes raw evidence, generated secrets, or provider raw responses.
- Runtime compatibility changes without smoke validation.
- CLI logic duplicates core policy.
