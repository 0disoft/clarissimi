# GitHub Action

- Status: Draft
- Repository Type: github-action

## Purpose

The GitHub Action is the installable automation surface for public repositories. It should collect
safe post-merge evidence, draft recognition, and either propose or explicitly commit
repository-owned recognition files.

The Action is a thin entrypoint. Domain logic belongs in core packages and the CLI orchestration
layer.

## Default Behavior

- Runs after merge or default-branch update.
- Reads explicit Action inputs and workflow environment values.
- Collects bounded public GitHub evidence.
- Runs redaction before provider calls.
- Validates provider output against schemas.
- Produces a dry-run summary, proposed recognition pull request, explicit direct commit, or
  proposed draft review pull request.

## Default Write Mode

`propose`

This means the Action should open a pull request with recognition changes instead of directly
committing to the default branch.
`propose` needs an already approved assessment, such as an explicitly approved fixture. A normal
merged pull request event produces an unapproved draft: use `stage-draft`, review and merge its
draft pull request, then run `promote-draft` with the approved draft path.

## Security Boundary

Avoid default `pull_request_target` behavior. Do not checkout or execute untrusted fork PR head
code.

## Action Usage

Use `0disoft/clarissimi@v1` for maintainer-approved `1.x` updates, or pin
`0disoft/clarissimi@v1.20.0` when exact release reproducibility matters. The stable release is
published; the existing `v0` alias still points to `v0.7.0`.
The moving `main` ref is reserved for this repository's development and dogfood workflows.
Immutable version tags never move.

The public [`clarissimi-example`](https://github.com/0disoft/clarissimi-example) consumer shows the
copyable read-only workflow, the manual least-privilege proposal workflow, and a merged synthetic
recognition result with the contributor summary table.

The current `action.yml` defaults to `propose` mode and also supports explicit read-only `gate` and
`dry-run` plus write modes `commit` and `stage-draft`. Gate mode is available in immutable release
`v0.6.2`. That release executes the committed `action-dist/index.js` bundle without consumer-time
package installation or TypeScript compilation. `v0.1.0` remains
immutable and retains its published source-build behavior. Dry-run mode emits a bounded summary and does not read provider credentials, use
GitHub write tokens, create branches, open pull requests, or update repository files. Propose mode
stages approved recognition output, publishes a proposal branch, and opens or updates a pull
request. Commit mode performs the same approved recognition rebuild and directly pushes one
bot-authored commit without force. Stage-draft mode stages only sanitized
`.clarissimi/drafts/*.json` review files and opens
or updates a draft review pull request. When `propose` or `stage-draft` receives
`GITHUB_EVENT_PATH`, it routes the merged pull request through the live GitHub collector using
`GITHUB_TOKEN`; fixture inputs remain the deterministic local and test path.

The composite launcher uses Bash. Ubuntu, macOS, and Windows have passed external dry-run and
full-write consumer smoke for immutable tag `v0.6.2` and moving alias `v0`.

The Action defaults to the fake provider when no provider input or config value is set. To use an
OpenAI-compatible provider, pass `provider: openai-compatible` and `provider-model`, or provide
those values through `config-path`. Expose `CLARISSIMI_PROVIDER_TOKEN` from the workflow secret
boundary. Do not pass provider tokens as action inputs.
Custom endpoints use public HTTPS trust by default. A trusted self-hosted HTTP or private-network
gateway also requires `provider-endpoint-trust: private-network`.
Public mode validates every DNS answer, pins the connection to one validated address, and refuses
automatic redirects. Configure the final chat-completions endpoint directly.

Repository config-file loading is explicit through `config-path`; the Action does not automatically
discover config files. Action inputs and workflow environment values take precedence over config
values.

`clarissimi.config.ts` executes as runner code. Load it only from a trusted checkout, never from an
untrusted pull request head or a path derived from pull request data. A `pull_request_target`
workflow that uses TypeScript config must keep the trusted base revision checked out.

Set `markdown-summary: table` to add a compact contributor totals table above the detailed
`CONTRIBUTORS.md` recognition sections. The default `none` layout preserves existing output. The
explicit input also applies to `promote-draft`, which does not load provider config. Immutable tag
`v0.6.2` includes both table and gallery layouts.

Set `markdown-summary: gallery` to show linked 64-pixel GitHub avatars above the same detailed
sections. Avatar URLs use stable contributor ids, and the gallery does not replace evidence links.

Approved bot and AI-agent contributors are included by default. Set
`include-automation-contributors: false` to hide them from derived contributor displays while
keeping their approved ledger records.

When a later workflow step needs a durable machine-readable summary, set `summary-path`. The path
must be relative to `GITHUB_WORKSPACE`, and the written JSON follows the same raw-evidence and
secret-exclusion rules as stdout, GitHub outputs, and the step summary.

When provider-result quality validation fails, the GitHub Step Summary shows a bounded table of the
rejected validator rule codes and JSON paths. Raw model output, issue messages, evidence text, and
secrets stay excluded.

Detailed outputs and failure behavior are defined in `docs/github-action/action-contract.md`. The
implemented propose-mode sequencing is recorded in
`docs/github-action/propose-implementation-plan.md`.

## Release Acknowledgments Report

Use `release-report` on a trusted checkout that contains a reviewed v1 release scope and its
approved contribution ledger. The scope must reference this checkout and repository. The step
summary shows included, pending, and unknown PR counts plus approved acknowledgments. Pending
means the PR has no approved ledger record. A missing or invalid ledger fails the report.

Use a `scope-NNN.json` part from a confirmed CLI scope, or a manually written v1 scope file.

```yaml
permissions:
  contents: read
steps:
  - uses: actions/checkout@v7
  - name: Verify release recognition
    id: recognition
    uses: ./
    with:
      mode: release-report
      release-scope-path: release-review/scope-001.json
      release-notes-path: artifacts/thanks.md
      summary-path: artifacts/release-report.json
  - uses: actions/upload-artifact@v6
    with:
      name: release-acknowledgments
      path: ${{ steps.recognition.outputs.release-notes-path }}
```

This example uses the local Clarissimi Action checkout. In a consuming repository, use a
Clarissimi ref that includes `release-report`. Markdown and JSON artifact paths are optional.
For large Markdown results, use the artifact to read the full text.

### Compose a draft from another release tool

The example assumes a trusted checkout and an earlier Release Drafter step named `draft`.
For [Release Please](https://github.com/googleapis/release-please-action#outputs), substitute
the step's release notes output when available. This example prepares a local artifact for
review. It does not modify an existing release or grant additional write permissions.

```yaml
- name: Save the upstream Markdown
  shell: bash
  env:
    UPSTREAM_BODY: ${{ steps.draft.outputs.body }}
  run: printf '%s' "$UPSTREAM_BODY" > upstream.md
- name: Compose acknowledgments
  id: compose
  uses: ./
  with:
    mode: release-report
    release-scope-path: release-review/scope-001.json
    release-draft-path: upstream.md
    release-composed-path: artifacts/composed.md
- uses: actions/upload-artifact@v6
  with:
    name: composed-release
    path: ${{ steps.compose.outputs.release-composed-path }}
```

Use `steps.compose.outputs.release-composed-sha256` to verify the downloaded file.
Keep draft artifacts restricted to reviewers who may see unpublished notes.

Set `release-snapshot-path: artifacts/current.json` to save a baseline for a later run. For
comparison, place a trusted snapshot or a CLI aggregate `report.json` in the checkout and set
`release-baseline-path` to that file. The Action reports PRs added or removed from the scope
and counts approval, wording, and evidence changes per shared PR. To fail when the same
selection cannot be verified, set `release-baseline-policy: require-comparable`. Verified
changes still produce a successful report.

### Pin a baseline from a trusted run

After generating the snapshot in a trusted run, record its file SHA-256 with
`sha256sum artifacts/current.json` and upload the unchanged JSON. Store the expected value in
a trusted repository variable, for example `RELEASE_BASELINE_SHA256`. Use the digest of the JSON
file itself. The Actions artifact digest covers the artifact container.
[GitHub workflow artifacts](https://docs.github.com/en/actions/tutorials/store-and-share-data)

Download that run's chosen artifact to `artifacts/baseline` before this step and pass the saved
digest separately. For example, given the trusted run ID and access to the artifacts, use
`gh run download "$BASELINE_RUN_ID" --name release-recognition-baseline --dir artifacts/baseline`.
Keep the downloaded `current.json` byte-for-byte, including its line endings.
[Downloading workflow artifacts](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts)

```yaml
- name: Require the configured baseline digest
  shell: bash
  env:
    EXPECTED_BASELINE_SHA256: ${{ vars.RELEASE_BASELINE_SHA256 }}
  run: test -n "$EXPECTED_BASELINE_SHA256"
- name: Verify the release against the pinned baseline
  uses: ./
  with:
    mode: release-report
    release-scope-path: release-review/scope-001.json
    release-baseline-path: artifacts/baseline/current.json
    release-baseline-sha256: ${{ vars.RELEASE_BASELINE_SHA256 }}
    release-baseline-policy: require-comparable
```

When the JSON's bytes differ, the job fails with `baseline_digest_mismatch`. Verified approval
changes still appear as comparison findings. With the default `report` policy, the mismatch is
informational. The report step only reads the file already present in the checkout.

## Pre-Merge Decision Gate

The `v1.20.0` gate reads the pull request event, bounded issue comments, and current repository
permissions. The earlier `v0.6.2` gate reads only the event and comments. Neither checks out or
executes the pull request head, calls a provider, or changes repository state. Start with
`gate-mode: advisory`; after the team has exercised the `v1.20.0` permission check, switch the
same job to `required` and make `Clarissimi review decision` a
required ruleset check.

Gate mode is available from immutable release `v0.6.2`:

```yaml
name: Clarissimi review decision

on:
  pull_request_target:
    types:
      - opened
      - reopened
      - synchronize

permissions:
  contents: read
  pull-requests: read
  issues: read

jobs:
  review-decision:
    name: Clarissimi review decision
    runs-on: ubuntu-latest
    steps:
      - uses: 0disoft/clarissimi@v1.20.0
        with:
          mode: gate
          gate-mode: advisory
```

Do not add `actions/checkout` or execute pull request code in this job. A trusted maintainer records
one decision comment for the exact current head SHA. The comment may include visible audit text
after the marker:

```markdown
<!-- clarissimi:review-decision:v1
{"schemaVersion":"clarissimi.review-decision/v1","repository":"OWNER/REPOSITORY","pullRequestNumber":42,"headSha":"0123456789abcdef0123456789abcdef01234567","decision":"approved","reason":"Reviewed the current revision and approved recognition processing."}
-->

Clarissimi decision: approved for the current revision.
```

Use `decision: skip` when the pull request must merge without recognition, such as a generated
Clarissimi proposal. `v1.20.0` requires the comment author to have current `write` or `admin`
repository permission; a lookup failure blocks required mode. Immutable `v0.6.2` checks only
the comment's `OWNER`, `MEMBER`, or `COLLABORATOR` association, so its gate
cannot establish current write access in an organization repository. Keep that release in advisory
mode where organization membership does not imply write access. After adding or editing the
decision, rerun the existing gate job. A new push
changes the head SHA and deliberately makes the prior decision stale. Required mode then blocks;
advisory mode reports the same state but exits successfully.

Example read-only workflow:

```yaml
name: Clarissimi dry run

on:
  pull_request:
    types:
      - closed

permissions:
  contents: read
  pull-requests: read
  issues: read

jobs:
  recognize:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    steps:
      - uses: 0disoft/clarissimi@v1.20.0
        with:
          mode: dry-run
```

Example explicit OpenAI-compatible provider dry run:

```yaml
steps:
  - uses: 0disoft/clarissimi@v1.20.0
    env:
      CLARISSIMI_PROVIDER_TOKEN: ${{ secrets.CLARISSIMI_PROVIDER_TOKEN }}
    with:
      mode: dry-run
      provider: openai-compatible
      provider-model: ${{ vars.CLARISSIMI_PROVIDER_MODEL }}
```

For local fixture checks, pass `github-fixture`:

```yaml
- uses: 0disoft/clarissimi@v1.20.0
  with:
    mode: dry-run
    github-fixture: fixtures/github-merged-pr-basic.json
```

For local or CI checks against a GitHub event payload file, pass `event-path`:

```yaml
- uses: 0disoft/clarissimi@v1.20.0
  with:
    mode: dry-run
    event-path: fixtures/github-pull-request-merged-event.json
```

This repository dogfoods the root Action with both `github-fixture` and `event-path` inputs in
`.github/workflows/clarissimi-dry-run.yml`.

To share provider settings with the local CLI, pass an explicit config path and keep the provider
token in the workflow secret boundary:

```yaml
steps:
  - uses: 0disoft/clarissimi@v1.20.0
    env:
      CLARISSIMI_PROVIDER_TOKEN: ${{ secrets.CLARISSIMI_PROVIDER_TOKEN }}
    with:
      mode: dry-run
      config-path: .clarissimi/config.json
```

To upload the sanitized JSON summary as a workflow artifact:

```yaml
steps:
  - id: clarissimi
    uses: 0disoft/clarissimi@v1.20.0
    with:
      mode: dry-run
      summary-path: .clarissimi/run-summary.json
  - uses: actions/upload-artifact@v6
    with:
      name: clarissimi-summary
      path: ${{ steps.clarissimi.outputs.summary-json-path }}
```

For a merged pull request event, stage the unapproved draft for review. This requires checkout,
explicit write permissions, and repository settings that allow GitHub Actions to create pull
requests:

```yaml
name: Clarissimi stage draft

on:
  pull_request:
    types:
      - closed

permissions:
  contents: write
  pull-requests: write
  issues: read

jobs:
  recognize:
    if: github.event.pull_request.merged == true
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: 0disoft/clarissimi@v1.20.0
        with:
          mode: stage-draft
          base-branch: main
          comment-mode: upsert
```

`comment-mode: upsert` is optional and defaults to `none`. It creates one bounded status comment on
the merged source pull request after the proposal succeeds, then updates only the comment carrying
Clarissimi's marker and GitHub Actions app ownership. The existing `pull-requests: write`
permission is sufficient; do not add `issues: write`. Dry-run and direct commit reject this option.

Concurrent identical proposal runs keep the compare-and-swap branch lease. A losing run continues
to comment reconciliation only when the remote winner is a single commit on the same base with the
exact same generated tree and remains unchanged during verification. Divergent or moving winners
fail without another push.

Fixture-first propose mode requires an approved or auto-approved fixture and the same write
permissions:

```yaml
permissions:
  contents: write
  pull-requests: write
  issues: read

steps:
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0
  - uses: 0disoft/clarissimi@v1.20.0
    with:
      mode: propose
      github-fixture: fixtures/github-merged-pr-approved.json
      base-branch: main
```

Explicit commit mode removes the proposal round trip. It requires only repository content write
permission beyond the read permissions used for evidence collection. Pin a release or commit that
contains ADR 0038; immutable `v0.1.1` does not contain this mode.

```yaml
permissions:
  contents: write
  pull-requests: read
  issues: read

steps:
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0
  - uses: 0disoft/clarissimi@v1.20.0
    with:
      mode: commit
      base-branch: main
```

The checkout must be clean and must still point at `GITHUB_SHA`. Clarissimi creates no commit when
the deterministic rebuild is unchanged, never force-pushes, and fails when the target branch
advanced or branch protection rejects the update.

Stage-draft mode proposes an unapproved draft inbox file for maintainer review. It uses the same
write permissions as propose mode but does not update public recognition outputs:

```yaml
permissions:
  contents: write
  pull-requests: write
  issues: read

steps:
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0
  - uses: 0disoft/clarissimi@v1.20.0
    with:
      mode: stage-draft
      base-branch: main
```

Review the staged draft pull request, then run `clarissimi approve-draft --draft <path>` on that
pull request's branch, using its `.clarissimi/drafts/*.json` file as `<path>`. Commit the rewritten
draft, including its `approvalSnapshot`, and merge the draft pull request after reviewing that
exact version. `promote-draft` can then render a public recognition proposal without another
provider call. Use a manual workflow input so the maintainer chooses the exact checked-in draft:

`v1.20.0` rejects external `auto_approved` drafts until a repository auto-approval
policy is configured; `allow-legacy-approval` cannot bypass this requirement.

`v1.20.0` requires the content digest produced by the CLI's `approve-draft`
command. Edit and approve the draft again if its text changes after approval. For an older approved
draft without a digest, set `allow-legacy-approval: true` explicitly after reviewing the exact
file; a digest mismatch cannot be bypassed. Immutable `v0.6.2` does not include this new check.

```yaml
name: Clarissimi promote approved draft

on:
  workflow_dispatch:
    inputs:
      draft-path:
        description: Approved draft path under .clarissimi/drafts/
        required: true
        type: string

permissions:
  contents: write
  pull-requests: write
  issues: read

jobs:
  promote:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: 0disoft/clarissimi@v1.20.0
        with:
          mode: promote-draft
          draft-path: ${{ inputs.draft-path }}
          base-branch: main
```

`promote-draft` is available in immutable tag `v0.6.2`, which passed external consumer smoke. Do not
point production consumer workflows at `main` to get unreleased changes early.

This repository keeps write-mode dogfood manual-only in
`.github/workflows/clarissimi-propose-fixture.yml` and
`.github/workflows/clarissimi-stage-draft-fixture.yml`. Approved-draft promotion dogfood is
manual-only in `.github/workflows/clarissimi-promote-draft-fixture.yml`. Maintainers can trigger
them with `workflow_dispatch` to open or update deterministic proposal pull requests from fixture
inputs. The propose and promote workflows use approved fixtures, while the stage-draft workflow
uses an unapproved draft fixture. Do not replace the read-only dry-run dogfood workflow with these
write-mode workflows.

## Review Blockers

- Action permission changes lack least-privilege review.
- Action behavior bypasses redaction or schema validation.
- Outputs or exit behavior changes without workflow examples.
- The Action owns domain policy that should live in core packages.
