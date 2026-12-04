import { cleanup, render } from "@testing-library/react";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// The committed setting, not the tests' every view and section shown
// (test/everythingPublished.js)
vi.unmock("./lib/publishedViews.json");

vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

import SETTING from "./lib/publishedViews.json";
import { COUNCIL_SECTION, COUNCILS_PUBLISHED, HIDDEN_SECTIONS, isPublished } from "./lib/publishedViews.mjs";
import results from "./test/templateResults.json";
import AllHouseholdsView from "./views/AllHouseholdsView";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "./utils/measureCatalogue";
import { hiddenCouncilProblems } from "../scripts/check-public-files.mjs";

const catalogue = buildMeasureCatalogue(results.measures);
const committed = resolve(process.cwd(), "public/data/results.json");

function file(content, name = "results.json") {
  const path = join(mkdtempSync(join(tmpdir(), "councils-")), name);
  writeFileSync(path, JSON.stringify(content));
  return path;
}

afterEach(cleanup);

describe("council results the setting hides", () => {
  it("reads the sections it hides from the committed setting", () => {
    expect(HIDDEN_SECTIONS).toEqual(SETTING.hidden_sections ?? []);
    expect(COUNCILS_PUBLISHED).toBe(isPublished("dashboard", "all") && !HIDDEN_SECTIONS.includes(COUNCIL_SECTION));
  });

  it("leaves By area out of All households exactly when the setting hides it", () => {
    render(
      <MeasureCatalogueProvider catalogue={catalogue}>
        <AllHouseholdsView data={results} selected={catalogue.displayable} year={results.meta.years[0]} years={results.meta.years} />
      </MeasureCatalogueProvider>,
    );
    const titles = [...document.querySelectorAll(".section-heading h2")].map((h) => h.textContent);
    expect(titles.includes("By area")).toBe(COUNCILS_PUBLISHED);
    expect(Boolean(document.getElementById(COUNCIL_SECTION))).toBe(COUNCILS_PUBLISHED);
    expect(titles).toContain("By income");
  });

  it("refuses council rows, or the local-area file, in a results.json while they are hidden", () => {
    // Invented, as in the Python twin (tests/test_public_data_guard.py)
    const content = { meta: { placeholder: false, local_area_dataset: "build" }, council_impact: [{ measure_id: "a", council_code: "S12000033" }] };
    const path = file(content);
    expect(hiddenCouncilProblems(path, false)).toEqual([
      expect.stringContaining("council_impact has rows while the page hides the council results"),
      expect.stringContaining("meta names the local-area file while the page hides the council results"),
    ]);
    expect(hiddenCouncilProblems(path, true)).toEqual([]);
    // The pre-release file's are illustrations, and the rule is on results.json alone
    expect(hiddenCouncilProblems(file({ ...content, meta: { placeholder: true } }), false)).toEqual([]);
    expect(hiddenCouncilProblems(file(content, "outlook.json"), false)).toEqual([]);
  });

  it("finds the committed results.json in step with the setting", () => {
    expect(hiddenCouncilProblems(committed)).toEqual([]);
  });
});
