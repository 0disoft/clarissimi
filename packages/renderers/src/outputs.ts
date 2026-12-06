import {
  CONTRIBUTORS_JSON_PATH,
  CONTRIBUTORS_MARKDOWN_PATH,
  CONTRIBUTIONS_JSONL_PATH,
  STATIC_DATA_JSON_PATH,
  type RenderedDerivedRecognitionOutputs,
  type RenderedRecognitionOutputs,
  type PublicContributionRecord,
} from "./types.js";
import {
  deriveContributorProfilesFromPublicRecords,
  filterDisplayedRecords,
  renderContributorsJsonFromProfiles,
} from "./contributors.js";
import {
  renderPublicContributionRecordsJsonl,
  toPublicContributionRecords,
  type IndexedContributionLedger,
} from "./ledger.js";
import { renderContributorProfilesMarkdown } from "./markdown.js";
import type { ContributorsMarkdownOptions } from "./markdown.js";
import { renderStaticContributionsJsonFromPublicRecords } from "./static-data.js";

export const RENDERED_OUTPUT_PATHS = {
  contributionsJsonl: CONTRIBUTIONS_JSONL_PATH,
  contributorsJson: CONTRIBUTORS_JSON_PATH,
  contributorsMarkdown: CONTRIBUTORS_MARKDOWN_PATH,
  staticDataJson: STATIC_DATA_JSON_PATH,
} as const;

export function renderRecognitionOutputs(
  values: readonly unknown[],
  markdownOptions: ContributorsMarkdownOptions = {},
): RenderedRecognitionOutputs {
  return renderPreparedOutputs(toPublicContributionRecords(values), markdownOptions);
}

export function planRecognitionOutputs(
  ledger: IndexedContributionLedger,
  additions: readonly unknown[],
  markdownOptions: ContributorsMarkdownOptions = {},
  duplicateDiagnostics: "append" | "indexed" = "append",
): { readonly outputs: RenderedRecognitionOutputs; readonly recordCount: number } {
  const records = ledger.append(additions, duplicateDiagnostics);
  return { outputs: renderPreparedOutputs(records, markdownOptions), recordCount: records.length };
}

function renderPreparedOutputs(
  records: readonly PublicContributionRecord[],
  markdownOptions: ContributorsMarkdownOptions,
): RenderedRecognitionOutputs {
  return {
    contributionsJsonl: renderPublicContributionRecordsJsonl(records),
    ...renderPreparedDerivedOutputs(records, markdownOptions),
  };
}

export function planDerivedRecognitionOutputs(
  ledger: IndexedContributionLedger,
  markdownOptions: ContributorsMarkdownOptions = {},
): RenderedDerivedRecognitionOutputs {
  return renderPreparedDerivedOutputs(ledger.append([]), markdownOptions);
}

function renderPreparedDerivedOutputs(
  records: readonly PublicContributionRecord[],
  markdownOptions: ContributorsMarkdownOptions,
): RenderedDerivedRecognitionOutputs {
  const displayedRecords = filterDisplayedRecords(records, markdownOptions);
  const profiles = deriveContributorProfilesFromPublicRecords(displayedRecords);

  return {
    contributorsJson: renderContributorsJsonFromProfiles(profiles),
    contributorsMarkdown: renderContributorProfilesMarkdown(profiles, markdownOptions),
    staticDataJson: renderStaticContributionsJsonFromPublicRecords(displayedRecords, profiles),
  };
}
