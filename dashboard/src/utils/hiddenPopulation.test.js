import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFolder, hiddenOutlookProblems, hiddenPopulationProblems, missingOutlookProblems, releaseResultsProblems } from "../../scripts/check-public-files.mjs";

// The committed setting as it is (the tests run with every view published)
const SETTING = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/publishedViews.json"), "utf8"));
const committed = resolve(process.cwd(), "public/data/results.json");

function file(content, name = "results.json") {
  const path = join(mkdtempSync(join(tmpdir(), "hidden-")), name);
  writeFileSync(path, JSON.stringify(content));
  return path;
}

describe("population results the published views hide", () => {
  // Invented, as in the Python twin (tests/test_public_data_guard.py)
  const cases = {
    "a table's row": { decile_impact: [{ measure_id: "a", year: 2027 }] },
    "a measure's figure": { measures: [{ id: "a", budgetary_impact: [], caveats: [] }] },
    "a data limit": { measures: [{ id: "a", budgetary_impact: null, caveats: ["A limit."] }] },
  };
  for (const [what, content] of Object.entries(cases)) {
    it(`refuses ${what}, on any build`, () => {
      const path = file({ meta: { placeholder: false }, ...content });
      expect(hiddenPopulationProblems(path, false)).toEqual([expect.stringContaining("while the published views hide the population results")]);
      expect(hiddenPopulationProblems(path, true)).toEqual([]);
      // The pre-release file's are illustrations, and the rule is on results.json alone (the outlook has its own, below)
      expect(hiddenPopulationProblems(file({ meta: { placeholder: true }, ...content }), false)).toEqual([]);
      expect(hiddenPopulationProblems(file({ meta: { placeholder: false }, ...content }, "outlook.json"), false)).toEqual([]);
    });
  }

  it("is part of the folder's check, with every view published in these tests", () => {
    const path = file({ meta: { placeholder: false }, ...cases["a data limit"] });
    expect(checkFolder(resolve(path, ".."))).toEqual([]);
  });
});

describe("the current-law outlook while no published view reads it", () => {
  // The views that read it: Living standards and Poverty under Pre-measures forecast, Living standards under
  // Population impact, and Methodology (the Python twin is OUTLOOK_READERS in scripts/check_public_data.py)
  const readsOutlook = (views) =>
    Boolean(views.outlook?.includes("living") || views.outlook?.includes("poverty") || views.dashboard?.includes("living") || "methodology" in views);

  it("is refused in the public folder, whatever it holds, on any build", () => {
    // Invented: a real run's file, and one with no table at all
    for (const content of [{ meta: { status: "pre-measures outlook", placeholder: false }, poverty: [{ year: 2026, value: 0.2 }] }, { meta: { placeholder: true } }]) {
      const path = file(content, "outlook.json");
      expect(hiddenOutlookProblems(path, false)).toEqual([expect.stringContaining("the current-law outlook is served while no published view reads it")]);
      expect(hiddenOutlookProblems(path, true)).toEqual([]);
    }
    // Only that file
    expect(hiddenOutlookProblems(file({ poverty: [{ year: 2026, value: 0.2 }] }, "sfc_forecasts.json"), false)).toEqual([]);
  });

  it("is part of the folder's check, with every view published in these tests", () => {
    const path = file({ meta: { placeholder: false }, poverty: [] }, "outlook.json");
    expect(checkFolder(resolve(path, ".."))).toEqual([]);
  });

  it("is needed by a released build whose views read it, and by no other", () => {
    const without = resolve(file({}, "results.json"), "..");
    expect(missingOutlookProblems(without, true, true)).toEqual([expect.stringContaining("needs it")]);
    expect(missingOutlookProblems(without, false, true)).toEqual([]);
    expect(missingOutlookProblems(without, true, false)).toEqual([]);
    expect(missingOutlookProblems(resolve(file({}, "outlook.json"), ".."), true, true)).toEqual([]);
  });

  it("is not committed under a setting that hides those views", () => {
    expect(readsOutlook(SETTING.phases.everything)).toBe(true);
    const outlook = resolve(process.cwd(), "public/data/outlook.json");
    if (!readsOutlook(SETTING.phases[SETTING.published])) expect(existsSync(outlook)).toBe(false);
  });
});

describe("a released results.json without population results", () => {
  const FIGURES = { baseline_net_income: 1, reform_net_income: 1, change: 0, rest_of_uk_net_income: 1, scotland_minus_rest_of_uk: 0 };
  const held = (id, first_year = null) => ({ id, status: "held", reason: "For the example households and your own.", calculator: true, placeholder: false, first_year, budgetary_impact: null });
  const measures = [held("rates"), held("payment", 2026), { id: "ledger", status: "ledger" }, { id: "later", status: "pending", route: "needs-pe-uk-first" }];
  const row = (id, year, ids = ["rates", "payment"]) => ({ id, year, ...FIGURES, measures: ids.map((m) => ({ id: m })) });
  const households = [row("one", 2027), row("one", 2026)];
  const content = { meta: { status: "published", budget_year: 2027 }, measures, households };
  const problems = (changes = {}, release = true) => releaseResultsProblems(file({ ...content, ...changes }), release, false);

  it("passes the file combine writes, and only when nothing else is needed", () => {
    expect(problems()).toEqual([]);
    // The committed file, under the setting it was made for
    const published = "dashboard" in SETTING.phases[SETTING.published];
    expect(releaseResultsProblems(committed, true, published)).toEqual([]);
    expect(hiddenPopulationProblems(committed, published)).toEqual([]);
  });

  it("refuses a measure that is not held, has no reason or is not in the calculator", () => {
    const bad = [
      { ...held("rates"), reason: null },
      { ...held("payment", 2026), calculator: false },
      { id: "scored", status: "published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] },
      { ...held("placeholder"), placeholder: true },
    ];
    expect(problems({ measures: bad, households: [row("one", 2027), row("one", 2026)] })).toEqual([
      expect.stringContaining("measure rates is held without a reason"),
      expect.stringContaining("measure payment is held but not in the calculator"),
      expect.stringContaining("measure scored is published, not held"),
      expect.stringContaining("measure placeholder is held (placeholder), not held"),
    ]);
  });

  it("refuses examples without a result, a year or one of the measures", () => {
    expect(problems({ households: [] })).toEqual([expect.stringContaining("households is empty")]);
    expect(problems({ households: [row("one", 2027)] })).toEqual([expect.stringContaining("household one has no result for 2026")]);
    expect(problems({ households: [{ ...row("one", 2027), change: null }, row("one", 2026)] })).toEqual([expect.stringContaining("household one 2027 has no result")]);
    expect(problems({ households: [row("one", 2027, ["rates"]), row("one", 2026)] })).toEqual([
      expect.stringContaining("household one 2027 does not apply the calculator's measures"),
    ]);
    expect(problems({ measures: measures.slice(2), households: [row("one", 2027, [])] })).toEqual([expect.stringContaining("no measure in the calculator")]);
  });

  it("asks nothing of a build that is not released", () => {
    expect(problems({ households: [] }, false)).toEqual([]);
  });
});
