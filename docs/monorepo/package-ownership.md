# Package Ownership

- Status: Draft
- Repository Type: monorepo

## Repository Type Contract

This repository type owns workspace boundaries, package ownership, dependency policy, and change coordination.

## Source of Truth

- Product decision: docs/product/02-spec.md
- Technical owner: Repository maintainers
- Related ADRs: docs/adr/0009-start-schema-package-implementation.md,
  docs/adr/0012-add-fake-provider-package.md,
  docs/adr/0013-add-renderers-package.md,
  docs/adr/0014-add-fixture-first-cli-package.md,
  docs/adr/0015-add-fixture-first-github-collector.md,
  docs/adr/0016-add-dry-run-action-skeleton.md,
  docs/adr/0017-propose-mode-write-boundary.md,
  docs/adr/0018-add-live-github-collector-boundary.md,
  docs/adr/0019-add-openai-compatible-provider-adapter.md,
  docs/adr/0020-add-agent-assisted-draft-import.md,
  docs/adr/0021-add-draft-inbox-staging.md,
  docs/adr/0022-keep-ledger-single-file-with-partition-path.md,
  docs/adr/0023-add-action-draft-inbox-proposal-mode.md,
  docs/adr/0024-add-draft-approval-helper.md,
  docs/adr/0025-centralize-config-schema-validation.md,
  docs/adr/0026-add-maintainer-recent-share-analytics.md,
  docs/adr/0028-add-native-typescript-config-loading.md,
  docs/adr/0029-add-explicit-action-config-path.md,
  docs/adr/0030-add-action-summary-artifact.md,
  docs/adr/0038-add-explicit-direct-commit-mode.md,
  docs/adr/0039-serialize-cli-ledger-writes.md,
  docs/adr/0040-bound-external-http-requests.md,
  docs/adr/0041-restrict-provider-endpoint-trust.md,
  docs/adr/0042-add-opt-in-contributor-gallery.md,
  docs/adr/0043-include-automation-contributors-by-default.md,
  docs/adr/0046-recover-transient-proposal-pull-request-failures.md,
  docs/adr/0047-add-provider-result-quality-regression-corpus.md,
  docs/adr/0056-publish-a-standalone-cli-package.md,
  docs/adr/0057-add-pre-merge-review-gate.md,
  docs/adr/0058-add-static-contributor-page.md

## Required Decisions

- Monorepo ownership boundary: each package owns a narrow boundary from the product and ADR
  documents.
- Monorepo public contract: packages expose only documented types, functions, and constants.
- Monorepo validation evidence: implemented packages must pass `docs`, `release-readiness`, `lint`,
  `smoke`, `check`, and `contract`; release-readiness verifies that implemented package directories
  stay listed in the Package Table, that Package Table entries point at existing package
  directories, and that workspace package names stay aligned with their `packages/<name>`
  directories.
- Monorepo package manifest policy: implemented package manifests must keep the common
  `./dist/index.js` and `./dist/index.d.ts` entrypoints, expose only `dist` in `files`, keep
  `tsc -b` build scripts, expose bin entries only from `packages/cli` and `packages/action`, and
  carry package-level publication metadata for license, repository directory, homepage, issue
  tracker, Node.js runtime support, and a package README even while workspace-package publication
  remains blocked.
- Monorepo internal dependency policy: internal package dependencies must use `workspace:*` in
  `dependencies`, not dev, peer, or optional dependency sections. TypeScript project references
  must also follow the dependency graph below so package manifests and `tsconfig` build order do
  not drift apart.
- Monorepo release or rollout policy: source-only merges may continue after local and hosted
  validation, and ADR 0031 allows the root Action tag after release gates pass. ADR 0056 accepts
  only the bundled `distribution/npm/clarissimi` CLI as an npm publication surface. Root and
  workspace package manifests remain private at `0.0.0`.
- Monorepo compatibility and migration policy: schema versions must be explicit and migration work
  must be documented before changing accepted public data shapes.

## Package Table

| Package              | Status      | Owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Must Not Own                                                                                                                                                          |
| -------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/schemas`   | Implemented | Contribution assessment types, review-decision and gate-mode types, config types, fixed vocabulary, runtime validation, public ranking-language guardrails                                                                                                                                                                                                                                                                                                                                                              | Config file loading, GitHub collection, provider calls, redaction, rendering, approval workflow, CLI orchestration, Action orchestration                              |
| `packages/core`      | Implemented | Pure policy glue, prepared evidence redaction, evidence ref derivation, assessment publication gates                                                                                                                                                                                                                                                                                                                                                                                                                    | Provider API calls, GitHub API calls, prompt construction, filesystem writes, Action runtime concerns                                                                 |
| `packages/redaction` | Implemented | String and JSON-like value redaction, redaction reports, secret/email/private-key/provider-token masking                                                                                                                                                                                                                                                                                                                                                                                                                | Provider API calls, prompt construction, security severity decisions, recognition approval                                                                            |
| `packages/github`    | Implemented | Fixture-first and injected-client live GitHub merged pull request evidence collection, bounded HTTP transport, structured retryability classification                                                                                                                                                                                                                                                                                                                                                                   | Token loading, environment handling, retry orchestration, domain policy, provider calls, redaction policy, CLI orchestration, Action orchestration, repository writes |
| `packages/providers` | Implemented | Provider adapter interface, deterministic fake contribution draft provider, bounded SDK-free OpenAI-compatible HTTP adapter with resolver-aware connection pinning, structured retryability classification, provider-result semantic quality validation and regression corpus                                                                                                                                                                                                                                           | Schema vocabulary ownership, redaction policy, retry orchestration, maintainer approval policy, environment token loading, live LLM SDK clients                       |
| `packages/renderers` | Implemented | JSONL, derived contributor JSON, Markdown, static-data and static contributor page rendering, draft review JSON rendering, maintainer-only analytics documents, output path constants                                                                                                                                                                                                                                                                                                                                   | Evidence collection, provider calls, approval policy, filesystem writes, CLI orchestration, Action orchestration                                                      |
| `packages/cli`       | Implemented | Local command descriptor and parsing, fixture-first orchestration, agent-assisted draft staging, approval, serialized and staged import, config file loading, ledger validation, rebuild and static-page command I/O, static shell completion generation                                                                                                                                                                                                                                                                | Domain policy, schema vocabulary, shared config value validation, provider behavior, GitHub API collection, Action runtime                                            |
| `packages/action`    | Implemented | GitHub Action entrypoint, environment input resolution, event and approved-draft file reading, SHA-bound trusted maintainer review gating, live collector routing and token injection, bounded gate/dry-run/propose/commit/stage-draft/promote-draft summaries, bounded provider-quality failure presentation, internal output staging into temporary directories, proposal branch and explicit direct-commit writing and publishing behind narrow local git boundaries, proposal pull request creation/update boundary | Live GitHub evidence normalization, provider token handling, writes outside Clarissimi-owned outputs, domain policy, provider behavior                                |

## Distribution Table

ADR 0063 extends CLI orchestration to selected live PR collection and hash-bound batch review.
Schemas owns the review decision vocabulary and matching by filename and content digest.
Renderers own the optional interactive review page. The CLI validates current drafts and
applies decisions in the existing batch transaction.
ADR 0064 adds opt-in GitHub reviewer/reporter candidate discovery and CLI presentation; it does
not change public assessment schemas, ledger ownership, or approval policy.
The GitHub package owns bounded collection coverage and optional partial-file transport; the CLI
owns token loading and selection. Core approval/hash policy and renderer record/uniqueness policy
are reused. Shared CLI output planning/options live in internal helper modules so single and batch
imports keep the same output conflict checks and rendering options.

ADR 0065 adds All Contributors proposal mapping and merge in `packages/renderers`. The CLI owns
configuration and proposal files, local workspace selection, and status reporting. The status
command reuses CLI ledger, derived-file comparison, and draft validation boundaries.

ADR 0067 shares candidate-only collection in `packages/github`, local selection and file I/O in
`packages/cli`, and All Contributors decision validation and proposal merging in `packages/renderers`.
Core supplies the canonical JSON hash also used by draft approval.

Core owns pure release policy decisions for current ledger availability, comparison eligibility,
and required confirmation coverage. Renderers supply comparison facts. CLI and Action select
the applicable checks and translate their results into diagnostics and exit codes.
The CLI validates both saved and direct selections before passing one repository and its
ordered targets to the staging executor. Only that executor coordinates draft writes and resume.

The CLI manages local release work directories, batch receipts, and read-only release status.
It owns release planning concurrency, invocation-local public issue reuse and CLI statistics.
Schemas owns segmented release range validation. GitHub owns pinned pagination and request
budgets. The CLI owns journal and manifest integrity, confirmation and aggregate input routing.
Schemas validates persisted work metadata. Confirmed single and all-batch planning share
the same scope loader, lookup checkpoints, candidate projection, and scoped plan writer.

ADR 0068 places release scope, inventory, planning, and staging in the CLI. The release flow reuses
GitHub candidate discovery. Renderers provide the existing ledger key lookup and release notes
projection over approved records.
It also places confirmation and baseline schema validation in `packages/schemas`, scoped
approval digests and comparison in `packages/renderers`, aggregate checkout I/O in the CLI,
and single-checkout snapshot I/O and policy enforcement in the Action.
Offline report diffing reuses the renderer approval comparator. Schemas validate aggregate
coverage metadata and the CLI owns reading and presenting the two saved reports.
The CLI shares confirmation and scope loading between aggregate reports and confirmed planning.
Renderers own streaming ledger row validation, identity indexing, and PR projection. The CLI
and Action supply file streams using their respective path and size policies. Schemas owns the
confirmed-plan checkpoint format. The CLI owns checkpoint storage, locking, and live-to-local
candidate projection.
Schemas defines the release handoff manifest. The CLI owns artifact hashing, policy enforcement,
and local file writes. Renderers owns composition of the managed Markdown section.
The Action checks optional baseline file digests on the bytes it parses. Renderers share the
public acknowledgment wording and evidence rendering for full and insertable Markdown.
The CLI checks offline report files and presents optional policy findings. The CLI and Action
reuse the renderer comparison policy while retaining their own path and input validation.

| Distribution                  | Status    | Owns                                                                                | Must Not Own                                                               |
| ----------------------------- | --------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `distribution/npm/clarissimi` | Public    | Public standalone CLI manifest and package-specific installation documentation      | CLI source, domain policy, workspace dependencies, generated bundle output |
| `.tmp/npm/clarissimi`         | Generated | Exact locally staged npm tarball inputs rebuilt by the package verification command | Source truth, committed files, credentials, registry state                 |

## Internal Dependency Graph

| Package              | Allowed internal dependencies                                                                                     |
| -------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `packages/schemas`   | none                                                                                                              |
| `packages/redaction` | none                                                                                                              |
| `packages/core`      | `@clarissimi/redaction`, `@clarissimi/schemas`                                                                    |
| `packages/github`    | `@clarissimi/core`, `@clarissimi/schemas`                                                                         |
| `packages/providers` | `@clarissimi/core`, `@clarissimi/schemas`                                                                         |
| `packages/renderers` | `@clarissimi/core`, `@clarissimi/schemas`                                                                         |
| `packages/cli`       | `@clarissimi/core`, `@clarissimi/github`, `@clarissimi/providers`, `@clarissimi/renderers`, `@clarissimi/schemas` |
| `packages/action`    | `@clarissimi/core`, `@clarissimi/github`, `@clarissimi/providers`, `@clarissimi/renderers`, `@clarissimi/schemas` |

## Review Blockers

- Cross-package changes lack ownership and dependency impact review.
- Workspace scripts or package boundaries drift from documented contracts.
- Shared schema vocabulary is duplicated outside `packages/schemas`.
- Planned packages gain implementation before an ADR or package ownership update names the boundary.
- Provider or GitHub packages bypass `packages/redaction` before crossing external trust boundaries.
- CLI, Action, or provider packages duplicate core policy instead of importing it.

The CLI reconciles private recognition gap reports and stages explicit links. GitHub owns
anonymous evidence and actor verification. Renderers stream validated ledger identities.
Manual links use the existing merged PR source and ordinary assessment approval contract.

GitHub owns read-only release draft discovery and ID lookup. The CLI owns handoff binding,
preview, digest checks and local export. The Action owns optional workspace Markdown I/O
and composed artifact outputs. Both consumers use the same renderer for managed blocks.
