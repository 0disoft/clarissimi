# Implementation Tracker

- Status: Draft
- Owner: Repository maintainers

## Purpose

This document is the current implementation tracker for Clarissimi. It does not replace the product
specification, ADRs, package ownership table, or GitHub Action plan. It links those source-of-truth
documents into one operational view so the next work item is not hidden across several files.

## Source Of Truth

- Product specification: `docs/product/02-spec.md`
- Roadmap: `docs/product/01-roadmap.md`
- Package ownership: `docs/monorepo/package-ownership.md`
- Runtime flow: `docs/architecture/02-runtime-flow.md`
- ADR index: `docs/adr/README.md`
- GitHub Action contract: `docs/github-action/action-contract.md`
- Propose implementation plan: `docs/github-action/propose-implementation-plan.md`

## Current Implemented Surface

The repository currently has a fixture-first MVP skeleton with a live GitHub collector boundary:

- `packages/schemas`: config and contribution assessment vocabulary plus runtime validation,
  including rejection of public score, rank, leaderboard, point, and contributor-tier fields and
  generated public narrative text in assessment drafts, including public recent score-share and
  contribution-weight-share variants
- `packages/core`: prepared-evidence policy glue and approval gates
- `packages/redaction`: deterministic string and JSON-like redaction
- `packages/github`: fixture-first and injected-client live merged pull request evidence collection
- `packages/providers`: provider adapter interface, deterministic fake provider, and SDK-free
  OpenAI-compatible HTTP adapter; deterministic fake provider falls back to safe narrative values
  when maintainer hints would introduce public scoring or ranking language; OpenAI-compatible
  provider instructions reject public score-share and time-window contribution-percentage language
- `packages/renderers`: JSONL, contributor JSON, Markdown, static-data and single-file contributor
  page renderers, draft review JSON rendering, per-contributor Markdown totals and type counts, and
  maintainer-only recent-share analytics
- `packages/cli`: fixture-first validation, recognition dry-run, agent-assisted draft staging,
  approval, import, rebuild, static contributor page, maintainer-only analytics commands, help
  output, and explicit fake or OpenAI-compatible provider selection; config loading supports
  `clarissimi.config.ts` and `.clarissimi/config.json`; flag-only commands reject unexpected
  positional arguments before reading configs, ledgers, providers, or draft files
- `packages/action`: Action runner for dry-run summaries, fixture-first public recognition
  proposals, explicit direct commits, fixture-first draft review proposals, and event-path live
  GitHub collection in write modes with explicit config-path loading, optional sanitized JSON
  summary artifacts, explicit fake or OpenAI-compatible provider selection, and approved draft
  promotion without provider calls
- root `action.yml`: composite Action defaulting to `propose`, exposing explicit `dry-run`, `commit`, and
  config-path loading, and executing the committed `action-dist/index.js` release bundle without
  consumer-time package installation or compilation
- `scripts/bundle-action.mjs`: pinned esbuild bundle generation and byte-for-byte freshness checks
  for the tracked Action release artifact
- root `package.json`: configured `docs`, `lint`, `smoke`, and release-only
  `live-provider-smoke` scripts for documentation integrity, fast Oxlint coverage, CLI subprocess
  smoke coverage, Action dry-run coverage, and default propose and live-provider credential
  preflight fail-closed behavior
- root `package.json`: configured `release-readiness` script for non-credentialed release gate
  checks, including package test-registration drift, public product-positioning guardrails, and
  release tool availability, before live provider smoke
- root `package.json`: configured `hosted-live-provider-smoke` script for maintainer-triggered
  hosted workflow dispatch and watch after the repository secret name is configured
- root `package.json`: configured `hosted-ci-validation` script for release maintainers to verify
  that the hosted `CI` workflow passed for the selected release candidate commit
- root `package.json`: configured `hosted-external-consumer-smoke` script for release maintainers to
  dispatch and watch an immutable Clarissimi tag or SHA in `0disoft/integration-lab`
- root `package.json`: configured `release-candidate-evidence-issue` script for release
  maintainers to validate hosted CI, hosted live-provider, and external consumer run metadata before
  creating an external release evidence issue
- root `package.json`: configured `release-candidate-evidence-orchestrator` script to verify exact
  hosted CI, dispatch and watch credentialed and external consumer checks, guarantee a post-write
  orphan audit, preflight candidate-ref and workflow availability before dispatch, pass one
  correlation id through every workflow so concurrent runs cannot be confused, then pass collected
  run IDs to the evidence issue helper in preview mode by default
- root `package.json`: configured `release-evidence-cleanup` recovery script with read-only preview
  by default, exact completed full-write run validation, deterministic run-owned PR and branch
  matching, explicit `--apply`, best-effort bounded cleanup, and final empty-state verification
- `.github/workflows/clarissimi-dry-run.yml`: read-only dogfood for `github-fixture` and
  `event-path` inputs, including the sanitized JSON summary artifact path
- `.github/workflows/clarissimi-propose-fixture.yml`: manual-only fixture propose dogfood
- `.github/workflows/clarissimi-stage-draft-fixture.yml`: manual-only fixture stage-draft dogfood
- `.github/workflows/clarissimi-promote-draft-fixture.yml`: manual-only approved-draft promotion
  dogfood that verifies the provider-free public proposal path
- `.github/workflows/clarissimi-live-provider-smoke.yml`: manual-only credentialed live provider
  smoke
- `.github/workflows/ci.yml`: hosted validation for `docs`, `release-readiness`, `lint`, `smoke`,
  `check`, and `contract`

## Active Work Queue

### 1. Proposal Output Staging

Source: `docs/github-action/propose-implementation-plan.md`

Status: Completed in `packages/action/src/staging.ts`.

Goal: create a deterministic staging function for the files `propose` mode would write, without
git branch mutation, pull request creation, or default-branch writes.

Completed deliverables:

- internal Action staging types, including a staged-file manifest with path, byte count, and sha256
- temporary-directory staging that reuses `packages/renderers`
- rejection of draft assessments before public output rendering
- tests proving staged metadata and staged output files exclude raw evidence, provider raw output,
  sensitive sentinels, raw diffs, and patch excerpts

Validation:

- `pnpm run typecheck`
- `pnpm run test`
- `pnpm run contract`
- `pnpm run check`

### 2. Proposal Branch Writer Boundary

Source: `docs/github-action/propose-implementation-plan.md`

Status: Completed in `packages/action/src/branch-writer.ts`.

Goal: isolate branch mutation behind a narrow interface after staging is deterministic.

Completed deliverables:

- branch writer interface that accepts only staged manifest and configured branch/base metadata
- deterministic branch name: `clarissimi/recognition/<source-kind>-<source-id>`
- temporary-repository tests proving the default branch is not mutated
- diagnostics for missing base branch, repository directory, staged output directory, staged
  manifest, unsafe output paths, hash mismatches, and existing proposal branches with unowned
  changes
- proposal commits use a Clarissimi-owned bot author without relying on runner-global git identity

Validation:

- `pnpm run test`
- `pnpm run contract`
- temporary git repository tests

### 3. Pull Request Creator Boundary

Source: `docs/adr/0017-propose-mode-write-boundary.md`

Status: Completed in `packages/action/src/pull-request.ts`.

Goal: add pull request creation or update behind a fake-client-tested adapter before any live GitHub
API dependency is introduced.

Completed deliverables:

- fake GitHub client tests
- pull request title prefix: `Clarissimi recognition:`
- bounded pull request body with source reference, changed files, approval summary, redaction match
  count, and maintainer approval note
- actionable diagnostics for blocked pull request creation permissions and repository settings

Validation:

- adapter-level fake-client tests
- `pnpm run contract`

### 4. Proposal Branch Publisher Boundary

Source: `docs/adr/0017-propose-mode-write-boundary.md`

Status: Completed in `packages/action/src/branch-publisher.ts`.

Goal: publish the deterministic proposal branch before pull request creation without changing the
default branch.

Completed deliverables:

- branch publisher interface that accepts only a branch writer result and configured remote
  metadata
- `git push --force-with-lease` publication to the deterministic proposal branch
- bare-remote tests proving remote `main` is not mutated
- diagnostics for missing repository directory, branch name, commit sha, remote name, and stale
  branch-writer results

Validation:

- `pnpm run test`
- `pnpm run contract`
- temporary bare git repository tests

### 5. Action `mode=propose`

Source: `docs/github-action/action-contract.md`

Status: Completed for fixture-first propose mode in `packages/action/src/run.ts`.

Goal: wire `mode=propose` only after staging, branch writing, branch publishing, and pull request
creation have separate tests.

Completed deliverables:

- `dry-run` remains a no-write path
- unsupported modes still fail as usage errors
- explicit permission guidance remains in `docs/github-action/permissions.md`
- Action outputs and step summaries stay bounded
- provider, schema, policy, renderer, redaction, branch publishing, or pull request failures fail
  closed before mutation
- proposal pull requests target the current GitHub Actions repository while preserving collected
  source repository context in the recognition body
- proposal pull request HTTP calls use bounded time and response budgets, retry only transient safe
  requests, and reconcile an ambiguous create against the deterministic head/base lookup before
  another POST under ADR 0046
- non-JSON GitHub failure pages are excluded from Action diagnostics, and long `Retry-After`
  windows fail instead of keeping a runner asleep or retrying early
- existing canonical ledger records are parsed, duplicate-checked, preserved, and combined with the
  new assessment before every public output is rebuilt
- malformed, internally duplicated, or already-recorded contributor/source identities fail before
  branch publication or pull request mutation
- repository output paths are checked after proposal-branch checkout and reject symlinks,
  junctions, hard-linked files, and real-path escapes before staged bytes are copied

Validation:

- end-to-end fixture tests
- read-only dry-run dogfood remains unchanged
- maintainer-triggered propose dogfood passed run `29027800039`, updating
  `https://github.com/0disoft/clarissimi/pull/1`

### 6. Live GitHub Collection

Source: `docs/product/01-roadmap.md`

Status: Completed for the `packages/github` collector boundary in `packages/github/src/live.ts`
and `packages/github/src/api-client.ts`. Action live-event wiring is tracked separately in the next
completed slice.

Goal: move beyond fixture-first GitHub evidence collection while preserving the no-untrusted-head-code
boundary.

Completed deliverables:

- public merged pull request evidence collection from GitHub API or Action event context
- bounded collection of PR body, author, labels, changed files, review comments, linked issue
  candidates, and merge commit metadata
- injected REST client with no token or environment loading inside `packages/github`
- provider input still crosses the existing core redaction boundary; the live collector does not
  call providers or redaction directly
- no default `pull_request_target` workflow path

Validation:

- fixture tests
- fake-client tests
- `pnpm run contract`

### 7. Action Live GitHub Wiring

Source: `docs/product/01-roadmap.md`, `docs/adr/0018-add-live-github-collector-boundary.md`

Status: Completed in `packages/action/src/run.ts`.

Goal: let the GitHub Action use live merged pull request collection without executing untrusted pull
request head code.

Completed deliverables:

- Action routing from merged pull request events to the live collector
- GitHub token injection into the live collector client without token logging
- redaction before provider input remains enforced
- `dry-run` and fixture-first paths remain available
- no default `pull_request_target` workflow path

Validation:

- fake-client Action tests
- fixture Action tests continue to pass
- `pnpm run contract`

### 8. Live Provider Adapter

Source: `docs/adr/0007-provider-adapter-boundary.md`,
`docs/adr/0019-add-openai-compatible-provider-adapter.md`

Status: Completed for the provider package boundary in `packages/providers/src/openai-compatible-provider.ts`.

Goal: add the first live provider adapter without moving provider-specific behavior into core,
schemas, CLI, or Action shells.

Completed deliverables:

- provider adapter behind the existing provider interface
- no raw evidence accepted without `PreparedProviderEvidence`
- provider raw output not logged by default
- fake provider remains the default correctness-test path
- credential handling documented without fake secrets
- no SDK dependency or environment-variable loading inside `packages/providers`
- model output cannot approve contributions or alter contributor identity, evidence refs, or source
- CLI and Action provider selection use fake by default and support explicit `openai-compatible`
  selection with caller-owned token loading
- release-only live provider smoke harness exists without joining normal correctness tests

Validation:

- OpenAI-compatible provider fake-fetch tests
- CLI and Action provider-selection tests with injected fetch
- fake-provider core tests continue to pass
- live-provider smoke is explicit, credentialed, and release-only

### 9. Documentation And Release Readiness

Source: `README.md`, `docs/product/01-roadmap.md`

Status: Completed for current implementation alignment. Workspace-package publication remains
blocked; standalone CLI publication preparation is implemented and its registry mutations remain
manual-only under `docs/ops/release.md`.

Goal: keep public documentation aligned with the implementation state.

Completed deliverables:

- README status stays accurate
- installation and dry-run examples match the root Action contract
- propose mode docs are added only when implementation exists
- release and versioning policy keeps root and workspace packages private while independently
  gating the standalone CLI distribution
- manual-only fixture propose dogfood workflow is available and passed run `29027800039`, updating
  `https://github.com/0disoft/clarissimi/pull/1`
- hosted CI workflow exists for push, pull request, and manual validation
- hosted CI installs pinned non-credentialed release tooling and runs `release-readiness`
- `main` branch protection requires the hosted `Validation` check with strict status checks
- docs validation checks required documentation targets and local Markdown links
- release-readiness validates the root Action manifest input, output, default, secret-boundary, and
  runtime command contract before reporting static release gates as passed
- release-readiness validates that the Action inputs and outputs guide keeps input names, secret
  boundaries, explicit config and summary paths, fixture precedence, output names, and raw-evidence
  exclusion guidance aligned
- release-readiness validates that the Action contract keeps mode, secret, config, summary,
  propose, stage-draft, output, failure, permission, and review-blocker guidance aligned
- release-readiness validates that the Action permissions guide keeps least-privilege mode
  permissions, no `write-all`, no default `pull_request_target`, proposal branch scope, and
  untrusted fork secret guidance aligned
- release-readiness validates the hosted CI workflow trigger, read-only permission, and required
  command contract before reporting static release gates as passed
- release-readiness validates that the CI operational document names the same hosted validation
  commands as the workflow contract
- release-readiness validates that the CI operational document records the protected `main` branch
  `Validation` check and strict up-to-date status requirement
- release-readiness validates that the operational contract names `release-readiness`, `lint`,
  `smoke`, `check`, and `contract` as source-only merge readiness gates
- release-readiness validates that observability docs name the same hosted CI validation commands
  and health checks as the operational CI contract
- release-readiness validates that observability docs keep manual dogfood workflow run URLs and PR
  URLs as release evidence requirements
- release-readiness validates that release and service-level docs keep source-only merge readiness
  aligned with the non-credentialed local validation gate
- release-readiness validates that secrets and backup/restore docs keep leak-response and restore
  integrity checks aligned with `release-readiness`, `lint`, `smoke`, `check`, and `contract`
- release-readiness validates that incident-response and disaster-recovery docs keep unsafe-output,
  credential-exposure, branch-mutation, validation-gate, evidence-preservation, and rollback
  response guidance aligned
- release-readiness validates that remaining ops document validation footers stay aligned with
  `release-readiness`, `lint`, `smoke`, `check`, and `contract`
- release-readiness validates that engineering standard documents keep merge-blocking validation
  aligned with `release-readiness`, `lint`, `smoke`, `check`, and `contract`
- release-readiness validates that monorepo documents keep validation evidence aligned with
  `release-readiness`, `lint`, `smoke`, `check`, and `contract`
- release-readiness validates that README validation guidance names the source-only merge gate,
  release-only live provider smoke commands, and fail-closed `format` and `migration-check`
- release-readiness validates that README documents opt-in `comment-mode: upsert` and explicit
  direct commit safety boundaries
- release-readiness validates that README validation guidance keeps `oxlint` as the current lint
  gate and `oxfmt` as the current repository formatter
- release-readiness validates the fixture dogfood workflow permission, mode, fixture, and output
  assertion contracts before reporting static release gates as passed
- release-readiness validates that current write-mode dogfood evidence remains recorded in
  `docs/ops/release.md`
- smoke validation exercises the built CLI and Action bins without live provider credentials
- smoke validation runs workspace package pack dry-runs after build and rejects package candidates
  that omit required public files, including package README files, or include source, test,
  tsconfig, node_modules, or build-info artifacts
- live-provider smoke command is available as a release-only credentialed check and passed locally
  on `2026-07-09` with maintainer-owned credentials and
  `CLARISSIMI_PROVIDER_MODEL=gpt-4.1-mini`
- live-provider smoke validates optional endpoint and thinking-mode inputs before provider calls
- live-provider smoke strips unrelated known provider and GitHub token environment names before
  invoking the child CLI process
- OpenCode Go live-provider smoke passed locally on `2026-07-09` with maintainer-owned
  credentials, `CLARISSIMI_PROVIDER_MODEL=minimax-m3`, the OpenCode Go chat completions endpoint,
  and `CLARISSIMI_PROVIDER_THINKING=disabled`
- UMANS live-provider smoke passed locally on `2026-07-09` with maintainer-owned credentials,
  `CLARISSIMI_PROVIDER_MODEL=umans-glm-5.2`, and the UMANS OpenAI-compatible chat completions
  endpoint
- manual live-provider smoke workflow is available for maintainer-owned repository secrets and
  dispatch-time provider model input
- hosted live-provider smoke wrapper verifies the repository secret name, dispatches the manual
  workflow, and watches the matching run without reading or printing the token value
- hosted live-provider smoke wrapper tests cover missing-secret fail-closed behavior and
  dispatch/list/watch argument construction with a fake `gh` command runner
- live-provider smoke script tests cover import-safe execution and child-process environment
  filtering for unrelated provider and GitHub token names
- hosted live-provider smoke wrapper validates non-empty model, HTTPS endpoint override, and
  supported thinking mode before reading secret metadata or dispatching a workflow
- hosted live-provider smoke workflow validates model, endpoint, and thinking inputs before
  checkout, dependency installation, build work, or provider calls
- hosted live-provider smoke wrapper validates repository and ref arguments before calling `gh`
- hosted live-provider smoke wrapper rejects malformed dispatched run metadata before invoking
  `gh run watch`
- hosted manual live-provider smoke evidence records a workflow run URL, timestamp, validated
  source commit, repository secret name, provider model, and refresh command in
  `docs/ops/release.md`; maintainers must refresh it for the exact release candidate before
  publication or versioned Action tags
- release-readiness validates the hosted live-provider workflow manual trigger, read-only
  permission, input and secret preflight ordering, Node.js runtime setup, and run-command contract
  before reporting static release gates as passed
- release-readiness verifies that workflow files declare explicit `permissions` blocks and do not
  use `pull_request_target` or `write-all`, preserving the fork PR trust boundary
- release-readiness verifies that release-critical package scripts remain registered
- release-readiness verifies that the hosted CI validation wrapper remains registered as a
  release-critical package script
- release-readiness verifies that `pnpm run lint` remains backed by `oxlint . --deny-warnings`
- release-readiness verifies that `pnpm run format` uses the exactly pinned Oxfmt baseline and
  that hosted CI runs it as a merge gate
- ADR 0036 supersedes ADR 0035 after current Oxfmt documentation confirmed repository-wide
  Markdown, JSON, YAML, TypeScript, and JavaScript support
- generated Action bundles and build/cache output remain excluded from formatting; the existing
  bundle freshness check continues to own `action-dist/index.js`
- ADR 0037 replaces the fail-closed `migration-check` placeholder with a manifest-backed
  persisted-schema compatibility gate
- migration compatibility fixtures prove current v1 acceptance, unknown-version rejection, and
  mandatory adjacent-version edges before a future persisted schema version is registered
- release-readiness verifies that package test globs still include package and script test suites
- release-readiness verifies that `pnpm-workspace.yaml` keeps the `packages/*` workspace glob and
  that workspace package names stay aligned with their `packages/<name>` directories
- release-readiness verifies that the root `packageManager` remains pinned to the package manager
  version used by hosted CI through Corepack
- release-readiness verifies that root and workspace package manifests remain private at `0.0.0`
  while the separately versioned standalone CLI distribution follows its own manifest contract
- release-readiness verifies that `docs/ops/release.md` keeps immutable Action tags fixed under ADR
  0031, permits moving major alias `v0` under ADR 0034, and permits root Action Marketplace
  publication under ADR 0045 while workspace-package publication and version changes remain blocked
- release-readiness verifies that `docs/ops/release.md` names public product-positioning guardrails
  and intentionally fail-closed validation placeholders in its release gate coverage
- release-readiness verifies that workspace package manifests keep their `dist` entrypoints,
  package files, build scripts, and CLI/Action bin boundaries aligned
- release-readiness verifies that workspace package manifests carry package-level license,
  repository directory, homepage, issue tracker, and Node.js runtime metadata before publication is
  unblocked
- release-readiness verifies that `pnpm run smoke` still covers workspace package pack dry-runs,
  required public package files, CLI/Action bin files, and non-public file rejection
- docs validation treats workspace package README files as required documentation targets
- docs validation treats product brief, roadmap, product spec, risk register, and implementation
  tracker as required documentation targets
- release-readiness verifies that implemented workspace packages and the Package Table in
  `docs/monorepo/package-ownership.md` stay in sync
- release-readiness verifies that package-boundary ADR references stay listed in
  `docs/monorepo/package-ownership.md`
- release-readiness verifies that internal workspace dependencies follow the documented package
  dependency graph and use `workspace:*`
- release-readiness verifies that root and package TypeScript project references follow the
  implemented workspace package graph
- release-readiness verifies hosted CI Node.js runtime, release-tool versions, and release-tool
  checksum verification snippets before reporting static release gates as passed
- release-readiness verifies that `ssealed`, `actionlint`, and `yq` are available before running
  tool-backed release checks
- release-readiness verifies that tracked files do not include generated output paths such as
  `dist`, `build`, `coverage`, cache directories, `node_modules`, or `.tsbuildinfo`
- release-readiness secret scan covers committed provider gateway token assignments including
  Clarissimi, OpenCode Go, UMANS, DeepSeek, Node auth, and GitHub PAT environment names
- ADR 0027 records the `oxlint` merge gate and ADR 0036 accepts the corrected Oxfmt baseline
- agent-assisted draft guide documents a copyable assessment template, PR source fields, evidence
  refs, impact/confidence semantics, and delegated model envelopes
- ledger format guide documents public ledger fields, PR number and URL placement, draft-versus-ledger
  boundaries, no-public-score constraints, no-public-provenance constraints, and the single-file MVP
  partition decision
- release-readiness validates that the ledger format guide keeps PR identity placement, no-public-score
  constraints, no-public-provenance constraints, maintainer-only analytics, and
  single-file-versus-partition guidance aligned
- release-readiness validates that the CLI command contract keeps help, config, provider, draft
  staging, approval, import, analytics, argument, exit-code, and write-boundary guidance aligned
- release-readiness validates that the agent-assisted draft guide keeps the already-running-agent
  path, no-provider-key boundary, approval enforcement, no-public-score guidance, draft review
  commands, and no-public-provenance guidance aligned
- product and ADR docs reject public recent score-share, point-share, impact-weight-share, and
  contribution-weight-share metrics while leaving room for future opt-in maintainer analytics
- docs validation treats the agent-assisted draft guide as a required documentation target
- docs validation treats the ledger format guide as a required documentation target
- docs validation parses fenced `json` examples so copyable draft templates cannot silently drift
- docs validation verifies `docs/adr/README.md` lists accepted ADR files so architecture decisions
  cannot silently miss the index
- script tests cover docs validation success, invalid fenced JSON, and missing local Markdown links
- script tests cover ADR index drift when an accepted ADR file is missing from `docs/adr/README.md`
- script tests validate the agent-assisted draft guide's JSON examples against
  `clarissimi.assessment/v1`
- script tests validate the ledger format guide's JSON example against `clarissimi.assessment/v1`
- release-readiness verifies that rollback instructions cover staging cleanup, proposal pull
  request closure, proposal branch deletion, post-merge recognition reverts, and the no-database MVP
  rollback policy
- manual-only fixture stage-draft dogfood workflow is available and passed run `29027802451`,
  updating `https://github.com/0disoft/clarissimi/pull/2`
- read-only dry-run dogfood workflow passed run `29031384775`, including sanitized JSON summary
  artifact validation
- fixture-only proposal PR `#1` and draft PR `#2` were closed after release evidence capture, and
  their deterministic branches were deleted so sample fixture recognition data cannot be
  accidentally merged into the real repository ledger or draft inbox
- release-readiness requires direct GitHub Actions run URLs for dry-run, propose, stage-draft, and
  hosted live-provider release evidence
- hosted CI validation evidence records a direct CI run URL, timestamp, validated source commit, and
  source-only validation commands without pinning `release-readiness` to one stale run id; release
  maintainers must refresh this evidence with `pnpm run hosted-ci-validation` for the exact
  release-candidate commit before publication or versioned Action tags
- `docs/ops/release-candidate-evidence.md` provides a copyable final-candidate evidence checklist
  so maintainers can attach exact hosted CI, external consumer, and hosted live-provider run URLs to
  a release PR, release issue, or GitHub release notes without creating an evidence-only commit that
  changes the candidate SHA
- immutable tag `v0.1.1` passed external consumer matrix run `29083278366` and cleanup-safe
  full-write matrix run `29084798439` on Ubuntu, macOS, and Windows; orphan audit run `29084888305`
  confirmed the matrix removed its pull request and branch artifacts without mutating
  integration-lab `main`
- `pnpm run release-candidate-evidence-issue` validates candidate run metadata and creates or
  previews the external release evidence issue without reading provider token values; it requires
  both external run display titles to identify the exact candidate SHA or release tag, requires all
  full-write runner and cleanup steps to succeed, and records release type, immutable tag, ADR 0031,
  and the workspace-package blocker plus the separately gated standalone CLI boundary

Release follow-up:

- ADR 0031 accepts immutable Action tag `v0.1.0` as the first public distribution after exact-SHA
  local, hosted CI, and hosted live-provider gates pass.
- ADR 0034 accepts moving major alias `v0` only for an explicitly selected immutable `v0.x.y`
  release. Alias verification compares the remote alias, immutable tag, GitHub Release, and
  expected consumer checkout SHA before the channel is considered healthy.
- public repository `0disoft/clarissimi-example` consumes `0disoft/clarissimi@v0` without secrets,
  passed its read-only workflow, and merged synthetic recognition proposal PR `#1` through the
  normal pull-request boundary with the compact contributor summary table
- Workspace-package publication remains blocked. ADR 0045 separately authorized root Action
  Marketplace publication, while ADR 0056 now permits only the dependency-free standalone CLI npm
  distribution after its registry and provenance gates pass.

### 10. Agent-Assisted Draft Import

Source: `docs/adr/0020-add-agent-assisted-draft-import.md`,
`docs/cli/command-contract.md`

Status: Completed for local CLI import.

Goal: let maintainers use an already-running AI coding agent as the drafter without requiring
Clarissimi to own or configure that agent's provider API key.

Completed deliverables:

- `clarissimi import-draft --draft <path>` validates complete assessment JSON documents
- `clarissimi.draft-envelope/v1` wrappers are accepted for delegated LLM workflows
- approved and auto-approved drafts can be imported into the JSONL ledger
- draft, rejected, skipped, invalid, and duplicate contributor/source records are rejected
- `validate-ledger` and `rebuild` reject duplicate contributor/source records in an existing ledger
- derived contributors JSON, Markdown, and static JSON can be rebuilt through `--out-dir`
- public ledger records continue to omit raw evidence excerpts and AI/provider provenance

Validation:

- CLI import-draft tests
- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 11. Draft Inbox Staging

Source: `docs/adr/0021-add-draft-inbox-staging.md`,
`docs/cli/command-contract.md`

Status: Completed for local CLI staging.

Goal: give maintainers a durable place to review AI-authored drafts before approval without mixing
unapproved records into the public recognition ledger.

Completed deliverables:

- `clarissimi stage-draft --draft <path>` validates complete assessment JSON documents
- `clarissimi.draft-envelope/v1` wrappers are accepted for delegated LLM workflows
- only `maintainerApprovalStatus: "draft"` can be staged
- staged files are written to deterministic paths under `.clarissimi/drafts/`
- raw evidence excerpts and AI/provider provenance are omitted from staged files
- existing staged draft paths are not overwritten
- `.clarissimi/contributions.jsonl` remains untouched until `import-draft`

Validation:

- CLI stage-draft tests
- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 12. Ledger Partition Decision

Source: `docs/adr/0022-keep-ledger-single-file-with-partition-path.md`,
`docs/product/02-spec.md`

Status: Completed as a product and architecture decision.

Goal: keep the MVP ledger simple while documenting the migration path for repositories that later
outgrow a single JSONL file.

Completed deliverables:

- `.clarissimi/contributions.jsonl` remains the MVP canonical ledger
- yearly partitions plus an index are documented as the future migration path
- monthly partitions are deferred until real repository volume justifies them
- future partition migration requirements preserve schema versions, rebuild determinism, duplicate
  detection, and no-public-score guarantees

Validation:

- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 13. Action Draft Inbox Proposal Mode

Source: `docs/adr/0023-add-action-draft-inbox-proposal-mode.md`,
`docs/github-action/action-contract.md`

Status: Completed for fixture-first and event-path Action flows.

Goal: let automated post-merge Action runs open a maintainer-review pull request containing only a
sanitized draft inbox file when the assessment is still unapproved.

Completed deliverables:

- `mode: stage-draft` routes through the same evidence, redaction, and provider path as dry-run and
  propose mode
- unsupported Action modes are rejected before provider credential resolution, collection, staging,
  branch publication, or pull request work begins
- `stage-draft` accepts normal `draft` assessments and rejects approved public-output publication
  paths
- staged files are limited to `.clarissimi/drafts/*.json`
- staged draft files omit raw evidence excerpts and provider provenance
- proposal branches use `clarissimi/drafts/<source-kind>-<source-id>`
- proposal pull request titles and bodies use draft review language instead of public recognition
  language
- Action outputs and step summaries include proposal metadata without raw evidence
- manual-only fixture dogfood workflow verifies stage-draft Action outputs

Validation:

- renderer draft review tests
- Action staging, branch writer, pull request, environment, and runner tests
- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 14. Draft Approval Helper

Source: `docs/adr/0024-add-draft-approval-helper.md`, `docs/cli/command-contract.md`

Status: Completed in `packages/cli/src/run.ts`.

Goal: give maintainers a command-level approval step between draft inbox review and public ledger
import.

Completed deliverables:

- `clarissimi approve-draft --draft <path>` validates draft assessment documents
- only current `maintainerApprovalStatus: "draft"` files can be approved
- approved files are rewritten as sanitized assessment JSON, not draft envelopes
- raw evidence excerpts and AI/provider provenance remain omitted
- `.clarissimi/contributions.jsonl` remains untouched until `import-draft`

Validation:

- CLI approve-draft tests
- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 15. Architecture Quality Attributes

Source: `docs/architecture/03-quality-attributes.md`,
`docs/engineering/03-performance-budget.md`, `docs/engineering/08-threat-model.md`,
`docs/engineering/09-data-integrity.md`

Status: Completed as an architecture contract alignment.

Goal: remove the remaining undecided architecture placeholder and make quality requirements
traceable to the implemented MVP flows.

Completed deliverables:

- quality attributes are tied to recognize, draft staging, approval, import, rebuild, and Action
  runner flows
- fail-closed behavior is documented for invalid config, evidence mismatch, redaction failure,
  provider failure, schema failure, duplicate records, and renderer rebuilds
- trust, privacy, security, integrity, maintainability, operability, performance, and portability
  expectations are named
- review blockers cover public scores, unredacted provider input, pre-approval writes,
  non-deterministic ledger rendering, and package boundary drift

Validation:

- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 16. Shared Config Schema Validation

Source: `docs/adr/0025-centralize-config-schema-validation.md`,
`docs/adr/0028-add-native-typescript-config-loading.md`, `docs/cli/configuration.md`,
`docs/monorepo/package-ownership.md`

Status: Completed in `packages/schemas/src/validation.ts` and `packages/cli/src/config.ts`.

Goal: keep config value validation in the schema package while leaving file loading and CLI
precedence in the CLI shell.

Completed deliverables:

- `packages/schemas` exports supported config providers, modes, provider thinking values, and
  `ClarissimiConfig`
- `validateClarissimiConfig` validates config object values, including HTTP(S) provider endpoints,
  without reading files or secrets
- CLI config loading delegates value validation to `packages/schemas`
- CLI loads `clarissimi.config.ts` through the Node.js 24 runtime without adding a third-party
  loader dependency
- CLI fails closed when both `clarissimi.config.ts` and `.clarissimi/config.json` exist by default,
  requiring explicit `--config <path>` selection
- CLI flags and Action inputs reuse schema guards for provider identifiers and provider thinking
  values
- CLI remains responsible for supported config-file discovery, explicit `--config <path>`, JSON and
  TypeScript config loading, and invalid-config exit behavior
- release-readiness validates CLI output and exit-code documentation so raw-output exclusions,
  draft-only wording, and exit-code mappings cannot drift silently
- release-readiness validates CLI configuration documentation so config precedence, fail-closed
  default discovery, TypeScript loader behavior, and secret-placement boundaries cannot drift
  silently

Validation:

- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 17. Explicit Action Config Path

Source: `docs/adr/0029-add-explicit-action-config-path.md`,
`docs/github-action/action-contract.md`

Status: Completed in `packages/action/src/run.ts` and root `action.yml`.

Goal: let GitHub Action users share non-secret Clarissimi config with CLI workflows without
automatic repository config discovery.

Completed deliverables:

- root `action.yml` exposes optional `config-path`
- Action runner reads `INPUT_CONFIG_PATH` only when explicitly provided
- config paths resolve relative to `GITHUB_WORKSPACE` unless absolute
- JSON config files and `clarissimi.config.ts` are supported
- loaded config values are validated through `packages/schemas`
- Action inputs and workflow environment values override config values
- unsupported `INPUT_MODE` values fail before config-file loading
- provider tokens remain outside config files and Action inputs

Validation:

- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 18. Action Summary Artifact

Source: `docs/adr/0030-add-action-summary-artifact.md`,
`docs/github-action/action-contract.md`

Status: Completed in `packages/action/src/run.ts` and root `action.yml`.

Goal: let workflow authors upload or inspect a durable sanitized JSON Action summary without
scraping stdout or step summary Markdown.

Completed deliverables:

- root `action.yml` exposes optional `summary-path`
- Action runner writes a sanitized JSON summary only when `INPUT_SUMMARY_PATH` is explicitly set
- summary paths must be relative and stay inside `GITHUB_WORKSPACE`
- invalid summary paths fail before provider calls or write-mode mutation
- Action output `summary-json-path` points to the resolved artifact path when a summary artifact is
  written
- the summary artifact follows the same raw-evidence and secret exclusion rules as stdout,
  GitHub outputs, and step summaries
- read-only dry-run dogfood exercises `summary-path`, validates the `summary-json-path` output,
  parses the generated JSON, and checks that raw fixture evidence is not written

Validation:

- `pnpm run docs`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`

### 19. Executable Migration Compatibility Gate

Source: `docs/adr/0037-add-migration-compatibility-gate.md`,
`docs/engineering/09-data-integrity.md`, `docs/product/03-risk-register.md`

Status: Completed for the current v1 ledger and future adjacent-version migration registration.

Goal: make `migration-check` prove executable persisted-record compatibility instead of accepting
metadata-only migration declarations.

Completed deliverables:

- the migration manifest owns known versions, accepted historical fixtures, adjacent migration
  modules, and the rejected unknown-version fixture
- every historical fixture is migrated through the complete adjacent-version chain
- each migration module path and resolved target must stay inside the repository and export
  `migrate`; invalid paths fail before module loading
- repeated execution against cloned input must produce the same result
- the final migrated value must pass the current assessment schema validator
- v1-only repositories correctly require zero migration edges without pretending a migration ran
- hosted CI runs the gate as an independent validation step

Validation:

- `pnpm run migration-check`
- `pnpm run docs`
- `pnpm run release-readiness`
- `pnpm run lint`
- `pnpm run format`
- `pnpm run check`
- `pnpm run contract`

### 20. Strict CLI Option Validation

Source: `docs/cli/command-contract.md`

Status: Completed in `packages/cli/src/args.ts` and `packages/cli/src/run.ts`.

Goal: prevent command-line typos and cross-command options from silently changing execution.

Completed deliverables:

- every implemented command has an explicit allowed-flag set matching its command contract
- global and command help reject unsupported flags instead of hiding mistakes
- flags that belong to another command fail before config, ledger, provider, or write boundaries
- repeated flags fail instead of silently selecting the first or last value
- empty assigned flag names such as `--=value` fail as usage errors
- help rejects unexpected positional arguments

Validation:

- CLI behavior tests
- `pnpm run docs`
- `pnpm run release-readiness`
- `pnpm run format`
- `pnpm run lint`
- `pnpm run check`
- `pnpm run contract`

### 21. Consistent CLI JSON Failure Output

Source: `docs/cli/output-and-exit-codes.md`

Status: Completed in `packages/cli/src/run.ts`.

Goal: make `--json` reliable for CI consumers across success, domain failure, and usage failure
paths.

Completed deliverables:

- the exact boolean `--json` flag writes one JSON document to stdout and leaves stderr empty
- usage and argument-parser failures use the same `{ ok, command, message }` failure envelope
- parser failures recover the command name without mistaking global option values for commands
- invalid assigned forms such as `--json=true` remain human-readable usage errors
- process exit codes remain authoritative and unchanged
- human-mode failures continue to use stderr

Validation:

- CLI output and usage tests
- `pnpm run docs`
- `pnpm run release-readiness`
- `pnpm run format`
- `pnpm run lint`
- `pnpm run check`
- `pnpm run contract`

### 22. Opt-In Contributor Gallery

Source: `docs/adr/0042-add-opt-in-contributor-gallery.md`, `docs/product/02-spec.md`

Status: Completed.

Goal: add a visual contributor acknowledgement without replacing evidence-linked recognition or
introducing ranking semantics.

Completed deliverables:

- `gallery` is part of the shared `markdownSummary` vocabulary
- generated avatar URLs use stable GitHub contributor ids rather than mutable logins
- gallery links use escaped validated profile URLs and accessible alt labels
- the gallery appears before existing contributor details and remains disabled by default
- CLI, config, and Action presentation surfaces accept the same vocabulary
- README mutation, external gallery services, custom CSS, and committed avatar files remain outside
  the renderer boundary

Validation completed:

- renderer, schema, CLI, and Action tests
- `format`, `lint`, `docs`, `release-readiness`, `migration-check`, `smoke`, `check`, and `contract`
- Action bundle freshness

### 23. Automation Contributors by Default

Source: `docs/adr/0043-include-automation-contributors-by-default.md`, `docs/product/02-spec.md`

Status: Completed.

Goal: include approved bot and AI-agent recognition in public contributor displays by default while
retaining a display-only maintainer opt-out and preserving the canonical ledger.

Completed deliverables:

- shared `human`, `bot`, and `ai_agent` contributor-kind vocabulary with legacy omission support
- GitHub actor-type mapping for bot-authored merged pull requests without login-name guessing
- default inclusion in contributor Markdown, contributor JSON, gallery, and static display data
- `includeAutomationContributors: false`, CLI `--exclude-automation-contributors`, and Action
  `include-automation-contributors: false` opt-out surfaces
- explicit Markdown labels for bot and AI-agent identities
- ledger-preserving filtering and focused schema, renderer, GitHub, CLI, and Action coverage

Still separate:

- automatic multi-actor assessments for review and comment authors; those actors require a separate
  approved assessment in the current milestone

Validation completed:

- Action bundle regeneration and freshness validation
- `docs`, `release-readiness`, `lint`, `format`, `migration-check`, `smoke`, `check`, and `contract`

### 24. GitHub Marketplace Distribution

Source: `docs/adr/0045-publish-action-to-github-marketplace.md`, `docs/ops/release.md`

Status: Completed through corrective `v0.5.2` Marketplace publication, public verification,
exact-tag revalidation, and moving-`v0` promotion.

Goal: make the validated root Action discoverable in GitHub Marketplace without publishing npm
packages or weakening the immutable tag and maintainer-approval boundaries.

Completed deliverables:

- root `action.yml` Marketplace branding with one root Action metadata file
- first non-prerelease `v0.3.0` GitHub Marketplace Release, corrective immutable `v0.3.1`,
  onboarding-focused immutable `v0.3.2`, runtime-hardening immutable `v0.3.3`, and
  provider-quality immutable `v0.3.4`, Action-diagnostics immutable `v0.3.5`, and shell-completion
  and trust-hardening immutable `v0.4.0`, source pull request status immutable `v0.5.0`, concurrent
  hardening immutable `v0.5.1`, and corrective documentation immutable `v0.5.2`
- Marketplace categories `Code review` and `Utilities`
- interactive developer-agreement, publication toggle, and public listing verification
- post-tag external consumer evidence and separate compare-and-swap `v0` promotion
- workspace-package publication remains blocked; the separately versioned standalone CLI follows
  ADR 0056 and does not change the Action Marketplace boundary

Current publication record:

- public Marketplace listing: <https://github.com/marketplace/actions/clarissimi>
- latest immutable release: <https://github.com/0disoft/clarissimi/releases/tag/v0.5.2>
- exact latest release SHA: `24a0ff299fecfa6cb70fd8f425945b2f13e284c9`
- latest compatibility-named release record issue: <https://github.com/0disoft/clarissimi/issues/20>
- moving `v0` release and SHA: `v0.5.2` at `24a0ff299fecfa6cb70fd8f425945b2f13e284c9`
- exact-tag hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29557974573>
- successful exact-tag full-write matrix: <https://github.com/0disoft/integration-lab/actions/runs/29739488470>
- promotion-contract hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29739256731>
- `v0` external dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29739720874>
- `v0` full-write matrix: <https://github.com/0disoft/integration-lab/actions/runs/29739754233>
- `v0` orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29739803102>

Corrective follow-up completed:

- `v0.3.1` republishes the current README so the immutable Marketplace release no longer identifies
  `v0.2.0` as current
- the correction changes no Action runtime, input, output, permission, or npm package boundary
- the correction repeated exact-SHA release validation, public listing verification, post-tag
  external validation, and compare-and-swap `v0` promotion
- a repository-owned public verifier now fails closed on a stale `Latest` version or stale rendered
  Action reference before future alias promotion

Onboarding release follow-up completed:

- `v0.3.2` brings the main README's 30-second workflow, mode comparison, generated outputs, and
  automation-contributor defaults to the Marketplace-rendered release page
- Action runtime, bundle, inputs, outputs, permissions, and npm publication boundaries are unchanged
- the first post-tag Ubuntu full-write attempt received GitHub's timeout HTML while creating a draft
  pull request; cleanup and orphan audit passed, and a complete new-correlation retry passed all
  Ubuntu, macOS, and Windows jobs before `v0` promotion
- exact-tag and moving-alias validation both covered live provider, dry-run, full-write, cleanup, and
  orphan-audit paths

Runtime-hardening release follow-up completed:

- `v0.3.3` publishes the bounded transient GitHub pull-request recovery accepted by ADR 0046
- candidate, immutable-tag, and moving-`v0` validation all passed live-provider and external
  Ubuntu, macOS, and Windows dry-run and full-write paths with cleanup and orphan audits
- Action inputs, outputs, permissions, triggers, approval semantics, ledger contracts, and npm
  publication boundaries remain unchanged

Provider-quality release follow-up completed:

- `v0.3.4` publishes ADR 0047's deterministic provider-result validator and balanced 24-case corpus
- exact-tag and moving-alias validation both passed live provider, dry-run, full-write, cleanup, and
  orphan-audit paths on Ubuntu, macOS, and Windows
- Action inputs, outputs, permissions, triggers, approval semantics, ledger contracts, and npm
  publication boundaries remain unchanged

Action-diagnostics release follow-up completed:

- `v0.3.5` publishes bounded provider-quality failure tables without raw provider output and adds
  the scrubbed observed-failure corpus intake contract
- credential-free multi-model checks are repository validation; live multi-model evaluation remains
  manual-only because it uses maintainer credentials, network access, and provider cost
- exact-tag and moving-alias validation both passed live provider, dry-run, full-write, cleanup, and
  orphan-audit paths on Ubuntu, macOS, and Windows
- Action inputs, outputs, permissions, triggers, approval semantics, ledger contracts, and npm
  publication boundaries remain unchanged

Shell-completion and trust-hardening release follow-up completed:

- `v0.4.0` publishes deterministic static completion for Bash, Zsh, fish, and PowerShell from the
  maintained CLI command descriptor
- provider preparation and transport fail closed on excessive changed files, evidence items,
  serialized evidence, or request-body size, and unsafe structural fields are rejected
- generated Markdown destinations and transient Windows file contention use bounded fail-closed
  handling without exposing repository, credential, or provider content
- exact-tag and moving-alias validation both passed live provider, dry-run, full-write, cleanup, and
  orphan-audit paths on Ubuntu, macOS, and Windows
- Action inputs, outputs, permissions, triggers, approval semantics, ledger contracts, and npm
  publication boundaries remain unchanged

Validation required:

- release publisher and evidence regression tests
- `docs`, `release-readiness`, `lint`, `format`, `migration-check`, `smoke`, `check`, and `contract`
- hosted CI, live-provider, external dry-run, full-write, and orphan-audit evidence

### 25. Provider Result Quality Regression Corpus

Source: `docs/adr/0047-add-provider-result-quality-regression-corpus.md`,
`docs/product/02-spec.md`, `docs/monorepo/package-ownership.md`

Status: Completed.

Goal: catch schema-valid but semantically unsafe provider drafts without turning live-model wording
or exact prose snapshots into a correctness gate.

Completed deliverables:

- shared provider-result validator for trusted contributor, source, evidence-reference, and draft
  approval invariants
- evidence requirements for security language and unsupported `high` impact claims
- 24 synthetic merged pull requests split evenly between accepted and rejected cases
- deterministic issue-code oracle with no network, credentials, model judge, or exact prose matching
- fake and OpenAI-compatible adapters use the same validation boundary
- provider prompt states the same security and high-impact support rules

Validation required:

- focused provider result quality corpus
- provider adapter regressions
- Action bundle regeneration and freshness validation
- `docs`, `release-readiness`, `lint`, `format`, `migration-check`, `smoke`, `check`, and `contract`

### 26. Action Provider Quality Failure Summary

Source: `docs/adr/0048-report-provider-quality-failures-in-action-summary.md`,
`docs/product/02-spec.md`, `docs/github-action/action-contract.md`

Status: Completed.

Goal: make hosted provider-result failures actionable without adding a raw model-output leak path.

Completed deliverables:

- failed Action Step Summary section for structured OpenAI-compatible `invalid_assessment` issues
- bounded rule-code and JSON-path table with eight-row and 120-character limits
- raw provider output, issue messages, prompts, evidence, patches, and secrets excluded
- original unexpected-failure exit classification preserved when summary writing succeeds or fails
- focused Action regression and regenerated tracked Action bundle

Validation required:

- focused Action provider-quality failure summary regression
- Action bundle regeneration and freshness validation
- `docs`, `release-readiness`, `lint`, `format`, `smoke`, `check`, and `contract`

### 27. Scrubbed Provider Failure Dirty Corpus

Source: `docs/adr/0049-add-scrubbed-provider-failure-dirty-corpus.md`,
`docs/adr/0047-add-provider-result-quality-regression-corpus.md`

Status: Completed for the intake and privacy contract; no observed case has been accepted yet.

Goal: turn future observed provider-result failures into reviewed deterministic regressions without
copying raw incident content or mixing noisy cases into the golden corpus.

Completed deliverables:

- separate versioned dirty-corpus fixture with explicit non-release-gate metadata
- candidate, promoted, and quarantined lifecycle with promoted-only blocking tests
- hashed incident reference and synthetic-value provenance contract
- recursive forbidden-field and secret-like-content checks
- explicit empty baseline rather than a fabricated production incident

Validation required:

- focused dirty-corpus contract and privacy regression
- provider result-quality regressions
- `docs`, `release-readiness`, `lint`, `format`, `check`, and `contract`

### 28. Manual Multi-Model Provider Eval

Source: `docs/adr/0050-add-manual-multi-model-provider-eval.md`,
`docs/ops/provider-model-eval.md`

Status: Completed for local check and manual live execution.

Goal: compare several explicit provider model snapshots over the same accepted golden inputs without
turning credential, network, and cost-bearing calls into an automatic CI or agent action.

Completed deliverables:

- bounded two-to-eight model matrix and one-to-twelve accepted-case selection
- credential-free, no-network `--check` mode
- all-token preflight before the first provider call
- sequential no-retry live execution with explicit request limits
- sanitized JSON results containing codes and counts but no raw provider content
- manual-only live Mustflow intent plus agent-runnable matrix check

Validation required:

- focused provider model eval harness regressions
- credential-free example matrix check
- `docs`, `release-readiness`, `lint`, `format`, `smoke`, `check`, and `contract`

### 29. Windows CLI Write Coordination Hardening

Source: `docs/cli/ledger-format.md`, `docs/product/02-spec.md`

Status: Completed.

Goal: keep concurrent `import-draft` ledger updates deterministic when Windows filesystem filters
briefly deny rename or owned-lock cleanup operations.

Completed deliverables:

- Windows-only bounded retries for transient `EACCES`, `EBUSY`, and `EPERM` file operations
- unchanged fail-closed behavior for permanent errors, non-Windows errors, and exhausted retries
- four-round concurrent import stress regression covering 32 ledger updates
- worker diagnostics include JSON stdout as well as stderr when one concurrent import fails
- deterministic injected-error tests for retry limits and platform boundaries

Validation required:

- focused concurrent CLI lock regression
- complete CLI and repository test suites
- `docs`, `release-readiness`, `lint`, `format`, `smoke`, `check`, and `contract`

### 30. Static Shell Completion

Source: `docs/adr/0051-add-static-shell-completion.md`, `docs/cli/shell-completion.md`

Status: Completed for Bash, Zsh, fish, and PowerShell generation.

Goal: make the stable CLI contract discoverable in common shells without creating a second command
list or reading repository and credential-bearing state during completion.

Completed deliverables:

- typed CLI command descriptor shared by help, supported-option rejection, and completion
- static Bash, Zsh, fish, and PowerShell script generation
- schema-owned provider and Markdown-summary enum reuse
- no config, ledger, repository, environment, credential, provider, GitHub, network, or path
  enumeration behavior
- deterministic LF output with a final newline and explicit `--json` rejection
- focused metadata, privacy, argument, and all-shell built-binary smoke coverage

Validation required:

- focused CLI shell-completion regression
- `docs`, `release-readiness`, `lint`, `format`, `smoke`, `check`, and `contract`

### 31. Opt-In Source Pull Request Comment Updates

Source: `docs/adr/0053-add-opt-in-source-pr-comment-updates.md`,
`docs/github-action/action-contract.md`

Status: Completed.

Goal: let proposal modes leave one durable source-PR pointer without duplicate bot notification
noise or overwriting comments Clarissimi does not own.

Completed deliverables:

- explicit `comment-mode: none|upsert` Action input with silent default
- proposal-only create, update, and unchanged behavior after successful proposal publication
- versioned marker plus GitHub Actions bot and app ownership checks
- ten-page, 1,000-comment scan bound with incomplete and duplicate fail-closed behavior
- bounded proposal pointer content with no evidence, assessment prose, provider output, patches, or
  secrets
- `source-comment-action` and `source-comment-url` Action outputs
- unchanged permission matrix using existing `pull-requests: write`

Validation required:

- focused source comment and GitHub client regressions
- proposal runner integration and Action bundle freshness
- `docs`, `release-readiness`, `lint`, `format`, `smoke`, `check`, and `contract`

### 32. Source Pull Request Status Release

Source: `docs/adr/0044-authorize-v0-action-release-line.md`,
`docs/adr/0053-add-opt-in-source-pr-comment-updates.md`, `docs/ops/release.md`

Status: Completed through immutable release, Marketplace verification, and moving `v0` promotion.

Goal: publish the opt-in source pull request comment contract as an immutable Marketplace Action
release without changing package-publication or default-write boundaries.

Completed candidate scope:

- immutable `v0.5.0` release notes and current consumer examples
- exact-SHA external integration-lab validation for create, update, unchanged, and single-comment
  behavior
- stable Action input, output, permission, documentation, and bundle contracts

Completed release results:

- final candidate local validation and hosted CI passed for the exact candidate SHA
- hosted live-provider, external dry-run, full-write, cleanup, and orphan-audit validation passed
  for the candidate SHA, immutable tag, and moving alias
- immutable stable release publication, Marketplace `Latest` verification, and `v0` compare-and-swap
  promotion completed

### 33. Concurrent Proposal And Endpoint Hardening Release

Source: `docs/adr/0041-restrict-provider-endpoint-trust.md`,
`docs/adr/0053-add-opt-in-source-pr-comment-updates.md`,
`docs/adr/0054-reconcile-equivalent-proposal-branch-races.md`, `docs/ops/release.md`

Status: Corrective `v0.5.2` publication, Marketplace verification, exact-tag revalidation, and
moving-`v0` promotion completed after the immutable `v0.5.1` README gate failed.

Goal: publish the compatible source-comment, proposal-branch, and provider-endpoint race fixes
without changing Action inputs, permissions, defaults, or package-publication boundaries.

Completed implementation scope:

- post-create source-comment reconciliation converges identical concurrent creates to one managed
  GitHub Actions-owned comment
- compare-and-swap proposal publication accepts only an equivalent same-base Git-tree winner
- the default provider transport validates every resolved address, pins the selected public address,
  preserves Host and TLS identity, and disables redirects
- deterministic regressions cover equivalent and divergent proposal publication plus public/private
  endpoint address sets
- exact implementation SHA hosted CI, live-provider smoke, and integration-lab concurrent promotion
  smoke passed

Release results and corrective gates:

- `v0.5.1` candidate and exact-tag live-provider, external dry-run, full-write, cleanup, and
  orphan-audit validation passed at `a11039149ebffb82cf1accb2c559365c2376cad4`
- immutable `v0.5.1` publication succeeded, but Marketplace verification found its rendered README
  still naming `v0.5.0`; moving `v0` was not attempted
- corrective `v0.5.2` synchronized consumer documentation and completed immutable publication plus
  Marketplace verification at `24a0ff299fecfa6cb70fd8f425945b2f13e284c9`
- exact-tag live-provider, external dry-run, full-write, cleanup, and orphan-audit revalidation
  passed before alias mutation
- the separate `v0` compare-and-swap promotion and repeated post-promotion validation passed; the
  moving alias now resolves to `v0.5.2` at the same exact SHA

### 34. Candidate Release Reference Guard

Source: `docs/ops/release.md`, `scripts/publish-action-release.mjs`

Status: Implemented on `main`; applies to future immutable Action publication attempts.

Goal: reject a stale consumer-version release before it creates or pushes an immutable tag.

Completed scope:

- read root onboarding, the detailed Action guide, and the security support policy from the exact
  candidate SHA rather than from mutable working-tree files
- require both consumer documents to name the requested immutable Action reference
- reject any other immutable Clarissimi Action version left in those consumer documents
- require the security policy to identify the requested immutable release as supported
- execute every reference check before local tag creation, tag push, GitHub Release creation, or
  release-record closure
- cover missing, mixed-version, and stale-security cases with deterministic publisher regressions

### 35. Actions Runner Admission Diagnostics

Source: `docs/ops/release.md`, `scripts/release-candidate-evidence-orchestrator.mjs`

Status: Implemented on `main`; applies to release candidate orchestration retries after hosted
Actions capacity, billing, or included-minutes failures.

Goal: distinguish a workflow that ran and failed from a workflow that GitHub never admitted to a
runner, without weakening the full-write cleanup gate.

Completed scope:

- inspect failed run jobs and check-run annotations after `gh run watch` fails
- classify runner admission failure only when every job has no assigned runner and zero steps and
  an annotation identifies an Actions billing, payment, spending-limit, or included-minutes block
- report that no repository code ran and direct the maintainer to wait for included minutes or
  resolve GitHub Billing & plans
- skip the orphan-audit dispatch only for a proven full-write admission failure while keeping the
  release gate failed
- preserve orphan-audit dispatch for ordinary failures, incomplete API diagnostics, and zero-step
  failures without a matching billing annotation
- cover both the narrow admission classification and its fail-closed fallback with deterministic
  command-runner regressions

### 36. External Review Input And API Transport Hardening

Source: `docs/github-action/action-contract.md`, `docs/engineering/08-threat-model.md`

Status: Implemented on `main` after revalidating external review claims against current ADRs,
source, and regression tests.

Completed scope:

- route required merged pull request event fields through the existing GitHub fixture runtime
  validator instead of unchecked TypeScript casts
- reject non-HTTPS GitHub API bases and bases containing URL credentials, queries, or fragments
  before a GitHub token can be attached to a request
- retain arbitrary HTTPS GitHub Enterprise Server hosts and API paths
- type CLI assessment summary redaction against `EvidenceRef` and the explicit omission of
  `excerpt`
- add deterministic malformed-event and unsafe-API-base regressions for both GitHub clients
- retain accepted TypeScript config execution, remote branch lease concurrency, source-comment
  reconciliation, single-file ledger, and existing Action bundle CI gates because current ADRs and
  tests already own those boundaries

### 37. Deterministic Scale Regression Contract

Source: `docs/engineering/03-performance-budget.md`, `scripts/benchmark-scale.mjs`

Status: Implemented on `main` as a credential-free local and hosted CI regression guard.

Completed scope:

- generate deterministic 1,000- and 10,000-record approved ledgers with ten contributions per
  contributor and human, bot, and AI-agent identities
- measure the CLI-equivalent in-memory rebuild, structured redaction, and contributor Markdown
  hot paths independently
- validate record, contributor, redaction occurrence, output byte, and SHA-256 digest integrity so
  skipped work cannot report a passing fast result
- validate combined renderer input once and reuse filtered records plus contributor profiles across
  every derived output without exposing the trusted internal primitives from the package index
- preserve byte-for-byte parity with the individual public renderers and preserve the same public
  validation error contract for rejected assessments
- expose a one-sample CI check with generous runaway ceilings and a separate three-sample local
  JSON report
- document that sampled wall-clock values are environment-specific observations and that CI
  ceilings are catastrophic-regression guards rather than latency promises
- keep filesystem writes, provider calls, GitHub calls, credentials, and generated benchmark
  artifacts outside the benchmark contract

### 38. CLI File I/O Scale Regression Contract

Source: `docs/engineering/03-performance-budget.md`, `scripts/benchmark-cli-io.mjs`

Status: Implemented on `main` as a credential-free local and hosted CI regression guard.

Completed scope:

- run compiled CLI subprocesses in a fresh temporary repository for every sample
- cover both `rebuild` file reads and four-output writes and `import-draft` lock ownership plus
  atomic four-output commit at 1,000 and 10,000 existing records
- exclude fixture setup and post-command verification from the timed interval
- compare every written byte with the in-memory renderer contract and reject stale lock or
  `.clarissimi-tmp` residue
- expose a one-sample CI check with generous stuck-process and catastrophic-I/O ceilings and a
  separate three-sample local report
- keep results explicitly scoped to the sampled operating system, filesystem, storage device,
  antivirus state, machine load, and Node runtime

### 39. Stable v1 Action Compatibility Boundary

Source: `docs/adr/0055-define-stable-v1-action-compatibility-boundary.md`,
`docs/ops/release.md`

Status: Decision and parameterized release tooling completed; v1 publication remains blocked
pending candidate-version documentation plus fresh exact-candidate hosted and external validation.

Completed scope:

- select `v1.0.0` as the first stable root Action candidate without coupling it to npm publication
- keep Action release versions independent from `clarissimi.assessment/v1` and reject a fake
  migration performed only to align version numbers
- require every persisted version registered at stable publication to remain readable throughout
  the v1 Action line
- define additive-only v1 Action compatibility, immutable tags, compare-and-swap alias promotion,
  and exact-SHA rollback boundaries
- preserve all existing v0 tags and alias state while avoiding an invented fixed v0 support period
- centralize the authorized `v0` and `v1` immutable-version parser and derive matching major aliases
  instead of duplicating release regexes
- support v1 across immutable publication, Marketplace verification, validation-record rendering,
  external consumer dispatch, exact-SHA alias verification, compare-and-swap promotion, and rollback
- retain v0 regression coverage and add stable-v1 rejection of draft or prerelease release metadata
- keep the actual v1 tag, Marketplace update, and moving alias blocked until candidate-version
  documentation and fresh external consumer validation become available

### 40. Standalone CLI npm Distribution

Source: `docs/adr/0056-publish-a-standalone-cli-package.md`,
`distribution/npm/clarissimi/package.json`, `docs/ops/release.md`

Status: `clarissimi@0.1.1` is public, tagged `latest`, provenance-signed, and externally verified.

Completed scope:

- keep root and all `packages/*` manifests private at `0.0.0` instead of exposing internal
  workspace boundaries as public npm dependencies
- define an independent CLI version line beginning at `clarissimi@0.1.0`; public patch `0.1.1`
  remains independent from root Action and persisted schema versions
- bundle the compiled Node.js 24 CLI plus internal runtime modules into one dependency-free ESM
  executable under ignored `.tmp/npm/clarissimi`
- keep the public tarball to exactly `package.json`, `README.md`, `LICENSE`, and
  `dist/clarissimi.js`, with no lifecycle scripts, source, tests, source maps, or workspace metadata
- pack and install the tarball into an isolated temporary consumer with scripts disabled, then run
  the installed CLI help contract on Windows and hosted Ubuntu
- preserve the Node shebang and avoid shell-mediated npm execution on Windows by invoking the npm
  CLI through the current Node runtime
- add a manual-dispatch, exact-SHA, GitHub-hosted OIDC workflow with no npm token fallback
- publish `clarissimi@0.1.0` with maintainer-owned 2FA, then configure the trusted publisher for
  `0disoft/clarissimi`, workflow `npm-publish.yml`, environment `npm`, and `npm stage publish` only
- retain the maintainer-selected package policy that permits bypass-2FA granular tokens while the
  repository workflow itself contains no token fallback or direct-publish permission
- fail before staging when the package has not completed its first manual bootstrap or the requested
  immutable version already exists
- validate workflow triggers, permissions, exact checkout, runtime and npm pins, package verification,
  registry preflight, stage-only command, and direct-publish rejection through release-readiness
- pass hosted CI run `29805748315` at commit
  `a6d1b4766cc32a42b8026b72bc54c0b325bc96d0`, including the corrected standalone package contract
- verify the public `0.1.0` registry metadata, exact integrity and shasum, executable shim help, and
  one fixture-backed dry-run from an isolated external consumer
- create protected-branch-only GitHub environment `npm` with id `18482766256`
- stage `0.1.1` from exact source `fae483e0b846e161d377a2969f0499de268c5591` through trusted
  publishing run `29813680660`, approve it with maintainer proof of presence, and publish SLSA
  provenance v1
- verify public `latest=0.1.1`, exact integrity and shasum parity with the staged tarball, four-file
  package contents, executable help, fixture-backed dry-run, and npm signature audit from an empty
  external consumer

### 41. Pre-Merge Review Gate Action Release

Source: `docs/adr/0057-add-pre-merge-review-gate.md`, `docs/github-action/README.md`,
`docs/ops/release.md`

Status: Immutable `v0.6.0` is public and Marketplace `Latest`; moving `v0` resolves to the same
validated commit `97398d030aaddf9568210181dda93031fd800584`.

Completed implementation scope:

- add read-only Action `gate` mode with advisory and required enforcement
- bind trusted maintainer `approved` or `skip` decisions to repository, pull request number, and
  exact 40-character head SHA
- fail closed in required mode for missing, stale, untrusted, duplicate, or incompletely scanned
  decisions while advisory mode reports the same state without blocking
- keep gate mode free of checkout, contributor-code execution, provider calls, file writes, branch
  creation, and recognition publication
- retain compatible dry-run, propose, commit, stage-draft, and promote-draft contracts
- synchronize consumer onboarding, the detailed Action guide, security support, release notes,
  documentation validators, and release-readiness contracts on `v0.6.0`
- pass final local validation and exact-SHA hosted CI run `29892070069`
- pass candidate live-provider, external dry-run, full-write, cleanup, and orphan-audit runs
  `29892171054`, `29892197714`, `29892220684`, and `29892261189`
- publish immutable stable release `v0.6.0`, close release record issue `21`, and verify Marketplace
  `Latest` renders `0disoft/clarissimi@v0.6.0`
- pass exact-tag live-provider, external dry-run, full-write, cleanup, and orphan-audit runs
  `29892358683`, `29892385041`, `29892410570`, and `29892451172`
- promote `v0` with compare-and-swap from `24a0ff299fecfa6cb70fd8f425945b2f13e284c9` to
  `97398d030aaddf9568210181dda93031fd800584`
- pass alias-bound live-provider, external dry-run, full-write, cleanup, and orphan-audit runs
  `29892969685`, `29892996325`, `29893023855`, and `29893077391`

### 42. JSONL Diagnostics and Executable Config Hardening

Status: Immutable `v0.6.1` is public and Marketplace `Latest`, moving `v0` resolves to the same
validated commit, and `clarissimi@0.1.2` is public npm `latest` with provenance.

Accepted scope:

- report the one-based physical source line for malformed contribution JSONL
- preserve structured zero-based issue paths for existing machine consumers
- test LF, CRLF, and blank-line handling
- document that `clarissimi.config.ts` executes runner code and must come from a trusted checkout
- keep Action inputs, defaults, permissions, write authority, persisted schemas, and provider
  behavior compatible
- publish Action and npm artifacts only after their independent exact-SHA release gates pass
- publish Action commit `2def5c4b6630c26ca19245984c3d1eba033e7e5b` with release record issue
  `22`; pass candidate, exact-tag, Marketplace, and moving-`v0` validation
- retain candidate runs `30206485102`, `30206543241`, `30206566437`, `30206585049`, and
  `30206619301`; exact-tag runs `30206671145`, `30206690098`, `30206713320`, and `30206749183`;
  and alias-bound runs `30206900863`, `30206921313`, `30206940168`, and `30206978376`
- stage npm workflow run `30207185788`, publish four-file tarball shasum
  `16c19aa12e4a099b652162b7696d794fe3ff0f6b`, and verify exact registry installation, executable
  help, fixture dry-run, and npm signatures

### 43. Repository-Owned Static Contributor Page

Source: `docs/adr/0058-add-static-contributor-page.md`, `docs/product/02-spec.md`,
`docs/cli/command-contract.md`

Status: Published in standalone CLI `clarissimi@0.2.0`; the stable `1.0.0` release retains the
command and adds the stable CLI compatibility contract.

Completed scope:

- add `clarissimi render-page --out-dir <path>` to the shared command descriptor, validation, help,
  and shell-completion surface
- generate one deterministic `index.html` from the approved ledger without JavaScript, a frontend
  framework, hosted service, database, or deployment workflow
- preserve contributor profiles, evidence links, event counts, deterministic non-ranking order,
  and the existing default inclusion plus display-only opt-out for bot and AI-agent contributors
- require an explicit output directory and reject malformed or duplicate ledger records before
  writing the page
- share HTTPS, URL-credential, and secret-bearing-parameter link validation with Markdown output
- restrict page content with CSP and limit view-time remote loading to GitHub avatars
- add renderer and CLI regressions for security policy, escaping, empty state, automation display,
  duplicate rejection, JSON output, and explicit output-path handling
- keep hosting and deployment consumer-owned; README mutation, custom themes, JavaScript apps,
  organization aggregation, and hosted dashboards remain outside this boundary
- publish npm `0.2.0` with the additive command; subsequent stable npm `1.0.0` is `latest` after
  staged publication, maintainer approval, and external verification

### 44. Action v0.6.2 Correctness and Security Patch

Status: Immutable `v0.6.2` is published. The moving `v0` alias was subsequently promoted to `v0.7.0`.

Accepted scope:

- isolate proposal commits from unrelated checkout history
- enforce canonical approved contributor records and deterministic contribution identity
- make concurrent draft writes race safe
- harden provider-result redaction for structured and embedded secret-bearing values
- normalize valid historic v1 UTC-second ledger timestamps during rebuilds while continuing to
  reject impossible dates
- retain existing Action inputs, permissions, defaults, persisted schemas, and maintainer approval
  authority
- ship the refreshed tracked Action bundle without publishing a new standalone npm CLI version
- require exact-SHA hosted CI, live-provider, external dry-run, full-write, cleanup, orphan-audit,
  post-tag, Marketplace, and compare-and-swap moving-`v0` validation before completion

### 45. Action v0.7.0 Release Candidate

Status: Immutable `v0.7.0` is published at `fed30422f548f70791a6481bec33232bfa7ba2e3`. The moving
`v0` alias points to this release. Standalone CLI `clarissimi@0.2.0` was published separately.

Accepted scope:

- preserve approved contribution records across competing CLI writes and rebuilds
- require approved draft snapshots for CLI imports and Action promotion
- reject unsafe public text and links before publication
- verify current reviewer write permission for required pre-merge decisions
- link provider-generated public claims to their supporting evidence references
- preserve existing Action input names, defaults, permissions, and readable v1 ledgers
- require exact-SHA hosted CI, live-provider, external dry-run, full-write, cleanup, orphan-audit,
  post-tag, Marketplace, and compare-and-swap moving-`v0` validation before completion

### 46. Stable Action and CLI Release

Source: `docs/adr/0055-define-stable-v1-action-compatibility-boundary.md`,
`docs/adr/0062-authorize-stable-action-and-cli-release.md`

Status: Action `v1.0.0` and CLI `clarissimi@1.0.0` are published at release source
`c4f14a40b812f881cca886c924fae041e92dea3e`. Marketplace and npm both mark these versions latest.
The CLI passed exact registry installation, executable help, fixture dry-run, and signature audit.
Release evidence is retained in issue `26` and `docs/ops/release.md`. Moving `v1` passed its
exact-SHA external checks and points to the same source; existing `v0` remains at `v0.7.0`.

- preserve the Action input, output, permission, approval, and registered ledger contracts
- preserve CLI commands, options, documented JSON keys and types, exit meanings, config, and
  registered ledger readers throughout `1.x`
- publish the accumulated proposal, atomic-write, diagnostics, completion, and evidence fixes
- keep private workspace versions at `0.0.0` and future Action and CLI release cadence independent
- preserve existing `v0` tags and alias when publishing and validating the new `v1` alias

### 47. Windows Validation and Explicit Draft Selection

Source: `docs/adr/0063-add-live-cli-and-batch-review.md`, `docs/cli/command-contract.md`.

Status: Implemented locally for v1.2.0.

- exercise proposal and direct-commit rollback with LF and CRLF checkouts and verify restored
  worktree bytes, index blobs, and refs
- run workspace package smoke checks with the Windows pnpm command shim
- select up to 25 pending drafts by filename in a shared inbox and use the existing v1 manifest
  and approval path

### 48. Shared Ledger Planning and Resumable Live Staging

Source: `docs/adr/0022-keep-ledger-single-file-with-partition-path.md`,
`docs/adr/0063-add-live-cli-and-batch-review.md`.

Status: Implemented locally for v1.3.0.

- reuse the ledger index within the existing CLI locks and share duplicate checks and rendering
  with Action staging
- record and verify safe draft progress within an opt-in local live batch
- retry bounded transient GitHub reads and require explicit consent to repeat an uncertain
  provider request

### 49. Reviewer and Issue Reporter Drafts and Local Review Page

Source: `docs/adr/0063-add-live-cli-and-batch-review.md`, `docs/cli/command-contract.md`.

Status: Implemented locally for v1.4.0.

- select detected accounts by stable GitHub ID and combine both roles into one draft per PR
- review proposed wording, evidence references, claim links, and hashes in a local HTML export
- approve the same v1 manifest through the existing hash-bound import path

### 50. All Contributors Export and Local Workspace Status

Source: `docs/adr/0065-add-local-export-and-workspace-status.md`, `docs/cli/command-contract.md`.

Status: Implemented locally for v1.5.0.

- merge approved, explicitly mapped contribution types into a separate reviewable proposal
- preserve existing people, metadata, linked types, and custom configuration
- report ledger validity, standard output drift, and draft readiness for selected local repositories
- leave TypeScript configuration evaluation to the explicit single-repository CLI flow

### 51. Derived Output Checks and Installed CLI Compatibility

Source: `docs/adr/0066-check-derived-outputs-and-installed-cli-workflows.md` and
`docs/cli/command-contract.md`.

Status: Implemented locally for v1.6.0.

- skip canonical ledger serialization when checking outputs in place
- retry a workspace output comparison once when the optional read-only check observes a write
- verify candidate staging, review, approval, export, and workspace status from an installed package
- verify both directions of manifest compatibility with an exact installed CLI 1.1.0

### 52. Candidate Discovery and All Contributors Export Review

Source: `docs/adr/0067-list-candidates-and-review-export-decisions.md`

Status: Implemented locally for v1.7.0.

- list merged PR candidates using only the GitHub reads needed for candidate evidence
- recheck selection tokens and stage the existing draft format through exclusive inbox writes
- review and apply explicit, hashed record decisions to local All Contributors proposals
- block stale records and ambiguous logins while retaining the default export contract

### 53. Release Recognition Planning and Acknowledgments

Source: `docs/adr/0068-plan-release-recognition-and-render-thanks.md`

Status: Implemented locally for v1.8.0.

- plan recognition across explicit repositories and PRs with isolated coverage and local findings
- recheck selected identities and stage the existing draft format in one checkout at a time
- render approved acknowledgments in Markdown or JSON with undated records listed separately
- verify the installed workflows with the existing review manifest and ledger formats

## Deferred Work

Deferred work stays outside the MVP unless a new ADR or product decision changes scope:

- hosted SaaS
- billing and team accounts
- organization-wide contributor graph
- public leaderboard
- GitLab and Bitbucket support
- private repository optimization
- Slack or Discord notifications
- badge image CDN
- automatic security severity judgment

## Update Rule

When a task changes implementation state, update this tracker in the same pull request or commit as
the code or contract change. Keep source-of-truth decisions in ADRs and product docs; use this file
to show operational progress and next work.
