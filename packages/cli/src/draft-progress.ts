export interface DraftReceipt {
  readonly filename: string;
  readonly sha256: string;
}

export type DraftProgressEntry<R extends DraftReceipt> =
  | { readonly status: "pending" }
  | { readonly status: "assessing" }
  | (R & { readonly status: "ready"; readonly draft: string })
  | (R & { readonly status: "staged" });

export function parseDraftProgressEntry<R extends DraftReceipt>(
  value: unknown,
  readReceipt: (receipt: DraftReceipt, fields: Record<string, unknown>) => R | undefined,
): DraftProgressEntry<R> | undefined {
  if (!isRecord(value)) return undefined;
  const { status, filename, sha256, draft } = value;
  if (status === "pending" || status === "assessing") return { status };
  if (
    typeof filename !== "string" ||
    !/^[A-Za-z0-9._-]+\.json$/.test(filename) ||
    typeof sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(sha256)
  )
    return undefined;
  const receipt = readReceipt({ filename, sha256 }, value);
  if (!receipt) return undefined;
  if (status === "staged") return { ...receipt, status };
  if (status === "ready" && typeof draft === "string") return { ...receipt, status, draft };
  return undefined;
}

export function isDraftProgressOrdered(entries: readonly DraftProgressEntry<DraftReceipt>[]) {
  const firstUnstaged = entries.findIndex(({ status }) => status !== "staged");
  return (
    firstUnstaged === -1 ||
    entries.slice(firstUnstaged + 1).every(({ status }) => status === "pending")
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
