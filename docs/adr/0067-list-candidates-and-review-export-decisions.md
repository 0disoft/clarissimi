# ADR 0067: List Candidates and Review Export Decisions

- Status: Accepted
- Date: 2026-12-06
- Owner: Repository maintainers

## Decision

`recognize-candidates` lists reviewers and verified linked-issue authors for explicitly selected
merged PRs. The GitHub package shares merged PR validation, contributor normalization, and
candidate discovery with live recognition. The candidate path reads PR metadata, review
comments, submitted reviews, and linked issues. It reports bounded or unavailable reads and
does not request changed files, run model providers, or read executable CLI configuration.
Selection tokens bind the source, account, roles, references, and prepared evidence. Staging
recollects the PR, checks every token before writing, and uses the existing draft format and
exclusive inbox writes. The existing `recognize` command keeps its behavior.

All Contributors export optionally exposes the proposed changes and the public ledger record
hashes needed to create a `clarissimi.all-contributors-decisions/v1` file. Decisions are scoped
to one repository and identify each record by GitHub account ID and merged PR number. A
decision may choose an external contribution type, identify an existing entry to rename to the
current ledger login, or do both. Decisions with missing or changed records and ambiguous or
missing rename targets prevent a proposal from being saved. Category `other` stays unmapped
unless explicitly mapped by a maintainer.

## Ownership and compatibility

The GitHub package owns candidate collection. The CLI owns selection tokens, inbox writes,
decision file reads, and reporting. Renderers own the decision format and All Contributors
merge. The decision hash covers the canonical public ledger record, since the ledger does not
store draft approval snapshots. Core shares canonical JSON hashing with the existing approval
snapshot code. Export keeps its existing result when the new options are
omitted. The ledger, `assessment/v1`, the review manifest, and Action contracts are unchanged.
