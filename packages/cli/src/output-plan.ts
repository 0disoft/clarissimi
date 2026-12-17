import { readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import {
  CONTRIBUTORS_JSON_PATH,
  CONTRIBUTORS_MARKDOWN_PATH,
  CONTRIBUTIONS_JSONL_PATH,
  STATIC_DATA_JSON_PATH,
  RendererValidationError,
  assertRepositorySafePublicRecord,
  planDerivedRecognitionOutputs,
  planRecognitionOutputs,
  stableStringify,
  type ContributorsMarkdownOptions,
  type IndexedContributionLedger,
  type RenderedDerivedRecognitionOutputs,
  type RenderedRecognitionOutputs,
} from "@clarissimi/renderers";
import { readLedgerRecords } from "./ledger.js";
import { fileExists } from "./io.js";
import { assertLedgerIsSeparateFromOutputs, pathsReferToSameFile } from "./paths.js";

export async function planRenderedOutputs(
  outDir: string,
  sourceLedgerPath: string,
  outputs: RenderedRecognitionOutputs,
  protectDestination = true,
): Promise<{
  readonly entries: readonly { readonly path: string; readonly value: string }[];
  readonly commitPointPath: string;
}> {
  const outputLedgerPath = join(outDir, CONTRIBUTIONS_JSONL_PATH);
  const sourceIsOutput = await pathsReferToSameFile(sourceLedgerPath, outputLedgerPath);
  const entries = await planDerivedOutputEntries(outDir, sourceLedgerPath, outputs);
  if (!sourceIsOutput) {
    if (protectDestination) {
      const existing = await readLedgerRecords(outputLedgerPath, { allowMissing: true });
      const next = new Set(existing.length === 0 ? [] : outputs.contributionsJsonl.split("\n"));
      if (
        existing.some((record) => {
          assertRepositorySafePublicRecord(record);
          return !next.has(stableStringify(record));
        })
      ) {
        throw new RendererValidationError(
          "The output ledger contains records absent or changed in the selected input. Select the correct --ledger or a separate --out-dir; existing records were preserved.",
          [
            {
              path: "$.ledger",
              code: "output_ledger_conflict",
              message: "Rebuild cannot remove or change records in another ledger.",
            },
          ],
        );
      }
    }
    entries.push({ path: outputLedgerPath, value: outputs.contributionsJsonl });
  }
  return {
    entries,
    commitPointPath: sourceIsOutput ? join(outDir, STATIC_DATA_JSON_PATH) : outputLedgerPath,
  };
}

export async function compareRecognitionOutputs(
  outDir: string,
  sourceLedgerPath: string,
  ledger: IndexedContributionLedger,
  options: ContributorsMarkdownOptions,
): Promise<{ readonly checkedFiles: readonly string[]; readonly staleFiles: readonly string[] }> {
  const sourceIsOutput = await pathsReferToSameFile(
    sourceLedgerPath,
    join(outDir, CONTRIBUTIONS_JSONL_PATH),
  );
  const entries = sourceIsOutput
    ? await planDerivedOutputEntries(
        outDir,
        sourceLedgerPath,
        planDerivedRecognitionOutputs(ledger, options),
      )
    : (
        await planRenderedOutputs(
          outDir,
          sourceLedgerPath,
          planRecognitionOutputs(ledger, [], options).outputs,
          false,
        )
      ).entries;
  const checkedFiles: string[] = [];
  const staleFiles: string[] = [];
  for (const entry of entries) {
    const name = relative(outDir, entry.path).replaceAll("\\", "/");
    checkedFiles.push(name);
    if (
      !(await fileExists(entry.path)) ||
      !(await readFile(entry.path)).equals(Buffer.from(entry.value, "utf8"))
    )
      staleFiles.push(name);
  }
  return { checkedFiles, staleFiles };
}

async function planDerivedOutputEntries(
  outDir: string,
  sourceLedgerPath: string,
  outputs: RenderedDerivedRecognitionOutputs,
) {
  const entries = [
    { path: join(outDir, CONTRIBUTORS_JSON_PATH), value: outputs.contributorsJson },
    { path: join(outDir, CONTRIBUTORS_MARKDOWN_PATH), value: outputs.contributorsMarkdown },
    { path: join(outDir, STATIC_DATA_JSON_PATH), value: outputs.staticDataJson },
  ];
  await assertLedgerIsSeparateFromOutputs(
    sourceLedgerPath,
    entries.map((entry) => entry.path),
  );
  return entries;
}
