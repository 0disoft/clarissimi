# ADR 0068: Plan Release Recognition and Render Thanks

- Status: Accepted
- Date: 2026-12-06
- Owner: Repository maintainers

## Decision

A `clarissimi.release-scope/v1` file lists local directories and their explicit GitHub repository
names. For `release-plan` it also lists merged PR numbers. Planning uses the bounded candidate-only
collector and checks the canonical ledger and standard inbox against the existing contribution
identity. The plan reports recorded, pending review, unrecorded, and unknown identities with local
inspection and GitHub coverage. Planning optionally saves a separate local JSON report.

Selection tokens bind an eligible identity to its repository, local checkout, and observed source.
Reviewer and reporter tokens also bind the observed candidate evidence. Explicit selection stages
one local repository per invocation. The CLI checks the selected PRs and local state again before
staging. It uses the existing deterministic candidate draft, or the existing live recognition
provider for a selected PR author. The CLI rechecks the ledger and inbox under the ledger lock
before exclusive draft creation. These drafts use the existing review and approval workflow.

`release-notes` reads approved ledger records from the explicit repositories and a UTC merge-date
range. It writes local Markdown or JSON grouped by contribution type and reports undated records
separately. The notes render the approved public wording and checked evidence links.

## Ownership and compatibility

The CLI owns local scope, planning, and staging orchestration. GitHub owns bounded candidate
collection. Renderers own ledger identity lookup and public release notes rendering. Scope and
plan documents are versioned independently of the existing ledger, review, Action, and CLI
contracts. A discarded plan or notes file can be regenerated from the same scope and current
inputs. Existing approval and import commands still control publication.
