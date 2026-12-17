# Inputs and Outputs

- Status: Draft
- Repository Type: github-action

## Source of Truth

- Action behavior: `docs/github-action/action-contract.md`
- Product behavior: `docs/product/02-spec.md`
- Default mode: `docs/adr/0008-propose-mode-default.md`
- Direct commit mode: `docs/adr/0038-add-explicit-direct-commit-mode.md`
- Draft review mode: `docs/adr/0023-add-action-draft-inbox-proposal-mode.md`
- Pre-merge gate mode: `docs/adr/0057-add-pre-merge-review-gate.md`

## Current Inputs

- `event-path`: explicit event payload path for local runs, tests, and write-mode live collection
- `github-fixture`: explicit GitHub merged pull request fixture path for fixture-first runs
- `config-path`: optional explicit path to a trusted JSON Clarissimi config file or executable
  `clarissimi.config.ts`
- `markdown-summary`: `none`, `table`, or `gallery`; table adds counts and gallery adds stable-id
  GitHub avatars before contributor details
- `include-automation-contributors`: optional `true` or `false`; omitted values fall back to config
  and then `true`; `false` hides approved bot and AI-agent identities from derived displays only
- `comment-mode`: `none` or `upsert`, default `none`; `upsert` creates or updates one managed status
  comment on the merged source pull request after a proposal succeeds
- `mode`: `gate`, `dry-run`, `propose`, `commit`, `stage-draft`, `promote-draft`, or `release-report`, default `propose`
- `release-scope-path`: workspace-relative v1 scope JSON for `release-report`
- `release-draft-path` selects an existing workspace-relative UTF-8 Markdown draft.
- `release-composed-path` names a new workspace-relative Markdown file. Supply both paths together in `release-report` mode.
- `release-notes-path`: optional new workspace-relative Markdown target for `release-report`
- `release-snapshot-path`: optional new workspace-relative JSON snapshot for `release-report`
- `release-baseline-path`: optional workspace-relative release recognition report JSON for `release-report`
- `release-baseline-sha256`: optional expected SHA-256 of the original baseline JSON bytes, with a baseline path
- `release-baseline-policy`: `report` (default) or `require-comparable` with a baseline path
- `gate-mode`: `advisory` or `required`, default `advisory`; used only by `gate`
- `draft-path`: approved `.clarissimi/drafts/*.json` path required by `promote-draft`
- `allow-legacy-approval`: `true` or `false`, default `false`; only permits an older approved
  draft without `approvalSnapshot`; a mismatched snapshot is always rejected
- `base-branch`: base branch for proposal pull requests
- `remote-name`: Git remote used to publish proposal branches
- `staging-dir`: optional temporary parent outside the checkout; each write run uses and cleans a
  separate private subdirectory
- `summary-path`: optional workspace-relative path for a sanitized JSON summary artifact
- `provider`: `fake` or `openai-compatible`; omitted values fall back to config, then `fake`
- `provider-model`: model name required when `provider` is `openai-compatible`
- `provider-endpoint`: optional OpenAI-compatible chat completions endpoint
- `provider-endpoint-trust`: `public` or `private-network`, default `public`; use private-network
  only for an explicitly trusted self-hosted gateway; public mode validates all DNS answers, pins
  the connection, and requires a final non-redirecting endpoint
- `provider-thinking`: optional OpenAI-compatible thinking mode; currently only `disabled`

## Future Inputs

- `pull-request`: explicit pull request number when event resolution is not enough
- `min-confidence`: minimum draft confidence for policy consideration

Provider API keys and GitHub tokens are not plain inputs. They must come from secrets or the
workflow environment. The current Action reads `GITHUB_TOKEN` in `gate`, `propose`, `commit`,
`stage-draft`, and `promote-draft` modes for bounded comment collection, live collection, and
repository publication. It reads
`CLARISSIMI_PROVIDER_TOKEN` only when `provider` is `openai-compatible`.

The current package supports `INPUT_EVENT_PATH`, `GITHUB_EVENT_PATH`, `INPUT_GITHUB_FIXTURE`,
`INPUT_CONFIG_PATH`, `INPUT_DRAFT_PATH`, `INPUT_ALLOW_LEGACY_APPROVAL`, `INPUT_MODE`, `INPUT_GATE_MODE`, `INPUT_COMMENT_MODE`,
`INPUT_BASE_BRANCH`, `INPUT_REMOTE_NAME`, `INPUT_STAGING_DIR`,
`INPUT_SUMMARY_PATH`, `INPUT_PROVIDER`, `INPUT_PROVIDER_MODEL`, `INPUT_PROVIDER_ENDPOINT`, and
`INPUT_PROVIDER_ENDPOINT_TRUST`, `INPUT_PROVIDER_THINKING`. It also supports
`INPUT_MARKDOWN_SUMMARY` for derived Markdown layout.

The root `action.yml` currently exposes `event-path`, `github-fixture`, `draft-path`, `allow-legacy-approval`, `mode`,
`gate-mode`, `base-branch`, `remote-name`, `staging-dir`, `summary-path`, `config-path`, `provider`,
`provider-model`, `provider-endpoint`, `provider-endpoint-trust`, and `provider-thinking`.
`markdown-summary` is also exposed.
`comment-mode` is explicit-only and supports `upsert` only in `propose`, `stage-draft`, and
`promote-draft`. Dry-run and direct commit reject it before mutation. The default `none` performs no
comment API calls.
`config-path` is explicit-only; the Action does not automatically discover repository config files.
Action inputs and workflow environment values take precedence over config values. Omitted provider
inputs fall back to config values, then `fake`.
`clarissimi.config.ts` executes as runner code and must come from the trusted checkout.
Do not derive `config-path` from pull request data or load it from an untrusted pull request head.
`markdown-summary` falls back to config `markdownSummary`, then `none`. An explicit Action input
overrides config.
`include-automation-contributors` falls back to config `includeAutomationContributors`, then `true`.
`summary-path` is explicit-only, must be relative, and must stay inside `GITHUB_WORKSPACE`. The
summary artifact contains the same sanitized JSON summary as stdout.
An explicit `github-fixture` input takes precedence over the runner-provided `GITHUB_EVENT_PATH`
fallback. An explicit `event-path` and `github-fixture` must not be provided together.
In `dry-run`, event payloads are mapped from the local event file without live GitHub API calls.
In `gate`, the pull request event identifies the repository, pull request number, and current head
SHA. `github-fixture` is rejected because a fixture cannot establish the live revision being gated.
In `propose`, `commit`, and `stage-draft`, event payloads route to the live GitHub collector when no explicit
fixture is provided.
In `promote-draft`, event, fixture, config, and provider inputs are ignored or rejected as
inapplicable; the approved draft file is the only assessment input. The independent
`markdown-summary` presentation input remains applicable to the rebuilt derived output.

## Current Outputs

- `draft-count`
- `proposed-entry-count`
- `skipped-entry-count`
- `mode`
- `input-source`
- `approval-status`
- `redaction-match-count`
- `staged-file-count`
- `proposal-branch`
- `proposal-commit-sha`
- `proposal-pull-request-number`
- `proposal-pull-request-url`
- `proposal-pull-request-action`
- `source-comment-action` when `comment-mode` is `upsert`
- `source-comment-url` when `comment-mode` is `upsert`
- `summary-json-path` when `summary-path` is set
- `direct-commit-branch`
- `direct-commit-base-sha`
- `direct-commit-sha`
- `direct-commit-created`
- `direct-commit-pushed`
- `gate-mode`
- `gate-passed`
- `gate-decision`
- `gate-reason`

Only `release-report` emits `release-ledger-status`, `release-included-pr-count`,
`release-pending-pr-count`, `release-unknown-pr-count`, and `release-approved-record-count`.
With paired draft paths, a passing report emits `release-composed-path`,
`release-composed-sha256` and `release-draft-operation` (inserted, replaced or unchanged).
The runner outputs exclude the draft body.
It also emits `release-notes-path` when it writes the optional acknowledgment artifact.
It emits `release-snapshot-path` for a written snapshot and `release-comparison-status` for an
attempted baseline comparison. The comparison status is `unchanged`, `changed`,
`scope_changed`, or `unverified`. The JSON run summary includes `releaseComparison` with
scope digests, PR differences, unverified PRs, and approval change counts by PR.
A pinned baseline with different bytes reports `releaseComparison.reason: baseline_digest_mismatch`.

The proposal fields are populated after successful `propose`, `stage-draft`, and `promote-draft`
runs. Dry-run leaves proposal fields empty.

The source comment fields are populated only after an opt-in managed comment is created, updated,
or found unchanged. They contain no assessment or evidence text.

The direct commit fields are populated after successful `commit` runs. Other modes leave them
empty.

Outputs must not include raw provider output, raw diff text, raw issue text, tokens, private keys,
raw pull request bodies, raw patch excerpts, or sensitive security details.

The root `action.yml` currently exposes all current outputs.
The current package also writes the same bounded count, status, and proposal fields to
`GITHUB_STEP_SUMMARY` when the runner provides that path. Step summary content follows the same
raw-evidence exclusion rules as action outputs.

If the OpenAI-compatible provider returns a structured result-quality failure, the failed step
summary includes at most eight validator rule codes and JSON paths. It omits provider response
content and validation messages, normalizes each field to one line, and bounds each field to 120
characters. This diagnostic does not add an Action output or change the failure exit code.

## Review Blockers

- An input encourages hard-coded secrets.
- An output leaks raw evidence.
- Mode names drift from CLI mode names.
- Outputs imply public approval when the result is still only a draft.
