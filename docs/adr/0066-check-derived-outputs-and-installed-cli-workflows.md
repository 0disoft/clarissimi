# ADR 0066: Check Derived Outputs and Installed CLI Workflows

- Status: Accepted
- Date: 2026-12-06
- Owner: Repository maintainers

## Decision

Compare the existing three derived files without serializing a canonical ledger copy when the
selected ledger and output ledger refer to the same file. Workspace status and rebuild checks
share this comparison. A rebuild check with a separate destination still compares the copied
ledger. Write planners, ledger locks, output bytes, and existing exit meanings are preserved.

`workspace-status --consistent` observes the ledger, default configuration, derived files, and
canonical ledger lock before and after the comparison. It retries once when a write is visible
and reports an unstable comparison if the second observation still changes or sees the lock.
This is a read-only observation. It does not acquire a lock or guarantee an atomic snapshot.
Draft counts are inspected independently. The default workspace report keeps its existing shape.

Standalone package verification runs the candidate staging, HTML review, approval, All
Contributors export, and workspace checks from the installed tarball against offline fixtures.
The verifier can also use an explicitly supplied installed CLI 1.1.0 to check both directions of
v1 manifest compatibility. The existing release gates govern publication separately for the
Action and CLI.
