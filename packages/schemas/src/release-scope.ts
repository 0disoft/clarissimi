export const RELEASE_SCOPE_SCHEMA = "clarissimi.release-scope/v1";
export const MAX_RELEASE_SCOPE_PRS = 25;
const MAX_RELEASE_SCOPE_REPOSITORIES = 25;

export function releaseScopePartFilename(partNumber: number): string {
  return `scope-${String(partNumber).padStart(3, "0")}.json`;
}

interface ReleaseScopeRepository {
  readonly path: string;
  readonly repository: string;
  readonly pullRequests: readonly number[];
}

export function parseReleaseScope(
  value: unknown,
  options: {
    readonly requirePullRequests: boolean;
    readonly singleRepository?: boolean;
    readonly isPathAllowed: (path: string) => boolean;
  },
):
  | { readonly ok: true; readonly repositories: readonly ReleaseScopeRepository[] }
  | { readonly ok: false; readonly issue: "scope" | "repository" | "pull_requests" } {
  if (
    !isRecord(value) ||
    value.schemaVersion !== RELEASE_SCOPE_SCHEMA ||
    !Array.isArray(value.repositories) ||
    value.repositories.length === 0 ||
    value.repositories.length > (options.singleRepository ? 1 : MAX_RELEASE_SCOPE_REPOSITORIES)
  )
    return { ok: false, issue: "scope" };

  const repositories: ReleaseScopeRepository[] = [];
  for (const entry of value.repositories as unknown[]) {
    if (
      !isRecord(entry) ||
      typeof entry.path !== "string" ||
      !entry.path.trim() ||
      !options.isPathAllowed(entry.path) ||
      !isGitHubRepository(entry.repository)
    )
      return { ok: false, issue: "repository" };
    const selection = entry.pullRequests;
    let pullRequests: readonly number[] = [];
    if (selection !== undefined || options.requirePullRequests) {
      if (!Array.isArray(selection) || !isPullRequestSelection(selection))
        return { ok: false, issue: "pull_requests" };
      pullRequests = selection;
    }
    repositories.push({
      path: entry.path,
      repository: entry.repository.toLowerCase(),
      pullRequests,
    });
  }
  return { ok: true, repositories };
}

export function isGitHubRepository(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9_.-]*\/(?!\.{1,2}$)[A-Za-z0-9_.-]+$/.test(value)
  );
}

export function isPullRequestSelection(values: readonly unknown[]): values is readonly number[] {
  return (
    values.length > 0 &&
    values.length <= MAX_RELEASE_SCOPE_PRS &&
    values.every(isPullRequestNumber) &&
    new Set(values).size === values.length
  );
}

export function isPullRequestNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
