# ADR 0063: Add Live CLI Collection and Batch Review

- Status: Accepted
- Date: 2026-10-26
- Owner: Repository maintainers

## Decision

The CLI may route `recognize --pr <GitHub PR URL>` or `recognize --repo <owner/name> --prs
<comma-separated numbers>` through the existing injected GitHub client and shared provider
preparation. At most 25 explicitly selected merged PRs are collected per invocation. GitHub token
loading belongs to the CLI (`GITHUB_TOKEN`, then `GH_TOKEN`); it is never a command-line argument
or output. The default remains `dry-run`; `--mode stage-draft` explicitly saves review drafts with
exclusive creation. Existing fixture commands and JSON fields remain compatible.

Large PRs remain rejected by default. `--allow-partial` explicitly permits bounded file collection,
and collection coverage and possible omissions must be reported to the maintainer and provider.
No repository checkout, untrusted code execution, remote write, or automatic approval is added.

`review-drafts --drafts-dir <path> --review <file>` saves a sanitized, bounded review manifest for
up to 25 staged drafts. Each entry includes its reviewed assessment and core-generated content
hash. `review-drafts --review <file> --approve --out-dir <path>` is the explicit maintainer decision:
it verifies each current draft against that hash, records approval snapshots, and imports the
whole selected batch under existing ledger/output locks with one rendering pass and atomic file
replacement. Invalid, changed, duplicate, unsafe, or conflicting inputs reject the whole import.
The manifest itself cannot silently substitute edited prose; changed drafts need a fresh review.

The v1.2.0 CLI accepts repeated `--draft <filename>` options when generating a review. The CLI reads
only the explicitly named pending JSON files in the inbox and rejects missing, duplicate, nonregular,
or already-approved selections. Each manifest still covers 1 to 25 drafts and uses
`clarissimi.review-batch/v1`. Approval uses the saved manifest as its selection. Omitting `--draft`
keeps automatic detection of pending drafts, including the 1,000-file inbox scan limit.

The v1.3.0 CLI can opt in to a resumable live `stage-draft` invocation with `--progress <path>`.
The progress file binds the ordered PR selection, inbox, partial-collection choice, and a hash of
the effective provider options. It tracks pending reads, provider calls started without a saved
result, sanitized drafts awaiting staging, and verified staged drafts. File receipts use SHA-256.
The CLI records call intent before invoking the provider and saves the sanitized draft before
attempting to stage it. Resume verifies every staged draft and processes unfinished work in
the original order. A provider call without a saved result requires explicit `--retry-provider`
permission before another call. The resumed workflow uses a budget of three total transient GitHub
GET retries per invocation and at most one per failing request. Rate-limited reads are excluded.
It saves no credentials, raw evidence, raw provider output, or contributor candidate list.

The v1.4.0 CLI accepts repeated `--candidate <account-id>` with explicit `--mode stage-draft`
for one live PR. It refreshes discovery, matches exact GitHub account IDs, and preflights the
selected drafts before writing. It stages one `clarissimi.assessment/v1` draft per account and PR
with any observed reviewer and linked-issue reporter roles combined. The filename keeps the
existing source prefix in lowercase and adds `-candidate-` followed by a SHA-256 of the repository
and account ID. The
PR author's filename and default recognition path stay compatible. The selected-candidate path
uses deterministic wording and reference links, without calling a provider, staging the author's
draft, or accepting progress flags. Classification and impact are editable maintainer decisions.

`render-review --review <manifest> --out <path.html>` renders the saved `clarissimi.review-batch/v1`
snapshot, after verifying each embedded assessment against its hash. The local HTML includes
the exact proposed public wording, summary, references, claim-to-reference mappings when present,
and full hashes. It escapes text, links to safe HTTPS destinations, and uses inline CSS without
scripts or remote assets. Snapshot rendering performs no inbox, ledger, or remote I/O. The existing
approval command checks the current inbox content against the same manifest hashes before import.
An HTML export lives outside the public recognition output pipeline.

The CLI owns selection and file I/O. Core owns hashes and approval; renderers own sanitized
records, uniqueness, and output content. Existing Action permission/SHA gates remain in place.

## Optional draft decisions

An interactive local review can export one decision per filename and reviewed SHA-256.
The default page stays script-free. Interactive pages allow only a fixed, hash-pinned
inline script for filtering and downloading a local JSON file. The browser never writes
the inbox or ledger. Applying a decision file requires explicit CLI approval, a complete
one-to-one match with the review and a fresh check of every draft. Only approved entries
participate in the existing atomic import. Deferred and revision requests remain private
in the decision file. An all-pending review performs no publication.

## Consequences

N selected drafts need one review decision and one ledger/output rendering pass instead of N
separate approval/import commands and N rendering passes. Local batch approval is an explicit
maintainer operation, like the existing local `approve-draft`; it does not authenticate a GitHub
actor or remove GitHub review requirements. Writes retain the existing process-failure rollback
limits and are not claimed to be power-loss transactions.
