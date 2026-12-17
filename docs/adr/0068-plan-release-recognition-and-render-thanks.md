# ADR 0068: Plan Release Recognition and Render Thanks

- Status: Accepted
- Date: 2026-12-06
- Owner: Repository maintainers

## Decision

A `clarissimi.release-scope/v1` file lists local directories and their explicit GitHub repository
names. For `release-plan` it also lists merged PR numbers. Planning uses the bounded candidate-only
collector and checks the canonical ledger and standard inbox against the existing contribution
identity. The plan reports recorded, pending review, unrecorded, and unknown identities with local
inspection and GitHub coverage. Planning optionally saves a separate local JSON report.

Selection tokens bind an eligible identity to its repository, local checkout, and observed source.
Reviewer and reporter tokens also bind the observed candidate evidence. Explicit selection stages
one local repository per invocation. The CLI checks the selected PRs and local state again before
staging. It uses the existing deterministic candidate draft, or the existing live recognition
provider for a selected PR author. The CLI rechecks the ledger and inbox under the ledger lock
before exclusive draft creation. These drafts use the existing review and approval workflow.

`release-notes` reads approved ledger records from the explicit repositories and a UTC merge-date
range. It writes local Markdown or JSON grouped by contribution type and reports undated records
separately. The notes render the approved public wording and checked evidence links.

## PR-scoped acknowledgments and saved plan selection

An opt-in PR-scoped export matches approved records by GitHub repository and PR number from the
scope. An optional UTC merge-date window further limits that selection. Without a window, a selected
record can be credited even when its merge date is absent. The PR-scoped JSON document uses
`clarissimi.release-notes/v2`. The date-based export keeps its existing v1 format and behavior.

A saved `clarissimi.release-plan/v1` report can supply the observed tokens for a maintainer's
explicit checkout, PR, and account selections. The current scope owns all filesystem targets.
Only entries marked unrecorded in the saved plan are selectable, and the existing staging
rechecks the live identity, token, ledger, and draft inbox before any selected draft can be written.
The saved report alone grants no approval.

## Resumable release staging

Release staging reuses successful GitHub reads for identical requests within one invocation,
including the authorization scope and pagination parameters in the key. A new invocation
rechecks outstanding selections. Release staging can opt into a local
`clarissimi.release-progress/v1` journal for the same checkout and ordered selection tokens.
The journal saves a draft and its hash before inbox creation, then keeps a receipt once the
draft is staged. Resume verifies completed receipts without collecting their evidence again.
Before writing a saved draft that is still absent, it rechecks the selected account and local
eligibility. An unknown provider result requires explicit retry. The existing
`clarissimi.recognition-progress/v1` format continues to serve `recognize`.

## Tag-based scopes and CI reports

The CLI's `release-scope` command takes a GitHub repository, two tags, and an explicit new output
directory. It resolves exact lightweight and annotated tag refs to immutable commit SHAs,
compares up to 100 commits over four pages, and checks up to 20 PR associations per commit.
The older tag must be an ancestor of the newer one. Comparison pages are checked in order.
Only an unambiguous, merged PR in the selected repository with a merge commit in the observed
range becomes a suggestion. The review report records unmatched or ambiguous commits and
comparison or association limits. Suggested scopes use `clarissimi.release-scope/v1` in parts of
at most 25 PRs. Maintainers review these lists before using them for planning or acknowledgments.

Opt-in Action mode `release-report` reads one v1 scope and the canonical approved ledger inside the
workflow repository checkout. It reports scoped PRs with approved records, PRs awaiting
recognition, and unknown PRs if the ledger is missing or unusable. An unusable ledger fails the
check; pending PRs are informational. The same PR-scoped renderer as the CLI produces the
acknowledgments. Only runner summaries and explicitly named report artifacts may be written.
The mode requires no GitHub API or provider calls, and does not load repository config code.

## Resumable tag collection

`release-scope --progress <local-path>` keeps a separate
`clarissimi.release-scope-progress/v1` journal with the repository, tag names, resolved commit
SHAs, validated comparison pages, and completed per-commit association outcomes. It records
failed reads by step and category without storing provider responses or credentials. The CLI
uses the existing file lock and atomic replacement to serialize progress updates.

On `--resume`, the CLI checks saved tag SHAs against the live tags before using saved pages or
associations. `--resume --use-pinned-tags` deliberately uses both saved SHAs, even when tags
move or disappear. A new progress file starts a new range. The journal is local working data
that grants no approval. Reports and scope parts keep their existing formats.

The CLI uses at most three concurrent association reads under one request budget and assembles
results in comparison order. After a failed read it stops assigning requests and settles reads
already in flight, saving successful outcomes. Failure leaves the output directory unwritten.
The original 100-commit and 20-association limits still apply. Progress for draft staging and
`recognize` retains its own format.

## Confirming a reviewed scope

The CLI and Action share the v1 scope structure parser in `packages/schemas`. Each entry point
applies its own path and repository policy. The CLI still accepts omitted PR lists for date-based
notes. The Action still requires one repository that matches the workflow checkout.

`release-scope-confirm` reads an existing `clarissimi.release-scope-review/v1` report and an
explicit `clarissimi.release-scope-decisions/v1` file bound to the report's SHA-256 digest. For each
observed commit, a maintainer may specify a same-repository PR to include, or exclude that commit
from the scope, with a written reason. Commits with a unique observed match keep that suggestion
by default. The remaining unresolved commits and uninspected comparison coverage stay visible.
Reasons and commit decisions stay in the local manifest.

Confirmation writes `clarissimi.release-scope-confirmation/v1` and ordinary v1 scope parts in a
new directory. The manifest binds each part to its canonical JSON digest. Confirmation is offline
and the maintainer supplies the local checkout. Planning and approval continue to check their own
inputs when the generated scopes are used.

## Aggregated reports and baseline comparison

`release-notes-aggregate` accepts explicitly selected confirmation manifests. It checks the
saved scope hashes and repository/PR selection, combines overlapping selections, and reads
one ledger per selected repository checkout. It writes Markdown and a
`clarissimi.release-recognition-report/v1` JSON report in a new directory. The report identifies
missing or invalid ledgers and unresolved or uninspected scope coverage. The two existing
`release-notes` formats retain their contracts.

The read-only Action can emit a report snapshot in the same format and compare the checked-out
repository with a snapshot or an aggregate report. The comparison fingerprints the canonical
repository and PR set, and links wording and evidence changes to stable ledger identities.
Account login changes and records outside the common PR scope do not count as approval changes.
An optional required policy fails if the baseline is unusable or the same selection cannot be
verified. A verified wording or evidence change is informational. The Action retains its
single-checkout boundary and makes no external calls in this mode.

## Offline release report comparison

`release-report-diff` reads two saved release recognition reports without a checkout, network,
or provider. It reuses the Action's approval comparison for each repository selected on both
sides and reports added and removed selections separately. A ledger that cannot be verified
does not imply an approval was removed. Optional aggregate confirmation metadata describes
unresolved and uninspected commits independently of the approval comparison.

Both aggregate reports and Action snapshots keep their v1 input format. The new
`clarissimi.release-report-diff/v1` result reports the difference and each side's coverage.
An unknown or partial comparison remains an informational CLI result. The existing Action
policies and output contract still apply to Action runs.

## Scoped ledger reads and confirmed planning

PR-scoped notes, aggregate reports, and Action release reports parse the ledger incrementally.
The renderer checks every row and tracks identities across the entire file, including rows
outside the selection. It retains public records only for selected PRs. Notes and Action
snapshots use the same selected records. Date-window notes without a PR selection keep the
existing ledger reader.

`release-plan --confirmed` reuses the aggregate report's manifest and scope validation.
It groups unique repository and PR pairs in deterministic batches of at most 25. A batch
uses one local inventory per participating checkout and one candidate discovery per pair.
The index identifies unqueried PRs and unavailable or partial lookups. Each checked scope
part has its own v1 plan with the original scope path. Staging still verifies current
eligibility and evidence through the existing `--scope` and `--from-plan` flow.

Release planning's read-only inventory uses the same streaming ledger validator. It retains
the identity index and record count without retaining approval text or evidence records.
It uses the existing workspace observation and writer lock checks. Staging still validates
the ledger under its existing write lock before committing drafts.

With `--plan-progress`, confirmed planning checkpoints completed GitHub lookups in a separate
`clarissimi.confirmed-release-plan-progress/v1` file. Its fingerprint binds the confirmation
manifests, resolved checkouts, and selected batch. Each checkpoint stores only bounded candidate
identifiers, roles, evidence references, and selection tokens. Missing, partial, and unavailable
lookups are retried on `--resume`. The local recognition states are projected again from the
current ledger and inbox. Staging rechecks live evidence and the existing selection tokens.
Each checkpoint uses a short file lock and atomic replacement. No lock is held during network
reads. The existing confirmed index, v1 part plans, and draft-staging progress retain their formats.

## Pinned baseline and release acknowledgment section

The read-only Action accepts an optional expected SHA-256 alongside the baseline path. It
compares the original bounded file bytes before decoding or parsing them. A mismatch reports
an unverified comparison with `baseline_digest_mismatch`. The existing `require-comparable`
policy rejects the mismatch. The expected value comes from the caller's trusted workflow or
release process. The Action performs no artifact download and needs no additional permissions.

`release-notes-aggregate --section` adds `acknowledgments.md` alongside `notes.md` and
`report.json` in the same local output transaction. The section uses the same approved records,
ordering, Markdown escaping, and public evidence links as the full report. Partial coverage
is stated without local diagnostics. A section with no approved entries is empty. Existing
report, snapshot, and date- and PR-scoped note formats retain their contracts.

## Offline release verification

The offline diff can select one GitHub repository, pin the baseline's raw file SHA-256, and
enforce the same comparability rule as the Action. Comparable selections with changed approvals
pass. The Action and CLI share the policy decision while keeping their file input boundaries.
The offline comparison of all repositories remains informational by default.

An independent opt-in policy verifies coverage documented by the current report. It groups
confirmation ranges by repository and base/head SHA and preserves complete, partial, and
unknown findings. A complete confirmation with no selected PRs still documents a range.
Snapshots without confirmation data can satisfy comparability without satisfying the coverage
policy. The coverage check applies to the ranges represented in the current report.

The default `release-report-diff/v1` output and existing Action summary and exit behavior retain
their contracts. Verification detail is additive and only emitted for applicable options.

## Verified release draft handoff

`release-notes-aggregate --handoff` generates both the insertable section and a versioned
`handoff.json` as part of the output transaction. The handoff stores raw SHA-256 digests
for the report and section, the scope digest of each selected repository, and the policies
and results of offline verification. An optional baseline may be pinned and comparability
or current tag coverage may be required. A failed policy stops the transaction.

`release-handoff-verify` checks the two adjacent artifacts and the scope and coverage data
in the report. The caller supplies a trusted manifest or its expected digest. Recorded
baseline decisions attest to the generating run. The verifier needs only the handoff
directory to check the current artifacts.

`release-draft-compose` runs the same verifier and writes a separate Markdown file.
It inserts or replaces one standalone Clarissimi marker pair, preserves the draft text
outside that region, and produces identical bytes when applied to its own output.
Partial coverage stays visible in the result. The command runs offline and leaves
publication to the maintainer's existing release workflow.

## Ownership and compatibility

The CLI owns local scope, planning, and staging orchestration. GitHub owns bounded candidate
collection. Renderers own ledger identity lookup and public release notes rendering. Scope and
plan documents are versioned independently of the existing ledger, review, Action, and CLI
contracts. A discarded plan or notes file can be regenerated from the same scope and current
inputs. Existing approval and import commands still control publication.

## Managed planning work directories

Opt-in all-batch planning binds a new work directory to the ordered confirmation manifests,
checkout roots and selected PRs. The CLI runs the existing bounded batches sequentially.
It publishes a receipt after the batch index and scoped plans, and reuses completed batches
only after verifying the saved artifacts. Incomplete batches reuse complete lookup checkpoints.
Work metadata is local and never grants approval. Offline status observes the current ledger
and draft inbox and can verify a review or handoff. Approval and publication stay explicit.

## Bound planning reads per invocation

Release planning may opt into one to six concurrent PRs within a repository. Apply the
same budget to GitHub reads including linked issues. Keep repositories, batches and
checkpoint writes ordered. Without a flag retain serial PR collection and the existing
linked issue fan-out. Share pending and successful public issue reads within the command,
with bounded retention and no failure caching. Staging always rechecks live evidence.
Optional statistics describe only the invocation and never enter saved v1 artifacts.

## Compare large tag ranges in one pinned sequence

Opt-in all-pages collection uses one base and head for up to 40 comparison pages of 25
commits. Group the ordered result in an integrity-checked manifest of segments of up to
100 commits. Never treat a segment boundary as a new Git ancestor. Resolve associations
against the whole observed set. Persist progress independently of the final directory.
Only exact, complete comparisons with no outstanding decisions can confirm complete
coverage. Limit each invocation to at most 1,050 requests. Reuse v1 scope parts of up to
25 PRs and the existing aggregate identity and coverage policies.

## Reconcile recognition gaps and explicit evidence

Use the managed work fingerprint, batch receipts and checkpoints. Match by repository,
PR and stable GitHub account ID. Recorded identities take precedence over inbox decisions.
An approval choice alone does not prove a ledger entry. Keep missing and partial reads
visible even when there are no candidates. Recheck explicit evidence anonymously and
stage under the same ledger lock and inbox constraints as release planning.

## Preview a GitHub release draft and export locally

GitHub's [conditional request guidance](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api#use-conditional-requests-if-appropriate)
excludes PATCH unless the endpoint explicitly supports it. The
[release update contract](https://docs.github.com/en/rest/releases/releases#update-a-release)
provides no atomic body precondition. Use GET only. Never publish or patch a release.
Verify the handoff and its repository and head tag, find one unpublished draft, then
read it by ID. Preview by default. Explicit local application checks the current body
digest and saves only changed Markdown to a new file. Keep the existing local composer.
Release-report may also compose a workspace draft from scoped approved records into a
separate artifact without additional permissions or a network client.
