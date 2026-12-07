import { stat } from "node:fs/promises";
import { join } from "node:path";

import {
  CONTRIBUTIONS_JSONL_PATH,
  DRAFTS_DIR_PATH,
  RendererValidationError,
  contributionIdentityKey,
} from "@clarissimi/renderers";

import { CLI_EXIT_CODES } from "./exit-codes.js";
import { readLedgerIdentities, type ReadIndexedLedger } from "./ledger.js";
import { inspectReviewInbox } from "./review-batch.js";
import { observeWorkspaceComparison } from "./workspace-observation.js";

type Identity = Parameters<typeof contributionIdentityKey>[0];
type LedgerIdentities = Awaited<ReturnType<typeof readLedgerIdentities>>;
type Inbox = Awaited<ReturnType<typeof inspectReviewInbox>> | { readonly status: "unavailable" };
type Ledger =
  | { readonly status: "valid"; readonly identities: LedgerIdentities }
  | {
      readonly status: "unavailable" | "unstable" | "unreadable" | "missing" | "invalid";
    };
interface LocalRecognition {
  readonly ledger: Ledger;
  readonly inbox: Inbox;
  readonly drafts: ReadonlyMap<string, { filename: string; approval: "approved" | "draft" }[]>;
}

export async function observeReleaseInventory(root: string): Promise<LocalRecognition> {
  try {
    if (!(await stat(root)).isDirectory()) return unavailableInventory("unavailable");
  } catch {
    return unavailableInventory("unavailable");
  }
  const { result, status } = await observeWorkspaceComparison(
    root,
    (stable) =>
      stable ? readReleaseInventory(root) : Promise.resolve(unavailableInventory("unstable")),
    [CONTRIBUTIONS_JSONL_PATH, DRAFTS_DIR_PATH],
  );
  return status === "stable" ? result : unavailableInventory(status);
}

export async function readReleaseInventory(
  root: string,
  read?: ReadIndexedLedger,
): Promise<LocalRecognition> {
  const drafts = new Map<string, { filename: string; approval: "approved" | "draft" }[]>();
  const [ledger, inbox] = await Promise.all([
    inspectLedger(async () => {
      if (read === undefined) return readLedgerIdentities(join(root, CONTRIBUTIONS_JSONL_PATH));
      const indexed = await read();
      indexed.append([]);
      return { recordCount: indexed.records.length, has: (identity) => indexed.has(identity) };
    }),
    inspectReviewInbox(join(root, DRAFTS_DIR_PATH), (filename, assessment, approval) => {
      const key = contributionIdentityKey(assessment);
      const entries = drafts.get(key) ?? [];
      entries.push({ filename, approval });
      drafts.set(key, entries);
    }),
  ]);
  return { ledger, inbox, drafts };
}

export function recognitionStatus(inventory: LocalRecognition, identity: Identity) {
  if (inventory.ledger.status === "valid" && inventory.ledger.identities.has(identity))
    return { status: "recorded" } as const;
  const drafts = inventory.drafts.get(contributionIdentityKey(identity));
  if (drafts !== undefined) return { status: "pending_review", drafts } as const;
  if (
    inventory.ledger.status !== "valid" ||
    (inventory.inbox.status !== "valid" && inventory.inbox.status !== "missing")
  )
    return { status: "unknown" } as const;
  return { status: "unrecorded" } as const;
}

export function describeInventory({ ledger, inbox }: LocalRecognition) {
  const status = ledger.status;
  let exitCode: number = CLI_EXIT_CODES.success;
  if (
    status === "unavailable" ||
    status === "unreadable" ||
    status === "unstable" ||
    inbox.status === "unreadable"
  )
    exitCode = CLI_EXIT_CODES.writeFailure;
  else if (status === "missing" || status === "invalid") exitCode = CLI_EXIT_CODES.invalidLedger;
  else if (inbox.status === "invalid" || inbox.status === "limitExceeded")
    exitCode = CLI_EXIT_CODES.policyRejection;
  return {
    ledger:
      ledger.status === "valid" ? { status, records: ledger.identities.recordCount } : { status },
    inbox,
    exitCode,
  };
}

async function inspectLedger(read: () => Promise<LedgerIdentities>): Promise<Ledger> {
  try {
    return { status: "valid", identities: await read() };
  } catch (error) {
    if (error instanceof RendererValidationError)
      return {
        status: error.issues.some(({ code }) => code === "missing_ledger") ? "missing" : "invalid",
      };
    return { status: "unreadable" };
  }
}

function unavailableInventory(status: "unavailable" | "unreadable" | "unstable"): LocalRecognition {
  return { ledger: { status }, inbox: { status: "unavailable" }, drafts: new Map() };
}
