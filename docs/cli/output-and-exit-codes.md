# Output and Exit Codes

- Status: Draft
- Repository Type: cli-tool

## Output Principles

Clarissimi output must help maintainers review what happened without leaking raw evidence or
provider internals.

Human output should summarize:

- event or fixture processed
- fixture kind
- drafts created
- entries skipped
- redaction warnings
- schema validation failures
- files that would change or did change

JSON output should be stable enough for CI and must not include:

- raw provider response
- raw diff
- raw issue or PR body
- raw patch excerpt
- secrets or redacted source text
- private environment values

When the exact boolean `--json` flag is present, both success and failure write one JSON document to
stdout and leave stderr empty. Failure documents contain `ok: false`, the command name, and a
sanitized `message`; the process exit code remains the authoritative failure category. This also
applies to argument parsing and usage errors. Without `--json`, failures remain human-readable on
stderr.
When provider assessment validation fails, JSON may add bounded `issueCodes` from Clarissimi's
validators and `issuePaths` for the affected fields. These identify failed rules without exposing
provider text or evidence. The same bounded diagnostics apply to renderer and draft validation
errors, and human output identifies fields and rules. Paths retain only schema-defined field names
and array indexes; an unknown property is reported at its nearest known parent. Approval snapshot
errors include the procedure to return the file to draft status, remove its snapshot, and reapprove.

`clarissimi completion <shell>` is the deliberate exception to JSON success output: stdout is the
generated shell program, and `--json` is rejected as an unsupported option. The program is static,
uses LF line endings, ends with a newline, and contains no repository, environment, or credential
data. If the unsupported `--json` flag is present, the usage failure still follows the global JSON
failure contract above; it never wraps a successful completion script in JSON.

`clarissimi render-page --json` reports `ledgerPath`, `outputDirectory`, `pagePath`, and the single
`index.html` file name. It does not include the generated HTML in command output.
`review-drafts --approve --decisions <file> --json` adds `deferred` and `changesRequested`
filename arrays to the approval receipt. `imported` counts only approved entries. An all-pending
selection returns 0 with `imported: 0`. Invalid decision sets, including missing or mismatched
hashes, exit 1. A changed draft fails the existing review hash check with exit 6.

`clarissimi render-review --json` reports `reviewPath`, `htmlPath`, and the number of `drafts`
represented in the saved review snapshot. Candidate staging with `recognize --candidate --json`
returns `repository`, `pullRequestNumber`, `collectionCoverage`, `stagedDraftPaths`,
`stagedCandidates` (account identity, roles, and draft path), and `publicOutputsRendered: false`.
Live invocations without candidate selection retain the author assessment output.
`recognize-candidates --json` lists `results` containing `source`, `coverage`, and `candidates`.
Each candidate includes its stable GitHub account identity, roles, evidence references, and
`selectionToken`. With `--select`, it returns `source`, `coverage`, and `stagedDraftPaths`.
If any token fails the recheck, the command returns `code: selection_changed` and exit `6` with an
empty `stagedDraftPaths`. Evidence excerpts stay out of the report.
`clarissimi export-all-contributors --json` reports the proposal, config and ledger paths,
repository scope, `added`, `updated`, total `contributors`, `mappedTypes`, and `unmapped` entries.
It emits the proposal contents only in the separate file.
`--review` and `--decisions` add `review` with `schemaVersion: clarissimi.all-contributors-review/v1`,
`records` with canonical hashes and mapped types, `changes`, and `conflicts`. A review with no saved
file has `proposalPath: null`. Exit `2` indicates a malformed or incorrectly scoped decisions file.
Exit `6` indicates a stale or conflicting decision, and no proposal is written.
`release-scope --json` reports the saved review and scope paths, suggestion counts, and comparison
coverage. The `clarissimi.release-scope-review/v1` report includes fixed tag commit SHAs and
per-commit association status. A limited comparison or unmatched commit is a successful draft
with review findings. Invalid arguments exit `1`, GitHub read failures exit `4`, inconsistent or
diverged comparisons exit `6`, and local filesystem failures exit `7`.
Opt-in tag collection progress leaves the report and result JSON unchanged. Its separate journal
records the failed tag, comparison page, or association with a classified error. Invalid or
mismatched progress exits `1`. A moved tag exits `6` unless pinned resume was requested.

With `--all-pages`, the progress, review, decision and confirmation formats are
`clarissimi.release-range-progress/v1`, `clarissimi.release-range-review/v1`,
`clarissimi.release-range-decisions/v1` and `clarissimi.release-range-confirmation/v1`
(up to 4 MiB each). The review groups commits under `segments`. The journal, review
and confirmation carry a canonical `rangeSha256` covering the other fields. Decisions
retain the exact review file digest. An exhausted request budget exits `4` with the
journal available for resume. Unresolved or uninspected commits keep coverage partial.

`release-scope-confirm --template` prints the decisions JSON. Confirmation `--json` reports
`confirmationPath`, `scopePaths`, `status`, and counts for confirmed PRs, unresolved commits,
and uninspected commits. A saved `partial` result is successful and retains coverage findings in
the manifest. Invalid or changed inputs exit `1`. Local output failures exit `7`.

Planning with `--stats` adds a human summary or a top-level JSON `stats` object.
`requests` counts GitHub fetch attempts including pagination, `reusedIssues` counts shared
public issue lookups including in-flight hits, and `elapsedMs` measures the invocation from
collection setup through report preparation. Saved plans, indexes, progress, receipts and
exit codes are unchanged. Reusing a complete work directory needs zero GitHub requests.

`release-plan --json` reports `schemaVersion: clarissimi.release-plan/v1` with local ledger and
inbox findings plus `pullRequests` per checkout. PRs report `complete`, `partial`, or `unavailable`
and their coverage. Observed accounts report `recorded`, `pending_review`, `unrecorded`, or
`unknown`. Recorded accounts take precedence over pending drafts. A draft approved in the inbox
but absent from the ledger appears as `pending_review` with `approval: approved` in the matching
draft entry. Only unrecorded accounts with a valid local comparison have a `selectionToken`.
Partial collection is informational. When the report contains failures its overall exit is `7`
for unavailable or unstable local files, `3` for missing or invalid ledgers, `6` for invalid or
over-limit inboxes, or `4` for unavailable PR collection, in that order. `--out` still saves those
reports. Both `--select` and `--from-plan` return `stagedDraftPaths`, or exit `6` with
`code: selection_changed` when a live selection or local state fails the recheck. Invalid saved
plans or unavailable choices in the saved plan have exit `1`.

Confirmed planning emits `clarissimi.confirmed-release-plan/v1` to JSON stdout and
`index.json`. It reports `batch`, `batchCount`, confirmation coverage, queried `repositories`,
and `unqueried` PRs outside the batch. `parts` maps the original `scopePath` to its stageable v1
`planPath` for the listed PRs. Unqueried PRs and partial confirmation coverage are informational.
Lookup and inventory failures use the ordinary planning exit codes and still save the batch.
Invalid manifests, batch numbers, or output directory choices exit `1`. Output I/O errors exit `7`.
With `--plan-progress`, the batch output keeps the same fields. Invalid or mismatched
checkpoints exit `1`. Checkpoint write and lock failures exit `7`.

Managed planning emits `clarissimi.release-plan-batches/v1` with `workDir`, `batchCount`,
`completedBatches`, `totalPullRequests`, `nextBatch` and per-batch index paths and reuse flags.
A partial lookup can return success with an incomplete batch. Unavailable PRs and inventory
errors retain the single-batch exit codes. The local `clarissimi.release-work/v1` manifest
is limited to 1 MiB, each managed plan or index to 32 MiB and each checkpoint to 8 MiB.

`recognition-gaps --json` emits `clarissimi.recognition-gaps/v1`. The report lists distinct
`accounts`, contribution `entries` and `counts` by status (`recorded`, `pending_review`,
`deferred`, `request_changes`, `unrecorded`, `unknown`). The `incomplete` array lists PRs
with partial, unavailable or missing collection separately. The `partial` array covers
incomplete confirmations. A successful inspection exits 0 even with gaps. Invalid input
or stale decisions exit 1. `recognition-link --json` reports the source, account, evidence
URL and staged draft paths. Invalid arguments exit 1, GitHub failures 4, mismatched
evidence or ineligible identities 6 and local write failures 7.

`release-status --json` emits `clarissimi.release-status/v1` with checkpoint counts, inventory
states, recognition counts, changes since planning, partial confirmations, review and handoff
findings, `nextAction` and `resumeArgs` (an argument array or null). A successful inspection
exits 0 even if work remains or the handoff is stale. Invalid inputs or changed batch artifacts
exit 1. Handoff policy failures retain their verification exit codes. File I/O failures exit 7.

Successful release staging with `--progress` adds `progressFile` and `reusedDraftPaths` to the
receipt. `stagedDraftPaths` includes all verified drafts in the invocation. A missing or
changed completed draft, progress mismatch, or unknown provider result without explicit retry
has exit `1`. Progress write and lock failures have exit `7`.
`release-notes --json` reports the output path and counts. Date-based `.json` documents retain
`clarissimi.release-notes/v1` with `groups` and `undated` records. `--scope-prs` also reports
`selection` and writes a `clarissimi.release-notes/v2` document with the repository-to-PR selection.
The v2 document has `window: null` without date flags and includes selected records with
`mergedAt: null` when they lack dates. When a window is supplied, selected records without dates
appear under `undated` and are omitted from the acknowledgment groups.
`release-notes-aggregate --json` reports `status`, `reportPath`, `notesPath`, `included`,
`unverifiedRepositories`, and `partialConfirmations`. Complete and partial reports both exit
`0` when saved. Invalid, altered, or conflicting inputs exit `1`, and output I/O failures
exit `7`.

When `release-notes-aggregate --section` is requested, the result also includes `sectionPath`.
The regular Markdown and JSON artifacts and the aggregate exit behavior remain the same.

`release-notes-aggregate --handoff` adds `handoffPath` and `sectionPath`. Its optional
verification rejects a mismatched baseline pin, unverifiable PR scope, or incomplete
required coverage with exit `6`. A current ledger failure under required comparability
uses exit `4`, matching the Action. These failures leave the requested directory uncreated.

`release-handoff-verify --json` reports the verified manifest SHA-256, scopes, policies, and
verification findings. `release-draft-compose --json` reports `outputPath`, `operation`
(`inserted`, `replaced`, or `unchanged`), the aggregate `status`, `currentCoverage`, and
the manifest SHA-256. Partial report status remains visible when no approved acknowledgments
are available. Digest or report metadata mismatches exit `6`. Invalid input or an existing
draft output path exits `1`, and output I/O failures exit `7`.

`release-draft-sync --json` reports the repository, tag, release ID, operation, coverage
status, `bodySha256`, `composedSha256`, `handoffSha256`, `dryRun` and `remoteUpdated: false`.
The preview contains just the new managed section, or null for unchanged output.
`outputPath` is null unless a changed local file was saved. CLI usage errors exit 1,
GitHub read failures exit 4, and mismatched targets, non-draft releases, digest conflicts
and ambiguous Markdown exit 6. Local output failures exit 7.

`release-report-diff --json` emits `clarissimi.release-report-diff/v1` with `status` and
`repositories` in name order. Each repository includes baseline and current ledger status,
confirmation coverage, and a `comparison` with PR changes and approval counts. A null ledger
status means the repository was outside that report's selected PR scope. Null confirmation
coverage means the input snapshot has no confirmation metadata. Repositories with confirmed
coverage and no selected PRs on either side report `no_selection`.

Overall status is `partial` for known ledger or commit coverage gaps, `changed` for
other scope or approval differences, or `unchanged` when there are neither gaps nor changes.
Each default informational result exits `0`. With the default options, invalid or unreadable
input and scope digest mismatches exit `1`.

Verification flags add a `verification` object to the same v1 response. A baseline pin adds
`baselineDigest` (`matched`, `mismatch`, or `unavailable`). When a checked baseline cannot be
used, `baselineIssue` identifies the reason without returning its input bytes or digest.
Under `--require-comparable`, `comparability` is `pass`, `not_comparable` (exit `6`), or
`ledger_unavailable` (exit `4`, matching the Action). A baseline pin alone keeps these
baseline findings informational. Unsafe file types and invalid current inputs exit `1`.

`--require-confirmed-coverage` adds `currentCoverage` with overall and per-repository
`complete`, `partial`, or `unknown` status and each documented range's base and head SHA.
Partial or unknown coverage exits `6`. With both policies enabled, a current ledger
failure from comparability keeps exit `4`.

`clarissimi workspace-status --json` reports `schemaVersion: clarissimi.workspace-status/v1`
and `repositories`. Each entry includes its absolute `root`, `ok`, `exitCode`, `ledger`, `config`,
`outputs`, `inbox`, and `nextActions`. A mixed report still includes every selected entry.
Its overall exit code is the first applicable result in this order: `7` for unavailable paths or
I/O, `3` for missing or invalid ledger, `2` for invalid or unsupported config, `6` for inbox issues,
and `8` for output drift. A valid pending draft or absent inbox does not affect the exit code.
`workspace-status --consistent` adds `outputs.attempts` for the observed comparison. It reports
`outputs.status: unstable` with exit `7` if the second attempt observes a lock or changing inputs.
`clarissimi rebuild --check --json` adds `checked: true` and `checkedFiles` with the compared path
names; existing rebuild output fields retain their meanings.

On success, human `stage-draft` and `approve-draft` output includes the absolute staged or approved
draft path, and `import-draft` includes the selected canonical ledger path. When import runs
without `--out-dir`, it recommends
`clarissimi rebuild --ledger <ledger-path> --out-dir <output-dir>` using the reported ledger,
since re-importing the same record fails duplicate detection. JSON keeps its existing fields and
reports paths via `stagedDraftPath`, `approvedDraftPath` and `ledgerPath`; the new human path lines
are omitted from JSON.

## Exit Codes

- `0`: success
- `1`: usage error
- `2`: invalid configuration
- `3`: invalid ledger
- `4`: provider or fixture recognition failure
- `5`: provider schema validation failure
- `6`: policy rejection
- `7`: write failure
- `8`: derived output drift found by `rebuild --check`; no output files were replaced

## Review Blockers

- Output implies a recognition entry was approved when it is only a draft.
- Output calls a contributor high, medium, or low quality.
- JSON output leaks raw evidence.
- Exit behavior changes without CLI tests.
