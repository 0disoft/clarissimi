# Backup and Restore

- Status: Draft

## Operational Contract

Focus on restore, including restore owner, schedule, test cadence, RTO, RPO, integrity checks, and partial restore behavior.

Clarissimi has no external database in the MVP. Backup and restore are Git-based:

- canonical approved ledger: `.clarissimi/contributions.jsonl`
- derived public files: `.clarissimi/contributors.json`, `CONTRIBUTORS.md`, static data, and any
  explicitly generated contributor page
- review inbox files: `.clarissimi/drafts/*.json`
- operational evidence: GitHub workflow runs and proposal pull requests

Restore expectations:

- Restore canonical ledger records from Git history or a reviewed revert commit.
- Rebuild derived outputs with `clarissimi rebuild --out-dir .` after ledger restoration.
- Regenerate an optional contributor page with `clarissimi render-page --out-dir <path>`.
- Delete or close unsafe proposal branches and pull requests rather than treating them as backups.
- Do not restore raw provider responses, raw diffs, or draft provenance into public output files.

RTO and RPO are repository-scoped:

- RTO: one maintainer session to revert or close unsafe recognition state.
- RPO: last pushed Git commit for canonical repository files.
- Partial restore: restore the ledger first, then rebuild derived files.

After a lock timeout, inspect the sibling `<ledger>.lock` file and confirm whether a Clarissimi
writer is still active. New locks record a PID and acquisition time; old or interrupted locks may
be empty. Do not remove a lock based only on age or PID because processes can overlap and PIDs can
be reused. Once a maintainer has independently confirmed that no writer owns the lock, remove the
stale file, validate the canonical ledger, run `rebuild --out-dir . --check`, and regenerate derived
outputs from the ledger if the check reports drift.
When `--ledger` names an alias, inspect the lock beside the resolved canonical ledger path.

For resumable live drafting, the same writer checks apply to a sibling `<progress>.lock`. After
confirming the progress writer has stopped and clearing a stale lock, resume with the original
PR selection and options. If a draft file conflicts with its receipt, preserve the conflicting
file and restore the original staged bytes before resuming. A ready draft can be written from the
saved progress once the conflicting filename is clear. A provider call marked as started may
already have been billed and can be retried only with explicit CLI intent.

Integrity checks after restore:

- `clarissimi validate-ledger`
- `clarissimi rebuild --out-dir . --check` to detect derived output drift after restoration
- `pnpm run docs`
- `pnpm run release-readiness`
- `pnpm run lint`
- `pnpm run smoke`
- `pnpm run check`
- `pnpm run contract`
- secret scan for committed provider tokens, GitHub tokens, private keys, and environment files

## Owners

- Primary owner: Repository maintainers
- Backup owner: UNASSIGNED
- Escalation path: GitHub issues or maintainer-owned repository discussion

## Validation

- Required validation names: `docs`, `release-readiness`, `lint`, `format`, `migration-check`, `smoke`, `check`, `contract`
- Release status: versioned Action tags are allowed by ADR 0031 after release gates pass; workspace
  packages remain private, and standalone CLI publication follows the manual ADR 0056 gates.
- Recent hosted live-provider evidence is recorded in `docs/ops/release.md`; refresh it with
  `pnpm run hosted-live-provider-smoke -- --model <provider-model>` for the exact
  release-candidate commit before publication or versioned Action tags.
