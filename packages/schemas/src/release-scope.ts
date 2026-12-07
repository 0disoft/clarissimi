export const RELEASE_SCOPE_SCHEMA = "clarissimi.release-scope/v1";
export const MAX_RELEASE_SCOPE_PRS = 25;

export function isGitHubRepository(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9][A-Za-z0-9_.-]*\/[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(value)
  );
}

export function isPullRequestSelection(values: readonly unknown[]): values is readonly number[] {
  return (
    values.length > 0 &&
    values.length <= MAX_RELEASE_SCOPE_PRS &&
    values.every(
      (value) => typeof value === "number" && Number.isSafeInteger(value) && value > 0,
    ) &&
    new Set(values).size === values.length
  );
}
