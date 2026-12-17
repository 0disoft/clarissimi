# Product Specification

- Status: Draft
- Owner: Repository maintainers

## One-Sentence Contract

Clarissimi records maintainer-approved recognition for meaningful open-source contributions after
merge, using AI only to draft evidence-backed summaries.

## Positioning

Clarissimi must be described as a contribution recognition engine.

Do not describe it as:

- contributor scoring
- contributor ranking
- contributor grading
- a public leaderboard
- an AI code reviewer
- a maintainer replacement

Internal policy may use `impactLevel` or `internalImpactWeight` to sort drafts, tune approval
rules, or support maintainer-only analytics. Public output must prioritize the contribution story
over numeric values.

Public output must not show a contributor's percentage share of recent total impact weight, score,
points, or contribution weight. A time-windowed share can read like a softer leaderboard even when
no explicit rank is displayed. Clarissimi may expose this kind of metric only through a
maintainer-only analytics view unless a future ADR accepts a safer public framing.

## Primary Event

The MVP primary event is a merged GitHub pull request.

Clarissimi may support agent-assisted manual draft import for merged pull request assessments. The
agent may draft directly or delegate the draft to another LLM, but public recognition output remains
assessment-only and must not preserve AI agent, provider, prompt, or model provenance.
Clarissimi may stage unapproved agent-authored drafts in a repository-local draft inbox for
maintainer review. Staged drafts are review candidates, not public recognition records.
For a saved review, maintainers can select approval, deferral or a request for changes per
draft in an optional offline page. Exported decisions are private. The CLI checks the reviewed
content and imports only the explicitly approved subset when a decision file is supplied.
For a merged PR, maintainers may select discovered reviewers and verified linked-issue authors by
GitHub account ID and stage one evidence-backed draft per selected account. A local review page
shows proposed public wording and supporting evidence from the saved review manifest before the
maintainer decides on approval. Closed issues as standalone events, release validators, and
broader manual attribution remain deferred.

Maintainers may list merged PR candidates without collecting changed files or running an AI
provider. Explicit selection checks that the account, roles, and observed evidence still match
the list before creating a draft.

Maintainers may prepare an All Contributors configuration proposal from an approved ledger and
existing contributor entries. The proposal identifies unmapped categories separately and leaves
application to the maintainer. A local workspace report checks selected repositories for ledger
errors, derived output drift, and drafts awaiting review.

Export review may use maintainer decisions attached to identified, hashed ledger records to
select an external contribution type or reconcile a renamed GitHub login. Stale or conflicting
decisions are surfaced before a proposal can be saved.

For a release, maintainers may compare contributors on explicitly selected PRs across local
repositories against approved ledgers and draft inboxes. The plan reports unknown results when
the inputs cannot be checked and supports explicit selection of missing recognition for staging.
Maintainers may also render approved wording and evidence links as a local release thank-you
draft for an explicit repository scope and merge-date range.

Maintainers may select PR and account pairs from a saved release plan and stage them after the
same eligibility rechecks as direct token selection. They may export approved acknowledgments for
the exact PRs in a release scope, with an optional merge-date window.
Opt-in release staging progress can resume the same selection after interruption and verify
already staged drafts without asking the provider to create them again.

Maintainers may draft a PR scope for a GitHub release by comparing two tags. The draft identifies
commits that need manual attribution and divides suggested PRs into existing scope files for
review. A read-only Action mode reports approved acknowledgments for one explicitly selected
scope in the checked-out repository.

Tag-based scope collection can save local progress and resume validated comparison pages and
completed PR association reads. Resume checks for moved tags by default and can explicitly use
the saved commit SHAs. Independent association reads use bounded concurrency.

Maintainers may record decisions for commits in a tag-based scope review. Clarissimi can save a
confirmed PR selection with the original review digest, the pinned tag commits, and any remaining
coverage gaps. The saved selection supplies regular v1 scope files for the existing release
planning and acknowledgment commands.

Maintainers may combine confirmed scope parts across releases and checkouts into one
acknowledgment report. It includes repository-level ledger status and confirmation coverage.
The read-only Action may compare its selected repository with an earlier report and optionally
require that the same selection can be verified. Maintainers may supply the expected SHA-256
of the baseline file from a trusted source before comparison.

An aggregate report can include a Markdown section for a draft release or changelog. It uses
the same approved public wording and evidence links as the acknowledgment report.
An optional handoff binds the report and section to their exact bytes and records the
verification policies applied to the selected repositories. Maintainers may verify the
handoff and update a marked section of a release draft locally.

Maintainers may compare two saved release reports locally. The comparison distinguishes selected
repository and PR changes, changes to approved recognition, and gaps in ledger or commit coverage.
An optional offline policy can require a comparable selection using the Action's approval
comparison rules. Maintainers may pin the baseline file and independently require complete tag
confirmation coverage for the selected current report.

Maintainers may plan candidates across confirmed scope parts in bounded batches. A single view
shows queried candidates, GitHub lookup gaps, and PRs outside the chosen batch. Saved plans
remain tied to their original scope parts for the existing staging workflow.
Planning validates every ledger row and retains only contribution identities and the record
count for its local inventory. Maintainers can save completed candidate lookups for a confirmed
batch and resume the remaining lookups. Each invocation reads current ledger and inbox state.

## Evidence Inputs

Clarissimi may collect public repository evidence such as:

- pull request title and body
- pull request author
- changed file metadata and bounded patch excerpts
- linked issue title and body excerpts
- labels
- maintainer comments
- review comments
- commit messages
- test file changes
- release or validation labels

Issue references found in pull request text are candidates, not verified issue content. Keep the
`owner/repo` qualifier for cross-repository references; unqualified and same-repository references
may use `#number`.

Raw evidence text is untrusted input. It can contain prompt injection, secrets, private data, or
misleading claims.

## Recognition Draft Schema

An assessment draft must include:

- contributor identity
- GitHub login
- profile URL
- contribution type
- affected area
- impact level
- evidence summary
- evidence refs
- suggested badge
- public recognition text
- confidence
- maintainer approval status

The draft is not a public record until policy or maintainer approval allows it.

New provider-generated drafts must identify which sanitized evidence references support each
ordered segment of `evidenceSummary` and `publicRecognitionText`. The link map is review evidence,
not independent proof that a claim is true. Older ledger records and manually authored drafts may
omit it; maintainers must inspect those claims against their references directly.

## Draft Inbox

Unapproved agent-authored drafts may be staged under:

- `.clarissimi/drafts/*.json`

The draft inbox exists so maintainers can inspect, edit, and approve a structured assessment before
publication. Draft inbox files must not be treated as public recognition truth, must not preserve AI
provider provenance, and must not include raw evidence excerpts that are unsafe for repository
storage.

## Contribution Types

The initial contribution type set is:

- `bug_fix`
- `bug_report`
- `reproduction`
- `test`
- `performance`
- `documentation`
- `security`
- `accessibility`
- `api_design`
- `maintenance`
- `translation`
- `release_validation`
- `example`
- `other`

These describe the contribution event, not the person.

## Impact Levels

Impact levels are:

- `low`
- `medium`
- `high`

Impact describes repository effect for a contribution event. It must not be presented as a
contributor rank.

## Approval States

Approval states are:

- `draft`
- `auto_approved`
- `approved`
- `rejected`
- `skipped`

Auto approval is allowed only when repository policy explicitly permits it. The default public write
mode should still be `propose`.
Until a repository auto-approval policy is configured and verified, external draft import and
promotion accept only manual `approved` status; a legacy snapshot override cannot enable
`auto_approved`.
An approved draft may carry a content snapshot to detect edits after local approval. This snapshot
does not establish the approver's identity and is omitted from the public recognition ledger.

## Output Files

Approved recognition may update:

- `.clarissimi/contributions.jsonl`
- `.clarissimi/contributors.json`
- `CONTRIBUTORS.md`
- `.clarissimi/static/contributions.json`
- a CLI-generated static contributor page at an explicit output directory

`contributions.jsonl` is the source of truth. JSON and Markdown outputs are derived and must be
rebuildable.
The CLI may compare an existing output set with a fresh rendering of the ledger without rewriting
the outputs. A missing or mismatched derived file must be reported so a maintainer can rebuild it.

`CONTRIBUTORS.md` groups approved recognition by contributor and shows the contributor's total
recognized contribution count plus deterministic per-type counts. These are event counts from the
ledger, not weighted scores, percentages, ranks, or contributor tiers.
Contributor aggregation uses the stable `platform` and platform-issued contributor `id`. Mutable
login and profile fields come from the newest approved record, so an account rename does not split
one contributor into multiple profiles.
An opt-in compact summary table may repeat contributor identity, total event count, and deterministic
per-type counts before the detailed sections. It must preserve the evidence-linked contributor
details and must not add score, percentage, rank, ordering-by-count, or tier semantics.
An opt-in contributor gallery may instead display one stable-id GitHub avatar per contributor before
the same detailed sections. Gallery items link to the contributor profile, use deterministic
non-ranking order, include accessible text, and must not replace evidence-linked recognition detail.
Clarissimi does not generate or rewrite the repository README as part of this output contract.

The standalone CLI may render one repository-owned `index.html` page from approved ledger records.
The page uses deterministic non-ranking contributor order, preserves evidence links and event
counts, includes no JavaScript, and does not require a hosted Clarissimi service. Its output
directory must be explicit. Hosting and deployment remain consumer-owned.

Approved contributors may be human, bot, or AI-agent identities. Bot and AI-agent assessments are
included in contributor Markdown, contributor JSON, galleries, and static display data by default.
Maintainers may disable automated identities in derived display outputs with
`includeAutomationContributors: false`; the canonical ledger remains unchanged. GitHub `Bot` actor
metadata may establish `bot`, but Clarissimi must not infer `ai_agent` from a login name. Reviews,
comments, and checks require their own approved assessment before becoming contributor recognition.

The MVP keeps `contributions.jsonl` as a single file. If ledger size or merge conflicts become a
real operational problem, Clarissimi should migrate through an explicit schema-versioned yearly
partition plan such as `.clarissimi/contributions/2026.jsonl` plus an index file. Monthly partitions
are deferred until repository volume justifies the extra lookup and migration complexity.

## LLM Role

The LLM extracts and summarizes evidence into the fixed schema. It must not decide final public
recognition by itself.

Clarissimi reliability comes from:

- fixed evidence schema
- fixed rubric
- redaction before provider calls
- schema validation after provider output
- configurable policy
- maintainer approval

It must not depend on trusting one model as the final judge.

## Provider Strategy

Clarissimi should support multiple providers through an adapter boundary:

- OpenAI-compatible APIs
- Anthropic
- Gemini
- OpenRouter-compatible APIs
- local models
- fake deterministic provider for tests

Tests for core correctness must use fake deterministic providers, not live LLM APIs.

## Security and Privacy Rules

- Default scope is public repository data.
- Private repository support is deferred.
- Redaction runs before any provider call.
- Secret, token, private key, email, and environment-file patterns are removed or masked.
- Before a generated or imported assessment reaches repository files or machine-readable run
  summaries, inspect its repository-visible fields for sensitive patterns. Reject unsafe content
  with field-level diagnostics that omit the matched value; do not silently rewrite approved text.
- Inspect bounded layers of URL encoding in repository-visible links before accepting query names,
  values, paths, or fragments. Reject encoding that remains ambiguous at the limit without
  repeating the input value in diagnostics.
- Security contributions require maintainer confirmation, security label, advisory reference, or
  test evidence before strong impact is recorded.
- Provider raw responses are not logged by default.
- Public provider endpoints must resolve only to public addresses and the validated address must be
  pinned through the actual connection. Provider redirects are not followed automatically.
- Clarissimi must not execute untrusted PR head code.

## CLI Contract

The MVP CLI should expose:

- `clarissimi validate-config`
- `clarissimi validate-ledger`
- `clarissimi recognize --fixture <path> --mode dry-run`
- `clarissimi stage-draft --draft <path>`
- `clarissimi approve-draft --draft <path>`
- `clarissimi import-draft --draft <path>`
- `clarissimi rebuild`
- `clarissimi render-page --out-dir <path>`
- `clarissimi analytics recent-share`
- `clarissimi completion <bash|zsh|fish|powershell>`

Fixture-first implementation is acceptable before live GitHub collection.

Shell completion must be generated from the same command descriptor used by CLI help and option
validation. It writes a static script to stdout, does not install files, and must not inspect the
repository, config, ledger, environment, credentials, provider, GitHub, or network. Path-valued
flags must not trigger repository file enumeration.

## GitHub Action Contract

The Action should run after safe repository events, preferably after merge or default-branch update.

Default behavior:

- collect merged PR evidence
- build a recognition draft
- apply redaction before provider calls
- validate provider output against schema
- create a proposed recognition PR, or produce a dry-run summary

Default write mode:

- `propose`

Proposal modes may opt into one source pull request status comment with `comment-mode: upsert`.
The default is `none`. The comment points to the draft-review or recognition proposal and is updated
in place only when its versioned marker and GitHub Actions app ownership both match. It must not
contain raw evidence, assessment prose, provider output, patches, secrets, scores, or rankings.
When identical concurrent proposal runs lose a branch compare-and-swap lease, they may continue
only after proving that the remote winner has the same base and exact generated file tree. A
different base, tree, or moving winner fails closed without another push.
Concurrent first-run comment creation must reconcile to one deterministic managed comment before a
run reports success; incomplete or conflicting reconciliation fails closed.
Dry-run and direct commit modes do not write source pull request comments.

When provider-result validation rejects a draft, the Action may render bounded structured issue
codes and JSON paths in `GITHUB_STEP_SUMMARY`. It must not render raw provider output, validation
messages, prompts, evidence bodies, patch excerpts, or secrets in that failure summary.

An explicit `commit` mode may write approved or auto-approved recognition directly to the
configured target branch. It preserves the same validation, append-only ledger, duplicate
rejection, complete derived-output rebuild, and owned-path checks as `propose`. It additionally
requires a clean checkout, rejects a stale expected HEAD, uses a bot-authored commit, and performs
only a normal fast-forward push. Before publication, the existing remote target branch must match
the captured base commit; unpublished ancestor changes and missing target branches are rejected.
It must never infer approval, force-push, or become the default.

The Action may also support `stage-draft` mode. This mode creates a proposal pull request containing
only sanitized `.clarissimi/drafts/*.json` review files for normal unapproved drafts. It must not
write public recognition outputs or imply maintainer approval.
An event payload must not grant maintainer approval to a provider draft; explicit approval status
overrides are reserved for fixture inputs used in local and CI checks.

The Action may support `promote-draft` for a checked-in draft that already carries explicit
maintainer approval. Promotion must not call a provider or infer approval. It creates a normal
public recognition proposal pull request and leaves the default branch unchanged until a maintainer
merges that proposal.

The Action may also support an opt-in pre-merge `gate` mode. Gate mode never publishes recognition
or executes pull request head code. It checks whether one trusted maintainer decision is bound to
the current repository, pull request number, and head commit SHA. `advisory` reports a missing or
stale decision without blocking; `required` fails so a ruleset can block merge. Accepted decisions
are `approved` and `skip`. A new head commit invalidates the prior decision, and duplicate current
decisions fail closed. A marked comment must come from a GitHub user associated with the repository
and that user must currently have `write` or `admin` repository permission. An unavailable permission
lookup fails closed. Gate mode remains separate from post-merge ledger publication.

Both `propose` and `promote-draft` must preserve the append-only ledger. They parse and validate the
checked-out canonical JSONL, reject malformed or duplicate existing identities, reject a new
contributor/source identity that is already present, append the new approved record, and rebuild
derived outputs from the complete ledger before any branch mutation.

`commit` follows the same ledger preservation contract before direct branch mutation.

All Action write modes must reject repository output paths that resolve through symbolic links,
junctions, hard-linked files, or outside the checked-out repository. This validation happens before
copying staged output so repository-controlled filesystem links cannot redirect writes outside the
workspace.

Avoid:

- default `pull_request_target`; an opt-in read-only gate may use it only without checking out or
  executing the untrusted pull request head
- checking out or executing untrusted PR head code
- broad token permissions

## Public Output Tone

Public output should say what the contributor helped the project do.

Good:

- "Added regression coverage for the parser crash."
- "Improved setup documentation for first-time contributors."
- "Reduced repeated work in release validation."

Bad:

- "This contributor is high score."
- "Rank 3 contributor."
- "AI judged this contributor as medium quality."
- "Earned leaderboard points and gold contributor tier."
- "This person contributed 37% of the last 90 days' contribution score."

## Review Blockers

- Public scoreboards or rankings are introduced.
- Public recent-share, score-share, point-share, or impact-weight-share contributor metrics are
  introduced.
- Claims lack evidence refs.
- Provider input bypasses redaction.
- Provider output bypasses schema validation.
- Action permission changes lack least-privilege review.
- `CONTRIBUTORS.md` can duplicate entries after rebuild.

## Maintainer recognition gaps

Maintainers can inspect confirmed planning work offline, reconcile candidate, draft and
ledger identities, and optionally supply matching review and decision files. Show incomplete
PR collection separately from outstanding contributions. Never publish these classifications
or contributor scores. Maintainers may link the verified author of a public issue or PR in
the same repository to a confirmed merged PR. Create only an ordinary review draft, with
no inference about the impact or relevance of the link and no automatic approval.

## Release draft integration

Maintainers may compare a verified handoff against an existing unpublished GitHub release.
The CLI previews or exports a separate local Markdown file. The release-report Action can
compose an existing local draft and expose its new path and digest. Preserve user-authored
Markdown outside the managed acknowledgment block. These operations never publish.
