import assert from "node:assert/strict";
import test from "node:test";

import {
  RendererValidationError,
  buildReleaseNotesDocument,
  buildScopedReleaseNotesDocument,
  buildScopedReleaseNotesFromRecords,
} from "../dist/index.js";

for (const build of [
  buildReleaseNotesDocument,
  buildScopedReleaseNotesDocument,
  buildScopedReleaseNotesFromRecords,
]) {
  test(`${build.name} rejects rolled calendar dates at either boundary`, () => {
    for (const window of [
      { from: "2026-02-29", until: "2026-03-02" },
      { from: "2026-04-01", until: "2026-04-31T23:00:00+09:00" },
    ]) {
      assert.throws(
        () => build([], window),
        (error) =>
          error instanceof RendererValidationError &&
          error.issues.some(
            (issue) => issue.path === "$.window" && issue.code === "invalid_release_window",
          ),
      );
    }

    const valid = { from: "2024-02-29T23:00:00-03:00", until: "2024-03-02" };
    assert.deepEqual(build([], valid).window, valid);
  });
}
