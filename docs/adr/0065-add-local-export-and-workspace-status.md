# ADR 0065: Add All Contributors Export and Local Workspace Status

- Status: Accepted
- Date: 2026-12-06
- Owner: Repository maintainers

## Decision

`export-all-contributors` reads an approved v1 ledger and optionally an existing GitHub All
Contributors configuration. It creates a separate JSON proposal exclusively. The renderer maps
explicit assessment categories, lists unmapped categories, and preserves existing entries and
configuration fields. Matching existing accounts uses case-insensitive logins because the target
format has no GitHub account ID field. An ambiguous login or repository selection fails closed.
The export performs no GitHub lookups and does not edit the source configuration, README, or ledger.

`workspace-status` inspects explicitly selected local directories sequentially. It reads the
existing ledger and the default Clarissimi configuration, compares the three standard derived
files with the rebuild planner, and checks the standard draft inbox using the batch-review rules.
The versioned `clarissimi.workspace-status/v1` report gives each directory its own findings and
next actions. JSON configuration can be checked without execution. A TypeScript config blocks
comparison in this command and is left to the existing single-repository CLI. Status is a
read-only point-in-time observation and creates no locks, manifests, or repaired outputs.

## Ownership and compatibility

CLI owns filesystem reads, exclusive creation, and status orchestration. Renderers own the
All Contributors mapping and merge. The new report has no migration or write path into the existing
ledger. Existing CLI commands, JSON output, Action entry points, approval, and schemas retain
their current contracts. The ledger remains a single JSONL file.
