# CLI Configuration

- Status: Draft
- Repository Type: cli-tool

## Source of Truth

- Product behavior: `docs/product/02-spec.md`
- Schema ownership: `packages/schemas`
- Redaction boundary: `docs/adr/0006-redaction-before-provider.md`
- Provider boundary: `docs/adr/0007-provider-adapter-boundary.md`
- Config schema boundary: `docs/adr/0025-centralize-config-schema-validation.md`
- TypeScript config loader boundary: `docs/adr/0028-add-native-typescript-config-loading.md`

## Supported Config Files

Clarissimi should support:

- `clarissimi.config.ts`
- `.clarissimi/config.json`

The current implementation loads either supported file. Default discovery checks
`clarissimi.config.ts` and `.clarissimi/config.json`; if both exist, the CLI fails closed and
requires `--config <path>` so migration between formats is explicit.

`packages/schemas` validates supported config values. The CLI owns file loading and precedence.

When a CLI or GitHub Action configuration contains an unsupported enum value, the resulting
error identifies the offending field and lists the allowed values drawn from the shared schema,
without echoing the rejected value back to the caller. The set of supported values and all
existing error codes remain unchanged.

Current precedence is:

1. explicit CLI flags
2. explicit `--config <path>` or the single discovered config file
3. package defaults

The current config object supports:

- `provider`: `fake` or `openai-compatible`
- `providerModel`: model name for `openai-compatible`
- `providerEndpoint`: optional OpenAI-compatible chat completions endpoint
- `providerEndpointTrust`: `public` or `private-network`, default `public`; public endpoints require
  credential-free HTTPS, public-only DNS answers, connection pinning, and a final endpoint that does
  not require an HTTP redirect
- `providerThinking`: optional OpenAI-compatible thinking mode; currently only `disabled`
- `mode`: `dry-run`, `propose`, or `commit` as schema-recognized output mode values
- `markdownSummary`: `none`, `table`, or `gallery`; `table` adds compact counts and `gallery` adds
  stable-id GitHub avatars before the existing detailed `CONTRIBUTORS.md` sections
- `includeAutomationContributors`: optional boolean; defaults to `true` and controls whether
  approved `bot` and `ai_agent` identities appear in derived contributor displays

The default OpenAI endpoint uses strict structured output for the draft shape with
`gpt-6.1-terra` and `gpt-4.1-mini`.
The provider selects evidence indexes for each public field; Clarissimi copies the exact field text
into the reviewable claim map. Other compatible endpoints retain JSON mode. All responses still pass
the same evidence and approval validators before a draft is accepted.

TypeScript config files must be named `clarissimi.config.ts` and must export a default config
object. They are loaded through the Node.js 24 runtime rather than a third-party loader dependency.

`recognize` currently supports only `dry-run`; a config value such as `mode: "propose"` or
`mode: "commit"` is parsed but rejected by that command before provider calls. The current
implemented write paths are owned by the GitHub Action `propose` and `stage-draft` modes. Direct
`commit` writes remain reserved for a future explicit write-mode decision.

`recognize`, `import-draft`, and `rebuild` accept `--markdown-summary none|table|gallery` as an explicit
override. The default `none` value preserves the detailed-only Markdown layout.
They also accept `--exclude-automation-contributors` as a display-only opt-out. The flag never
removes approved records from `.clarissimi/contributions.jsonl`.

## Expected Configuration Areas

- provider selection
- provider model
- output mode: `dry-run`, `propose`, and future direct-write `commit`
- confidence threshold
- contribution type policy
- impact-level policy
- opt-out contributors
- linked issue author recognition policy
- redaction options
- renderer targets

## Sensitive Values

Provider API keys and GitHub tokens must not be stored in config files. They belong in environment
variables, local secret stores, or GitHub Actions secrets.

The CLI reads `CLARISSIMI_PROVIDER_TOKEN` only when `provider` is `openai-compatible`.
Provider thinking settings are non-secret request compatibility options and must not be used to
store provider tokens or prompt content.

## Review Blockers

- Config examples include fake tokens or real-looking secrets.
- Config allows public numeric contributor scores by default.
- Config bypasses redaction before provider calls.
- Config changes are not reflected in schemas and validation docs.
