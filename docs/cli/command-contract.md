# Command Contract

- Status: Draft
- Repository Type: cli-tool

## Source of Truth

- Product behavior: `docs/product/02-spec.md`
- Runtime flow: `docs/architecture/02-runtime-flow.md`
- Ledger decision: `docs/adr/0002-contract-source-of-truth.md`
- AI boundary: `docs/adr/0003-ai-as-drafter-not-judge.md`
- Redaction boundary: `docs/adr/0006-redaction-before-provider.md`
- Provider boundary: `docs/adr/0019-add-openai-compatible-provider-adapter.md`
- Agent-assisted import boundary: `docs/adr/0020-add-agent-assisted-draft-import.md`
- Draft inbox boundary: `docs/adr/0021-add-draft-inbox-staging.md`
- Draft approval helper: `docs/adr/0024-add-draft-approval-helper.md`
- Config schema boundary: `docs/adr/0025-centralize-config-schema-validation.md`
- Maintainer analytics boundary: `docs/adr/0026-add-maintainer-recent-share-analytics.md`
- TypeScript config loader boundary: `docs/adr/0028-add-native-typescript-config-loading.md`
- Static shell completion boundary: `docs/adr/0051-add-static-shell-completion.md`
- Static contributor page boundary: `docs/adr/0058-add-static-contributor-page.md`
- Local export and workspace status: `docs/adr/0065-add-local-export-and-workspace-status.md`
- Derived output checks and package verification: `docs/adr/0066-check-derived-outputs-and-installed-cli-workflows.md`
- Candidate-only listing and export decisions: `docs/adr/0067-list-candidates-and-review-export-decisions.md`
- Release planning and acknowledgments: `docs/adr/0068-plan-release-recognition-and-render-thanks.md`

## MVP Commands

### Live collection and batch review

ADR 0063 adds `recognize --pr <url>` and `recognize --repo <owner/name> --prs <numbers>` with
`--mode dry-run|stage-draft`, optional `--drafts-dir`, and explicit `--allow-partial`. These inputs
cannot be combined with fixture flags. GitHub transport and normalization stay in `packages/github`;
the CLI only resolves selection, configuration, environment tokens, provider, and file writes.
Live JSON returns `fixtureKind: live-github`, `repository`, `results`, `stagedDraftPaths`, `mode`,
and `publicOutputsRendered: false`. Each result includes the sanitized draft, redaction counts,
and `collectionCoverage`. Existing fixture output fields remain unchanged.

For live `--mode stage-draft`, `--progress <path>` records local progress outside the draft inbox.
Repeat the same PR selection, mode, inbox, partial-collection choice, and provider options with
`--progress <path> --resume` to continue. This mode verifies finished drafts against their saved
hashes, preserves conflicting files, and continues with the first unfinished PR. Recovery after a
provider call without a saved result requires `--retry-provider` together with `--resume`.
This option permits a second provider request for that PR, which may incur another provider charge.
GitHub reads use at most three transient retries in an invocation, excluding rate-limited reads.
Progress-mode JSON includes `progressFile`, the verified `stagedDraftPaths`, and a `results` list
with PR numbers and collection coverage. Candidate details are included for newly assessed PRs.
The staged draft contains its review text and evidence links. Keep progress and its lock local.
Use the existing review and approval commands to publish recognition from the staged drafts.

Repeat `--candidate <account-id>` to stage 1 to 25 distinct discovered accounts from a single
live merged PR with `--mode stage-draft`. The CLI matches exact account IDs from live discovery,
combines observed roles per account, validates all selected drafts, and exclusively creates their
files in the inbox. This opt-in flow uses GitHub reads and deterministic draft text, without any
provider requests. It stages only the selected candidate accounts and cannot combine with
`--progress`, `--resume`, or `--retry-provider`. Omitting `--candidate` keeps the existing author
draft output and filename. Candidate draft files use the existing assessment schema and the
ordinary batch review and approval flow.

`recognize-candidates (--pr <url> | --repo <owner/name> --prs <numbers>)` lists reviewers and
linked-issue authors using the same merged PR selection syntax. It reads PR metadata, up to 25
inline comments and 25 submitted reviews, and up to 10 linked issues per PR, with a bounded
lookahead for omissions. It uses the same GitHub token environment variables as live recognition.
It makes no changed-file or provider requests, loads no repository config, and writes no files.
Candidate selection tokens are derived from the source, account identity, roles, evidence
references, and the bounded redacted excerpts used for observation. Copy 1 to 25 tokens from a
single PR and pass them as repeated `--select <token>` values for that PR. Staging reads the
evidence again and verifies every token before creating drafts exclusively in the default inbox or
the directory selected with `--drafts-dir`. Coverage describes the evidence actually observed.
Changes outside the reported collection limits or beyond the prepared excerpts are not checked.

`review-drafts --review <file> [--drafts-dir <path>] [--draft <filename> ...]` exclusively saves a
`clarissimi.review-batch/v1` manifest. `review-drafts --review <file> --approve [--ledger <path>]
[--out-dir <path>]` checks the saved hashes, approves and imports the entire batch, and regenerates
outputs once. Approval is explicit and cannot be enabled by a provider/config default. Drafts are
bounded to 512 KiB each, manifests to 16 MiB, and pending entries to 25. With no `--draft`, the CLI
scans up to 1,000 inbox JSON files and skips records with valid approval snapshots. Repeat `--draft`
with distinct JSON basenames to review only those pending files, including in larger inboxes.
Every explicit selection must be a regular pending file in the chosen inbox. Selection is accepted
when generating the manifest. `--approve` takes its selection from the existing manifest.
Rejected imports preserve prior ledger/output and draft approval states. Output follows
the existing usage, invalid-config, invalid-ledger, policy-rejection and write-failure exit meanings.

`render-review --review <file> --out <path.html>` reads the bounded v1 manifest and verifies its
embedded assessment hashes before exclusively creating the HTML file. The render uses the saved
snapshot. The page has no remote assets, scripts, or approval controls. The manifest and inbox
files are left intact for the explicit approval step, which verifies current draft content.

With `render-review --interactive`, the offline HTML enables filtering and an explicit download
through a fixed inline script pinned by its SHA-256. All entries start undecided. The export
includes hidden entries and becomes available once each draft has a decision. Reloading clears
unsaved choices. Only the CLI applies the downloaded file.

`review-drafts --review <file> --approve --decisions <file>` requires a decision file of at most
256 KiB. Use `schemaVersion` `clarissimi.review-decisions/v1` and an `entries` array with exactly
one `filename`, `contentSha256` and `decision` per manifest entry. Allowed values are `approve`,
`defer` and `request_changes`. Order is immaterial. Copy each filename and hash from the review.
The CLI verifies all reviewed assessments and inbox drafts, imports approvals in manifest order
and rebuilds derived files once. With zero approvals it skips publication. Other decisions stay
in the local file and leave their drafts pending. The decision file conveys no approval on its own.

### Release plan and acknowledgments

Both commands read a `clarissimi.release-scope/v1` JSON file of at most 256 KiB with distinct local
paths and case-insensitively distinct GitHub repository names. Supply 1 to 25 repository entries
with `path`, `repository`, and up to 25 unique positive integer PRs across the scope. `release-plan`
and `release-notes --scope-prs` require `pullRequests` for each repository.
Date-based `release-notes` accepts entries without PR lists.

`release-scope --repo <owner/name> --from-tag <tag> --to-tag <tag> --out-dir <new-directory>`
compares an older tag with a newer descendant tag. `--checkout <path>` selects the local checkout
recorded in generated scopes and defaults to the current directory. GitHub access uses
`GITHUB_TOKEN` or `GH_TOKEN` and runs without a token where public API access and rate limits allow.
Private reads need Contents and Pull requests read access. The command compares pinned commit
SHAs over at most four pages of 25 commits, follows at most four annotated tag objects per tag,
and reads one association page per observed commit. The 21st association is a sentinel for the
20-item reporting limit. Each request uses the existing timeout and response-size bounds.
Comparison pages are checked in order. Association reads run up to three at a time under a
shared budget of 114 GitHub GETs per invocation, including tag objects and comparison pages.
The report keeps comparison order. A failed read stops new requests while already started
association reads settle.

The command creates a new directory under an existing parent. `review.json` records the tag SHAs,
observed coverage, per-commit results, and suggested scope files. Only a unique, merged same-repo
association with its merge commit in the observed range contributes a suggestion. Review missing,
ambiguous, truncated, or out-of-range associations before using the scopes. A limited comparison
can still produce draft scopes from the observed commits. If there are no suggestions, only the
review report is created. A GitHub read failure stops the command before creating the directory.
Relative paths resolve from the scope file's directory.

For longer releases use `--all-pages --work-dir <new-directory>` in place of `--out-dir`
and `--progress`. This mode automatically checkpoints to `progress.json` and creates
`review/review.json` and ordinary v1 scope parts after collection. The optional
`--request-budget <1-1050>` counts tag, comparison and association GETs per run
(default 1,050). Resume an interrupted run with `--resume` and enough budget for tag
checks and remaining reads. Only add `--use-pinned-tags` to accept the saved endpoints.
Resume skips recorded pages and completed association reads. Use a fresh work directory
for a completed run. After forced termination check for an active writer before removing
any leftover `progress.json.lock`.

The same base and head apply to all 40 possible pages. Ordered segments contain up to
100 commits each, with zero-based offsets. A single review covers at most 1,000 commits.
Commit associations can reference merge commits in another segment. Duplicate SHAs,
inconsistent totals and missing page entries stop collection. A missing head or a range
over the limit cannot yield complete confirmation. Use the same `release-scope-confirm`
commands on this review. One decision applies to one observed SHA. The union of PRs is
sorted and split into 25-PR scopes. Planning and aggregation accept the resulting
`confirmed.json` alongside conventional confirmations. Existing repository, PR and
account identity rules apply across parts.

Add `--progress <path>` to create a local `clarissimi.release-scope-progress/v1` journal of
at most 256 KiB. Use a separate path outside the output directory and managed repository
paths. A journal saves resolved tag SHAs, each validated comparison page and each completed
association outcome, along with failed read steps and their error categories. It does not
store credentials or raw GitHub responses. Valid incomplete coverage and capped associations
remain visible in the review. A failed read is retried on resume, subject to the same bounds.

Repeat the repository and tag arguments with `--progress <path> --resume`. The CLI checks the
live tags against the saved SHAs before reusing any compare or association result. Add
`--use-pinned-tags` with `--resume` to use both saved SHAs without tag lookups. To collect
a new range after a tag moves, start with a fresh progress file. The output directory must
still be new. Keep the journal local, especially for private repositories. The sibling
`.lock` protects the journal while it is open. After a forced process stop, check that
its recorded owner has exited before removing a leftover lock and resuming.

`release-scope-confirm --review <review.json> --template` prints a
`clarissimi.release-scope-decisions/v1` document with `reviewSha256` and an empty `decisions`
array. Edit that array, then pass the file to
`release-scope-confirm --review <review.json> --decisions <decisions.json> --out-dir <new-directory>`.
The review digest covers the original file bytes. If the report changes, generate a fresh template
and recheck the decisions. Each input is UTF-8 JSON of at most 256 KiB.

Each decision takes an observed full commit SHA as `commit`, an `action` of `include` or
`exclude`, and a nonempty `reason` of at most 500 characters. An inclusion also requires a
positive safe-integer `pullRequest` in the review's repository. The maintainer can supply a number
found during manual review. An exclusion is per commit. If another included commit resolves to
the same PR, it still contributes that PR once. With no explicit decision, matched commits retain
their suggestions and other commits remain unresolved.

Confirmation runs offline. It writes `confirmed.json` and v1 scope parts under an explicit new
directory, using `--checkout` or the current directory. The manifest is
`clarissimi.release-scope-confirmation/v1` and records decisions, pinned tags, original coverage,
and each scope part's canonical JSON SHA-256. Status is `partial` if any observed commit stays
unresolved or the comparison was incomplete. If there are no selected PRs, only the manifest
is written. Pass the generated scope parts to existing commands.

`release-notes-aggregate --confirmed <confirmed.json> [--confirmed <confirmed.json> ...]
--out-dir <new-directory> [--section]` combines up to 25 confirmation manifests and at most 1,000 distinct
repository/PR selections. Each manifest and adjacent scope part is a regular UTF-8 JSON file
of at most 256 KiB. The CLI verifies each part's canonical hash and repository/PR selection and
rejects conflicting checkout mappings. Relative paths resolve from each scope part. Use local
confirmations and checkouts you trust.

The command reads each selected repository ledger once and saves `notes.md` and `report.json`
under a new directory with an existing parent. `report.json` uses
`clarissimi.release-recognition-report/v1` and includes confirmation coverage, repository ledger
status, per-PR approval digests, and acknowledgment groups. The report is limited to 32 MiB.
An unavailable ledger produces unknown recognition for its selected PRs and does not discard
other repositories' results. Unresolved or uninspected commits leave coverage partial. A verified
empty selection remains reportable. An invalid manifest or altered part fails before writing.

`--section` also saves `acknowledgments.md` in the same directory. This insertable Markdown uses
the full report's approved wording and evidence links. It leaves out the scope and local ledger
diagnostics, labels partial coverage, and is empty when there are no approved entries.

`release-notes-aggregate --handoff` also writes `handoff.json` and implies `--section`.
The manifest records both raw artifact digests, all selected repository scope digests, and
the applied policies and results. Use `--baseline` to compare with a saved aggregate report
or Action snapshot. `--require-comparable` or `--baseline-sha256` requires a baseline.
A supplied pin is enforced. `--require-confirmed-coverage` checks the current report
independently. Policy rejection occurs before output creation.

`release-handoff-verify --handoff <handoff.json> [--handoff-sha256 <digest>]` checks a trusted
`clarissimi.release-handoff/v1` manifest against its adjacent `report.json` and
`acknowledgments.md`. It validates the report's scope hashes and coverage. The historical
baseline decision is recorded by the generating run. The optional pin checks the exact
manifest file bytes obtained through a trusted channel.

`release-draft-sync --repo <owner/name> --tag <tag> --handoff <handoff.json>` verifies
the same handoff files as local composition and checks for a matching confirmation head
tag in the requested repository. The entire handoff section is used, including other
repositories in an aggregate. Supply `--handoff-sha256` to pin the input. Preview is
the default and accepts explicit `--dry-run`. The command uses GitHub GET requests only.
Draft listing requires push access. The reader scans up to 50 pages of 20 releases,
requires one unpublished match, and checks its ID, tag and publication state again on
the detail response. An exhausted listing limit stops the operation.

To export locally use `--apply --expected-body-sha256 <digest> --out <new.md>` together.
The expected digest covers the UTF-8 bytes of the last fetched draft body, treating null
as empty. The command never patches or publishes. The
[GitHub conditional request rules](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)
do not guarantee an atomic release update. A digest check covers the local export only.
Use a fresh preview if another tool subsequently edits the release.

`release-draft-compose --handoff <handoff.json> [--handoff-sha256 <digest>] --draft <draft.md>
--out <new.md>` verifies the handoff and writes a new UTF-8 Markdown file. It appends a
managed section or replaces only the text between one standalone
`<!-- clarissimi:acknowledgments:start -->` and `<!-- clarissimi:acknowledgments:end -->` pair.
The draft's other bytes, including its BOM and existing line endings, are preserved. Markers
in fenced examples are ignored. Wrap a legacy acknowledgments heading in the markers to
take it over. An empty section clears the marked region or leaves a markerless draft as is.
The manifest is limited to 64 KiB. Report, section, draft input, and composed output are
each limited to 32 MiB. Verification and composition run without network access.

`release-report-diff --baseline <report.json> --current <report.json> [--json]` reads two
trusted `clarissimi.release-recognition-report/v1` files. Each input must be a regular UTF-8
JSON file of at most 32 MiB. The CLI checks both scope digests against their repository and
PR sets. Use an aggregate `report.json` or the Action's optional release snapshot.

The diff covers the union of repositories selected or confirmed on either side. It shows
added and removed selections separately and compares approval records on shared PRs using
the same rules as the Action. It reports ledger status and known confirmation coverage on
both sides. An unknown ledger produces unverified findings. The command reads only the two
report files and prints its result without contacting GitHub or a provider.

`--repo <owner/name>` limits the result and scope digest checks to one case-insensitive
GitHub repository. Both input documents must still be structurally valid.
`--baseline-sha256 <digest>` checks the baseline's exact bytes before JSON parsing. A byte
mismatch marks approval comparison unverified for the selected repositories. The digest
is advisory unless required comparability is enabled.

`--require-comparable` applies the Action's comparability rule to each selected repository
with PR selections. Unchanged and changed approvals pass on an identical, verified PR
scope. A changed PR scope, an invalid or unavailable baseline, or an absent selection
fails the policy. An unavailable current ledger uses the Action's ledger failure exit.
Coverage-only entries do not count as comparable PR selections.

`--require-confirmed-coverage` independently checks confirmed tag ranges in the current
report. It groups ranges by repository and directed base/head SHA. A known partial entry
takes precedence for a range, and a repository with no current confirmation is unknown.
A complete range with zero selected PRs qualifies. In an unscoped run, repositories only
in the baseline are outside the current coverage check. The policy applies to the ranges
represented in the current report.

All three planning forms accept `--concurrency <1-6>` and `--stats`. Staging rejects both.
By default PRs are read serially with up to three linked issue reads. An explicit limit
caps both outstanding PRs within a repository and GitHub reads including nested lookups.
Use 1 for strictly serial reads. Reports and checkpoint writes retain input order.
Repositories and batches stay sequential. Resume may use a different limit.
Within one invocation, matching public issue reads share a pending request and successful
results across batches (up to 8 MiB of serialized results). Failed reads are evicted.

`release-plan --scope <path> [--out <plan.json>]` reads the canonical ledger and draft inbox for
each checkout, and observes both inputs and the ledger writer lock. It uses the candidate-only GitHub
read budget and never calls a recognition provider while planning. It reports the observed PR
author, reviewers, and linked-issue reporters and their state in the local ledger and inbox. It
continues after an inaccessible PR or checkout. Choose a separate output file to save the report.

`release-plan --confirmed <confirmed.json> ... --out-dir <new-directory> [--batch <number>]`
validates 1 to 25 confirmation manifests and all their parts before requesting GitHub evidence.
It orders up to 1,000 distinct repository/PR pairs by repository and numeric PR, and queries up to
25 pairs per execution. `--batch` selects a one-based slice, defaulting to 1. Reuse the same
confirmations with a new output directory for another batch. Empty confirmed selections yield an
empty first batch without GitHub queries.

For confirmed batches, `--plan-progress <path>` creates a separate local checkpoint.
`--resume` requires the same confirmation files and contents, resolved checkouts, and batch.
The checkpoint contains completed GitHub candidate lookups only and is limited to 8 MiB.
It can contain candidate metadata from the selected repositories. Keep it in a trusted local
location. Resuming rebuilds ledger and inbox status and retries partial and unavailable lookups.
Checkpoints use short writer locks. If a forced stop interrupts a checkpoint write and leaves
its sibling `.lock` file, confirm that its recorded process is gone before removing the lock
and resuming. Use a new destination when a prior run already created the output directory.
`--progress` continues to track draft staging and uses its original file format.

The command writes `index.json` and one ordinary v1 plan per original scope part with PRs queried
in that batch. Overlapping parts share the same lookup results. For staging, use `--scope` with
the original part and `--from-plan` with its paired plan. This planning form does not take staging
options. GitHub collection, inventory observation, and staging use the same rules as scope-based
planning.

`release-plan --confirmed <confirmed.json> ... --all-batches --work-dir <new-directory>`
runs the same ordered batches of up to 25 PRs, with a separate lookup checkpoint per batch.
It accepts `--resume` for an existing directory and excludes `--batch`, `--plan-progress`,
`--out-dir` and staging flags. Keep the directory, inputs, their order and checkouts stable.
Each attempt writes a separate directory. The atomic `work.json` update selects the current
generation after its index and scoped plans are saved. Interrupted or superseded generations
may remain on disk. Follow the reported index paths. Resume verifies artifact digests before
any GitHub lookup, skips complete generations and retries incomplete batches using checkpoints.
When a batch fails, fix the reported problem and resume. If a writer dies while saving, verify
the owner of a remaining sibling lock before removing it. Changed confirmations or modified
plan files require a new work directory. Work receipts detect drift in trusted local files.

`recognition-gaps --work-dir <directory>` reads managed planning work offline. It combines
verified batch indexes, completed checkpoint lookups, approved ledger identities and current
inbox entries within the confirmed scope. Each repository, PR and GitHub ID counts once.
Pass up to 25 pairs of `--review <path> --decisions <path>` in matching order. Decisions
must match every reviewed filename and digest. Deferred and revision-requested entries
must still match the inbox. Repeated entries and unrelated drafts are rejected. A recorded
identity takes precedence. An approval choice alone cannot make a contribution recorded.
With multiple pending drafts, a request for changes takes priority and deferral requires
every draft to be deferred. No review input means pending drafts stay pending.

`recognition-link --work-dir <directory> --repo <owner/name> --pr <number> --account-id <id>
--evidence <url>` stages one draft for a confirmed merged PR. Both resources must be
publicly readable without a token. Supply the canonical GitHub URL of a different issue
or PR in the same repository. Only the verified evidence author is eligible. This command
does not infer relevance from text or retain the issue body. It checks the ledger and
standard inbox again under the ledger lock and writes exclusively. Use the existing review
and approval workflow. No provider request, public output or remote write occurs.

`release-status --work-dir <directory>` reads the confirmations, batch results, checkpoints,
ledger and inbox offline. It counts repository/PR/account entries in saved indexes, including
partial results. Lookups interrupted before index publication appear only in checkpoint counts.
Optional `--review <path>` checks the saved review hashes and matching checkout and PRs.
Optional `--handoff <path> [--handoff-sha256 <digest>]` verifies the handoff and compares the
report digest against a fresh local aggregate. Status never stages, approves or publishes.
Draft staging still performs live eligibility checks.

`release-plan --scope <path> --select <token> [--select <token> ...]` accepts up to 25 unrecorded
items from one checkout per invocation. It rechecks only selected PRs and validates every token
before staging. A token binds the checkout and source to the account. Reviewer and reporter tokens
also bind the evidence from candidate-only discovery. Candidate selection uses deterministic
staging, and selecting the PR author uses the existing full collection and provider. This flow
uses the configured JSON settings or the default provider for authors and never runs TypeScript
config. The standard inbox must resolve inside the checkout. Before exclusive staging, the CLI
rechecks local recognition under the existing ledger lock. Staging creates unapproved drafts for
the ordinary review workflow.

`release-plan --scope <path> --from-plan <plan.json> --repo <owner/name> --candidate <pr:account-id>`
loads up to 25 distinct selections from a saved v1 plan of at most 16 MiB. Repeat `--candidate` for
more accounts in the selected repository. It requires the same scope file and checkout as the
saved plan and resolves only unrecorded entries. The observed token and account must still match
when rechecked. The CLI derives all paths it writes from the current scope. Use a refreshed plan if
the recheck fails. `--from-plan` cannot be combined with `--out` or `--select`.

Release staging shares identical successful GitHub reads within the command. Queries with
different limits or authorization scopes remain distinct. Add `--progress <path>` to either
staging form to keep local progress outside generated outputs, the scope, saved plan, and inbox.
Resume with the same checkout, ordered selection, and `--progress <path> --resume`.
Completed drafts are checked against saved SHA-256 hashes. If a stored draft still needs writing,
the command rechecks live selection and local eligibility, then writes it exclusively.
Use `--retry-provider` with `--resume` to permit another attempt after an unknown provider outcome.
Provider options must match for subsequent calls. Keep the progress file local. Inspect any
changed, missing, or partial draft before proceeding. A force-stopped process may leave local
locks. Follow the [lock recovery procedure](../ops/backup-and-restore.md).
This option uses `clarissimi.release-progress/v1`; the `recognize` command keeps its own progress format.

`release-notes --scope <path> --from <date> --until <date> --out <notes.md|notes.json>` reads the
canonical approved ledgers offline. Calendar dates use `YYYY-MM-DD` UTC with an inclusive start
and exclusive end. The report includes approved wording and HTTPS evidence links by contribution
type. Records lacking `mergedAt` are identified separately without their recognition wording.
This command and the planning output use exclusive file creation outside managed paths.

`release-notes --scope <path> --scope-prs --out <notes.md|notes.json>` limits the same approved
ledger projection to listed repository and PR pairs. With no date flags, selected records lacking
`mergedAt` are included. Supply both date flags to intersect the PR selection with the date window
and list matching undated records separately. Only the opt-in PR-scoped JSON uses v2.

### Local export and workspace status

`clarissimi export-all-contributors --out <proposal.json>` exclusively saves a GitHub All
Contributors proposal. It reads the canonical ledger or `--ledger <path>`, and an optional existing
`.all-contributorsrc` or the required file selected by `--all-contributorsrc <path>`. Existing JSON
configuration is limited to 4 MiB. The configured GitHub project scopes the export, otherwise the
CLI can infer a single repository or accept an explicit `--repo <owner/name>`. An explicit selection
must match any configured project. A shared ledger without a configured project needs `--repo`.
`--exclude-automation-contributors` filters ledger additions and preserves manually entered rows.

The proposal preserves existing entry order, metadata, contribution objects, and configuration
fields. It adds distinct mapped types to existing case-insensitive logins and appends eligible new
entries. The mapping covers `bug_fix` to `code`, `bug_report` to `bug`, `documentation` to `doc`,
`accessibility` to `a11y`, and the same names for `test`, `maintenance`, `security`, `translation`,
and `example`. Other types are reported by login, with no automatic equivalence assigned.
The CLI rejects ambiguous logins, uses only approved records, and creates no source file changes.

`--review` adds a versioned review with record hashes, proposed entry changes, and conflicts. It
can run without `--out`, which makes the review read-only. `--decisions <path>` implies `--review`
and loads at most 4 MiB of JSON with schema `clarissimi.all-contributors-decisions/v1`. Its
`repository` must match the selected repository. Each item in `decisions` identifies a record by
`accountId`, `pullRequestNumber`, and `contentSha256` copied from the review. `type` overrides that
record's default mapping with a standard All Contributors keyword or a configured custom type.
No type is inferred from a linked issue. `targetLogin` selects an existing config entry
case-insensitively. When it differs from the current ledger login, the proposal renames that entry
in place, preserves its metadata and linked contributions, and updates a matching canonical GitHub
profile URL. Renaming must reference a record with the current ledger login. Multiple claimed
targets, competing accounts, changed or missing records, and invalid decisions must be resolved
before saving. This is a local review and performs no GitHub account lookups.

`clarissimi workspace-status --repo <path> [--repo <path> ...]` reports on up to 25 explicit local
directories, in selection order. It inspects the canonical ledger and the standard derived files
against the local JSON config or normal defaults. Existing TypeScript config is reported and the
derived comparison is blocked. It lists valid pending drafts, valid approvals, and invalid files as
counts and invalid filenames. A missing inbox counts as empty. The existing 1,000 JSON filename and
512 KiB per-draft limits apply. The command writes only its report to stdout and does not take locks.
Use the reported per-directory next actions to handle individual findings.

With `--consistent`, workspace status observes the canonical ledger, default configs, the derived
files, and the ledger writer lock around each comparison. It retries once after an observed change
or lock. If the second attempt is unstable, it reports `outputs.status: unstable` with exit `7`
and suggests a later check. The option adds `outputs.attempts` for a comparison that reaches
observation. It performs a read-only best-effort check, and draft inventory is independent.
Workspace status and rebuild checks compute only derived outputs when checking against the same
canonical ledger. A rebuild check at a separate destination also checks its copied ledger.

### `clarissimi help` and `clarissimi --help`

Prints the current command list and common flags. Help output is informational and must not read
configuration files, ledger files, provider credentials, GitHub tokens, or repository evidence.

`clarissimi <command> --help` shows only that command's description, usage, options, positional
arguments where present, and allowed choices, generated from the shared command descriptor.
Global `clarissimi help`, `clarissimi --help` and no command keep the overview. Unknown commands
with `--help` are usage errors with exit code `1`.

### `clarissimi validate-config`

Validates Clarissimi configuration without collecting GitHub evidence or calling a provider.

The current implementation validates `clarissimi.config.ts` or `.clarissimi/config.json`. If both
default config files exist, the command fails closed and requires `--config <path>` to choose one.
TypeScript config files must be named `clarissimi.config.ts` and export a default config object.
The optional `markdownSummary` field accepts `none`, `table`, or `gallery`. `none` is the default.
`table` adds compact counts; `gallery` adds stable-id GitHub avatars. Both preserve the existing
detailed `CONTRIBUTORS.md` sections.
Approved bot and AI-agent contributors are displayed by default. Config
`includeAutomationContributors: false` or CLI `--exclude-automation-contributors` hides them only
from derived contributor outputs and preserves the canonical ledger.

### `clarissimi validate-ledger`

Validates `.clarissimi/contributions.jsonl` schema versions, required fields, and parseability.
It also rejects duplicate public records with the same contributor platform, contributor id,
repository, event, and pull request number.

### `clarissimi recognize (--fixture <path> | --github-fixture <path>) --mode dry-run [--config <path>]`

Runs a fixture-based recognition flow. The default provider is the deterministic fake provider.

`--fixture` accepts Clarissimi's internal evidence fixture shape: contributor identity, prepared
evidence input, optional provider hints, and optional maintainer approval status.

`--github-fixture` accepts a GitHub-shaped merged pull request fixture and routes it through
`packages/github` before redaction and fake-provider drafting. It does not call the live GitHub API,
read tokens, or infer linked issues and review comments.

The fixture-first implementation does not write files in this command. If a fixture explicitly
contains approved maintainer status, the command may render public output previews.
`--markdown-summary none|table|gallery` overrides the config value for the preview.

Provider selection flags:

- `--provider fake`: default deterministic provider for tests and local correctness checks
- `--provider openai-compatible`: explicit live provider path
- `--provider-model <model>`: required for `openai-compatible`
- `--provider-endpoint <url>`: optional OpenAI-compatible chat completions endpoint
- `--provider-endpoint-trust <public|private-network>`: endpoint trust policy, default `public`;
  public mode resolves every address, rejects mixed private answers, pins the connection, and does
  not follow redirects; private-network is an explicit opt-in for trusted self-hosted gateways
- `--provider-thinking disabled`: optional compatibility setting for providers that emit hidden
  reasoning in message content unless thinking is disabled

`openai-compatible` requires `CLARISSIMI_PROVIDER_TOKEN` in the process environment. Provider
tokens must not be stored in config files or passed as command-line arguments.

### `clarissimi rebuild`

Rebuilds derived outputs from `.clarissimi/contributions.jsonl`.

The fixture-first implementation previews rebuilds by default and writes files only when `--out-dir`
is explicit. Rebuild fails before writing derived outputs when the selected ledger contains
duplicate contribution identities.
When `<out-dir>/.clarissimi/contributions.jsonl` is the selected ledger, rebuild leaves that
canonical ledger unchanged and writes only derived files. A different output directory also receives
a ledger copy. Writing rebuilds require an existing input ledger, including the default path.
An export refuses to remove or change records already in the destination ledger. Select the
correct input or a separate empty output directory instead of replacing another repository's history.
Writing rebuilds share the ledger lock with `import-draft` so a concurrent import cannot be replaced
by an older rebuild snapshot. Exports and imports lock both input and destination ledgers in
canonical path order, including directory aliases. Ledger path errors take precedence over
default configuration path errors when reading or rebuilding outputs.
Rebuild loads the selected or default Clarissimi config. `--markdown-summary none|table|gallery` overrides
`markdownSummary` for that run.
`rebuild --out-dir <path> --check` compares the existing output files byte-for-byte with a fresh
rendering under the same configuration and exits without replacing them. It requires `--out-dir`
and an existing canonical ledger. It uses the same temporary ledger lock as a writing rebuild and
reports only missing or mismatched
file names. When the output ledger is the selected canonical ledger, it checks only the derived
files; a separate output directory also checks its ledger copy. Exit code `8` means output drift;
run `rebuild --out-dir <path>` without `--check` to repair it.

### `clarissimi render-page --out-dir <path>`

Renders one repository-owned contributor page from `.clarissimi/contributions.jsonl`. The command
requires an explicit output directory and writes exactly `<out-dir>/index.html`. It loads the
selected or default config and supports `--exclude-automation-contributors` as a display-only
override; approved bot and AI-agent records remain in the canonical ledger.

The page contains inline CSS and no JavaScript. It may load GitHub avatar images when viewed, but a
content security policy denies other remote and executable content. Profile and evidence links must
pass the shared safe-HTTPS validation. Contributor order is deterministic and not based on counts.

The command does not call GitHub or a provider, mutate the ledger, deploy GitHub Pages, rewrite the
README, or create a hosted service. `--json` reports the absolute ledger, output directory, and page
paths without embedding the generated HTML.

### `clarissimi analytics recent-share`

Calculates maintainer-only recent recognition share from approved ledger records.

By default, the command reads `.clarissimi/contributions.jsonl`, uses a 90-day window ending at the
current time, and writes only to stdout. `--as-of <iso-date>` makes the window deterministic for
release retrospectives or tests. `--window-days <days>` changes the lookback window.

`analytics recent-share` validates `--as-of` and `--window-days` before reading the ledger;
invalid options are usage errors (exit code `1`) even when the ledger is missing or malformed.
A positive integer `--window-days` must also yield a starting date within JavaScript's supported
Date range relative to `--as-of`; otherwise, use a shorter window or a later cutoff.

The command may report internal recognition weight and recognition share for maintainer review. It
must not write `.clarissimi/contributors.json`, `CONTRIBUTORS.md`, static public JSON, or any public
scoreboard artifact.

### `clarissimi stage-draft --draft <path>`

Stages an agent-authored `clarissimi.assessment/v1` JSON draft for maintainer review under
`.clarissimi/drafts/`.

The draft file may also be a `clarissimi.draft-envelope/v1` object with an `assessment` field. The
command validates the contained assessment, accepts only `maintainerApprovalStatus: "draft"`, strips
raw evidence excerpts, and writes a deterministic review file based on repository, event, and pull
request number. It refuses to overwrite an existing staged draft by default.

The command does not import records into `.clarissimi/contributions.jsonl`, decide approval, call
providers, fetch GitHub evidence, create pull requests, or store AI/provider provenance.

By default, `--drafts-dir` is `.clarissimi/drafts`.

### `clarissimi approve-draft --draft <path>`

Approves a staged draft after maintainer review by rewriting the selected file as a sanitized
`clarissimi.assessment/v1` document with `maintainerApprovalStatus: "approved"`.

The draft file may also be a `clarissimi.draft-envelope/v1` object with an `assessment` field. The
command validates the contained assessment, accepts only current `draft` approval status, strips raw
evidence excerpts, omits AI/provider provenance, and writes only the approved assessment document.

The command does not import records into `.clarissimi/contributions.jsonl`, rebuild derived public
outputs, decide approval without maintainer intent, call providers, fetch GitHub evidence, mutate
branches, or create pull requests. Use `import-draft` after this command to publish the approved
record into the ledger.

Approval resolves file symlinks and directory aliases to the canonical target before rewriting,
preserves file symlinks, and reports that canonical target in `approvedDraftPath`. Drafts with
multiple hard links are refused, exit code `7` (write failure), before either alias changes,
since atomic replacement would leave another alias unapproved. Copy the draft to a separate
file before approving.

### `clarissimi import-draft --draft <path>`

Imports an agent-authored `clarissimi.assessment/v1` JSON draft. This command is for workflows
where a maintainer gives a PR or issue URL to an already-running AI coding agent, and the agent
returns a Clarissimi-compatible assessment document.

The draft file may also be a `clarissimi.draft-envelope/v1` object with an `assessment` field. This
allows an agent to delegate drafting to another LLM and include local provenance metadata without
putting that provenance in the public ledger.

The command validates the draft, rejects non-public approval states, appends the sanitized public
record to the selected ledger, refuses duplicate contributor/source pull request records, and
rebuilds derived outputs. It does not call providers, read provider tokens, fetch GitHub evidence,
decide approval, mutate branches, create pull requests, or store AI/provider provenance in public
recognition records.

An `approved` draft must carry a matching `approvalSnapshot`. A missing snapshot is a policy
rejection before any ledger write. `--allow-legacy-approval` explicitly permits an older approved
draft with no snapshot; it never permits a mismatched snapshot. External `auto_approved` drafts
are rejected because no repository auto-approval policy is configured; the override does not
permit them.

By default, `--ledger` is `.clarissimi/contributions.jsonl`. The override is for local validation,
test fixtures, and recovery workflows; it is not an MVP monthly or yearly partition mode. Public
derived outputs still use the canonical Clarissimi output paths when `--out-dir` is explicit.
Writing commands resolve ledger path aliases before taking the sibling lock; successful JSON output
reports that canonical path. Import rejects a ledger with multiple hard links before replacement,
so another link cannot silently retain an older record set.
Import loads the selected or default Clarissimi config. `--markdown-summary none|table|gallery` overrides
`markdownSummary` when derived files are rendered.

### `clarissimi completion <bash|zsh|fish|powershell>`

Writes a deterministic static completion program for the selected shell to stdout. The supported
shell names are exactly `bash`, `zsh`, `fish`, and `powershell`.

The command does not install completion, write files, enumerate paths, load config or ledgers, read
environment variables or credentials, call a provider or GitHub, or make network requests. Help,
supported-option rejection, and completion consume one typed command descriptor. Schema-owned
provider and presentation values remain imported from `packages/schemas`.

`completion --help` shows the completion command's usage, shell choices and supported options.
`--json` is unsupported because successful stdout is the shell
program itself. Missing, unknown, or extra shell arguments and unsupported flags are usage errors.

## Modes

- `dry-run`: writes no recognition files
- `propose`: prepares changes for maintainer review
- `commit`: reserved future direct-write mode; current CLI commands do not write recognition files
  directly to the current branch

## Argument Handling

Current CLI commands are flag-only except for the `analytics recent-share` subcommand selector and
the single required shell selector accepted by `completion`.

The command must remain the first argument, and supported boolean flags consume no value,
appearing before or after positional selectors, so `analytics --json recent-share` is accepted.
Valued options consume their next argument or use `--flag=value`. Explicit assigned values on
boolean flags like `--json=false` and unexpected positionals on flag-only commands, including
when `--help` is supplied, remain usage errors.

Unexpected positional arguments fail as usage errors before config loading, ledger reads, provider
resolution, draft writes, completion generation, or rebuild work begins.

Each command accepts only the flags listed in its command contract and help output. Unknown flags,
including flags that belong to another command, must fail as usage errors before config loading,
ledger reads, provider resolution, draft writes, or rebuild work begins. Repeating the same flag is
also a usage error instead of silently selecting the first or last value.

Options with a fixed set of values are validated before config loading, evidence reads,
provider calls, or output writes, even with `--help` or when the selected provider would not use
them. Invalid values return usage code `1`, list allowed choices, and never echo the rejected value.

## Exit Codes

The implemented CLI exit-code taxonomy is:

| Code | Meaning                                 |
| ---- | --------------------------------------- |
| `0`  | success                                 |
| `1`  | usage error                             |
| `2`  | invalid config                          |
| `3`  | invalid ledger                          |
| `4`  | provider or fixture recognition failure |
| `5`  | provider schema validation failure      |
| `6`  | policy rejection                        |
| `7`  | write failure                           |
| `8`  | derived output drift                    |

The initial numeric values `0` through `7` are recorded in
`docs/adr/0014-add-fixture-first-cli-package.md`. Exit code `8` is the output consistency check;
all values are implemented in `packages/cli/src/exit-codes.ts`.

## Review Blockers

- A command writes public recognition without approval or configured policy.
- A draft staging command writes into the public ledger.
- A command sends provider input before redaction.
- A command uses live LLM tests as core correctness tests.
- A command exposes raw provider output by default.
