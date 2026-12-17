# Validation

## 2026-12-18 v1.27.0 release draft preview and local export

Fixture GETs found an unpublished release on the second page and rechecked it by ID.
Tests rejected duplicate matches, publication, changed digests, unrelated tags, edited
handoffs and ambiguous Markdown. Local export preserved surrounding CRLF text and
skipped unchanged content. The installed CLI produced identical bytes to local composition.
The offline Action composed a separate artifact and reported its path, digest and operation
without emitting private draft text to the runner outputs or summary.

Windows check passed 1,235 tests with four POSIX skips. Ubuntu WSL passed 1,236 tests
with one skip for missing pwsh. Both installed CLI checks, lint, format, documentation,
migration, smoke, Action bundle freshness and WSL release readiness passed. No live
GitHub release, hosted workflow, provider, macOS or publication checks were performed.
Remote PATCH is unsupported by design because conditional updates are not guaranteed.

## 2026-12-18 v1.26.0 recognition gaps and linked evidence

Offline checks reconciled plans, interrupted checkpoints, inbox drafts and approved records.
A mixed review kept an approval pending until import and left the deferred draft private.
Tests rejected stale decision digests, mismatched evidence authors, unrelated PRs and
duplicate links. Missing review data and failed PR reads remained separate from unknown
local inventory. Public issue and PR fixtures produced review drafts without body text.

Separate CLI checks combined three overlapping confirmations across two repositories
into 20 distinct contributions for four accounts. Simultaneous links produced one draft.
A ledger entry added during GitHub collection prevented a second draft.

Windows check passed 1,232 tests with four POSIX skips after updating the expected
PowerShell completion list for the new commands. Both PowerShell variants also completed
the new options. Build, typecheck, installed CLI, lint, format, docs, smoke, migration
and Action bundle checks passed. Ubuntu WSL was compacting. Linux, macOS, hosted CI,
live GitHub, provider and publication checks were outside this run.

## 2026-12-18 v1.25.0 segmented release ranges

A 501-commit fixture exhausted 130 requests after 3 tag reads, 21 comparison pages
and 106 associations. A moved tag blocked normal resume. Pinned resume fetched exactly
395 remaining associations. Six ordered segments confirmed 103 distinct PRs in five
v1 scopes. A separate process killed during page six resumed with 16 remaining pages
and produced 501 PRs in 21 parts. An aggregate with 101 unresolved commits stayed partial.
Tests rejected missing entries, repeated SHAs and edited journals, reviews and confirmations.
Synthetic ranges covered 100, 500, 1,000 and 1,001 commits. The last retained commit_limit.
A local Git graph with a branch and merge supplied 105 ordered SHAs to a mock comparison
client. The collector preserved that order and resolved the observed merge.

Windows check passed 1,230 tests with four POSIX skips. Installed CLI verification,
lint, format, docs, smoke, migration and regenerated Action bundle checks passed.
Ubuntu WSL was compacting and could not launch, so Linux checks and WSL release
readiness were not run. No live GitHub, provider, hosted CI, macOS or publication checks.

## 2026-12-18 v1.24.0 bounded release planning

Windows CLI fixture with 25 PRs sharing issue 7 and a 10 ms delay per fetch, three
samples per mode. Median wall time was 2,408 ms on v1.23 (100 requests), 1,549 ms
with concurrency 1 and 557 ms with concurrency 3 (76 requests each). Uninstrumented
JSON matched the v1.23 output byte for byte. These are local timings, not live API results.
A separate 26-PR run at concurrency 6 shared one issue across two batches, counted
79 requests and 25 hits, and kept statistics out of both saved indexes. A 27-PR run
resumed only PR 27 after a failure. Reusing finished work made no GitHub requests.

Windows check passed 1,226 tests with four POSIX skips. Ubuntu WSL passed 1,227 with
one skip for missing pwsh. Installed CLI verification passed on both systems. Lint,
format, docs, smoke, migration, Action bundle freshness and WSL release readiness passed.
Hosted workflows, live GitHub and provider calls, macOS and publication were outside this run.

## 2026-12-18 v1.23.0 individual review decisions

A 20-draft review imported 16 approvals in manifest order, preserved three deferred drafts
and one revision request byte for byte, and passed rebuild checks. Invalid, duplicate, stale
and incomplete decisions were rejected. An all-pending selection produced no ledger or public
output. Injected ledger replacement failure restored drafts and outputs for partial and full
approval. The Windows review and completion rerun passed all 41 tests.

In Ego Lite, the offline page disabled download until all three fixture drafts had decisions.
Filtering to one deferred draft still exported all three decisions. CLI import recorded only
the approved account. The final interactive HTML matched the browser-tested bytes and the
default static page matched the installed 1.20.0 CLI on the same input.

Windows check passed 1,224 tests with four POSIX cases skipped. Ubuntu WSL check passed
1,225 tests with one skip for missing pwsh. Installed CLI verification passed on both systems.
Lint, format, docs, smoke, migration, Action bundle freshness and WSL release readiness passed.
Hosted workflows, live GitHub and provider calls, macOS and publication were outside this run.

## 2026-12-18 v1.22.0 managed planning and offline release status

A 27-PR fixture stopped on PR 27. Resume reused the first batch and the saved lookup for
PR 26, queried only PR 27 and then reused both batches offline. A forced stop during PR 2
left one checkpointed lookup. The arguments reported by release-status resumed PRs 2 and 3.
Checks rejected modified scope inputs, plan artifacts, completion flags and conflicting options.
Local ledger changes marked the previous handoff stale. A staged candidate appeared in the
pending count and its saved review verified against the inbox. Single-batch and staging
progress tests continued to pass.

Windows check passed 1,221 tests with four POSIX-only skips. Ubuntu WSL check passed 1,222
tests with one skip for missing pwsh. Both systems passed installed CLI verification.
The final Windows targeted run passed 31 tests including resume arguments, existing single
batches, handoffs, staging and completion. Lint, format, docs, smoke, migration, Action bundle
freshness and WSL release readiness passed. GitHub calls used fixtures. Hosted workflows,
live providers, macOS and publication were outside this local change.

## 2026-12-18 v1.21.0 release policy and staging boundaries

Windows check passed 1,218 tests with four POSIX permissions cases skipped. Ubuntu WSL
check passed 1,219 tests with one skip. Combined failure cases verified that an unavailable
current ledger takes precedence over a changed selection and incomplete coverage. A report
containing only confirmation metadata could pass coverage while failing comparability.

Against the installed 1.20.0 CLI, twelve offline report comparisons and a fixture-backed
plan matched byte for byte, including exit codes. The new CLI resumed a 1.20.0 saved plan
and staging journal without network access. Four local Action runs matched the v1.20.0
bundle on stdout, stderr and exit status for matching and changed scopes, advisory and
required policies, and a missing ledger.

Lint, format, docs, smoke, migration, installed CLI verification and Action bundle checks
passed. Release readiness passed in WSL with the CI tool versions after Windows lacked
ssealed. Hosted workflows, live provider calls, macOS and publication were outside this
local refactor. The existing 1.20.0 binaries can read the same reports and progress files.

## 2026-12-07 v1.20.0 release handoff and repeatable draft composition

The handoff bound the exact report, acknowledgments, repository scope digests, and baseline
and coverage decisions. Verification rejected reports and sections from different runs, a
changed manifest under its expected pin, and changed scope metadata. A baseline byte mismatch,
noncomparable scope, unavailable current ledger, or incomplete required coverage failed
before the output directory was created.

Composition preserved the existing draft bytes outside the managed region, including the
BOM, CRLF, a suffix with mixed line endings, and marker examples inside a fenced block.
Reapplying the same handoff produced identical Markdown. A revised handoff replaced only
the managed region. Empty partial coverage cleared an existing region and stayed visible
in the result. Invalid markers and existing output paths preserved the original files.

An Ubuntu WSL comparison against v1.19.0 matched six date- and PR-scoped CLI runs, four
report diffs, four bundled Action runs, aggregate report files including the legacy section,
and both single-scope and confirmed batch plans byte for byte. A v1.19.0 staging progress
file resumed without a GitHub lookup.

Ubuntu WSL `check` passed 1,218 tests with one skip for unavailable PowerShell. Windows
typecheck and 29 targeted CLI and Action tests passed. Installed package verification on
both systems exercised manifest pinning, composition, and byte-identical reapplication.
Lint, format, docs, Action bundle freshness, WSL smoke, migration, and release readiness
passed. The documented composition step passed actionlint. The full Windows suite, macOS,
hosted workflow execution, live GitHub requests, and publication were outside this run.

## 2026-12-07 v1.19.0 streaming release inventory and confirmed batch resume

The read-only release inventory retained the ledger identity index and record count. Streamed
and buffered readers matched for BOM, CRLF, split UTF-8, legacy timestamps, blank rows,
schema errors, duplicates, and unsafe text outside the selected PRs. Existing writer-lock
observation and staging rechecks passed on Windows and Ubuntu WSL.

A child process was killed during its second PR lookup. The resumed batch reused its first
complete lookup, retried partial and unavailable PRs on the next resume, and recalculated
recorded and pending states after the ledger and inbox changed. Stage selection from the
resumed v1 part plan rejected revised GitHub evidence and accepted the original evidence.
A fully checkpointed batch made no GitHub requests. Concurrent writes preserved the newer
checkpoint. Altered manifests, inconsistent selections, and overlapping paths were blocked.

An Ubuntu WSL probe matched six default date- and PR-scoped CLI runs, four report diffs,
four bundled Action runs, aggregate artifacts, a single-scope plan, and the confirmed batch
index and part plans against v1.18.0 byte for byte. The new CLI reused a v1.18.0 staged draft
through its existing progress file without requesting GitHub or changing that file.

The Ubuntu WSL benchmark ran the ordinary single-scope plan with one selected PR against
synthetic ledgers and a local GitHub fixture. Medians use three alternating samples per build,
exclude fixture generation, and include CLI startup. The SHA-256 of CLI output matched for
all runs. Peak RSS is the process high-water mark. Elapsed time varied between samples.

| Ledger rows | Median elapsed, v1.18.0 → v1.19.0 | Median peak RSS, v1.18.0 → v1.19.0 |
| ----------: | --------------------------------: | ---------------------------------: |
|       1,000 |           1,152.6 ms → 1,284.2 ms |                95.3 MiB → 84.8 MiB |
|      10,000 |           4,786.1 ms → 4,263.7 ms |               182.0 MiB → 94.7 MiB |

Ubuntu WSL `check` passed 1,214 tests with one skip for unavailable PowerShell. Windows
typecheck and all 90 targeted CLI, renderer, and Action tests passed. The installed CLI
package passed on both systems, including a resumed confirmed plan with a no-network fixture.
Lint, format, docs, Action bundle freshness, WSL smoke, migration, and release readiness passed.
The full Windows suite, macOS, hosted workflows, live GitHub, and publication were outside this run.

## 2026-12-07 v1.18.0 offline release verification and current tag coverage

The offline diff applied the Action's comparability policy to saved v1 reports. The selected
repository was case insensitive. Its approval comparison and exit code matched the Action
for a wording change on the same PR scope, a raw SHA-256 mismatch, and malformed JSON with a
matching digest. CLI fixtures also covered changed scope, absent selections, missing baseline
and current ledgers, and advisory pinning after rewriting equivalent BOM and CRLF input.

The current coverage policy distinguished complete, partial, and unknown by repository and
directed tag SHA pair. Fixtures covered an empty PR selection with a complete confirmation,
missing confirmation metadata, and a repeated range with partial and complete entries. An
Action snapshot passed comparability and reported unknown coverage when both policies ran.

An Ubuntu WSL comparison against v1.17.0 matched four default human and JSON report diffs,
six date- and PR-scoped CLI runs, four bundled Action runs, the aggregate artifacts, and the
single-scope plan byte for byte.

Ubuntu WSL `check` passed 1,212 tests with zero failures and one skip for unavailable
PowerShell. Windows `check` passed 1,209 tests, skipped four POSIX permission tests, and
timed out starting both PowerShell shells before the completion scripts ran. The isolated
completion suite passed all seven tests, including both PowerShell shells, on the first
retry without changes. The installed CLI package, smoke, and migration checks passed on
Windows and Ubuntu WSL. Lint, format, docs, Action bundle freshness, and the WSL release
readiness checks passed. Hosted workflows, live GitHub operations, macOS, and publication
were outside this run.

## 2026-12-07 v1.17.0 pinned baselines and insertable release acknowledgments

The Action accepted a baseline with a BOM and CRLF when the supplied digest matched its
original bytes. Rewriting line endings preserved the parsed JSON but failed the required
baseline policy with `baseline_digest_mismatch`. Report policy kept the finding informational.
With a verified baseline, an approved wording change still produced a successful comparison.
Malformed input, missing paths, and digest errors retained distinct diagnostics.

Aggregate report fixtures retained exact approved bullets and evidence links in the optional
section. Partial coverage was labeled without local diagnostics, and zero approved records
produced an empty section. The default aggregate still wrote exactly two files.
The installed CLI exercised the complete-coverage section.

A v1.16.0 comparison probe matched six date/PR CLI Markdown and JSON runs, four bundled
Action runs, the aggregate artifacts, and the single-scope plan byte for byte. A v1.16.0
aggregate report served as a pinned baseline for the candidate. Adding the insertable
section left the aggregate artifacts byte-identical, and the section appended to a local
draft body without altering its existing text.
The documented workflow snippets passed Action lint, and the documented shell step preserved
the draft body when it appended the section.

Windows `check` passed 1,208 tests with zero failures and four POSIX permission skips. Ubuntu WSL
`check` passed 1,209 tests with zero failures and one skip for unavailable PowerShell. The installed
CLI package passed on both. Lint, format, docs, smoke, migration checks, Action bundle freshness,
and the WSL release readiness checks passed. Hosted workflow execution, live GitHub release
operations, macOS, and publication were outside this run.

## 2026-12-07 v1.16.0 scoped ledger reads and confirmed planning

PR-scoped release notes, aggregate reports, and Action snapshots validate the full ledger while
retaining selected public records. Stream fixtures split multibyte UTF-8 and a BOM across chunks,
covered CRLF and legacy timestamps, and matched the buffered reader's error diagnostics for
malformed, duplicate, or unsafe rows outside the selection. The Action refused a ledger above its
existing 32 MiB limit.

The confirmed planning fixture selected 28 distinct PRs across two repositories and overlapping
scope parts. The first batch queried 25 and reported one unavailable lookup. The second queried the
remaining 3. A v1 part plan staged a reviewer draft and rejected changed live evidence. Altered
parts, invalid batch choices, and existing destinations were rejected before GitHub lookups.

An Ubuntu WSL probe compared v1.15.0 with the candidate. Six date/PR Markdown and JSON CLI runs,
four bundled Action runs, the aggregate report, and the single-scope plan matched byte for byte.
The v1.15.0 CLI staged a reviewer draft from the candidate's v1 part plan.

The scope benchmark selected five PRs from synthetic ledgers on Ubuntu WSL with Node 26.14.0.
Three alternating samples per build excluded fixture creation from elapsed time and verified
equal SHA-256 digests for generated artifacts. Peak RSS is the process high-water mark.

| Records | Path            | Median elapsed, v1.15.0 → v1.16.0 | Median peak RSS, v1.15.0 → v1.16.0 |
| ------: | --------------- | --------------------------------: | ---------------------------------: |
|   1,000 | CLI aggregate   |                  511.2 → 429.7 ms |                    97.9 → 89.6 MiB |
|   1,000 | Action snapshot |                  301.6 → 323.0 ms |                    97.4 → 89.6 MiB |
|  10,000 | CLI aggregate   |              2,169.5 → 2,113.0 ms |                  178.2 → 121.7 MiB |
|  10,000 | Action snapshot |              2,349.6 → 2,230.2 ms |                  176.3 → 122.3 MiB |

Windows `check` passed 1,207 tests with zero failures and four POSIX permission skips. Ubuntu WSL
`check` passed 1,208 tests with zero failures and one skip for unavailable PowerShell. Standalone
CLI package verification passed on both. Lint, format, docs, smoke, migration checks, and Action
bundle freshness passed. WSL release readiness also passed workflow lint and secret scanning.
Hosted workflows, live GitHub requests, macOS, and publication were outside this run.

## 2026-12-07 v1.15.0 offline release report comparison

The CLI compared saved v1 reports without GitHub, a provider, or a local contribution ledger.
Fixtures separated repository and PR selection changes from approval membership, wording, and
evidence changes. Missing and invalid ledgers, incomplete tag inspection, and a confirmation
with zero selected PRs retained explicit coverage findings. Malformed, oversized, inaccessible,
and linked inputs, and reports with a mismatched scope digest, returned a usage error.

The v1.15.0 CLI read an aggregate report and an Action snapshot produced by v1.14.0. Its
repository comparison matched the previous Action's strict baseline output. Four date/PR CLI
Markdown/JSON runs and four bundled Action runs matched the previous outputs byte for byte.
The same aggregate inputs still produced the same v1 report. Packaged CLI verification exercised
an aggregate/diff round trip.

Windows `check` passed 1,205 tests with zero failures and four POSIX permission skips. Ubuntu WSL
`check` passed 1,206 tests with zero failures and one skip for unavailable PowerShell. Standalone
CLI package verification passed on both platforms. Lint, format, docs, smoke, migration checks,
and Action bundle freshness passed. WSL release readiness also passed workflow lint and secret
scanning. Hosted workflows, macOS, and publication were outside this run.

## 2026-12-07 v1.14.0 aggregate release reports and CI baselines

The aggregate CLI fixture read two scope parts totaling 26 PRs, combined those with an overlapping
confirmation, and reported 27 unique selected PRs in the first checkout. It kept confirmed
coverage gaps, a missing ledger, and a duplicate-identity ledger visible while still rendering
approved acknowledgments from the valid checkout. Modified and hard-linked parts, conflicting
checkout mappings, and existing output paths were rejected.

Action comparison fixtures covered unchanged approvals after a login rename, reordered evidence,
and an unrelated ledger addition. Changes to wording, evidence and approval membership were
counted on shared PRs. Added and removed PRs were reported separately. Missing or invalid
baselines and ledgers produced unverified findings. Required comparison rejected a changed or
unverifiable scope, and safe path checks rejected occupied and overlapping artifacts.

An offline comparison with the v1.13.0 build found byte-identical output and stdout for four
date/PR-scoped Markdown/JSON CLI executions. Three bundled Action comparisons with valid,
missing, and invalid ledgers matched the previous outputs, summaries, artifacts, and exit codes.
The candidate aggregated a confirmation written by v1.13.0. The bundled Action accepted the
result under the required policy and wrote a matching snapshot.

Final Ubuntu WSL `check` passed 1,203 tests with zero failures and one skip for unavailable
PowerShell. Windows `check` passed 1,202 tests with zero failures and four POSIX permission
skips. All 26 Windows release tests passed after the final baseline path hardening. Installed
CLI package verification passed on both platforms. Lint, format, docs, smoke, migration
compatibility, and Action bundle freshness passed. The final WSL release readiness run also
passed workflow lint and secret scanning.

The product specification, ADR 0068, and package ownership describe the additive report
contract. CLI and Action contracts cover the new command and optional baseline, snapshot, and
policy inputs. Database, dependencies, workflow runners, and repository hygiene configuration
remain at their prior versions. Hosted workflows, macOS, and publication were outside this run.

## 2026-12-07 v1.13.0 resumable tag collection

Tag collection now checks comparison pages in order and runs up to three independent association
reads under a shared GitHub request budget. Tests covered the 100-commit and 20-association bounds,
out-of-order responses, the 114-GET budget including retries, and stopping new reads on rate
limits while saving in-flight successes. Incomplete pages, malformed associations, timeouts,
and moved tags retained distinct journal failure entries. Invalid, mismatched, linked, and
protected progress paths were rejected before any GitHub reads.

An actual process was killed after one association was checkpointed on Windows and Ubuntu WSL.
After verifying the owner had exited and removing its leftover lock, pinned resume read exactly
the seven remaining commits, with zero tag, comparison, or repeated association requests.
An interrupted second comparison page was re-requested without fetching the saved first page.

In a 100-commit Ubuntu WSL fixture with 10–16 ms of simulated delay per association, v1.12.0 and
v1.13.0 each used 106 GETs and produced byte-identical stdout, review JSON, and all v1 scope
parts. Across 20 measured single-pass runs per version, median time went from 1,410 to 493 ms
and p95 from 1,756 to 587 ms. The fixture measured single-pass execution with progress disabled.
It does not estimate live GitHub latency or checkpoint write overhead.

Windows `check` passed 1,197 tests with no failures and skipped four POSIX permission tests
that passed on WSL. Ubuntu WSL `check` passed 1,198 tests with no failures and skipped the PowerShell completion
test because `pwsh` was unavailable. All 53 focused Ubuntu WSL tests passed. Installed CLI
package verification passed on both platforms. Windows passed lint, format, docs, smoke,
migration compatibility, and Action bundle freshness checks. Ubuntu WSL release readiness
passed its static gates, including workflow lint, Action bundle freshness, and secret scanning.

The product specification and ADR 0068 describe the optional collection progress contract.
The release review, v1 scope, release staging progress, recognition progress, and Action
contracts keep their existing formats. DB, dependencies, workflow runners, and repository
hygiene policies keep their prior configuration. Live GitHub and provider reads, hosted CI,
macOS, and publication were outside this run.

## 2026-12-07 v1.12.0 reviewed release scopes

Confirmation tests bound an existing report to the SHA-256 of its original bytes. They covered
manual inclusion and exclusion, duplicate PR associations, stale or conflicting decisions,
unresolved commits, missing comparison coverage, and deterministic output. Twenty-seven selected
PRs produced two hashed v1 scope parts consumed by release planning and acknowledgments. The
Action read a confirmed part and exposed the same approved wording without reading decision reasons.

An unchanged v1.11.0 report from a prior public tag comparison was read offline. Its 13 unresolved
commits remained in the confirmation manifest. With the same GitHub fixtures, the v1.11.0 CLI and
the candidate produced byte-identical `release-scope` stdout, `review.json`, and v1 scope JSON.
The v1.11.0 and candidate Action bundles produced identical output and exit status for valid,
missing-PR, null-PR, duplicate-PR, multi-repository, and mismatched-checkout scope inputs.

Windows `pnpm run check` finished with 1,191 passed, no failures, and four POSIX-only skips.
The Windows focused release suite and the Ubuntu WSL suite of 43 focused tests passed. The latter
included the four POSIX permission cases. Both platforms passed installed package verification.
Windows also passed lint, formatting, docs, smoke, migration compatibility, and whitespace
checks. WSL release readiness passed bundle freshness, workflow lint, and secret scanning.
The installed CLI matched public CLI `1.8.1` for date-based notes, v1 plans, and one-off
assessment bytes. The two CLIs could each resume the other's legacy recognition progress.

The product specification and ADR 0068 document the additive CLI command, decisions and
confirmation files, and shared scope parser. Action inputs and outputs, existing v1 scope and
ledger contracts, DB, dependencies, runners, and repository policy keep their prior behavior.
GitHub and provider behavior used fixtures in this change. Hosted CI and macOS were outside
this verification. Publication was outside this run.

## 2026-12-07 v1.11.0 tag-based release scopes and read-only Action reports

Release scope fixtures resolved lightweight and annotated tags, pinned compare requests to commit
SHAs, and identified unmatched, ambiguous, truncated, and out-of-range PR associations. A fixture
with 26 suggested PRs produced two existing v1 scope files that the CLI read directly. The
100-commit limit returned an explicit coverage status, and malformed or diverged comparisons
failed before writing. An unauthenticated live comparison of the public Clarissimi tags
`v1.0.0` and `v1.0.1` inspected all 13 commits and reported each for manual review.

The Action and CLI rendered identical PR-scoped Markdown from the same scope and ledger. The
Action emitted scoped counts and optional artifacts, reported pending and unknown PRs, failed
closed for a missing or invalid ledger, and rejected mismatched checkouts and linked or occupied
paths. The bundled mode ran locally without network or provider credentials. An offline dry-run
of the published `v1.8.0` Action matched the candidate stdout byte for byte.

The installed standalone CLI passed package verification. Its date-based Markdown and JSON v1,
release plan v1, and one-off assessment v1 matched CLI `1.8.1`. Both CLIs resumed each other's
`recognition-progress/v1` journals without rewriting them or making a network call.

Windows `check` passed type checking and 1,186 of 1,190 tests with zero failures. The four POSIX
permission cases skipped on Windows passed in an Ubuntu WSL run of 25 focused tests. Lint,
format, docs, smoke, migration compatibility, and whitespace checks passed. WSL release readiness
also passed the Action manifest and docs contracts, bundle freshness, workflow lint, and secret
scan. Hosted Action CI, macOS, and live private repository reads were outside this verification.

The product specification, ADR 0068, and CLI and Action contracts describe the new command and
the explicitly selected report mode. The Action metadata and bundle add report inputs and outputs.
Existing modes and scope, ledger, and progress formats retain their prior contracts. DB,
dependencies, runner settings, and repository hygiene policy are unchanged. Publication was
outside this run.

## 2026-12-07 v1.10.0 release staging reads and resume

In the mixed author and reviewer fixture for one PR, release staging used six GitHub GETs instead
of nine. It shared PR metadata, reviews, and issue reads while keeping the distinct comment
pagination limits. Candidate-only staging still used four reads. A failed shared read was retried
by the next consumer in the same invocation.

Resume tests covered a failure after the first staged draft, recovery on either side of the inbox
write, an interrupted provider call, changes to saved drafts or selection, and protected progress
paths. An installed CLI process was stopped after writing its first draft. After the exited owner's
fixture lock was removed, the resumed command reused the first draft byte for byte and staged the
remaining draft. Tests rejected mismatched drafts and verified that completed selections made no
GitHub requests.

The published CLI `1.8.1` and the candidate could each resume the other's existing
`clarissimi.recognition-progress/v1` files without network calls or changes to the progress and
draft bytes. The legacy one-off path also produced the same draft filename and bytes. Date-based
Markdown, JSON v1 outputs, and their command summaries matched the published CLI byte for byte.

On Windows, `check` passed type checking and 1,179 of 1,183 tests with zero failures. The four
POSIX permission cases skipped on Windows passed in Ubuntu WSL. Windows also passed focused CLI
and GitHub tests, lint, format, docs, smoke, migration compatibility, Action bundle freshness,
installed standalone package verification, and whitespace checks. WSL also passed the build,
focused CLI tests, release readiness, and installed package verification. GitHub and provider
behavior used fixtures. Live services, macOS, and hosted CI were outside this verification.

The product specification, ADR 0068, and CLI contracts document the additive staging flags and
the separate `clarissimi.release-progress/v1` file format. The Action contract and bundle, existing
assessment and plan formats, DB, dependencies, runner settings, and repository policy keep their
prior contracts. Publication was outside this run.

## 2026-12-07 v1.9.0 PR-scoped acknowledgments and saved release selections

Release review tests passed for repository and PR filtering, optional UTC date intersection,
selected records without merge dates, and exclusive output creation. Saved plan tests covered
selection by repository, PR, and account, rejection of stale evidence and swapped account tokens,
checkout mismatch, repeat staging, and handoff to the existing v1 review manifest. Selecting two
candidates from one PR used four fixture GitHub reads and no changed-file or provider requests.

An isolated install of public CLI `1.8.1` and the local standalone CLI produced byte-identical
date-based Markdown and JSON v1 files, saved plan v1 JSON, and JSON command summaries for those
operations. The local CLI staged an assessment from the saved 1.8.1 plan with the same filename and
bytes as direct token staging in 1.8.1. The standard installed package verification also passed
the new PR-scoped export and saved-plan selection.

Windows `check` passed type checking and 1,175 of 1,179 tests with zero failures. The four POSIX
permission tests skipped on Windows passed in Ubuntu WSL. WSL also passed the nine release review
tests, release readiness, and installed package verification. Lint, format, docs, migration
compatibility, smoke, Action bundle freshness, and whitespace checks passed. GitHub collection used
fixtures. Live GitHub collection, macOS, and new hosted CI were outside this verification.

The product specification, ADR 0068, and the CLI command and output contracts record this change.
The new options extend the CLI surface. The existing date notes, saved plans, review manifests,
assessments, Action bundle and contracts, DB, dependencies, runners, and repository policy retain
their prior formats or behavior.

## 2026-12-06 v1.8.0 release recognition and acknowledgments

The release fixtures checked local ledgers and draft inboxes across two repositories. They covered
recorded accounts after login changes, approved but unimported drafts, unrecorded accounts,
unknown local state, partial GitHub coverage, and a PR lookup failure isolated from other PRs.
At the 25-PR scope limit, a two-repository fixture made 100 GET requests and produced 75 entries
without fetching changed files or calling a model. The 26th PR was rejected before any network
request.

Staging tests rechecked only selected PRs. Changed evidence, a record written while staging, and
repeat staging were rejected. Both selected author and reviewer drafts used `assessment/v1` and
could enter the existing `review-batch/v1` flow. Candidate-only staging used four fixture reads and
did not collect changed files. Acknowledgments tested both output formats, UTC start and end
boundaries, multiple repositories, literal Markdown rendering, safe evidence links, undated rows,
and exclusive output creation. The fixtures kept the source ledgers intact.

Windows `check` passed 1,156 of 1,160 tests, with four POSIX permission cases skipped. Ubuntu WSL
on Node 24.23.0 passed 1,157 of 1,158 tests, including the four POSIX cases. WSL skipped the live
PowerShell completion test because `pwsh` was unavailable there. Both full runs passed type checking
with zero test failures. Lint, formatting, docs, migration compatibility, smoke, Action bundle
freshness, and whitespace checks passed. The installed CLI passed multi-repository planning,
staging, acknowledgment export, and bidirectional review compatibility with published CLI `1.1.0`
on Windows and Ubuntu WSL.

ADR 0068, the product specification and tracker, package ownership, and CLI docs record the new
commands. The shared renderer changes regenerate the Action bundle. The Action API, CLI approval
and ledger formats, DB, dependencies, runner configuration, and repository-hygiene policy keep
their existing contracts. Tests used offline GitHub fixtures and local runners, so live GitHub,
macOS, and hosted exact-SHA behavior remain unverified. Publication was outside this run.

## 2026-12-06 v1.7.0 candidate discovery and export decisions

The candidate-only fixture listed and rechecked a merged PR with 501 changed files using four
GitHub reads per invocation and no changed-file or provider requests. The new and legacy selection
paths staged identical filenames and draft bytes for the same input. Account, role, and observed
evidence changes blocked the entire selection before any draft write. Partial coverage and
existing-file preservation were tested separately.

All Contributors review preserved the default proposal bytes with no decisions. Explicit review
and custom types, a confirmed login rename, and existing linked contributions were verified in
the proposal. A changed or missing record, stale login, unknown type, and competing rename targets
blocked proposal writes. `all-contributors-cli` 6.26.1 and `@all-contributors/cli` 7.2.0 both
generated two Markdown tables from a proposal with the renamed reviewer and original linked credit.

Windows `check` passed type checking and 1,150 of 1,154 tests, with zero failures and four
POSIX-only permission tests skipped. Lint, format, docs, migration compatibility, smoke, bundle
freshness, and whitespace checks passed. Ubuntu WSL passed the build, 63 focused tests, migration
compatibility, and Action bundle freshness. On both systems, installed-package verification
covered the candidate and export changes plus both directions of review compatibility with the
published CLI `1.1.0`. On Ubuntu WSL the same package verification and the four POSIX permission
tests also passed on Node 24.23.0.

ADR 0067, the product specification and tracker, package ownership, and CLI contracts document the
new features. The shared-code changes regenerate the Action bundle and keep the Action entry point,
inputs, outputs, permissions, and runners unchanged. The main ledger and draft/manifest schemas,
DB, dependencies, and repository-hygiene policy are unchanged. Live remote API and macOS runs,
exact-SHA hosted verification, and publication were not performed.

## 2026-12-06 v1.6.0 derived output checks and installed CLI verification

In-place rebuild checks and workspace status share the derived-only comparison. The existing
separate-destination check still verifies its copied ledger. At 10,000 synthetic records, both
rendering paths produced byte-identical derived output and the comparison skipped 8,084,696 bytes
of ledger serialization. Five alternating Windows planner samples gave medians of 2,811 ms for the
full render and 2,662 ms for the derived render. These are local planner timings.

Opt-in workspace observation tests cover a held writer lock, one intervening output change, and
repeated config and ledger changes. They verify the retry limit, the distinct unstable and drift
results, and the unchanged default result shape. The command leaves the checked files and writer
lock intact. The check is based on file metadata and lock observations.

The packed CLI ran candidate staging against offline GitHub read fixtures, HTML review, batch
approval, All Contributors export, and workspace status. With the installed npm CLI `1.1.0`, it
produced byte-identical review manifests in each inbox, approved manifests in both directions,
produced identical ledgers, and passed both CLIs' in-place rebuild checks. Windows `check` passed
type checking with 1,145 of 1,149 tests passing, zero failures, and four POSIX permission tests
skipped. There were 43 focused CLI tests and four focused rebuild-check cases. Lint, format,
documentation, migration compatibility, smoke, Action bundle freshness, and toolchain workflow
actionlint checks passed.

Ubuntu WSL with native Node 26.14.0 passed the build, the 43 focused CLI tests, Action bundle
freshness, migration compatibility, and installed package verification against npm CLI `1.1.0`.
All four POSIX permission tests skipped on Windows passed on Ubuntu WSL.

ADR 0066, CLI docs, release and CI operations, and the implementation tracker record the scope.
The optional flag and the manual toolchain workflow step extend local verification. Action inputs,
outputs, permissions, runner matrix, persisted schemas, DB, dependencies, and repository-hygiene
policy preserve their existing contracts. Hosted exact-SHA runs, macOS execution, and publication
remain outside the local validation.

## 2026-12-06 v1.5.0 All Contributors export and workspace status

The All Contributors export tests cover mixed ledgers, case-insensitive login matches, ambiguous
identities, existing names and custom settings, linked types, unmapped categories, automation
filtering, and exclusive output creation. On Windows, `all-contributors-cli` 6.26.1 and
`@all-contributors/cli` 7.2.0 both consumed the proposal in isolated fixtures and regenerated the
two configured Markdown tables with the existing linked contribution intact. The original
configuration, Markdown files, and canonical ledger were preserved by Clarissimi's export.

The workspace report combines valid, missing, and invalid ledgers with derived output drift and
pending, approved, and invalid draft findings. Checked files were compared byte for byte before
and after the scan. A TypeScript configuration with a file-writing side effect left no marker
under `workspace-status`. The established `validate-config` command still loaded that fixture.
The standalone CLI bundle ran export, rebuild, and workspace status against a clean fixture.

Windows `check` passed type checking and 1,142 of 1,146 tests, with zero failures and four POSIX
permission tests skipped. All 40 focused CLI tests, lint, formatting, documentation, migration
compatibility, smoke, standalone package verification, Action bundle freshness, and whitespace
checks passed. CLI `1.1.0` and the development CLI again wrote byte-identical v1 review manifests,
approved each other's manifests, and passed `rebuild --check` on the resulting ledgers. The Action
bundle matched the pre-v1.5 bytes. Hosted runners and live GitHub workflows were outside the local
validation scope. No artifacts were published.

ADR 0065, product scope and tracker, CLI guide and contracts, and package ownership document the
new commands and report. Existing CLI commands, persisted assessment and ledger formats, Action
API, DB, dependencies, runners, and repository-hygiene policy retain their current contracts.

## 2026-12-06 v1.4.0 selected contributor drafts and HTML review

The candidate flow stages up to 25 explicitly selected GitHub accounts for one merged PR. Tests
cover a reviewer, an account with both roles, an unselected candidate, and an existing author
draft in the same inbox. Missing or duplicate IDs and existing targets leave prior drafts intact.
Role claims link to their own review or issue references, and the new path uses no model provider.
The HTML export works offline from the saved review manifest. Tests cover exact hashes, escaping,
missing claim mappings in older drafts, changed manifests, and exclusive output creation.

The registry-installed CLI `1.1.0` and the development CLI generated byte-identical v1 manifests
from the candidate drafts. Each approved a manifest written by the other and both passed
`rebuild --check` against both resulting ledgers. The Action bundle matched its pre-v1.4 bytes.
Ego Lite opened the generated HTML directly from disk with no resource requests, showed the
wording and evidence side by side on desktop, and stacked them at 390 CSS pixels without
horizontal overflow. The internal issue-evidence link and keyboard toggle were exercised.

Windows `check` passed type checking and 1,136 of 1,140 tests, with zero failures and four POSIX
permission tests skipped. All 34 focused CLI tests, lint, formatting, documentation, migration
compatibility, smoke, Action bundle freshness, standalone CLI packaging, and whitespace checks
passed. GitHub collection was tested with injected fixtures. Hosted runners, live integrations,
publication, and deployment were outside this local validation.

ADR 0063, the product specification and tracker, the CLI guide, and the CLI command and output
contracts document the additive CLI options and HTML export. Assessment, ledger, and review
manifest schemas, DB, dependencies, runner settings, and repository-hygiene policy keep their
existing contracts.

## 2026-12-06 v1.3.0 shared ledger and resumable staging

Single import, batch approval, rebuild, and Action staging use the indexed ledger planner.
The CLI checks the source bytes again under its existing locks before reusing a preflight parse.
An isolated Windows comparison against the prior ledger implementation used three samples per
workload. At 10,000 records, median import time fell from 3,645 ms to 1,762 ms and rebuild time
from 2,211 ms to 1,902 ms. At 1,000 records, the medians were 743 to 573 ms for import and
622 to 502 ms for rebuild. The four generated files had identical hashes between baseline and
current CLI for both workloads and corpus sizes. These are local samples.

The opt-in live staging tests cover interrupted reads, a bounded retry budget, path conflicts,
verified staged drafts, and the explicit decision to retry an uncertain provider call. The
registry-installed CLI `1.1.0` and the development CLI approved each other's v1 review manifests
and passed `rebuild --check` on the same ledger. Equivalent manifests matched byte for byte.
The old and new Action planners produced identical manifests and staging files for a ledger with a
historical v1 timestamp. Lint, formatting, documentation, migration compatibility, smoke, Action
bundle freshness, and local standalone CLI package verification passed.
The final Windows check passed type checking and 1,133 of 1,137 tests with zero failures. Four
POSIX permission tests were skipped on Windows. Existing help examples and the invalid-ledger
exit code are covered by the passing compatibility tests.

The single-file ledger and live CLI ADRs, command contract, CLI guide, backup and restore guide,
and implementation tracker document the scope. CLI options and the local progress format are
additive. The Action bundle includes the common planner and read client. The workflow configuration,
public ledger and assessment schemas, DB, dependencies, and repository-hygiene policy preserve
their existing contracts. Hosted runners, live provider requests, and publication were outside
this local validation.

## 2026-12-06 v1.2.0 Windows validation and draft selection

Windows rollback tests exercise LF and CRLF behavior in isolated Git fixtures. They verify restored
worktree content, index blobs, refs, and a clean status after injected mid-write failures. The
workspace pack smoke runs through the Windows pnpm command shim and passed with the default local
installation.

`review-drafts --draft <filename>` selects up to 25 pending JSON files in one inbox and saves the
existing `clarissimi.review-batch/v1` manifest. Focused CLI tests cover an inbox with more than
25 pending files, malformed unselected content, invalid selections, and approval of the saved
subset. The installed npm CLI `1.1.0` and the development CLI each approved a manifest written by
the other and passed `rebuild --check`. Equivalent manifests matched byte for byte and the ledger
contained only the two intended records.

The Windows `check` run passed type checking and 1,129 of 1,133 tests. The four POSIX permission
cases were skipped on Windows. All eight focused rollback cases and all 55 focused CLI cases
passed. Lint, formatting, documentation, smoke, v1 migration compatibility, Action bundle freshness,
and Git whitespace checks passed.

The command contract, ADR 0063, CLI guide, and implementation tracker document the new option.
Action runtime and bundle, workflow runner configuration, persisted schemas, dependencies, DB,
and repository-hygiene policy keep their existing contracts. Hosted runners and live integrations
were outside this local validation.

## 2026-10-27 Stable 1.1.0 publication and consumer rollout

Action `v1.1.0`, Marketplace Latest, moving alias `v1`, and npm `clarissimi@1.1.0` are public
from `aeb23a8e5efed45c145d4dffa91498db7304ff76`. Exact-source hosted CI passed all 1,126 tests
without failures or skips. Candidate, immutable-tag, and alias live-provider, external dry-run,
full-write, cleanup, and orphan-audit gates passed, including Ubuntu, macOS, and Windows matrices.
Alias promotion used a compare-and-swap lease and verified the final remote SHA.

The maintainer approved npm stage `0ad404ce-df85-41ce-ac0a-4d39e1f27c6f` with 2FA. The public
four-file package matches the inspected stage and local shasum. An empty external consumer
installed exactly `1.1.0` with scripts disabled. Executable help, rejection of unapproved import,
stage/approve/import/rebuild, canonical-ledger preservation, damaged-output repair, rebuild check,
and temporary-file cleanup passed against the registry-installed executable. npm signature and
attestation audits passed; SLSA provenance identifies the exact release commit and stage run.

Four Action consumers were updated and pushed: velox, clarissimi-example, integration-lab, and
mustflow. Workflow parsing, actionlint, and whitespace checks passed; the example and integration
matrices passed remotely. A stale mustflow workflow-test pin was corrected in a follow-up commit,
and both focused tests passed locally. No npm package consumer was found. Two archived repositories
rejected pushes, and shovefall returned HTTP 404; their updates remain local only. Unrelated
consumer changes were preserved. The complete run ids, package hash, consumer commits, and blocked
repositories are recorded in `docs/ops/release.md`.

Source-of-truth publication records changed in this document and `docs/ops/release.md`. This
release operation changes no public API, persisted schema, DB, permissions, runner configuration,
or repository-hygiene policy. The four Windows POSIX skips in local release preparation were
covered by hosted Linux CI. Application/package deployment of consumers was skipped because
only their GitHub Action references and matching docs/tests changed. Archived-repository and
inaccessible-remote publication remain blocked as described above.

## 2026-10-27 Stable 1.1.0 release preparation

Action `v1.1.0` and standalone CLI `clarissimi@1.1.0` collect the additive live-PR,
batch-review, contributor-candidate, redaction, publication-integrity, and output-isolation
changes since 1.0.1. Current installation guides, distribution metadata, release contracts,
contract fixtures, ADR 0062, and release notes name the new compatible minor candidate.
Private workspace packages and persisted schema versions remain unchanged.

Build/typecheck, isolated standalone package installation and stage/approve/import/rebuild,
lint, formatting, documentation, migration compatibility, CLI smoke, bundle freshness,
static release-readiness, secret scan, and whitespace checks passed. The full suite passed
1,124 of 1,128 tests with zero failures; four POSIX permission tests were skipped on Windows.
Hosted exact-SHA evidence, immutable release publication, moving-alias promotion, and staged
npm approval are recorded separately after their actual completion.

## 2026-10-27 GitHub Action output command isolation

The Action interpolated summary paths and API metadata directly into `name=value` commands.
Six deterministic cases (three fields with LF and CRLF) changed the parsed `mode` output from
`propose` to `gate` and introduced `gate-passed=true`. A seventh pre-fix regression rejected
delimiter-like content as an invalid output file. These are local serializer reproductions using
the documented runner parsing rules; no live GitHub metadata manipulation or permission bypass
was attempted. Summary-path influence requires control of the input, and URL influence requires
control of API metadata or a supplied client.

The writer now separates fixed output names from values and serializes every mode through one
encoder. Single-line commands remain byte-compatible. CR/LF values use UUID-delimited multiline
commands; the encoder retries delimiter collisions before the existing single append operation.
Native newline framing preserves trailing CR, LF, blank lines, equals signs, and delimiter-like
content without allowing extra commands. All six injection cases now preserve the original mode,
contain no extra gate output, and round-trip the complete value. No network I/O is added; the
writer still performs one file append. For B value characters and k delimiter attempts, scanning
is O(kB), normally O(B) with one attempt, and output storage remains O(B).

ADR 0030 records the serialization boundary, and the checked-in Action bundle is regenerated.
API signatures, output names and values, schemas, DB, dependencies, runner configuration, and
repository-hygiene policy are unchanged. Only multiline command encoding changes. Hosted CI and
live runner execution were skipped because this slice is local; cross-platform behavior follows
the runner source but was executed on Windows only. No push, publication, or deployment was run.

- Build/typecheck and all 11 focused output tests passed, including six injection cases,
  existing single-line/append behavior, missing destinations, multiline content, trailing CR,
  and forced delimiter collision/retry.
- The full suite with `--test-concurrency=4` passed 1,124 of 1,128 tests with zero failures;
  four existing POSIX permission cases were skipped on Windows.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, Action bundle freshness, secret scan,
  static release-readiness gates, and Git whitespace checks passed.

## 2026-10-27 GitHub HTTP error response privacy

Both GitHub clients copied upstream JSON `message` fields into public errors. The read-only
client also wrapped non-JSON error text as a message, allowing the default 2 MiB response budget
to flow into CLI diagnostics. With harmless response markers, the original read client exposed
all 12 JSON/plain-text cases; the Action client exposed nine of 15 cases, including repository
settings and rate-limit responses. Six initial regressions failed before implementation. No
real credential or external API request was used.

Both mappers now return application-owned category/status messages instead of upstream text.
Response text is used only internally for existing rate-limit and repository-setting detection.
All 27 client cases now keep the marker out of error stacks and serialized fields while preserving
codes, retryability, status, and Retry-After metadata. Messages are at most 160 characters for real
HTTP status codes. CLI text/JSON tests with 42 KiB response messages produce fewer than 512 output
characters and no marker; Action environment tests also confirm no marker in stderr and no output
or summary file on failure. Request limits, retry counts, create reconciliation, and cleanup are
unchanged; no extra Git subprocess, network request, or redaction pass is added.

ADR 0040, ADR 0046, and the observability contract record the privacy boundary; the Action bundle
is refreshed. Public API signatures, error-code vocabulary, schemas, DB, dependencies, runner,
and repository-hygiene policy are unchanged. Public error wording intentionally no longer
includes upstream diagnostic text. Hosted CI, external provider calls, external push, release,
and deployment were not run.

- Build/typecheck passed. The targeted GitHub clients/live CLI suite passed 56 tests, and Action
  JSON/log privacy passed seven tests. Eight new tests cover 27 response/classification cases,
  four CLI output/body combinations, and two Action log/body combinations.
- The full suite with `--test-concurrency=4` passed 1,113 of 1,117 tests, with four POSIX permission
  cases skipped on Windows and zero failures.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  regenerated Action bundle freshness, secret scan, and Git whitespace checks passed.

## 2026-10-27 Unpublished commit history ownership

The shared ownership reader inspected only the final tree difference. A post-commit hook could
add a file in one commit and delete it in another, leaving the final manifest and owned-path diff
unchanged while publishing the file's content in Git history. The original direct-commit regression
published two history entries for a harmless temporary marker file to a local bare remote.
Four additional regressions showed recognition and stage-draft proposal reuse publishing both
linear and merge-only unowned README changes despite identical final trees. All five regressions
failed before the fix and passed afterward; direct-mode published marker history entries drop
from two to zero, and all four unsafe proposal reuses are rejected before publication.

The shared reader now inspects every commit in `base..capturedCommit` using one NUL-delimited
`git log --format= --root --diff-merges=separate --no-renames --name-only -z` request. Merge changes
are compared against every parent. Root changes and literal filenames remain visible; paths are
deduplicated and sorted. This replaces one diff subprocess with one history subprocess and adds
zero Git subprocesses or network calls. Inspection covers intermediate changes rather than only
net changes, so processing scales with unpublished history. The existing captured-SHA, content
hash, path ownership, remote-base, and publication checks remain in place.

ADR 0017 and ADR 0038 record the stronger ownership boundary; the Action bundle is regenerated.
Public API signatures, schemas, DB, dependencies, runner, and repository-hygiene policy are
unchanged. Previously accepted history with reverted unowned paths now fails using existing
ownership diagnostics. Multi-commit histories touching only manifest-owned paths remain reusable
when the final staged content matches. Rejected direct commits and proposal branches remain local
for inspection. No real credentials were used. Hosted CI, external provider requests, external
push, release, and deployment were not performed.

- Build/typecheck passed. The complete suite with `--test-concurrency=4` passed 1,105 of 1,109 tests,
  with four POSIX permission tests skipped on Windows and zero failures. Six new cases cover the
  five unsafe histories and valid owned-only history reuse with unique deterministic paths.
- Existing immutable-snapshot race tests, rename/leading-space path checks, output-blob integrity,
  SHA-256 direct publication, and remote-base checks remain passing.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  Action bundle freshness, secret scan, and Git whitespace checks passed.

## 2026-10-27 Direct publication base boundary

The direct publisher checked HEAD against the generated commit but did not compare its captured
base with the actual remote target. A deterministic regression committed an unpublished README
change on a feature branch, created a recognition commit with matching expected HEAD, and published
to a temporary bare remote's main branch. The original implementation accepted it: the generated
commit's owned-path diff omitted README, yet remote README became the unpublished feature content.
The regression failed before the fix and passed afterward; the unrelated published file count in
that reproduction drops from one to zero. No hosted writes or external provider calls were used.

For new commits, the publisher now reads the exact target ref once with `git ls-remote --refs`
against the configured remote and requires its SHA to equal `baseCommitSha`. An absent target or
mismatch raises `remote_base_mismatch` before push and preserves the local commit. This adds one
Git subprocess and one remote lookup, independent of ancestor count; it does not scan history.
An unchanged rebuild performs no remote lookup or push. The existing captured-SHA push and normal
fast-forward semantics remain in place: a deterministic update after the lookup is still rejected
by Git. The preflight is not a remote transaction lock.

ADR 0038 and the product spec record this existing-target requirement. Public API signatures,
schemas, DB, dependencies, runner, and repository-hygiene policy are unchanged; the publisher adds
the diagnostic above for remote base mismatches instead of accepting unpublished ancestors or
creating absent target branches. The generated Action bundle is refreshed. Hosted CI, live
provider verification, push, release, and deployment were not run.

- Build/typecheck and all 21 focused direct-commit tests passed. Five new cases cover unpublished
  ancestors, custom remotes, absent targets, a remote update after preflight, and unchanged-output
  offline no-op; existing SHA-256 and verified-commit publication cases remain passing.
- The full suite with `--test-concurrency=4` passed 1,099 of 1,103 tests, with four POSIX permission
  cases skipped on Windows and zero failures.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates, Action
  bundle freshness, secret scan, and Git whitespace checks passed.

## 2026-10-27 Scheme-independent authorization redaction

The authorization rule recognized only Basic, Bearer, and Negotiate. Extension schemes and
comma-separated authentication parameters could leave credential values in prepared evidence.
Comparing the original HEAD implementation with the fix on eight representative headers found
the harmless marker retained in five original outputs and zero updated outputs. New 64-form
extension-scheme and parameter-list regressions also failed before implementation. No real
credentials, external provider calls, or hosted writes were used.

The shared rule now recognizes HTTP scheme tokens and consumes token credentials or complete
parameter lists, including escaped quotes, quoted commas, optional whitespace, empty list members,
and slash-separated AWS scope components. Quoted whole values and quoted individual credentials
share the existing escape grammar. The rule order, general eight-character threshold, report
vocabulary, and report-value privacy remain unchanged. No dependency, Git subprocess, network call,
public API signature/schema, DB, runner, or repository-hygiene policy was added or changed.

ADR 0010 records the expanded masking boundary and RFC 9110 grammar. The Action bundle is refreshed.
Matching is conservative same-line text detection, not credential validity checking; unrelated
following lines and fields remain available. Hosted CI and external publication/deployment were
not run.

- Build/typecheck and the 95 focused redaction/core/provider tests passed. The complete suite with
  `--test-concurrency=4` passed 1,094 of 1,098 tests, with four POSIX permission cases skipped on
  Windows and zero failures. Existing 96 known-scheme forms remain compatible; 64 extension forms,
  parameter lists, field boundaries, short values, and quoted credentials are covered.
- Provider-preparation and repository-visible checks cover eight representative header values;
  an injected provider captures the request and confirms no marker survives in evidence or refs.
  A child-process deadline test covers five long inputs, including 128 KiB tokens/whitespace,
  16,384 parameters, repeated empty list members, and unterminated escaped quoted values.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  regenerated Action bundle freshness, secret scan, and Git whitespace checks passed. An unnecessary
  quote escape in a test fixture was corrected after the initial lint warning.

## 2026-10-27 Immutable proposal ownership snapshot

Existing-proposal reuse checked changed paths through a branch name and resolved the branch SHA
again afterward. Two regressions moved that ref immediately after the ownership diff completed.
Both original paths (recognition and stage-draft) accepted and published a descendant commit with
an unrelated README change to temporary local bare remotes. The output hashes and base ancestry
still matched, so those checks did not detect the substituted commit. No hosted writes occurred.

The writer now captures the proposal SHA once and uses it for the ownership diff, output checks,
base checks, and returned metadata. New-proposal ownership checks also use the captured commit SHA.
The publisher's existing branch-mismatch guard rejects the concurrently moved local ref, preserving
the unowned local commit for inspection without publishing it. Ownership preflight drops from three
Git subprocesses to two; membership validation remains O(M + C) for M manifest files and C changed
paths, with no extra network request or checkout lock. The two deterministic regressions use real
refs and a process-completion interposition, restored in `finally`, without timing sleeps.

ADR 0017 records this snapshot boundary; the generated Action bundle is refreshed. Public API
signatures, schemas, DB, dependencies, runner, and repository-hygiene policy are unchanged. Concurrent
checkout/staging writes during generation still require external coordination. Hosted CI and external
publication/deployment were not run.

- Both focused race regressions failed before the implementation change and passed afterward.
  Build/typecheck passed. The complete suite with `--test-concurrency=4` passed 1,090 of 1,094 tests,
  with four POSIX permission tests skipped on Windows and zero failures. The cases confirm the
  rejected branch remains local, the remote proposal stays absent, and remote main is unchanged.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  regenerated Action bundle freshness, secret scan, and Git whitespace checks passed.

## 2026-10-27 Pin publication to verified commits

Both publishers checked a local commit SHA but pushed a mutable ref (`HEAD` or the proposal
branch name). Two deterministic regressions against the original implementation moved that ref
immediately before Git push resolved it. In both cases a descendant commit removing all generated
recognition outputs reached a temporary local bare remote, while the publisher returned the older
verified SHA. No hosted repository or external provider was used.

Both push refspecs now use the full SHA captured by the existing preflight. Moving a local ref
after validation can no longer replace the published commit. Proposal empty-ref leases and
equivalent-winner reconciliation, direct fast-forward semantics, initial mismatch rejection, and
unchanged-output behavior are preserved. Selecting the source is O(1), adds no Git subprocess or
network request, and needs no checkout lock. The two tests mutate actual local refs and verify the
bare remote's resulting SHA; direct mode interposes only process launch, restoring the Node built-in
binding in `finally`, without sleep-based race timing.

ADRs 0017 and 0038 record the immutable publication source. Public API signatures, schemas, DB,
dependencies, runner, and repository-hygiene policy are unchanged. The Action bundle is refreshed.
This protects source selection during publication; concurrent remote updates after the push and
concurrent checkout writes during generation still require normal Git/workspace coordination.
Hosted CI and external publishing/deployment are outside this local run.

- Build/typecheck passed. The focused direct/proposal publisher suite passed 26/26 tests. The
  complete suite with `--test-concurrency=4` passed 1,088 of 1,092 tests, with four POSIX permission
  tests skipped on Windows and zero failures. Both ref-substitution regressions failed against
  the original code and passed after the fix; SHA-256 direct publication remains covered.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, and release-readiness static
  gates passed. The first freshness check found the not-yet-regenerated Action bundle; after
  regeneration the full static readiness gate, including bundle freshness and secret scan, passed.

## 2026-10-27 Committed output content verification

Path ownership checks did not prevent hooks from replacing approved bytes inside permitted
outputs. Four pre-commit hook regressions failed against the original implementation: direct and
proposal mode both accepted an eight-byte `approved` to `rejected` rewrite and an appended invalid
ledger record. The two direct cases advanced local bare target branches. No hosted writes or
external model calls were made.

Both writers now verify committed regular-file blobs against staged content and the SHA-256
manifest before returning a publishable result. A single literal-path `ls-tree -r -z` reads all
output object IDs; SHA-1/SHA-256 Git blob IDs are computed from revalidated staged bytes. No
committed blob body is decoded or buffered. Validation takes O(B + M) local work for B staged
bytes and M outputs, one Git subprocess, and M staged file reads. A direct mismatch preserves
the local commit and specific `committed_output_mismatch` diagnostic. Proposal creation/reuse
shares the verifier and retains its existing recovery boundary. ADRs 0017 and 0038 record this.

Public function signatures, schemas, DB, dependencies, runner, and repository-hygiene policy are
unchanged. The Action bundle is refreshed. Hooks and clean filters that alter generated bytes now
fail closed. This verifies the captured commit; process crashes and concurrent checkout/staging
mutation still require external coordination. Hosted CI and external publishing/deployment are
outside this local run.

- Build/typecheck and the initial 30 direct/proposal writer tests passed. The final complete
  suite with `--test-concurrency=4` passed 1,086 of 1,090 tests, with four POSIX permission cases
  skipped on Windows and zero failures. A real SHA-256-format repository and local bare remote
  verified successful creation/publication with 64-character object IDs; normal SHA-1 cases pass.
- Same-size tampering explicitly retains the staged byte count while replacing the approval
  status; both direct corruption cases retain the rejected local commit and unchanged target.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static
  gates, and regenerated Action bundle freshness passed.

## 2026-10-27 Direct commit publication path boundary

The direct writer listed changed paths after commit hooks but returned a publishable result
without checking the manifest. Three real pre-commit hook cases on the original implementation
published unrelated tracked edits, new files, and a rename from README into CONTRIBUTORS to local
bare target branches. All three violated the unchanged-target assertion. No hosted GitHub writes
were made. A fourth case exposed leading-whitespace filename normalization in the first guard
iteration; preserving raw NUL-delimited output prevents that normalization bypass.

Direct and proposal writers now share exact manifest membership validation and raw Git diff
parsing with `--no-renames --name-only -z`. Both sides of renames are checked and filenames are
not quoted or trimmed. Direct mode rejects extra paths with `unowned_commit_changes`, preserves
the local commit for inspection, and returns no publishable result. Validation costs O(M + C)
time and O(M) membership storage for M manifest paths and C changed paths. Existing diff calls
are reused with no additional Git subprocess, network request, or dependency.

ADR 0038 records the post-hook ownership boundary and diagnostic. Public function signatures and
schemas, DB, dependency, runner, and repository-hygiene policy are unchanged. The generated Action
bundle is refreshed. Hosted CI and external publication/deployment are outside this local run.
The check constrains paths; validating hook edits within already permitted files and coordinating
concurrent checkout changes remain outside this change.

- Build/typecheck passed. The initial direct/proposal writer suite passed 25 tests; after the
  filename-parsing hardening, all four focused publication regressions passed. The final complete
  suite with `--test-concurrency=4` passed 1,081 of 1,085 tests, with four POSIX permission cases
  skipped on Windows and zero failures.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  and regenerated Action bundle freshness passed. No new workflow run or external provider call
  was triggered.

## 2026-10-27 Scoped direct-commit failure recovery

The direct writer used `git reset --hard` on local commit failure, despite initially checking for
a clean checkout. Two real Git hook regressions failed on the original HEAD: a rejecting hook's
tracked/staged README change was erased, and a hook-created commit was rewound to the old HEAD.
The fixtures use temporary repositories and local bare remotes, with no hosted GitHub writes.

Direct and proposal writers now share internal manifest ownership validation and literal-path
restoration. Direct recovery restores only validated manifest paths, preserves unrelated work and
index entries, and never resets HEAD. If HEAD changed it reports `rollback_failed` and preserves
the checkout for inspection. An additional regression covers restoration of already tracked
recognition output after a later staged-file hash failure. ADR 0038 records recovery boundaries.

No public API signature/schema, DB, dependency, runner, or repository-hygiene policy change.
The generated Action bundle is refreshed. Hosted CI, external publication/deployment, and process
crashes are outside this run. Concurrent changes to owned outputs and branch switches still
require external checkout coordination; this patch does not add repository-wide transaction locks.

- Build/typecheck passed. The focused direct/proposal writer suite passed 22 tests; the final
  complete suite with `--test-concurrency=4` passed 1,077 of 1,081 tests with four POSIX permission
  cases skipped on Windows and zero failures. The stronger final hook case checks distinct staged
  and unstaged README bytes plus unrelated untracked content.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, release-readiness static gates,
  and Action bundle freshness passed. Failure reproductions ran before the implementation rebuild;
  both the erased README and the rewound HEAD were observed against the original implementation.

## 2026-10-27 URL authority credential masking

URL userinfo in connection strings bypassed assignment and email detection, leaving credential
content in provider evidence and accepting credential-bearing structural URLs. A comparison with
the original HEAD retained an explicit non-credential marker in 84/84 combinations of seven
schemes, four userinfo forms, and three hosts; the same cases now retain it in 0/84. Four common
schemes also reproduce the original failure independently. No credentials were created or used.

The shared redactor now scans maximal scheme tokens and each authority once before other text
rules. Nonempty userinfo before the last authority `@` is masked without interpreting credentials;
scheme, host, port, path, query, and fragment are preserved. The scan is O(n), including failed
scheme candidates, rather than retrying an unbounded scheme regex from every character. Existing
report kinds and positional metadata are preserved. ADR 0010 records the detector and boundaries.

All 208 focused redaction/core/provider tests passed. Five added regressions cover the 84 forms,
offsets, multiple authorities, quoted/nested JSON, preservation of non-userinfo `@`, structural
field rejection, public-text checks, and a captured provider request body. A child process with a
five-second deadline covers long scheme/userinfo tokens and repeated URL prefixes up to 262,144
characters. Whole-URL encoding and secrets carried in paths or queries are outside the new rule.

No public API/schema, DB, dependency, runner, or repository-hygiene policy change. The generated
Action runtime is refreshed. Hosted CI, live model calls, publishing, and deployment are outside
this local security change.

- Build/typecheck and the final complete suite with `--test-concurrency=4`: 1,078 tests,
  1,074 passed, four POSIX permission tests skipped on Windows, zero failures. The initial
  `pnpm run check` had one PowerShell completion child-process timeout under default concurrency;
  it is recorded as a failure, and that case passed in the complete bounded-concurrency rerun.
- Lint, formatting, documentation (160 Markdown files), CLI smoke, and release-readiness static
  gates passed. The Action bundle was regenerated and its freshness check passed.
- Boundary regressions also cover punctuation-adjacent URLs and raw apostrophes in userinfo.

## 2026-10-27 Complete cookie field masking

The whitespace-delimited generic rule masked only the first unquoted cookie component or skipped
a short/quoted first component, leaving later session data in provider evidence. Four reproduced
header forms retained an explicit non-credential marker. Cookie/Set-Cookie fields now run through
an opaque-value rule before token and generic rules. Quoted values reuse the escape-aware grammar;
unquoted values consume the rest of the same line, including inline explanations, while following
lines remain intact. Explicit cookie fields also mask short values. ADR 0010 records this policy.

A same-input comparison with the original HEAD covered 48 combinations of four field spellings,
two separators, three cookie-list shapes, and bare/whole-header-quoted forms. Retained session
markers decreased from 48/48 to 0/48. Five regressions cover those forms and occurrence offsets,
quoted JSON boundaries, short values and unrelated fields, a child-process deadline for 65,536
cookie components, provider preparation/public text rejection, and a captured provider request.
All 203 focused redaction/core/provider tests passed. Only explicit non-credential markers were
used; no credentials were generated and no external model requests were made.

No public API/schema, DB, dependency, or CI runner changes are introduced. The generated Action
runtime is refreshed for the shared redaction rule. Hosted CI, live models, publishing, and
deployment are outside this local security change.

- `pnpm run check`: 1,073 tests, 1,069 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.

## 2026-10-27 Escape-aware quoted assignment redaction

Quoted JSON, dotenv, and authorization values previously ended at escaped delimiters, leaving the
remaining value in prepared provider evidence despite a positive redaction report. All three
reproduced paths retained a non-credential suffix marker. Their shared quote grammar now consumes
escapes as character pairs, distinguishes escaped delimiters from closing quotes, and masks
unterminated values to the end of the same line. The generic eight-character threshold is applied
to captured raw content; occurrence offsets remain correct with positional captures. ADR 0010
records the quote grammar, truncated-value policy, and threshold/report behavior.

A same-input comparison with the original HEAD implementation covered 72 combinations of three
assignment contexts, two quote types, six escape/parity patterns, and complete/truncated forms.
Retained suffix markers decreased from 48/72 to 0/72. Five new regressions cover those combinations
and exact report offsets, 7/8-character boundaries including escaped content, a child-process
deadline for 131,072 backslashes, provider preparation, and a captured provider request. The prior
whitespace deadline guard now expects conservative masking of the truncated quoted value. All
198 focused redaction/core/provider tests passed. No credentials were generated or external model
calls made; only explicit non-credential markers were used.

No public API/schema, DB, dependency, or CI runner changes are introduced. The generated Action
runtime is refreshed to include the shared redaction implementation. Hosted CI, live models,
publishing, and deployment are outside this local security change.

- `pnpm run check`: 1,068 tests, 1,064 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.

## 2026-10-27 Complete authorization credential masking

The generic assignment matcher treated the first whitespace-delimited word as the entire value.
Consequently, plain Basic/Bearer headers were not masked (their scheme names are under eight
characters), while Negotiate lost only its scheme and retained its credential. All three reproduced
forms retained a non-credential marker in prepared provider evidence. A same-line scheme-aware
Authorization/Proxy-Authorization rule now runs before generic/token rules and masks the credential
with its scheme. ADR 0010 records this boundary; general value thresholds and report kinds remain
unchanged.

Comparing original HEAD redaction with the new code on the same 96 inputs (three schemes, four
header spellings, two assignment separators, four quote forms) reduced retained markers from
72/96 to 0/96. Six added regressions cover those forms and exact occurrence offsets, short and
truncated values, quoted-value preservation, unrelated fields and following lines, a child-process
deadline for 131,072-space unterminated values, core preparation/repository-visible rejection,
and the actual request body captured by an injected provider. All 193 redaction/core/provider
tests passed. Tests use only an explicit non-credential marker and make no external model calls.

No public API/schema, DB, dependency, or CI runner changes are introduced. The generated Action
runtime is refreshed to include the shared redaction rule. Hosted CI, live models, publishing,
and deployment are outside this local security change.

- `pnpm run check`: 1,063 tests, 1,059 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.

## 2026-10-27 Indexed claim-to-evidence range lookup

Provider validation previously visited every field link for each claim-rule match and filtered
every field link again for each numeric sentence. Both paths now share a binary search over the
ordered, non-overlapping ranges guaranteed by schema-validated field coverage. ADR 0061 records
the lookup boundary. All overlapping segments, original issue indexes, strict endpoint comparisons,
and evidence support checks are preserved. Range lookup drops from O(C * L) to O(C log L + K),
where C is claim count, L is link count, and K is total overlaps visited; prose parsing and evidence
comparison costs are separate.

A synthetic assessment with 8,000 `"Latency is 5 ms."` sentences and one link per sentence in each
public field, all pointing to one `"Measured latency is 5 ms."` excerpt, occupies 1,584,577 UTF-8
bytes. The original HEAD validator and the updated validator ran in the same process with one
warm-up and three samples each. Before: 2548.91/3082.72/2039.80 ms; after: 291.16/227.35/247.12 ms.
Medians decreased from 2548.91 to 247.12 ms, about 10.3 times faster for this local fixture, not a
production latency guarantee. Three focused regressions compare lookup against the previous
linear predicate across boundaries, gaps, spanning queries, and uneven lengths, and cap endpoint
probes to logarithmic growth for 16,384 links. All 144 focused provider tests passed.
For a single overlap near the end of those 16,384 links, counted endpoint property reads decrease
from 32,767 for the original linear predicate to 16 for binary lookup.

No public API/schema, DB, dependency, repository layout policy, or CI runner changes are introduced.
The generated Action runtime is refreshed for the shared provider change. Hosted CI, live model
calls, publishing, and deployment are outside this local performance change.

- `pnpm run check`: 1,057 tests, 1,053 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.

## 2026-10-27 Reuse numeric measurement parsing

Provider result validation previously reread and reparsed the same evidence body for every numeric
claim in both public fields. A per-validation, per-evidence checker now lazily parses measurement
sentences and reuses them. Sentence-local matching and the metadata/content boundary are preserved;
no cache survives a validation. ADR 0061 records the cache lifetime and matching boundary.

A local synthetic comparison against the original HEAD implementation used one 160,026-character
excerpt (`"Unrelated text. "` repeated 10,000 times followed by `"Measured latency is 5 ms. "`)
and 200 identical `"Latency is 5 ms."` claims in each public field. After one warm-up per version,
three samples measured 816.83/797.81/848.91 ms before and 9.37/9.93/8.83 ms after: medians
816.83 and 9.37 ms (about 87 times faster for this fixture). A counting getter verified 400 body
reads before and one after per validation. Evidence-body scans drop from O(claims * body length)
to O(body length); numeric-value comparison costs remain. This is a local synthetic result, not a
production latency guarantee. Five regressions cover matching/nonmatching/empty body reuse,
resumed parsing without cross-sentence support, and evidence changes between validations.

No public API/schema, DB, dependency, or runner changes are introduced. The generated Action runtime
is refreshed to include the shared provider change. Hosted CI, live model calls, publishing, and
deployment are outside this local performance change.

- `pnpm run check`: 1,054 tests, 1,050 passed, four POSIX permission tests skipped on Windows,
  zero failures. The focused provider suite passed all 141 tests.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.

## 2026-10-27 Private-key armor format coverage

Encrypted PKCS #8 and OpenPGP private-key armor previously passed through redaction in both complete
and incomplete form; all four reproduced cases retained the non-key test payload in prepared
provider evidence. Both boundary patterns now share a label vocabulary covering the two omitted
formats. ADR 0010 records the standard labels and scope. Eight new tests cover complete/incomplete
blocks, mixed formats, public-key/certificate preservation, provider preparation, excerpt truncation,
and repository-visible rejection. All 46 focused redaction/core/collector tests passed. The existing
16,384-header child-process deadline guard also covers both new formats. Tests use only non-key
content; no credentials or cryptographic key material were generated. API shapes, DB, and runners
are unchanged.

- `pnpm run check`: 1,049 tests, 1,045 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action bundle regenerated and its freshness check passed.
- Hosted CI, live model calls, publishing, and deployment were not run for this local fix.

## 2026-10-26 Bounded assessment nesting

The recursive public-score inspection previously threw `RangeError` for 6,000-level JSON, including
a model-produced malformed `affectedArea` under 13 KiB. Assessment validation now stops at the first
value deeper than 64 levels below the root and returns `assessment_nesting_limit`; the external
provider maps this to its existing typed `invalid_assessment` error. ADR 0009 records the limit.
Five added regressions cover deep arrays/objects, the 64/65 boundary, score rejection within the
limit, and the provider response path. All 164 schema/provider tests passed. No dependency,
database, or runner changes are introduced; the new depth bound is an input-validation constraint.

- `pnpm run check`: 1,041 tests, 1,037 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- Lint, formatting, CLI smoke, documentation validation, and release-readiness static gates: passed.
- Action runtime regenerated and its bundle freshness check passed.
- Hosted CI, live model calls, publication, and deployment were not run for this local fix.

## 2026-10-26 Measurement content excludes evidence metadata

Numeric support now reads only `excerpt` and `text`; titles and filenames still identify candidates
but cannot supply measurement context or values. Before the fix, eight unsupported cases passed,
including a filename produced by the real GitHub collector, and two supported body-content cases
were rejected because titles contaminated the comparison. All eleven added boundary cases and the
41 existing numeric cases now pass. ADR 0061 records the content/metadata boundary. No additional
filesystem or network calls, public schema changes, or runner changes are introduced.

- `pnpm run check`: 1,036 tests, 1,032 passed, four POSIX permission tests skipped on Windows,
  zero failures. All 52 numeric performance tests passed.
- Lint, formatting, and CLI smoke validation: passed.
- Action bundle regenerated and freshness verified; release-readiness static gates: passed.
- Hosted CI, external model calls, publication, and deployment were not run for this local fix.

## 2026-10-26 Numeric measurement change direction

Seventeen newly added counterexamples reproduced false acceptance of reversed, negated, ambiguous,
or absolute-versus-change numeric performance support before the fix. The numeric regression suite
now covers these cases, valid English/Korean changes, separate metric clauses, and an unbound value
after a conjunction. The provider boundary compares change direction in addition to metric, value,
and unit, without extra network or filesystem calls. ADR 0061 records the conservative support rule.
Public schemas, approval policy, database state, dependencies, and CI runners are unchanged.

- `pnpm run check`: 1,025 tests, 1,021 passed, four POSIX permission tests skipped on Windows,
  zero failures. This includes all 41 numeric performance cases.
- `pnpm run lint`, `pnpm run format`, and documentation validation: passed.
- Action bundle regenerated; freshness and release-readiness static gates: passed.
- Hosted CI, external model calls, publishing, and deployment were not run for this local fix.

## 2026-10-26 Feedback improvements and CI reuse

All five feedback slices are implemented in local commits: collector redaction, numeric claim
support, selected live PR/batch review, additional contributor candidates, and CI build reuse.
No version, remote branch, tag, npm package, or deployed Action has been changed by this work.

- `pnpm run check`: 1,001 tests, 997 passed, four POSIX permission tests skipped on Windows,
  zero failures.
- `pnpm run lint` and `pnpm run format`: passed.
- `node scripts/release-readiness.mjs`: passed, including docs, secret scan, Action bundle
  freshness, workflow/YAML checks, whitespace and generated-output guards.
- Direct compiled-script CI paths passed: `migration-check.mjs`, both benchmark guards,
  `verify-standalone-cli-package.mjs`, and `smoke.mjs`.
- CI contract tests: all 132 passed; `actionlint .github/workflows/ci.yml` passed.
- Actual public PR `0disoft/clarissimi#9` collected successfully in read-only CLI mode with the
  deterministic provider. No external model call was needed.

CI reuses compiled outputs for five subsequent consumers and performs documentation validation
inside release readiness only. TypeScript compiler invocations decrease from eight to three;
the full test suite still runs once. Permissions, runner count and required job identity are
preserved. Hosted Linux/macOS runs and new public releases were not dispatched in this local task.

Updated sources of truth: ADRs 0006, 0010, 0018, 0061, 0063 and 0064; CLI README and command
contract; monorepo package ownership; and the CI operational contract.

## 2026-10-26 Additional contributor candidates

Live CLI collection now suggests reviewers and linked-issue reporters by stable GitHub account ID
with evidence links, without assigning credit. Seven new GitHub discovery/transport/date cases and
the CLI candidate/staging case pass; the focused GitHub/live-CLI suite passed all 64 tests. Limits,
inaccessible APIs, pending/deleted actors, account renames, and long-key redaction in fetched review
and issue bodies are covered. Existing Action clients keep candidate API calls opt-in. Build and
lint pass; shared Action runtime was regenerated for the collector additions.

An actual read-only CLI run against `0disoft/clarissimi#9` succeeded with the deterministic provider:
11 changed files, one additional candidate, zero reported omissions or unavailable issue lookups.
That run uncovered and fixed GitHub REST UTC timestamps lacking milliseconds before shared source
validation. No external model call or repository write was involved in this live dry-run.

## 2026-10-26 Live CLI and batch review

Added selected real PR collection, explicit staging, optional partial-file coverage, and one-step
hash-bound batch approval/import under existing ledger locks. Shared output planning/options were
extracted without changing the single-draft path. Build and lint pass; all 16 new CLI integration
cases pass, including two-PR publication, stale draft/manifest refusal, duplicate/overlap rejection,
partial evidence reporting, and exclusive staging. The complete GitHub/CLI suite had 347 cases:
343 passed and four POSIX permission cases were skipped on Windows.
These are source-only additions; the published 1.0.1 CLI remains unchanged.

## 2026-10-26 Numeric performance evidence

English and Korean numeric performance claims now require matching linked measurement content;
benchmark paths alone do not support numeric results. The provider suite passed all 100 tests,
including 17 numeric cases and three scrubbed review reproductions promoted into the dirty corpus.
The balanced 28-case synthetic golden corpus is unchanged. Unit conversion and inferred arithmetic
are intentionally left for maintainer review. The Action bundle was regenerated.

## 2026-10-26 Collector redaction boundary

Collector excerpts now redact before normalization and truncation, including incomplete private
keys through end-of-input. Early redaction reports survive provider preparation. The focused
redaction, core, GitHub, and provider suite passed all 155 tests on Windows. The shared Action
bundle was regenerated. No remote publication was performed.

## 2026-10-26 Compatible 1.0.1 publication

Action `v1.0.1` and standalone CLI `clarissimi@1.0.1` are published from
`20991a4cdd55208bb6c37d798e44eae263ad0537`. Exact-source, immutable-tag,
Marketplace, moving-`v1` and registry consumer evidence is recorded in `docs/ops/release.md`.

Local `pnpm run check` completed 952 tests: 948 passed, four POSIX permission cases
skipped on Windows, zero failures. Hosted Linux CI completed 950 tests with no skips
or failures. Release readiness (including secret scan and Action bundle freshness),
docs, lint, format, migration-check, smoke and installed CLI package verification
passed. `check` already executes the same typecheck and test pair as `contract`,
so that identical pair was not rerun under a second script name.

Release validation exposed a false path-overlap rejection during concurrent imports.
A deterministic regression reproduced rounding of adjacent 64-bit file IDs in the
old number-based comparison; `bigint` stat identities fix it. The regression, concurrent
imports and hard-link checks passed after the fix. Synthetic PEM fixture markers
now construct the same strings without weakening the release secret scan.

The maintainer approved the OIDC-staged npm package with 2FA. Exact registry installation,
CLI help, fixture dry-run and signature/provenance audit passed, and the published
tarball hash matches the reviewed four-file package. No public API, ledger schema, DB,
permission, runner or hygiene-policy change. ADR 0039 documents exact file identities;
ADR 0062 records the compatible patch scope.

## 2026-10-12 Installed standalone CLI workflow

The local package verifier previously stopped at installed `--help`. It now
installs the locally built dependency-free tarball with lifecycle scripts disabled
and runs stage-draft, an unapproved import rejection (exit 6, no output creation),
approve-draft with saved digest, approved import, damaged-derived-output rebuild,
and rebuild --check. Canonical bytes stay unchanged during repair, and recursive
fixture inspection finds no remaining generation files or locks.

`pnpm run verify:cli-package` passed on Windows Node v24.18.0. Six package-contract
tests, lint, docs (158 Markdown files), format and diff checks passed. The initial
new rejection assertion incorrectly expected full issues in CLI JSON; the actual
public contract projects issueCodes, which the final passing verifier checks.
This failure was in the verifier, not evidence of an approval bypass.

ADR 0056 now names the installed workflow checks. No package version, persisted
schema, public CLI signature, DB, runner, CI or hygiene change. No remote publish,
GitHub write or provider call. The unchanged repository-wide suite from the prior
storage patch was not repeated; focus was the changed package verifier and real
installed bundle. Registry installation and other operating systems remain
unverified in this run.

## 2026-10-12 CLI generation rollback

Three regressions reproduced partial output replacement before the fix: failure
on the second derived file or canonical ledger kept earlier files on the new
generation, and a newly created output remained after a later failure.

The existing atomic writer now prepares exclusive same-directory recovery copies
before replacement and restores successful replacements in reverse order after
a normal replacement failure. New outputs are removed. Failed restoration keeps
the recovery copy and reports its path while attempting the remaining restores.
Copies stay on disk rather than duplicating large ledgers in memory. Existing
ledger locks, commit-point order, link checks and access-bit handling remain.

- `pnpm run check`: TypeScript/build and 931 tests completed, 927 passed, four
  POSIX permission cases skipped on Windows, zero failures. Node v24.18.0.
- Fault injection covers later rename failure, new destination removal, partial
  backup preparation failure, backup name collision, failed rollback with retained
  bytes, continued recovery, and existing cleanup/permission behavior. An initial
  existing cleanup assertion counted only staging files; it now also counts the
  prepared recovery copies in the rename-failure case.
- `pnpm run lint`, `pnpm run docs` (158 Markdown files), `pnpm run smoke`, changed
  file format check and `git diff --check` passed. Smoke runs the built CLI against
  temporary fixtures. Action publishing tests use local Git fixtures and injected
  clients; they do not publish this patch remotely.
- ADR 0039 now documents rollback, retained recovery files, extra disk space and
  crash limits. No root public API, ledger schema, DB, dependency, version, runner,
  CI or repository-hygiene change. No push, publication or deployment.
- Power loss, killed-process recovery, POSIX restoration permissions, externally
  edited files that ignore the CLI lock, real providers and hosted release checks
  remain unverified. The patch adds normal failure recovery, not crash atomicity.

- Status: Draft

## Validation Source of Truth

This document owns stable validation names for this scaffold.

## Standard Validation Names

- format
- lint
- typecheck
- test
- contract
- migration-check
- smoke
- docs
- check
- release-readiness

## Required Final Report

Final responses must list executed validations, passed validations, skipped validations, skip reasons, and remaining risk.

## Runner Policy

Task runner files are optional. Runner `none` means no executable task runner is generated.
If a runner is generated, runner command names must match this document.
Unconfigured runner commands must fail, not pass with a fake success.

## Hygiene Validation

Repository hygiene file changes must check line-ending churn, binary diff pollution,
tracked secret files, ignored build/cache artifacts, and generated-output drift.

## Scope

general validation routes must stay stack-neutral unless a runner file explicitly defines a command.

## Repository Shape

monorepo, cli-tool, github-action validation must stay repository-shape focused and must not imply generated application source code.
