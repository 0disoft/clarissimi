import assert from "node:assert/strict";
import test from "node:test";

import {
  RendererValidationError,
  buildMaintainerRecentRecognitionShareDocument,
} from "../dist/index.js";

test("analytics rejects windows outside the supported date range with a validation issue", () => {
  for (const options of [
    { asOf: "1970-01-01T00:00:00.000Z", windowDays: 100000001 },
    { asOf: "2026-10-09T00:00:00.000Z", windowDays: Number.MAX_SAFE_INTEGER },
    { asOf: "-271821-04-20T00:00:00.000Z", windowDays: 1 },
  ]) {
    assert.throws(
      () => buildMaintainerRecentRecognitionShareDocument([], options),
      (error) =>
        error instanceof RendererValidationError &&
        error.issues.some(
          (issue) => issue.path === "$.windowDays" && issue.code === "invalid_window_days",
        ),
    );
  }
});

test("analytics rejects impossible calendar cutoffs and accepts a leap day with an offset", () => {
  for (const asOf of ["2026-02-30", "2100-02-29", "2026-04-31T01:00:00+09:00"]) {
    assert.throws(
      () => buildMaintainerRecentRecognitionShareDocument([], { asOf }),
      (error) =>
        error instanceof RendererValidationError &&
        error.issues.some((issue) => issue.path === "$.asOf" && issue.code === "invalid_datetime"),
    );
  }

  for (const [asOf, expected] of [
    ["2024-02-29", "2024-02-29T00:00:00.000Z"],
    ["2024-02-29T23:15:00-05:00", "2024-03-01T04:15:00.000Z"],
  ]) {
    const document = buildMaintainerRecentRecognitionShareDocument([], { asOf });
    assert.equal(document.window.asOf, expected);
  }
});

test("analytics accepts a window starting exactly at the earliest supported date", () => {
  const document = buildMaintainerRecentRecognitionShareDocument([], {
    asOf: "1970-01-01T00:00:00.000Z",
    windowDays: 100000000,
  });
  assert.equal(document.window.startsAt, "-271821-04-20T00:00:00.000Z");
  assert.equal(document.window.includedRecords, 0);
});
