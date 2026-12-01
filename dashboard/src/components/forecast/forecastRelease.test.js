import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { releaseForecastProblems, releaseOutlookProblems, withheldValueProblems } from "../../../scripts/check-public-files.mjs";

// Synthetic files in the forecasts and outlook files' shapes
function file(content, name = "sfc_forecasts.json", dir = mkdtempSync(join(tmpdir(), "sfc-"))) {
  const path = join(dir, name);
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

describe("the outlook file on a released build", () => {
  const results = { meta: { forecast: { vintage: "OBR EFO October 2026" } } };
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), "outlook-"));
    file(results, "results.json", dir);
    return dir;
  };

  it("passes a real run's file on the same forecast as results.json", () => {
    const path = file({ meta: { status: "pre-measures outlook", forecast: { vintage: "OBR EFO October 2026" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(path, true)).toEqual([]);
  });

  it("refuses a placeholder or synthetic file, and one on another forecast", () => {
    const placeholder = file({ meta: { placeholder: true, notice: "Illustrative figures, not results", forecast: { vintage: "OBR EFO October 2026" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(placeholder, true)).toEqual([expect.stringContaining("not a placeholder or synthetic file")]);
    const other = file({ meta: { forecast: { vintage: "Another forecast" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(other, true)).toEqual([expect.stringContaining("results.json on the OBR EFO October 2026 one")]);
    const none = file({ meta: {} }, "outlook.json", folder());
    expect(releaseOutlookProblems(none, true)).toEqual([expect.stringContaining("needs the outlook's forecast")]);
    // Before release, nothing is refused
    expect(releaseOutlookProblems(placeholder, false)).toEqual([]);
  });
});

describe("a withheld item", () => {
  it("must carry no figure, in any JSON file", () => {
    const held = file({ poverty: [{ year: 2026, value: 0.31, survey_households: "30+", withheld: "too few" }] }, "outlook.json");
    expect(withheldValueProblems(held)).toEqual([expect.stringContaining("poverty[0].value: withheld, yet it carries a figure")]);
    const clean = file({ poverty: [{ year: 2026, value: null, survey_households: null, withheld: "too few" }] }, "outlook.json");
    expect(withheldValueProblems(clean)).toEqual([]);
  });
});
