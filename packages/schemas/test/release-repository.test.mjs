import assert from "node:assert/strict";
import test from "node:test";

import { parseReleaseScope } from "../dist/index.js";

test("release scopes accept .github without accepting empty or relative path segments", () => {
  const parse = (repository) =>
    parseReleaseScope(
      {
        schemaVersion: "clarissimi.release-scope/v1",
        repositories: [{ repository, path: ".", pullRequests: [42] }],
      },
      { requirePullRequests: true, isPathAllowed: (path) => path === "." },
    );
  assert.deepEqual(parse("Sample/.github"), {
    ok: true,
    repositories: [{ repository: "sample/.github", path: ".", pullRequests: [42] }],
  });
  for (const invalid of ["sample/", "sample/.", "sample/..", "sample/.github/extra", "../repo"]) {
    assert.deepEqual(parse(invalid), { ok: false, issue: "repository" });
  }
});
