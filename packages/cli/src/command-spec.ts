import {
  CONFIG_MARKDOWN_SUMMARIES,
  CONFIG_PROVIDER_ENDPOINT_TRUST_VALUES,
  CONFIG_PROVIDER_THINKING_VALUES,
  CONFIG_PROVIDERS,
} from "@clarissimi/schemas";

export const SUPPORTED_COMPLETION_SHELLS = ["bash", "zsh", "fish", "powershell"] as const;

export type CompletionShell = (typeof SUPPORTED_COMPLETION_SHELLS)[number];

export interface CliFlagSpec {
  readonly name: string;
  readonly description: string;
  readonly valueLabel?: string;
  readonly values?: readonly string[];
  readonly repeatable?: true;
}

export interface CliPositionalSpec {
  readonly name: string;
  readonly description: string;
  readonly values: readonly string[];
}

export interface CliCommandSpec {
  readonly name: string;
  readonly description: string;
  readonly usage: string;
  readonly additionalUsage?: string;
  readonly flags: readonly CliFlagSpec[];
  readonly positionals?: readonly CliPositionalSpec[];
}

const HELP_FLAG = {
  name: "help",
  description: "Show CLI help.",
} as const satisfies CliFlagSpec;

const JSON_FLAG = {
  name: "json",
  description: "Write machine-readable JSON.",
} as const satisfies CliFlagSpec;

const CONFIG_FLAG = {
  name: "config",
  description: "Use an explicit config file.",
  valueLabel: "path",
} as const satisfies CliFlagSpec;

const LEDGER_FLAG = {
  name: "ledger",
  description: "Use an explicit contribution ledger.",
  valueLabel: "path",
} as const satisfies CliFlagSpec;

const MARKDOWN_SUMMARY_FLAG = {
  name: "markdown-summary",
  description: "Select the contributor Markdown summary.",
  valueLabel: "format",
  values: CONFIG_MARKDOWN_SUMMARIES,
} as const satisfies CliFlagSpec;

const EXCLUDE_AUTOMATION_FLAG = {
  name: "exclude-automation-contributors",
  description: "Hide bot and AI-agent contributors from display outputs.",
} as const satisfies CliFlagSpec;

export const CLI_GLOBAL_FLAGS = [HELP_FLAG] as const satisfies readonly CliFlagSpec[];

export const CLI_COMMAND_SPECS: readonly CliCommandSpec[] = [
  {
    name: "help",
    description: "Show CLI help.",
    usage: "clarissimi help",
    flags: [HELP_FLAG],
  },
  {
    name: "validate-config",
    description: "Validate configuration discovery and values.",
    usage: "clarissimi validate-config [--config <path>] [--json]",
    flags: [CONFIG_FLAG, JSON_FLAG, HELP_FLAG],
  },
  {
    name: "validate-ledger",
    description: "Validate the public contribution ledger.",
    usage: "clarissimi validate-ledger [--ledger <path>] [--json]",
    flags: [LEDGER_FLAG, JSON_FLAG, HELP_FLAG],
  },
  {
    name: "recognize",
    description: "Create recognition drafts from fixtures or selected merged GitHub PRs.",
    usage:
      "clarissimi recognize (--fixture <path> | --github-fixture <path>) --mode dry-run [--config <path>] [--markdown-summary none|table|gallery] [--exclude-automation-contributors] [--provider <id>] [--provider-model <model>] [--provider-endpoint <url>] [--provider-endpoint-trust public|private-network] [--provider-thinking disabled] [--json]",
    additionalUsage:
      "clarissimi recognize (--pr <url> | --repo <owner/name> --prs <numbers>) [--mode dry-run|stage-draft] [--progress <path> [--resume [--retry-provider]] | --candidate <account-id> ...] [--config <path>] [--json]",
    flags: [
      {
        name: "pr",
        description: "Collect one merged github.com pull request URL.",
        valueLabel: "url",
      },
      {
        name: "repo",
        description: "Select a GitHub repository for --prs.",
        valueLabel: "owner/name",
      },
      {
        name: "prs",
        description: "Collect up to 25 comma-separated merged PR numbers.",
        valueLabel: "numbers",
      },
      { name: "drafts-dir", description: "Select the live stage-draft inbox.", valueLabel: "path" },
      { name: "allow-partial", description: "Allow bounded file collection and report omissions." },
      {
        name: "candidate",
        description:
          "Stage a detected reviewer or issue reporter by GitHub account ID for one PR. Repeat to select more candidates.",
        valueLabel: "account-id",
        repeatable: true,
      },
      {
        name: "progress",
        description: "Save progress for a live stage-draft batch.",
        valueLabel: "path",
      },
      { name: "resume", description: "Resume a previously saved batch with the same options." },
      {
        name: "retry-provider",
        description: "Allow another call for an uncertain provider outcome when resuming.",
      },
      {
        name: "fixture",
        description: "Read a Clarissimi evidence fixture.",
        valueLabel: "path",
      },
      {
        name: "github-fixture",
        description: "Read a GitHub merged pull request fixture.",
        valueLabel: "path",
      },
      {
        name: "mode",
        description: "Use dry-run or explicitly stage live PR drafts.",
        valueLabel: "mode",
        values: ["dry-run", "stage-draft"],
      },
      CONFIG_FLAG,
      MARKDOWN_SUMMARY_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      {
        name: "provider",
        description: "Select the contribution draft provider.",
        valueLabel: "provider",
        values: CONFIG_PROVIDERS,
      },
      {
        name: "provider-model",
        description: "Select an explicit provider model.",
        valueLabel: "model",
      },
      {
        name: "provider-endpoint",
        description: "Use an explicit provider endpoint.",
        valueLabel: "url",
      },
      {
        name: "provider-endpoint-trust",
        description: "Select the provider endpoint trust policy.",
        valueLabel: "trust",
        values: CONFIG_PROVIDER_ENDPOINT_TRUST_VALUES,
      },
      {
        name: "provider-thinking",
        description: "Select the supported provider thinking mode.",
        valueLabel: "mode",
        values: CONFIG_PROVIDER_THINKING_VALUES,
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "stage-draft",
    description: "Stage a draft for maintainer review.",
    usage: "clarissimi stage-draft --draft <path> [--drafts-dir <path>] [--json]",
    flags: [
      {
        name: "draft",
        description: "Read an assessment draft.",
        valueLabel: "path",
      },
      {
        name: "drafts-dir",
        description: "Write to an explicit draft inbox directory.",
        valueLabel: "path",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "review-drafts",
    description: "Review a hash-bound batch, then explicitly approve and import it together.",
    usage:
      "clarissimi review-drafts --review <path> [[--drafts-dir <path>] [--draft <filename> ...] | --approve [--decisions <path>] [--ledger <path>] [--out-dir <path>]] [--config <path>] [--json]",
    flags: [
      {
        name: "review",
        description: "Save or approve an exact review manifest.",
        valueLabel: "path",
      },
      {
        name: "drafts-dir",
        description: "Select an inbox when generating the review.",
        valueLabel: "path",
      },
      {
        name: "draft",
        description: "Select a JSON filename in the inbox. Repeat for up to 25 drafts.",
        valueLabel: "filename",
        repeatable: true,
      },
      { name: "approve", description: "Approve the reviewed hashes and import this batch." },
      {
        name: "decisions",
        description: "Apply a complete set of per-draft decisions with --approve.",
        valueLabel: "path",
      },
      {
        name: "out-dir",
        description: "Select derived output directory for approval.",
        valueLabel: "path",
      },
      LEDGER_FLAG,
      CONFIG_FLAG,
      MARKDOWN_SUMMARY_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "render-review",
    description: "Render a saved draft review manifest as a local HTML page.",
    usage: "clarissimi render-review --review <path> --out <path.html> [--interactive] [--json]",
    flags: [
      { name: "review", description: "Read a saved review manifest.", valueLabel: "path" },
      { name: "out", description: "Create a new local HTML file.", valueLabel: "path.html" },
      { name: "interactive", description: "Enable local filtering and decision file export." },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "approve-draft",
    description: "Approve a staged draft without importing it.",
    usage: "clarissimi approve-draft --draft <path> [--json]",
    flags: [
      {
        name: "draft",
        description: "Read and update a staged draft.",
        valueLabel: "path",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "import-draft",
    description: "Import an approved draft and rebuild outputs.",
    usage:
      "clarissimi import-draft --draft <path> [--ledger <path>] [--out-dir <path>] [--config <path>] [--markdown-summary none|table|gallery] [--exclude-automation-contributors] [--allow-legacy-approval] [--json]",
    flags: [
      {
        name: "draft",
        description: "Read an approved assessment draft.",
        valueLabel: "path",
      },
      LEDGER_FLAG,
      {
        name: "out-dir",
        description: "Write derived outputs to an explicit directory.",
        valueLabel: "path",
      },
      CONFIG_FLAG,
      MARKDOWN_SUMMARY_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      {
        name: "allow-legacy-approval",
        description: "Import an approved legacy draft without an approval snapshot.",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "rebuild",
    description: "Rebuild or check derived outputs against the public ledger.",
    usage:
      "clarissimi rebuild [--ledger <path>] [--out-dir <path>] [--check] [--config <path>] [--markdown-summary none|table|gallery] [--exclude-automation-contributors] [--json]",
    flags: [
      LEDGER_FLAG,
      {
        name: "out-dir",
        description: "Write derived outputs to an explicit directory.",
        valueLabel: "path",
      },
      {
        name: "check",
        description:
          "Compare existing outputs with the ledger without rewriting them; requires --out-dir.",
      },
      CONFIG_FLAG,
      MARKDOWN_SUMMARY_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "render-page",
    description: "Render a self-contained contributor page from the public ledger.",
    usage:
      "clarissimi render-page --out-dir <path> [--ledger <path>] [--config <path>] [--exclude-automation-contributors] [--json]",
    flags: [
      LEDGER_FLAG,
      {
        name: "out-dir",
        description: "Write the contributor page to an explicit directory.",
        valueLabel: "path",
      },
      CONFIG_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "recognize-candidates",
    description: "List merged PR reviewers and linked-issue authors or stage checked selections.",
    usage:
      "clarissimi recognize-candidates (--pr <url> | --repo <owner/name> --prs <numbers>) [--select <token> ... [--drafts-dir <path>]] [--json]",
    flags: [
      {
        name: "pr",
        description: "Select one merged github.com pull request URL.",
        valueLabel: "url",
      },
      {
        name: "repo",
        description: "Select a GitHub repository for --prs.",
        valueLabel: "owner/name",
      },
      {
        name: "prs",
        description: "Select up to 25 comma-separated merged PR numbers.",
        valueLabel: "numbers",
      },
      {
        name: "select",
        description: "Recheck and stage a token from an earlier candidate list for one PR.",
        valueLabel: "token",
        repeatable: true,
      },
      { name: "drafts-dir", description: "Select the inbox for --select.", valueLabel: "path" },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "export-all-contributors",
    description: "Create a reviewable All Contributors proposal from an approved ledger.",
    usage:
      "clarissimi export-all-contributors --out <proposal.json> [--all-contributorsrc <path>] [--ledger <path>] [--repo <owner/name>] [--exclude-automation-contributors] [--json]",
    additionalUsage:
      "clarissimi export-all-contributors (--review | --decisions <path>) [--out <proposal.json>] [--all-contributorsrc <path>] [--ledger <path>] [--repo <owner/name>] [--exclude-automation-contributors] [--json]",
    flags: [
      { name: "out", description: "Create a separate JSON proposal file.", valueLabel: "path" },
      { name: "review", description: "Show proposed changes, record hashes, and conflicts." },
      {
        name: "decisions",
        description: "Review an explicit ledger-bound mapping decisions file.",
        valueLabel: "path",
      },
      {
        name: "all-contributorsrc",
        description: "Use an existing All Contributors configuration.",
        valueLabel: "path",
      },
      {
        name: "repo",
        description: "Select a GitHub repository from the ledger.",
        valueLabel: "owner/name",
      },
      LEDGER_FLAG,
      EXCLUDE_AUTOMATION_FLAG,
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-scope",
    description: "Draft release PR scopes by comparing two GitHub tags.",
    usage:
      "clarissimi release-scope --repo <owner/name> --from-tag <tag> --to-tag <tag> (--out-dir <new-directory> | --all-pages --work-dir <directory> [--request-budget <number>] [--resume [--use-pinned-tags]]) [--checkout <path>] [--progress <path> [--resume [--use-pinned-tags]]] [--json]",
    flags: [
      {
        name: "repo",
        description: "GitHub repository containing both tags.",
        valueLabel: "owner/name",
      },
      { name: "all-pages", description: "Compare up to 1,000 commits in a pinned range." },
      {
        name: "work-dir",
        valueLabel: "directory",
        description: "Keep all-pages progress and review outputs.",
      },
      {
        name: "request-budget",
        valueLabel: "number",
        description: "Limit all-pages requests per invocation (1–1,050).",
      },
      { name: "from-tag", description: "The older release tag, excluded.", valueLabel: "tag" },
      { name: "to-tag", description: "The newer release tag, included.", valueLabel: "tag" },
      {
        name: "out-dir",
        description: "Create draft scope files and a review report in a new directory.",
        valueLabel: "path",
      },
      {
        name: "checkout",
        description: "Local checkout for the generated scope, default current directory.",
        valueLabel: "path",
      },
      {
        name: "progress",
        description: "Record validated tag collection progress.",
        valueLabel: "path",
      },
      { name: "resume", description: "Resume collection and check whether the saved tags moved." },
      {
        name: "use-pinned-tags",
        description: "Resume using both saved commit SHAs without checking tag refs.",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-scope-confirm",
    description: "Record maintainer decisions and confirm a tag-based release scope offline.",
    usage:
      "clarissimi release-scope-confirm --review <review.json> (--template | --decisions <decisions.json> --out-dir <new-directory> [--checkout <path>]) [--json]",
    flags: [
      {
        name: "review",
        description: "Read the review report from release-scope.",
        valueLabel: "path",
      },
      { name: "template", description: "Print an empty decisions document bound to the review." },
      {
        name: "decisions",
        description: "Read explicit per-commit decisions and reasons.",
        valueLabel: "path",
      },
      {
        name: "out-dir",
        description: "Save the confirmation and confirmed scope parts in a new directory.",
        valueLabel: "path",
      },
      {
        name: "checkout",
        description: "Local checkout for the confirmed scope, default current directory.",
        valueLabel: "path",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-plan",
    description:
      "Check recognition for selected PRs across local repositories or stage selected drafts.",
    usage:
      "clarissimi release-plan --scope <path> [--out <plan.json> | --select <token> ... | --from-plan <plan.json> --repo <owner/name> --candidate <pr:account-id> ...] [--progress <path> [--resume [--retry-provider]]] [--concurrency <number>] [--stats] [--json]\n  clarissimi release-plan --confirmed <confirmed.json> ... --out-dir <new-directory> [--batch <number>] [--plan-progress <path> [--resume]] [--concurrency <number>] [--stats] [--json]\n  clarissimi release-plan --confirmed <confirmed.json> ... --all-batches --work-dir <directory> [--resume] [--concurrency <number>] [--stats] [--json]",
    flags: [
      {
        name: "concurrency",
        valueLabel: "number",
        description: "Limit concurrent PRs and GitHub reads to 1–6 during planning only.",
      },
      {
        name: "stats",
        description: "Include GitHub request, reuse and timing statistics during planning only.",
      },
      {
        name: "scope",
        description: "Read the local repository and PR scope file.",
        valueLabel: "path",
      },
      {
        name: "confirmed",
        description: "Plan a batch across verified confirmation manifests.",
        valueLabel: "confirmed.json",
        repeatable: true,
      },
      {
        name: "out-dir",
        description: "Save the confirmed plan index and scoped v1 plans to a new directory.",
        valueLabel: "directory",
      },
      {
        name: "all-batches",
        description: "Plan every confirmed batch sequentially and save checkpoints.",
      },
      {
        name: "work-dir",
        description: "Store all confirmed batches and progress.",
        valueLabel: "directory",
      },
      {
        name: "batch",
        description: "Choose a confirmed plan batch, starting at 1.",
        valueLabel: "number",
      },
      { name: "out", description: "Exclusively save the release plan JSON.", valueLabel: "path" },
      {
        name: "select",
        description: "Recheck and stage a selection token from the release plan.",
        valueLabel: "token",
        repeatable: true,
      },
      {
        name: "from-plan",
        description: "Read selection tokens from a saved release plan.",
        valueLabel: "path",
      },
      {
        name: "repo",
        description: "Select one GitHub repository from the saved plan.",
        valueLabel: "owner/name",
      },
      {
        name: "candidate",
        description: "Select a PR number and GitHub account ID from the saved plan.",
        valueLabel: "pr:account-id",
        repeatable: true,
      },
      { name: "progress", description: "Record release staging progress.", valueLabel: "path" },
      {
        name: "plan-progress",
        description: "Checkpoint completed GitHub lookups for the selected confirmed batch.",
        valueLabel: "path",
      },
      {
        name: "resume",
        description: "Resume the saved draft staging or confirmed batch progress.",
      },
      { name: "retry-provider", description: "Allow retry after an unknown provider result." },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "recognition-gaps",
    description: "Inspect recognition gaps offline across managed release work.",
    usage:
      "clarissimi recognition-gaps --work-dir <directory> [--review <path> --decisions <path> ...] [--json]",
    flags: [
      {
        name: "work-dir",
        description: "Read managed release planning work.",
        valueLabel: "directory",
      },
      {
        name: "review",
        description: "Reviewed draft manifest paired by order with --decisions.",
        valueLabel: "path",
        repeatable: true,
      },
      {
        name: "decisions",
        description: "Hash-bound decisions for one review.",
        valueLabel: "path",
        repeatable: true,
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "recognition-link",
    description: "Link public evidence to a confirmed PR and stage a review draft.",
    usage:
      "clarissimi recognition-link --work-dir <directory> --repo <owner/name> --pr <number> --account-id <id> --evidence <url> [--json]",
    flags: [
      {
        name: "work-dir",
        description: "Read managed release planning work.",
        valueLabel: "directory",
      },
      { name: "repo", description: "Confirmed GitHub repository.", valueLabel: "owner/name" },
      { name: "pr", description: "Confirmed merged PR number.", valueLabel: "number" },
      {
        name: "account-id",
        description: "GitHub numeric ID of the evidence author.",
        valueLabel: "id",
      },
      {
        name: "evidence",
        description: "Public GitHub issue or PR URL in that repository.",
        valueLabel: "url",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-status",
    description: "Inspect saved release work and current local recognition without network access.",
    usage:
      "clarissimi release-status --work-dir <directory> [--review <path>] [--handoff <handoff.json> [--handoff-sha256 <digest>]] [--json]",
    flags: [
      {
        name: "work-dir",
        description: "Inspect an all-batch planning directory.",
        valueLabel: "directory",
      },
      {
        name: "review",
        description: "Check a saved review against the current inbox.",
        valueLabel: "path",
      },
      {
        name: "handoff",
        description: "Check a release handoff against this selection.",
        valueLabel: "handoff.json",
      },
      { name: "handoff-sha256", description: "Pin the handoff bytes.", valueLabel: "digest" },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-notes",
    description:
      "Create Markdown or JSON acknowledgments from approved records for a date window or selected PRs.",
    usage:
      "clarissimi release-notes --scope <path> (--from <date> --until <date> | --scope-prs [--from <date> --until <date>]) --out <notes.md|notes.json> [--json]",
    flags: [
      { name: "scope", description: "Read the local repository scope file.", valueLabel: "path" },
      { name: "scope-prs", description: "Limit acknowledgments to PRs listed in the scope." },
      {
        name: "from",
        description: "Include merges starting on this UTC date (YYYY-MM-DD).",
        valueLabel: "date",
      },
      {
        name: "until",
        description: "Exclude merges on or after this UTC date (YYYY-MM-DD).",
        valueLabel: "date",
      },
      { name: "out", description: "Exclusively save a Markdown or JSON file.", valueLabel: "path" },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-notes-aggregate",
    description: "Combine confirmed PR scopes into Markdown and a JSON release report.",
    usage:
      "clarissimi release-notes-aggregate --confirmed <confirmed.json> [--confirmed <confirmed.json> ...] --out-dir <new-directory> [--section | --handoff [--baseline <report.json> [--baseline-sha256 <digest>] [--require-comparable]] [--require-confirmed-coverage]] [--json]",
    flags: [
      {
        name: "confirmed",
        description:
          "Read a confirmation manifest and verify its scope parts. Repeat for multiple manifests.",
        valueLabel: "path",
        repeatable: true,
      },
      {
        name: "out-dir",
        description: "Create report.json and notes.md in a new directory.",
        valueLabel: "path",
      },
      { name: "section", description: "Also write an insertable acknowledgments.md section." },
      {
        name: "handoff",
        description: "Write the acknowledgments section and a verification manifest.",
      },
      {
        name: "baseline",
        description: "Compare the handoff against a saved report or snapshot.",
        valueLabel: "path",
      },
      {
        name: "baseline-sha256",
        description: "Require the exact baseline file SHA-256 for the handoff.",
        valueLabel: "digest",
      },
      {
        name: "require-comparable",
        description: "Require comparable approval records and PR selections.",
      },
      {
        name: "require-confirmed-coverage",
        description: "Require complete tag confirmations in the current report.",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-report-diff",
    description: "Compare approved recognition and coverage in two saved release reports offline.",
    usage:
      "clarissimi release-report-diff --baseline <report.json> --current <report.json> [--repo <owner/name>] [--baseline-sha256 <digest>] [--require-comparable] [--require-confirmed-coverage] [--json]",
    flags: [
      {
        name: "baseline",
        description: "Read the earlier aggregate report or Action snapshot.",
        valueLabel: "path",
      },
      {
        name: "current",
        description: "Read the current aggregate report or Action snapshot.",
        valueLabel: "path",
      },
      {
        name: "repo",
        description: "Select one GitHub repository in the saved reports.",
        valueLabel: "owner/name",
      },
      {
        name: "baseline-sha256",
        description: "Check the SHA-256 of the exact baseline file bytes.",
        valueLabel: "digest",
      },
      {
        name: "require-comparable",
        description: "Require comparable approval records and PR selections.",
      },
      {
        name: "require-confirmed-coverage",
        description: "Require complete tag confirmations in the current report.",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-handoff-verify",
    description: "Verify a release handoff and its report and acknowledgments offline.",
    usage:
      "clarissimi release-handoff-verify --handoff <handoff.json> [--handoff-sha256 <digest>] [--json]",
    flags: [
      {
        name: "handoff",
        description: "Read the manifest beside report.json and acknowledgments.md.",
        valueLabel: "path",
      },
      {
        name: "handoff-sha256",
        description: "Require the exact handoff file SHA-256.",
        valueLabel: "digest",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-draft-sync",
    description:
      "Preview a GitHub release draft or apply acknowledgments to a new local file only.",
    usage:
      "clarissimi release-draft-sync --repo <owner/name> --tag <tag> --handoff <handoff.json> [--handoff-sha256 <digest>] [--dry-run | --apply --expected-body-sha256 <digest> --out <new.md>] [--json]",
    flags: [
      { name: "repo", description: "GitHub release repository.", valueLabel: "owner/name" },
      { name: "tag", description: "Exact draft tag from the confirmed range.", valueLabel: "tag" },
      {
        name: "handoff",
        description: "Verified local release handoff.",
        valueLabel: "handoff.json",
      },
      { name: "handoff-sha256", description: "Pin the verified handoff.", valueLabel: "digest" },
      { name: "dry-run", description: "Preview without writing (default)." },
      { name: "apply", description: "Apply to a new local Markdown file only." },
      {
        name: "expected-body-sha256",
        description: "Require the previewed GitHub body digest.",
        valueLabel: "digest",
      },
      {
        name: "out",
        description: "New local Markdown file for changed content.",
        valueLabel: "new.md",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "release-draft-compose",
    description: "Insert or replace verified acknowledgments in a new Markdown release draft.",
    usage:
      "clarissimi release-draft-compose --handoff <handoff.json> [--handoff-sha256 <digest>] --draft <draft.md> --out <new.md> [--json]",
    flags: [
      {
        name: "handoff",
        description: "Read the manifest beside report.json and acknowledgments.md.",
        valueLabel: "path",
      },
      {
        name: "handoff-sha256",
        description: "Require the exact handoff file SHA-256.",
        valueLabel: "digest",
      },
      {
        name: "draft",
        description: "Read the existing release draft Markdown.",
        valueLabel: "path",
      },
      { name: "out", description: "Write a separate new Markdown file.", valueLabel: "path" },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "workspace-status",
    description:
      "Check local ledgers, derived outputs, and draft inboxes across selected repositories.",
    usage: "clarissimi workspace-status --repo <path> [--repo <path> ...] [--consistent] [--json]",
    flags: [
      {
        name: "repo",
        description: "Check one local repository path. Repeat to check up to 25 repositories.",
        valueLabel: "path",
        repeatable: true,
      },
      {
        name: "consistent",
        description: "Retry the derived output check once if a write is observed.",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
  },
  {
    name: "analytics",
    description: "Run maintainer-only ledger analytics.",
    usage:
      "clarissimi analytics recent-share [--ledger <path>] [--window-days <days>] [--as-of <iso-date>] [--json]",
    flags: [
      LEDGER_FLAG,
      {
        name: "window-days",
        description: "Set the positive recent-share window.",
        valueLabel: "days",
      },
      {
        name: "as-of",
        description: "Set the analytics cutoff date.",
        valueLabel: "iso-date",
      },
      JSON_FLAG,
      HELP_FLAG,
    ],
    positionals: [
      {
        name: "subcommand",
        description: "Select the analytics report.",
        values: ["recent-share"],
      },
    ],
  },
  {
    name: "completion",
    description: "Print a static shell completion script.",
    usage: "clarissimi completion <bash|zsh|fish|powershell>",
    flags: [HELP_FLAG],
    positionals: [
      {
        name: "shell",
        description: "Select the target shell.",
        values: SUPPORTED_COMPLETION_SHELLS,
      },
    ],
  },
];

const CLI_COMMAND_BY_NAME = new Map<string, CliCommandSpec>(
  CLI_COMMAND_SPECS.map((spec) => [spec.name, spec]),
);
const CLI_GLOBAL_FLAG_NAMES = new Set(CLI_GLOBAL_FLAGS.map((flag) => flag.name));

export function findCliCommandSpec(command: string): CliCommandSpec | undefined {
  return CLI_COMMAND_BY_NAME.get(command);
}

export function getSupportedCliFlagNames(command?: string): ReadonlySet<string> | undefined {
  if (command === undefined) {
    return CLI_GLOBAL_FLAG_NAMES;
  }

  const spec = findCliCommandSpec(command);
  return spec === undefined ? undefined : new Set(spec.flags.map((flag) => flag.name));
}

export function isSupportedCompletionShell(value: string): value is CompletionShell {
  return (SUPPORTED_COMPLETION_SHELLS as readonly string[]).includes(value);
}

export function renderCliHelp(): string {
  return [
    "Clarissimi CLI",
    "",
    "Commands:",
    "  clarissimi --help",
    ...CLI_COMMAND_SPECS.map((spec) => `  ${spec.usage}`),
    "",
  ].join("\n");
}

export function renderCliCommandHelp(spec: CliCommandSpec): string {
  const options = spec.flags.map((flag) => ({
    label: `--${flag.name}${flag.valueLabel === undefined ? "" : ` <${flag.valueLabel}>`}`,
    description: flag.description,
    values: flag.values,
  }));
  const arguments_ = (spec.positionals ?? []).map((positional) => ({
    label: `<${positional.name}>`,
    description: positional.description,
    values: positional.values,
  }));
  return [
    `Clarissimi CLI: ${spec.name}`,
    "",
    spec.description,
    "",
    "Usage:",
    `  ${spec.usage}`,
    ...(spec.additionalUsage === undefined ? [] : [`  ${spec.additionalUsage}`]),
    ...(arguments_.length === 0 ? [] : ["", "Arguments:", ...renderHelpEntries(arguments_)]),
    "",
    "Options:",
    ...renderHelpEntries(options),
    "",
  ].join("\n");
}

function renderHelpEntries(
  entries: readonly {
    readonly label: string;
    readonly description: string;
    readonly values: readonly string[] | undefined;
  }[],
): string[] {
  const width = Math.max(0, ...entries.map((entry) => entry.label.length));
  return entries.flatMap((entry) => [
    `  ${entry.label.padEnd(width)}  ${entry.description}`,
    ...(entry.values === undefined
      ? []
      : [`  ${"".padEnd(width)}  Choices: ${entry.values.join(", ")}.`]),
  ]);
}
