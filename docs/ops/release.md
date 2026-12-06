# Release

- Status: Active

## Operational Contract

Cover release types, versioning, pre-release checklist, deployment flow, post-deploy verification, stop conditions, and owner handoff.

## Current Release Policy

Clarissimi keeps workspace packages private. ADR 0031 authorizes immutable root GitHub
Action releases beginning with `v0.1.0` after every gate in this document passes for the exact tag
target commit. ADR 0044 authorizes subsequent immutable `v0.x.y` releases within the same root
Action distribution boundary. ADR 0034 authorizes moving major alias `v0` only after it is tied to one explicitly
selected, already validated immutable `v0.x.y` release. ADR 0045 authorizes free GitHub Marketplace
publication beginning with non-prerelease release `v0.3.0`.

ADR 0055 defines `v1.0.0` as the first stable root Action candidate and keeps Action release
versions independent from persisted schema versions. The release, Marketplace, validation-record,
external-consumer, and alias tools now accept both authorized v0 and v1 lines with regression
coverage. ADR 0062 authorizes preparation of the stable `v1.0.0` Action release and the standalone
CLI `clarissimi@1.0.0`, preserving the ADR 0055 Action boundary and the ADR 0056 npm contract. It
does not authorize an immediate tag: stable v1 publication remains blocked until the
candidate consumer documents name `v1.0.0` (now satisfied by the prepared root onboarding, Action guide, and
`SECURITY.md`) and the exact candidate completes every hosted, post-tag, Marketplace, and external
gate in this document.

The current root and workspace packages stay private at `0.0.0`. ADR 0056 accepts only the
dependency-free `distribution/npm/clarissimi` CLI distribution beginning at `0.1.0`; it does not
authorize publishing internal workspace packages or couple the CLI version to an Action tag.

## Stable 1.1.0 Publication Record

- Completed on 2026-10-27: root Action `v1.1.0`, moving alias `v1`, and npm
  `clarissimi@1.1.0` are public.
- Release source: `aeb23a8e5efed45c145d4dffa91498db7304ff76`.
- GitHub release: <https://github.com/0disoft/clarissimi/releases/tag/v1.1.0>.
- Release evidence: <https://github.com/0disoft/clarissimi/issues/28>.
- Marketplace verification passed: `v1.1.0` is Latest and renders the matching Action reference.
- Local validation passed 1,124 of 1,128 tests with zero failures; four POSIX permission cases
  were skipped on Windows. Hosted Linux CI passed all 1,126 applicable tests with zero skips.

| Validation                      | Source candidate | Immutable tag | Moving alias  |
| ------------------------------- | ---------------- | ------------- | ------------- |
| Hosted CI                       | `40480747399`    | `40480747399` | `40480747399` |
| Live provider                   | `40480871717`    | `40481604026` | `40482072203` |
| External dry-run                | `40480936170`    | `40481656427` | `40482130530` |
| External full-write and cleanup | `40481012935`    | `40481741742` | `40482199025` |
| Orphan audit                    | `40481170207`    | `40481926356` | `40482356692` |

- Correlation ids: candidate `83e260de4bd27dc9ada21f9cf8839472`, immutable tag
  `187767436ff098cef461c0a1d73cc6ea`, moving alias `0711a3e75cd1e99e413b79b9209578b6`.
- All three external dry-run and full-write matrices passed on Ubuntu, macOS, and Windows.
  Cleanup and final orphan audits passed. Compare-and-swap alias promotion moved `v1` from
  `20991a4cdd55208bb6c37d798e44eae263ad0537` to the release source; immutable tags and `v0`
  remain unchanged.
- npm OIDC stage: <https://github.com/0disoft/clarissimi/actions/runs/40480746902>.
- Stage `0ad404ce-df85-41ce-ac0a-4d39e1f27c6f` was inspected and approved by the maintainer
  with 2FA. Public npm `latest` is `1.1.0`; the four-file tarball shasum
  `879e4b1a304acdd7e056fd9dfb1127e534bf2180` matches the inspected stage and local package.
- Exact registry installation in an empty consumer, executable help, rejection before approval,
  draft staging, approval, import, derived-output repair, canonical-ledger preservation, rebuild
  check, and generation-file cleanup passed. `npm audit signatures` verified the registry signature
  and attestation. Provenance resolves to the release source and stage workflow at
  <https://registry.npmjs.org/-/npm/v1/attestations/clarissimi@1.1.0>.

Consumer updates were limited to their Clarissimi Action references and corresponding docs/tests;
the workspace search found no npm dependency on `clarissimi`.

| Repository                   | Published commit       | Action reference                |
| ---------------------------- | ---------------------- | ------------------------------- |
| `0disoft/velox`              | `5f8df6d`              | `v1`                            |
| `0disoft/clarissimi-example` | `ac7ded0`              | `v1.1.0`                        |
| `0disoft/integration-lab`    | `c2f86fa`              | `v1.1.0`                        |
| `0disoft/mustflow`           | `8df9aab8`, `862d0485` | release SHA, annotated `v1.1.0` |

- Consumer workflow parsing, actionlint, and whitespace checks passed. The example dry-run
  (`40481586620`) and integration-lab release matrices passed. Mustflow's initial CI found a stale
  expected SHA in its workflow test; `862d0485` updates that expectation and passes both focused
  workflow tests.
- Archived, read-only repositories `ai-bom-generator` and `service-catalog-generator` rejected
  pushes. Their prepared local commits are `73d9263` and `89ceef2`, respectively; neither is
  published, and neither repository was unarchived.
- `0disoft/shovefall` returned HTTP 404 with the current GitHub credentials, and its Git remote
  could not be fetched. Update `de2ecd0` remains local only. Existing unrelated local commits
  and working-tree changes in consumer repositories were preserved.
- Only the standalone CLI and root Action were released. No internal workspace package,
  persisted schema, DB, permission, runner, or repository-hygiene policy changed in this release
  operation; consumer application/package releases were not required for Action-only updates.

## Stable 1.0.1 Publication Record

- Completed on 2026-10-26: root Action `v1.0.1` and npm `clarissimi@1.0.1` are public.
- Release source: `20991a4cdd55208bb6c37d798e44eae263ad0537`.
- GitHub release: <https://github.com/0disoft/clarissimi/releases/tag/v1.0.1>.
- Release evidence: <https://github.com/0disoft/clarissimi/issues/27>.
- Marketplace verification passed: `v1.0.1` is Latest and renders `0disoft/clarissimi@v1.0.1`.
- Local check: 948 passed, four POSIX permission cases skipped on Windows, zero failures.
  Hosted Linux CI passed all 950 tests with zero skips; hosted toolchain smoke also passed
  (`40229473289`).

| Validation                      | Source candidate | Immutable tag | Moving alias  |
| ------------------------------- | ---------------- | ------------- | ------------- |
| Hosted CI                       | `40229473298`    | `40229473298` | `40229473298` |
| Live provider                   | `40229596218`    | `40230737708` | `40231169772` |
| External dry-run                | `40229645959`    | `40230783851` | `40231205016` |
| External full-write and cleanup | `40230207770`    | `40230835221` | `40231254858` |
| Orphan audit                    | `40230404645`    | `40230936287` | `40231361429` |

- Source-candidate, immutable-tag and moving-alias external checks passed on Ubuntu, macOS and Windows.
  Required cleanup steps and orphan audits passed. GitHub API TLS timeouts were recovered by
  reusing completed runs and resuming only missing work; no duplicate candidate smoke was needed.
- npm OIDC stage: <https://github.com/0disoft/clarissimi/actions/runs/40229632519>.
- Stage `431af02a-adc5-4182-a8e5-218e7eaf476b` was approved by the maintainer with 2FA.
- Public npm `latest` is `1.0.1`. The four-file tarball shasum
  `5cfaaa91168c95ca864ae4a003722dde7e72f9f3` matches the inspected stage and local verified package.
- Exact registry installation in an empty consumer, executable help, fixture dry-run and
  `npm audit signatures` passed. Provenance is available at
  <https://registry.npmjs.org/-/npm/v1/attestations/clarissimi@1.0.1>.
- Moving alias `v1` now resolves to the release source after compare-and-swap promotion from
  `c4f14a40b812f881cca886c924fae041e92dea3e` and successful alias verification. Existing immutable
  tags and `v0` were not moved.
- No internal workspace package, public API, persisted schema, DB, permission or runner change.

## Release Types

- Source-only merge: allowed after `pnpm run docs`, `pnpm run release-readiness`,
  `pnpm run lint`, `pnpm run format`, `pnpm run migration-check`, `pnpm run smoke`,
  `pnpm run check`, `pnpm run contract`, and repository hygiene checks pass.
- Dogfood workflow update: allowed when Action examples, permissions, `actionlint`, and root
  `action.yml` parsing pass.
- Standalone CLI package release: allowed under ADR 0056 after the exact version, registry,
  authentication, staged-review, and external-consumer gates below pass.
- Versioned GitHub Action tag: allowed for immutable `v0.x.y` tags under ADR 0044 after all
  pre-release gates pass for the exact tag target commit.
- Moving GitHub Action major alias: `v0` is allowed under ADR 0034 after the selected immutable
  release passes the alias verification and external consumer gates.
- GitHub Marketplace publication: allowed for the validated root Action under ADR 0045;
  workspace-package publication remains blocked.
- Stable root Action tag: `v1.0.0` is selected by ADR 0055; v1-capable release tooling is
  implemented, but publication remains blocked until candidate documentation and every exact-SHA,
  post-tag, Marketplace, and alias gate pass. ADR 0062 authorizes preparation of this stable
  Action release and of the standalone CLI `clarissimi@1.0.0`.
- Standalone CLI stable release: `clarissimi@1.0.0` is authorized by ADR 0062 and stays gated by
  the ADR 0056 staged-publication, maintainer-approval, and external-consumer checks below. The
  CLI `1.x` line keeps existing commands, options, documented JSON keys and types, exit meanings,
  config, and registered ledger versions compatible; a removal or semantic break requires a new
  major version.

## Stable v1 Compatibility Contract

- The stable boundary covers the root GitHub Action, not direct imports from private workspace
  packages.
- `clarissimi.assessment/v1` is a persisted data-schema identifier, not the Action release major.
  It remains the current schema unless an actual shape change supplies an adjacent deterministic
  migration and compatibility fixture.
- Every persisted version registered when `v1.0.0` ships remains readable throughout the v1 Action
  line.
- Compatible v1 releases may add optional capability but may not remove or rename Action inputs or
  outputs, require a formerly optional input, increase default write authority, invalidate a
  registered ledger, or weaken security and maintainer-approval boundaries.
- Immutable `v1.x.y` tags never move. Alias `v1` uses exact-SHA verification, compare-and-swap
  promotion, external dry-run and full-write smoke, cleanup, and rollback before consumers are
  directed to it.
- The v1 release leaves existing `v0.x.y` tags and alias `v0` unchanged. No fixed v0 support
  duration is promised.
- npm publication remains a separate decision with its own versioning, provenance, authentication,
  workspace scope, and rollback contract.
- `scripts/action-release-version.mjs` is the shared allowlist and alias-derivation boundary for v0
  and v1 release tools. An unsupported future major fails before network or Git mutation.

## Pre-Release Gates

The versioned Action tag requires:

- live provider adapter credential handling is implemented and documented without fake secrets
- CLI and Action provider selection for live providers is implemented without making live calls part
  of correctness tests
- `.github/workflows/clarissimi-propose-fixture.yml` or an equivalent public repository scenario
  passes
- `.github/workflows/clarissimi-promote-draft-fixture.yml` passes before a release claims the
  approved-draft promotion flow
- hosted CI workflow `.github/workflows/ci.yml`, including its non-credentialed
  `release-readiness` step, passes on the release candidate commit
- `pnpm run hosted-ci-validation` confirms the hosted `CI` workflow passed for the release
  candidate commit
- `pnpm run hosted-external-consumer-smoke -- --clarissimi-ref <tag-or-sha>` passes in the private
  `0disoft/integration-lab` consumer repository for the immutable candidate ref
- `pnpm run lint`
- `pnpm run check`
- `pnpm run contract`
- `pnpm run smoke`
- package pack dry-run coverage for every workspace package through `pnpm run smoke`
- `pnpm run live-provider-smoke` with maintainer-owned live provider credentials
- `.github/workflows/clarissimi-live-provider-smoke.yml` passes when using maintainer-owned
  repository secret configuration and a dispatch-time provider model
- `pnpm run docs`
- `pnpm run release-readiness` for non-credentialed release gate checks
- `ssealed doctor . --json`
- `actionlint` for workflow examples
- root `action.yml` parses with `yq`
- `pnpm run bundle:action:check` proves the committed `action-dist/index.js` matches Action source
- secret scan shows no committed provider tokens, GitHub tokens, private keys, or environment files
- rollback instructions cover closing proposal pull requests and deleting proposal branches

Standalone CLI `clarissimi@0.1.2` is public on npm. Future CLI versions remain blocked until every
version-specific registry gate passes; Action release validation does not substitute for the
npm-specific checks below. The later standalone CLI `clarissimi@0.2.0` and stable
`clarissimi@1.0.0` are published. Stable `1.0.0` completed the ADR 0062 preparation, staging,
maintainer approval, exact registry install, and signature verification.

## Standalone CLI npm Publication

### Published Bootstrap Result

- Public package: <https://www.npmjs.com/package/clarissimi>, version `0.1.0`
- Source commit: `a6d1b4766cc32a42b8026b72bc54c0b325bc96d0`
- Hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29805748315>
- Tarball: <https://registry.npmjs.org/clarissimi/-/clarissimi-0.1.0.tgz>
- Integrity:
  `sha512-5j5payPqBFHQ4s9b4tNLRTspuUQkDR/a47OirWf/e453JBdjM89ZS3GYotl9r0DV3bDPAASEFfG/0agmsHAZhg==`
- Shasum: `1691d855dc8634996f6ddbb65388d2ae33c68fe1`
- External consumer: isolated registry install, `.bin/clarissimi --help`, and one approved synthetic
  fixture dry-run passed on Windows with Node.js 24
- Trusted publisher: `0disoft/clarissimi`, workflow `npm-publish.yml`, protected-branch-only
  environment `npm` id `18482766256`, allowed action `npm stage publish`
- Package publishing access retains the maintainer-selected bypass-2FA granular-token fallback.
  `.github/workflows/npm-publish.yml` still contains no token fallback and cannot call direct
  `npm publish`.
- `0.1.0` is the documented no-provenance bootstrap exception.

### First Staged OIDC Result

- Public package: <https://www.npmjs.com/package/clarissimi/v/0.1.1>, version and `latest` tag `0.1.1`
- Source commit: `fae483e0b846e161d377a2969f0499de268c5591`
- Hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29812771136>
- Stage workflow: <https://github.com/0disoft/clarissimi/actions/runs/29813680660>
- Tarball: <https://registry.npmjs.org/clarissimi/-/clarissimi-0.1.1.tgz>
- Integrity:
  `sha512-BlodiOwzU72xC3p6OTDhBJkRAz//wXKOxIJhJ56fH7EOrA/yrC6fS6siKuDECymDNna6xbabHy4cFY5qGT0R/g==`
- Shasum: `df59ffe847506db28383b5f77c3d6a57520c7559`
- Provenance: SLSA provenance v1 at
  <https://registry.npmjs.org/-/npm/v1/attestations/clarissimi@0.1.1>; transparency log index
  `2211248824`
- External consumer: exact registry installation, executable shim help, fixture-backed dry-run,
  and `npm audit signatures` passed with no invalid or missing attestations
- The stage queue was empty after approval, and the public tarball integrity and shasum matched the
  reviewed staged tarball.

### Second Staged OIDC Result

- Public package: <https://www.npmjs.com/package/clarissimi/v/0.1.2>, version and `latest` tag `0.1.2`
- Source commit: `2def5c4b6630c26ca19245984c3d1eba033e7e5b`
- Hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/30206485102>
- Stage workflow: <https://github.com/0disoft/clarissimi/actions/runs/30207185788>
- Tarball: <https://registry.npmjs.org/clarissimi/-/clarissimi-0.1.2.tgz>
- Integrity:
  `sha512-dvaToRtwAJdtpNYMCr3Lifus4RpNRVYjvBipVqM8wcRrht8CdZy3L9QuOFBGhls1v3Y4Yxq9bqe4ZMZoMAvvtA==`
- Shasum: `16c19aa12e4a099b652162b7696d794fe3ff0f6b`
- Provenance: SLSA provenance v1 at
  <https://registry.npmjs.org/-/npm/v1/attestations/clarissimi@0.1.2>; transparency log index
  `2256235677`
- Provenance identifies workflow run `30207185788` and the `main` workflow definition at
  `eac01043027c3385d6a4088ddff094cd348792de`; the workflow checked out and verified exact package
  source `2def5c4b6630c26ca19245984c3d1eba033e7e5b` before staging.
- External consumer: exact registry installation, executable shim presence, fixture-backed dry-run,
  and `npm audit signatures` passed from an empty temporary consumer.

ADR 0056 defines `distribution/npm/clarissimi/package.json` as the only public npm manifest. The
root and every `packages/*` manifest stay private at `0.0.0`. Before any publication:

1. Run `pnpm run verify:cli-package`. It builds the workspace, creates the ignored
   `.tmp/npm/clarissimi` staging directory, checks the exact tarball contents, installs the tarball
   with lifecycle scripts disabled into an isolated temporary consumer, and runs `clarissimi
   --help` and the offline candidate, review, approval, export, and workspace workflows from that
   installation. An exact installed `clarissimi@1.1.0` may be supplied with
   `node scripts/verify-standalone-cli-package.mjs --baseline-cli <path-to-dist/clarissimi.js>`
   to verify v1 review manifests and ledgers in both directions. The manual Toolchain platform
   smoke dispatch checks the candidate Action bundle and installed CLI on the same source across
   Linux, Windows, and macOS.
2. Recheck that the npm name `clarissimi` is controlled by the maintainer account and that the exact
   version does not exist. A name search done during development is not sufficient registry proof.
3. Confirm the requested version exactly matches
   `distribution/npm/clarissimi/package.json`, the source commit is the reviewed 40-character SHA,
   hosted CI passed for that SHA, and the worktree contains no uncommitted release changes.
4. For the first publication only, run `npm publish --access public` locally with maintainer-owned
   npm authentication and two-factor authentication. npm provenance requires a supported
   cloud-hosted CI runner, so this bootstrap version is the sole no-provenance exception. Do not
   create or commit a long-lived automation token merely to manufacture first-release provenance.
5. Configure npm trusted publishing for `0disoft/clarissimi`, workflow
   `.github/workflows/npm-publish.yml`, and the protected `npm` GitHub environment. Grant
   `npm stage publish` only; do not grant direct `npm publish` permission.
6. For subsequent releases, dispatch `Stage npm CLI` with the exact version and SHA. The workflow
   uses a GitHub-hosted runner, `id-token: write`, pinned npm 11.16.0, an exact-SHA checkout, the
   isolated package verification, and `npm stage publish --access public --provenance` from the
   staging directory. It deliberately fails when the package does not already exist, so the OIDC
   workflow cannot masquerade as the first-publish bootstrap.
7. For subsequent releases, inspect or download the staged tarball from npm. Approve it with 2FA
   only when the expected name, version, files, integrity, provenance, and source commit agree;
   otherwise reject the stage.
8. From an empty external repository, install the public version, run `clarissimi --help`, run one
   fixture-backed dry-run, and record the registry page, provenance link, exact tarball integrity,
   and consumer result outside the release commit.

Rollback never overwrites or republishes the same npm version. Stop promotion, deprecate a defective
version when appropriate, publish a corrected patch version, and give affected consumers the exact
upgrade command. Workspace packages stay private throughout that recovery.

## Marketplace Release Procedure

The first Marketplace release is `v0.3.0`. It follows every versioned Action gate above and adds
the following requirements:

1. Root `action.yml` remains the only Action metadata file and includes supported Marketplace
   branding.
2. A public Marketplace search finds no existing Action named `Clarissimi` before publication.
3. Candidate evidence uses release type `marketplace-action-tag`, release version `v0.3.0`, and the
   exact candidate SHA.
4. Before any tag is created or pushed, the publisher reads `README.md`,
   `docs/github-action/README.md`, and `SECURITY.md` from the exact candidate SHA. Both consumer
   documents must name only the requested immutable Action version, and the security policy must
   identify that version as supported.
5. Publish the immutable tag as a non-draft, non-prerelease GitHub Release:

   ```powershell
   pnpm run publish-action-release -- --version v0.3.0 --sha <candidate-sha> --release-kind stable
   ```

6. In GitHub's release UI, enable `Publish this Action to the GitHub Marketplace`, choose the
   primary category `Code review` and secondary category `Utilities`, and complete the GitHub-owned
   developer-agreement and two-factor-authentication gates when requested.
7. Verify the public Marketplace listing resolves to `0disoft/clarissimi`, identifies the expected
   release as `Latest`, and renders the matching Action reference before alias promotion:

   ```powershell
   pnpm run verify-marketplace-release -- --version <v0.x.y>
   ```

   The verifier fails closed when the listing is unavailable, the `Latest` version differs, or the
   rendered README still names an older Action reference. A version mismatch prints the exact
   GitHub release edit URL for the required interactive handoff.

8. Run post-tag validation for the selected immutable release, then promote `v0` separately
   through ADR 0034.

Marketplace publication is intentionally interactive because GitHub owns the agreement, category,
and release checkbox state.

Current publication record:

- public listing: <https://github.com/marketplace/actions/clarissimi>
- immutable release: <https://github.com/0disoft/clarissimi/releases/tag/v0.5.2>
- exact release SHA: `24a0ff299fecfa6cb70fd8f425945b2f13e284c9`
- compatibility-named release record issue: <https://github.com/0disoft/clarissimi/issues/20>
- the listing identifies `v0.5.2` as `Latest` and renders `0disoft/clarissimi@v0.5.2`
- moving alias `v0` resolves to `v0.5.2` at
  `24a0ff299fecfa6cb70fd8f425945b2f13e284c9`

After the completion record is committed, retire every version-fixed publish, promote, verification,
Git staging, commit, push, and hosted-CI intent for that completed release. Historical exact-tag
post-release revalidation may remain only as `manual_only` because it dispatches credentialed
external and full-write workflows. Keep the shared publication and promotion regression tests and
the parameterized release scripts; release history must not remain as runnable agent buttons. Run
the bounded `retire_historical_command_intents` intent to apply this policy and synchronize the
mustflow manifest lock.

Marketplace release `v0.4.0` publishes deterministic Bash, Zsh, fish, and PowerShell completion,
bounded provider input and request bodies, stronger structural evidence redaction, safer generated
Markdown destinations, and bounded Windows file-contention recovery. Completion remains static and
does not scan repositories, load config, read credentials, install files, or use the network. The
release changes no Action input, output, permission, trigger, approval, ledger, or
package-publication boundary. Its exact-SHA candidate validation, stable release publication,
public Marketplace verification, post-tag external validation, and separate `v0` promotion passed.

Marketplace release `v0.5.0` adds opt-in source pull request status comments for proposal
modes. It keeps the default silent, reuses the existing proposal-mode `pull-requests: write`
permission, bounds and owns the managed comment, and publishes only proposal status and links.
Integration-lab PR `#212` validated create, update, unchanged, and single-comment behavior against
the exact implementation SHA before release preparation. Exact-candidate, post-tag, Marketplace,
and moving-`v0` validation all passed without changing package-publication boundaries.

Marketplace release `v0.5.1` contains the compatible concurrent proposal and provider endpoint
hardening at `a11039149ebffb82cf1accb2c559365c2376cad4`. Candidate and exact-tag live-provider,
external dry-run, full-write, cleanup, and orphan-audit validation passed. Marketplace verification
then failed because the immutable release README still names `v0.5.0`; `v0` was intentionally left
unchanged.

Corrective Marketplace release `v0.5.2` republishes the same Action runtime with synchronized
README, Action guide, security policy, and validation contracts naming `v0.5.2`. It changes no
Action runtime, inputs, outputs, permissions, defaults, or package-publication boundary. Immutable
publication and Marketplace verification completed at
`24a0ff299fecfa6cb70fd8f425945b2f13e284c9`. Exact-tag revalidation and the separate
compare-and-swap `v0` promotion then passed, so the moving alias now resolves to `v0.5.2` at the
same commit.

Action release `v0.6.0` adds the opt-in SHA-bound pre-merge review gate accepted by ADR 0057. It
also carries compatible input-validation, provider-resolution, output-rendering, and
performance-regression hardening accumulated after `v0.5.2`. Existing dry-run, propose, commit,
stage-draft, and promote-draft modes remain compatible. Immutable release and Marketplace
publication completed at commit `97398d030aaddf9568210181dda93031fd800584` with release record
<https://github.com/0disoft/clarissimi/issues/21>. Exact-SHA hosted CI run `29892070069`, candidate
live-provider run `29892171054`, external dry-run run `29892197714`, full-write run `29892220684`,
and orphan audit run `29892261189` passed before publication. Exact-tag revalidation then passed in
live-provider run `29892358683`, external dry-run run `29892385041`, full-write run `29892410570`,
and orphan audit run `29892451172`. Marketplace verification confirmed `v0.6.0` as `Latest` and
rendered `0disoft/clarissimi@v0.6.0`.

The compare-and-swap `v0` promotion moved the lightweight alias from
`24a0ff299fecfa6cb70fd8f425945b2f13e284c9` to
`97398d030aaddf9568210181dda93031fd800584`. Alias-bound live-provider run `29892969685`, external
dry-run run `29892996325`, full-write run `29893023855`, and orphan audit run `29893077391` passed,
so the moving alias remains at immutable release `v0.6.0`.

Patch release `v0.6.1` adds one-based physical JSONL parse diagnostics and documents the
executable `clarissimi.config.ts` trust boundary. It changes no Action input name, default,
permission, write authority, persisted schema, or provider behavior. Immutable release and
Marketplace publication completed at `2def5c4b6630c26ca19245984c3d1eba033e7e5b` with release record
<https://github.com/0disoft/clarissimi/issues/22>. Candidate runs `30206485102`, `30206543241`,
`30206566437`, `30206585049`, and `30206619301` passed. Exact-tag runs `30206671145`,
`30206690098`, `30206713320`, and `30206749183` then passed. The compare-and-swap `v0` promotion
moved from `97398d030aaddf9568210181dda93031fd800584` to the release SHA; alias-bound runs
`30206900863`, `30206921313`, `30206940168`, and `30206978376` passed. The same source publishes
standalone CLI `clarissimi@0.1.2` under the independent npm release contract above.

Patch release candidate `v0.6.2` carries the accumulated proposal-branch isolation, canonical
contributor-record validation, deterministic contributor identity, race-safe draft writes, and
provider-result redaction fixes from `main`. It preserves existing v1 ledgers by normalizing valid
historic UTC-second timestamps to canonical millisecond form during rebuilds. It also includes behavior-preserving Action module
extractions and the refreshed tracked runtime bundle. Action inputs, permissions, defaults,
persisted schemas, and maintainer approval authority remain compatible. The independently
versioned npm CLI stays at `clarissimi@0.1.2`; the unreleased `render-page` command is not part of
this Action publication. Publication remains conditional on exact-SHA local, hosted, live-provider,
external dry-run, full-write, orphan-audit, post-tag, Marketplace, and moving-alias validation.

The first post-tag full-write run `29324962538` had one Ubuntu job fail while GitHub returned its
`Unicorn!` timeout HTML during draft PR creation. macOS and Windows passed, cleanup ran, and orphan
audit run `29325038208` found no residue. A complete new-correlation post-tag validation then passed
on all three runners; the failed attempt is retained as a transient GitHub API reliability signal,
not erased or counted as the final release result.

Action `v0.7.0` is published. It shipped the approved-draft, public-output, reviewer-permission, and
claim-to-evidence safeguards accumulated after `v0.6.2` and keeps Action inputs, permissions,
defaults, and readable v1 ledgers compatible. The standalone CLI version is independent.

Action `v1.0.0` is the published stable release authorized by ADR 0055 and ADR 0062 for the
proposal-isolation, reviewed-branch, input/output-collision, atomic-write, and diagnostics fixes
accumulated after `v0.7.0`. It keeps Action inputs, permissions, defaults, modes, and readable v1
ledgers compatible. The prepared consumer documents, Action guide, security policy, release notes,
and implementation tracker identify `v1.0.0`. Exact-source and immutable-tag CI, hosted
live-provider, external dry-run, full-write, cleanup, and orphan-audit checks passed for
`c4f14a40b812f881cca886c924fae041e92dea3e`, and Marketplace identifies it as `Latest`.
The standalone CLI `clarissimi@1.0.0` is published separately under ADR 0062.

## Stable 1.0.0 Publication Record

- Completed: 2026-10-10. Action `v1.0.0`, moving `v1`, and npm `clarissimi@1.0.0` are public.
- Release source: `c4f14a40b812f881cca886c924fae041e92dea3e`.
- GitHub release: https://github.com/0disoft/clarissimi/releases/tag/v1.0.0.
- Release evidence: https://github.com/0disoft/clarissimi/issues/26.
- Marketplace verification: `v1.0.0` is `Latest` and renders the matching Action reference.
- Hosted CI: `923` tests passed, with documentation, format, lint, migration, benchmarks, package, and smoke gates.

| Validation                      | Source candidate | Immutable tag | Moving alias  |
| ------------------------------- | ---------------- | ------------- | ------------- |
| Hosted CI                       | `38040670774`    | `38040670774` | `38040670774` |
| Live provider                   | `38040732036`    | `38041029547` | `38041506657` |
| External dry-run                | `38040755760`    | `38041048651` | `38041527414` |
| External full-write and cleanup | `38040789320`    | `38041080032` | `38041581379` |
| Orphan audit                    | `38040864602`    | `38041159989` | `38041679206` |

- External dry-run and full-write checks passed on Ubuntu, macOS, and Windows. Both tag and alias
  resolve to the release source. Final audits found no reserved smoke residue.
- The first alias attempt rolled back after external run `38041252941` rejected `v1` in its old
  `v0`-only harness guard. Integration-lab commit `2266f9707fc712464a3fcd46d38b4c7024eec241`
  added `v1` while requiring an exact expected SHA for both aliases; the final alias checks above passed.
- Existing `v0` remains at `fed30422f548f70791a6481bec33232bfa7ba2e3`.
- npm OIDC stage run: https://github.com/0disoft/clarissimi/actions/runs/38040760996.
- npm stage: `8bb89000-37e6-4053-91bf-ab31d1ac5814`, approved by the maintainer with proof of presence.
- Public npm `latest`: `1.0.0`; four-file tarball shasum
  `cd098afcdc64d807a1a49e98c62093494db38047` matches the staged package.
- Exact registry installation in an empty consumer, executable help, synthetic fixture dry-run,
  and npm signature/provenance audit passed. No workspace package was published.

Current promotion validation record:

- `v0.5.2` exact-tag hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29557974573>
- `v0.5.2` exact-tag live provider: <https://github.com/0disoft/clarissimi/actions/runs/29739420082>
- `v0.5.2` exact-tag dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29739454754>
- `v0.5.2` exact-tag full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29739488470>
- `v0.5.2` exact-tag orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29739568356>
- `v0.5.2` promotion-contract hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29739256731>
- live provider through `v0`: <https://github.com/0disoft/clarissimi/actions/runs/29739690727>
- external `v0` dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29739720874>
- external `v0` full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29739754233>
- external `v0` orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29739803102>

Previous `v0.5.0` promotion validation record:

- `v0.5.0` candidate hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29488976370>
- `v0.5.0` candidate live provider: <https://github.com/0disoft/clarissimi/actions/runs/29489078798>
- `v0.5.0` candidate dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29489110673>
- `v0.5.0` candidate full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29489143246>
- `v0.5.0` candidate orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29489205643>
- `v0.5.0` exact-tag live provider: <https://github.com/0disoft/clarissimi/actions/runs/29489319207>
- `v0.5.0` exact-tag dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29489350435>
- `v0.5.0` exact-tag full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29489384556>
- `v0.5.0` exact-tag orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29489456245>
- `v0.5.0` promotion-contract hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29489876636>
- live provider through `v0.5.0`: <https://github.com/0disoft/clarissimi/actions/runs/29489977500>
- external `v0` dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29490006463>
- external `v0` full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29490039021>
- external `v0` orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29490102887>

Previous `v0.4.0` promotion validation record:

- candidate hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29470945759>
- candidate live provider: <https://github.com/0disoft/clarissimi/actions/runs/29471023007>
- candidate dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29471043635>
- candidate full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29471063747>
- candidate orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29471107960>
- exact-tag post-tag live provider: <https://github.com/0disoft/clarissimi/actions/runs/29471208632>
- exact-tag post-tag dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29471231693>
- exact-tag post-tag full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29471254832>
- exact-tag post-tag orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29471295960>
- promotion-contract hosted CI: <https://github.com/0disoft/clarissimi/actions/runs/29471814699>
- live provider through `v0.4.0`: <https://github.com/0disoft/clarissimi/actions/runs/29471890374>
- external `v0` dry-run matrix: <https://github.com/0disoft/integration-lab/actions/runs/29471908883>
- external `v0` full-write matrix and cleanup: <https://github.com/0disoft/integration-lab/actions/runs/29471939207>
- external `v0` orphan audit: <https://github.com/0disoft/integration-lab/actions/runs/29471977337>

In maintainer-facing summaries, use **result** for a pass/fail outcome and **validation record** for
the SHA, run IDs, timestamps, and URLs that support it. Keep **evidence** only where it is already a
domain or compatibility term, such as repository evidence, `evidence-id`, release evidence issue
titles, and existing script names.

- Marketplace rollback: clear the Marketplace setting without deleting or moving the immutable tag.
- Code rollback: publish a corrective immutable release and move `v0` only after verification.

## First Action Release Procedure

1. Run the local validation and hygiene gates against the final candidate checkout.
2. Push the candidate commit to `main` and confirm hosted CI for that exact SHA.
3. Run hosted live-provider smoke for the same SHA and external dry-run plus full-write consumer
   smoke for the exact candidate SHA or release tag.
4. Create an external release evidence issue that identifies release type `versioned-action-tag`,
   release version `v0.1.0`, ADR 0031, all four run URLs, and the candidate SHA.
5. Create immutable tag `v0.1.0` at that SHA and create a GitHub pre-release linked to the evidence
   issue. The first release does not create `v0`; later promotion follows ADR 0034.
6. Verify the remote tag target, GitHub Release metadata, and a hosted live-provider smoke run using
   ref `v0.1.0`.

If validation fails before publication, do not create the tag. If a defect is found after
publication, keep `v0.1.0` immutable and publish a corrective patch tag such as `v0.1.1`. Delete or
replace the published tag only for an urgent security or supply-chain incident, after documenting
the old SHA, replacement SHA, user impact, and recovery path in a public issue.

For releases after `v0.1.0`, regenerate `action-dist/index.js` before candidate validation and
verify it with `pnpm run bundle:action:check`. The immutable `v0.1.0` tag keeps its original
consumer-time install and build behavior; do not move it to adopt the bundle.

After the versioned evidence issue exists for the exact candidate SHA, publish the selected
immutable tag and GitHub release with the repository-owned publisher:

```powershell
pnpm run publish-action-release -- --version <v0.x.y|v1.x.y> --sha <candidate-sha>
```

The publisher requires a clean worktree, one exact matching release evidence issue, and a remote
candidate commit. It refuses mismatched existing tags, creates only an annotated immutable tag,
verifies the requested prerelease or stable GitHub Release kind and resolved tag commit, and closes
the completed evidence issue.
If tag publication succeeds but release creation fails, rerun the same command; it accepts only the
same immutable tag target and continues the missing release step.

## Stable v1 Release Procedure

1. Update root onboarding, the Action guide, and `SECURITY.md` at the final candidate SHA so their
   immutable consumer reference is `0disoft/clarissimi@v1.0.0` and no stale immutable reference
   remains.
2. Run every local and exact-SHA hosted gate, then collect versioned Action validation results with
   release version `v1.0.0` and the candidate SHA as the pre-tag external ref.
3. Publish `v1.0.0` only as a stable, non-prerelease release:

   ```powershell
   pnpm run publish-action-release -- --version v1.0.0 --sha <candidate-sha> --release-kind stable
   ```

4. Repeat live-provider, external dry-run, full-write, cleanup, orphan-audit, and Marketplace checks
   against the immutable `v1.0.0` tag.
5. Promote alias `v1` only after those results pass:

   ```powershell
   pnpm run promote-action-major-alias -- --release-version v1.0.0 --sha <candidate-sha>
   ```

The tools derive `v1` from the release major, reject an explicit mismatched alias, and roll a newly
created alias back to absence if post-promotion verification fails. They do not move or delete
`v0`, any immutable tag, or persisted ledger data.

## Major Alias Promotion

Promote `v0` only after the selected immutable version tag and non-draft GitHub Release exist and
all versioned-release evidence is complete:

```powershell
pnpm run promote-action-major-alias -- --release-version <v0.x.y|v1.x.y> --sha <commit-sha>
```

The repository-owned promoter performs the following steps as one fail-closed operation:

1. Record the current remote `v0` SHA, or record that the alias does not exist.
2. Select the target immutable `v0.x.y` tag and resolve its peeled commit SHA. Do not infer the
   target from the newest available tag.
3. Create `v0`, or move it with a compare-and-swap lease that expects the recorded old SHA.
4. Run
   `pnpm run verify-action-major-tag -- --release-version <v0.x.y> --sha <commit-sha>`.
5. Run external dry-run and full-write smoke with `clarissimi-ref=v0` and the same
   `expected-sha=<commit-sha>` on Ubuntu, macOS, and Windows.
6. Run the read-only orphan audit after full-write cleanup.

If any post-promotion check fails, restore `v0` to the recorded old SHA with a lease. If this was
the first alias creation, delete only `v0`. Never move or delete the immutable patch tag as an alias
rollback. Consumers that need reproducible dependency review should pin the patch tag or commit SHA.
The promoter is idempotent: when `v0` already identifies the selected commit, it skips the ref write
but repeats every verification and hosted evidence gate.

## Hosted Live Provider Smoke

Run non-credentialed release gates before any provider token is used:

```powershell
pnpm run release-readiness
```

This command checks documentation links, release-critical package script registration, package and
script test-glob registration, the workspace package glob, workspace package manifest identity,
the blocked root and workspace package publication policy, public product-positioning guardrails,
workspace package publish surface, release policy document Action-release coverage, release tool
availability, package ownership table coverage, internal workspace dependency graph, package
publication metadata, TypeScript project-reference build graph, recorded dry-run and write-mode
dogfood evidence, repository-wide `format` and migration compatibility gates, CI
runtime and release-tool pin drift,
rollback procedure coverage, `ssealed doctor`, workflow `actionlint`, YAML parsing with `yq`,
Action manifest contract drift, hosted CI workflow contract drift, dogfood workflow contract drift,
hosted live-provider workflow trigger, permission, preflight, runtime, and command drift,
`git diff --check`, tracked generated-output drift, and a high-risk secret pattern scan. It does
not call live providers and does not replace the credentialed smoke gates below.

After local gates and after the release candidate commit is pushed, confirm hosted CI for that
exact commit:

```powershell
pnpm run hosted-ci-validation
```

The hosted CI validation helper uses `gh run list` to find the `CI` workflow run for the selected
commit and uses `gh run watch` when the run is still queued or in progress. It defaults to the
current local `HEAD`, `0disoft/clarissimi`, `main`, and workflow `CI`; pass `--sha`, `--repo`,
`--branch`, or `--workflow` only when validating a different release candidate.

After hosted CI passes, exercise the Action from a separate consumer repository. Omit the option to
test the current Clarissimi `HEAD` SHA, pass an immutable release tag, or test `v0` with the exact
expected commit SHA:

```powershell
pnpm run hosted-external-consumer-smoke
pnpm run hosted-external-consumer-smoke -- --clarissimi-ref v0.1.1
pnpm run hosted-external-consumer-smoke -- --clarissimi-ref v0 --expected-sha <commit-sha>
```

The helper rejects moving Clarissimi refs other than `v0`; that alias requires `--expected-sha`.
It dispatches `clarissimi.yml` in the private `0disoft/integration-lab` repository and watches the
resulting workflow to completion. The consumer workflow checks the resolved Action commit before
invoking the local Action path, so this gate detects alias drift, consumer checkout, bundle startup,
and input-contract failures that Clarissimi's same-repository dogfood cannot expose. It uses the
maintainer's authenticated `gh` session and does not read provider secrets.

After `CLARISSIMI_PROVIDER_TOKEN` is configured as a repository secret, run the manual hosted smoke
from a maintainer shell without printing the token value:

```powershell
pnpm run hosted-live-provider-smoke -- --model gpt-6.1-terra
```

To configure the repository secret from an existing maintainer-owned environment variable without
printing the token, use standard input rather than putting the secret value in the command text:

```powershell
$env:OPENAI_API_KEY | gh secret set CLARISSIMI_PROVIDER_TOKEN --repo 0disoft/clarissimi --app actions
```

Use the same pattern with another maintainer-owned provider environment variable when testing a
gateway provider. After setting or rotating the secret, confirm only the secret name is visible:

```powershell
gh secret list --repo 0disoft/clarissimi --app actions --json name,updatedAt
```

For OpenAI-compatible gateway providers that need an endpoint or thinking-mode override, pass those
as script options instead of editing repository files:

```powershell
pnpm run hosted-live-provider-smoke -- --model minimax-m3 --endpoint <chat-completions-url> --thinking disabled
```

The script verifies that the repository secret name exists, dispatches
`.github/workflows/clarissimi-live-provider-smoke.yml`, finds the matching run for the selected
ref, and watches it to completion. It validates a non-empty model, an HTTPS endpoint when provided,
the supported thinking-mode value, repository name, and ref before reading repository secret
metadata or dispatching the workflow. The workflow repeats provider input validation before
checkout, dependency installation, build work, or provider calls. It never reads or prints the
provider token value. If a maintainer needs to run the underlying commands manually, use
`gh workflow run` followed by `gh run list` and `gh run watch` with the same workflow, model,
endpoint, and thinking inputs.

Keep recent passed workflow evidence in this document so release readiness does not silently drift.
For the final release candidate, capture the exact hosted CI, external consumer, and hosted
live-provider run URLs in the release PR, release issue, or GitHub release notes after the final
candidate commit is pushed.
Do not make an evidence-only commit after final candidate validation just to chase the candidate
SHA; that commit would create a new candidate and stale the evidence again.
Use `docs/ops/release-candidate-evidence.md` as the copyable evidence checklist for that external
release record.

Recent hosted live-provider evidence: `Clarissimi live provider smoke` workflow run
`29052452214` passed on `2026-07-09T21:45:58Z` for validated source commit
`eaf22e44f5ef87391a16cf5a6597395826f05b7d` on `main` using repository secret
`CLARISSIMI_PROVIDER_TOKEN` and dispatch input `CLARISSIMI_PROVIDER_MODEL=gpt-4.1-mini`.
Run URL: `https://github.com/0disoft/clarissimi/actions/runs/29052452214`.
Refresh this evidence with
`pnpm run hosted-live-provider-smoke -- --model <provider-model>` for the exact
release-candidate commit before public package publication or a versioned Action tag, then attach
the final run URL outside the repository commit if updating this document would change the
candidate SHA.

Recent external consumer evidence: `Clarissimi external consumer` workflow run `29083278366`
passed in `0disoft/integration-lab` for immutable tag `v0.1.1` on Ubuntu, macOS, and Windows.
Full-write matrix run `29084798439` then passed stage, approval, promotion, recognition verification,
and cleanup on all three runners without mutating `main`. Read-only orphan audit run `29084888305`
confirmed no run-specific pull request or branch residue remained.
Run URLs: `https://github.com/0disoft/integration-lab/actions/runs/29083278366`,
`https://github.com/0disoft/integration-lab/actions/runs/29084798439`, and
`https://github.com/0disoft/integration-lab/actions/runs/29084888305`.
Refresh this evidence with
`pnpm run hosted-external-consumer-smoke -- --clarissimi-ref <tag-or-sha>` for the exact immutable
release candidate, then attach the final run URL outside the repository commit if updating this
document would change the candidate SHA.
`pnpm run release-candidate-evidence-issue` requires `--external-run <run-id>` and
`--external-write-run <run-id>`. It verifies that both workflow display titles name the exact ref
and that every full-write runner and required cleanup step succeeded before it creates or prints
evidence.

Maintainers can collect the complete hosted evidence set and render the issue body with
`pnpm run release-candidate-evidence-orchestrator -- --provider-model <provider-model>`. This
defaults to an issue preview; `--create-issue` is required for GitHub issue creation. Preview mode
still dispatches the credentialed, external dry-run, full-write, and orphan-audit workflows.
When revalidating a previously published immutable tag after `main` has advanced, pin all three
revision inputs to one commit: `--sha <commit-sha> --external-ref <v0.x.y> --live-ref <v0.x.y>`.
The orchestrator resolves both refs before dispatch and rejects either one when it does not identify
the requested SHA. Omitting `--live-ref` intentionally preserves the current-candidate default of
running the live-provider workflow from `main`; major-alias validation defaults it to the selected
immutable release tag. Hosted CI lookup uses GitHub CLI's exact `--commit` filter, so historical
revalidation does not depend on the candidate remaining within the newest workflow-run page.
When a watched run fails, the orchestrator distinguishes workflow execution failures from GitHub
Actions runner admission failures. It reports an admission failure only when all jobs report
`runner_id` as zero or unassigned, every job has zero steps, and a check-run annotation names an
Actions billing, payment, spending-limit, or included-minutes restriction. For a full-write run
that meets all of those conditions, the orphan audit is not dispatched because no full-write or
cleanup step could have changed repository state; the release gate still fails and the maintainer
must wait for included minutes to reset or resolve GitHub Billing & plans before retrying. If job
or annotation inspection is unavailable, any step ran, or the annotation does not identify that
restriction, the failure remains a normal workflow failure and the orphan audit still runs.
If the full-write run leaves integration-lab residue, preview the bounded recovery set with
`pnpm run release-evidence-cleanup -- --run-id <full-write-run-id>`. Apply cleanup only after
reviewing that output, then rerun the read-only orphan audit.

## Owners

- Primary owner: Repository maintainers
- Backup owner: UNASSIGNED
- Escalation path: GitHub issues or maintainer-owned repository discussion

## Validation

- Required validation names: `docs`, `release-readiness`, `lint`, `format`, `migration-check`, `smoke`, `check`, `contract`
- Release status: immutable `v0.x.y` Action tags are allowed by ADR 0044, moving major alias `v0`
  is allowed by ADR 0034 after exact-SHA verification, and free root Action Marketplace publication
  is allowed by ADR 0045; ADR 0055 defines but does not yet authorize publication of stable
  `v1.0.0`; workspace packages remain private, and standalone CLI publication follows ADR 0056
- Recent hosted CI validation evidence: `CI` workflow run `29052254866` passed on
  `2026-07-09T21:42:23Z` for validated source commit
  `eaf22e44f5ef87391a16cf5a6597395826f05b7d` on `main` and validated `docs`,
  `release-readiness`, `lint`, `smoke`, `check`, and `contract`. Run URL:
  `https://github.com/0disoft/clarissimi/actions/runs/29052254866`. Refresh this evidence with
  `pnpm run hosted-ci-validation` for the exact release-candidate commit before public package
  publication or a versioned Action tag; attach the final run URL outside the repository commit if
  updating this document would change the candidate SHA.
- Current dry-run dogfood evidence: `Clarissimi dry run` workflow run `29031384775` passed on
  `2026-07-09T15:54:58Z` at `77f3fcbbeb25e3338ee2a4bba3c8efbfc46e5cfb` and exercised the
  summary artifact validation path. Run URL:
  `https://github.com/0disoft/clarissimi/actions/runs/29031384775`.
- Current dogfood evidence: `Clarissimi propose fixture` workflow run
  `29027800039` passed on `2026-07-09T15:02:15Z` and updated proposal pull request
  `https://github.com/0disoft/clarissimi/pull/1`. Run URL:
  `https://github.com/0disoft/clarissimi/actions/runs/29027800039`. Fixture-only cleanup:
  pull request `#1` was closed after evidence capture, and branch
  `clarissimi/recognition/merged_pull_request-42` was deleted because `sample/project` fixture data
  is not intended to merge into the real repository ledger.
- Current draft dogfood evidence: `Clarissimi stage draft fixture` workflow run
  `29027802451` passed on `2026-07-09T15:02:10Z` and updated draft review pull request
  `https://github.com/0disoft/clarissimi/pull/2`. Run URL:
  `https://github.com/0disoft/clarissimi/actions/runs/29027802451`. Fixture-only cleanup:
  pull request `#2` was closed after evidence capture, and branch
  `clarissimi/drafts/merged_pull_request-42` was deleted because staged `sample/project` draft data
  is not intended to merge into the real repository draft inbox.
- Current live-provider evidence: local `pnpm run live-provider-smoke` passed on `2026-07-09`
  using maintainer-owned provider credentials and `CLARISSIMI_PROVIDER_MODEL=gpt-4.1-mini`.
- Current OpenCode Go evidence: local `pnpm run live-provider-smoke` passed on `2026-07-09`
  using maintainer-owned provider credentials, `CLARISSIMI_PROVIDER_MODEL=minimax-m3`, the OpenCode
  Go chat completions endpoint, and `CLARISSIMI_PROVIDER_THINKING=disabled`.
- Current UMANS evidence: local `pnpm run live-provider-smoke` passed on `2026-07-09` using
  maintainer-owned provider credentials, `CLARISSIMI_PROVIDER_MODEL=umans-glm-5.2`, and the UMANS
  OpenAI-compatible chat completions endpoint.
- Recent hosted live-provider evidence: `Clarissimi live provider smoke` workflow run
  `29052452214` passed on `2026-07-09T21:45:58Z` for validated source commit
  `eaf22e44f5ef87391a16cf5a6597395826f05b7d` on `main` using repository secret
  `CLARISSIMI_PROVIDER_TOKEN` and dispatch input `CLARISSIMI_PROVIDER_MODEL=gpt-4.1-mini`.
  Run URL: `https://github.com/0disoft/clarissimi/actions/runs/29052452214`. Refresh this evidence
  with `pnpm run hosted-live-provider-smoke -- --model <provider-model>` for the exact
  release-candidate commit before public package publication or a versioned Action tag; attach the
  final run URL outside the repository commit if updating this document would change the candidate
  SHA.
