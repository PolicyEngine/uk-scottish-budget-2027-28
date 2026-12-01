import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { releaseForecastProblems } from "../../../scripts/check-public-files.mjs";

// Synthetic files in the forecasts file's shape
function file(content) {
  const path = join(mkdtempSync(join(tmpdir(), "sfc-")), "sfc_forecasts.json");
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe("the forecasts file on a released build", () => {
  it("refuses a forecast still to come, and only on release", () => {
    const pending = file({ forecasts: [{ label: "January 2026" }], pending: "December 2026" });
    expect(releaseForecastProblems(pending, true)).toEqual([expect.stringContaining("needs the Commission's December 2026 forecast")]);
    expect(releaseForecastProblems(pending, false)).toEqual([]);
  });

  it("passes once the new forecast is in", () => {
    const done = file({ forecasts: [{ label: "January 2026" }, { label: "December 2026" }] });
    expect(releaseForecastProblems(done, true)).toEqual([]);
  });
});
