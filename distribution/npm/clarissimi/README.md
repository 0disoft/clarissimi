# Clarissimi CLI

Clarissimi turns reviewed contribution records into auditable contributor recognition outputs.
The CLI works locally and does not require the GitHub Action runtime.

## Install

The standalone package is available from [npm](https://www.npmjs.com/package/clarissimi). Install
the latest verified release with Node.js 24 or newer:

```console
npm install --global clarissimi
clarissimi --help
```

CLI `1.27.1` can confirm release scopes from GitHub tags, resume candidate planning, and
verify acknowledgment handoffs before composing release drafts. It also supports per-draft
approval decisions and local previews of GitHub release drafts. GPT-6.1 Terra is supported
on the native OpenAI endpoint. ADR 0062 keeps existing commands, options, documented JSON keys
and types, exit meanings, config, and registered ledger versions compatible throughout the CLI
`1.x` line. Private workspace packages remain `0.0.0`.

For GitHub-native automation or source-checkout development, see the
[main project README](https://github.com/0disoft/clarissimi#readme).

Generate a single-file contributor site from an approved ledger:

```console
clarissimi render-page --out-dir docs/contributors
```

The command writes `docs/contributors/index.html`. Publishing that directory through GitHub Pages
or another static host remains repository-owned and optional.

## Safety boundary

Clarissimi keeps approved contribution records in repository-owned files. Live GitHub collection
and provider-backed draft generation require explicit configuration and credentials. Run
`clarissimi --help` for commands and flags; never place provider tokens in committed config files.

## License

Apache-2.0
