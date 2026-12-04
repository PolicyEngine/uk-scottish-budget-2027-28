import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  checkFolder,
  identifierKeyProblems,
  releaseForecastProblems,
  releaseOutlookProblems,
  releaseResultsProblems,
  withheldValueProblems,
} from "../../../scripts/check-public-files.mjs";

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
    const path = file({ meta: { status: "pre-measures outlook", placeholder: false, forecast: { vintage: "OBR EFO October 2026" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(path, true)).toEqual([]);
  });

  it("refuses a placeholder or synthetic file, and one on another forecast", () => {
    const placeholder = file({ meta: { placeholder: true, notice: "Illustrative figures, not results", forecast: { vintage: "OBR EFO October 2026" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(placeholder, true)).toEqual([expect.stringContaining("needs the outlook from a real run")]);
    // Only the real run's status passes: another status, or none, is refused
    const template = file({ meta: { status: "pre-release template", forecast: { vintage: "OBR EFO October 2026" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(template, true)).toEqual([expect.stringContaining("needs the outlook from a real run")]);
    const other = file({ meta: { status: "pre-measures outlook", placeholder: false, forecast: { vintage: "Another forecast" } } }, "outlook.json", folder());
    expect(releaseOutlookProblems(other, true)).toEqual([expect.stringContaining("results.json on the OBR EFO October 2026 one")]);
    const none = file({ meta: {} }, "outlook.json", folder());
    // No status and no forecast: refused on both counts
    expect(releaseOutlookProblems(none, true)).toEqual(
      expect.arrayContaining([expect.stringContaining("needs the outlook's forecast"), expect.stringContaining("from a real run")]),
    );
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
    // Any reason that is present counts, as in the Python twin (tests/test_withheld_values.py)
    const listed = file({ poverty: [{ year: 2026, value: 0.2, survey_households: "30+", withheld: [] }] }, "outlook.json");
    expect(withheldValueProblems(listed)).toHaveLength(1);
  });
});

describe("the guard's other checks", () => {
  it("refuses a survey record's identifier under any prefix", () => {
    // source_household_id is in the guards' own list since #33; another prefix is caught here
    const path = file({ rows: [{ donor_person_id: 1 }] }, "x.json");
    expect(identifierKeyProblems(path)).toEqual([expect.stringContaining("donor_person_id: identifier")]);
    expect(identifierKeyProblems(file({ rows: [{ council_code: "x" }] }, "y.json"))).toEqual([]);
  });

  it("reads a CSV header as Python's csv module does, the Python twin's cases too", () => {
    // tests/test_withheld_values.py has the same three files
    const csv = (name, text) => {
      const dir = mkdtempSync(join(tmpdir(), "csv-"));
      writeFileSync(join(dir, name), text);
      return checkFolder(dir);
    };
    // A byte-order mark before a column on the guards' list
    expect(csv("bom.csv", "\ufeffhousehold_id,year\n1,2027\n")).toEqual([expect.stringContaining("column household_id")]);
    // A column on the list under a "#" line
    expect(csv("note.csv", "# note,x\nhousehold_id,year\n1,2027\n")).toEqual([
      expect.stringContaining('household_id: identifier or weight under "#" lines'),
    ]);
    // A quote that closes mid-field: the field reads x_household_id
    expect(csv("quote.csv", '"x_household"_id,c\n1,2\n')).toEqual([expect.stringContaining("x_household_id: identifier")]);
  });

  it("refuses unfinished rows and empty package tables on a released build", () => {
    const measures = [
      { id: "a", status: "published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] },
      { id: "b", status: "provisional", budgetary_impact: [{ year: 2027, value_bn: 0.1 }] },
      { id: "c", status: "placeholder", placeholder: false, budgetary_impact: null },
    ];
    const path = file({ meta: { status: "published" }, measures, winners_losers: [], poverty: [{}], council_tax_bands: [{}], scotland_vs_rest_of_uk: [{}], ruk_better_off: [{}], ruk_income_histogram: [{}], households: [{}], income_tax_curve: [{}] }, "results.json");
    const problems = releaseResultsProblems(path, true);
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining("measure b is provisional but carries figures"),
        expect.stringContaining("measure c is placeholder"),
        expect.stringContaining("winners_losers is empty"),
      ]),
    );
    expect(releaseResultsProblems(path, false)).toEqual([]);
    // A package made before the store has no Scotland and rest-of-UK tables: not a final file
    const before = file({ ...JSON.parse(readFileSync(path, "utf8")), winners_losers: [{}], ruk_better_off: [], ruk_income_histogram: [] }, "results.json");
    expect(releaseResultsProblems(before, true)).toEqual(
      expect.arrayContaining([expect.stringContaining("ruk_better_off is empty"), expect.stringContaining("ruk_income_histogram is empty")]),
    );
  });

  it("passes a final file with a measure held for a model change, and refuses gaps", () => {
    const published = { id: "a", status: "published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] };
    const filled = { winners_losers: [{}], poverty: [{}], council_tax_bands: [{}], scotland_vs_rest_of_uk: [{}], ruk_better_off: [{}], ruk_income_histogram: [{}], households: [{}], income_tax_curve: [{}] };
    const measures = [
      published,
      { id: "held", status: "pending", route: "needs-pe-uk-first", budgetary_impact: null },
      // Computed, awaiting sign-off: listed with no figures
      { id: "unsigned", status: "provisional", route: "dashboard-param", budgetary_impact: null },
      // Modelled and in the calculator, its population results under review
      { id: "review", status: "held", route: "dashboard-structural", reason: "Under review.", budgetary_impact: null },
      { id: "ledger", status: "ledger", budgetary_impact: null },
      { id: "nc", status: "not-computable", budgetary_impact: null },
    ];
    const final = file({ meta: { status: "published" }, measures, ...filled }, "results.json");
    expect(releaseResultsProblems(final, true)).toEqual([]);
    const noHouseholds = file({ meta: { status: "published" }, measures, ...filled, households: [] }, "results.json");
    expect(releaseResultsProblems(noHouseholds, true)).toEqual([expect.stringContaining("households is empty")]);
    const nothing = file({ meta: { status: "published" }, measures: measures.slice(1), ...filled }, "results.json");
    expect(releaseResultsProblems(nothing, true)).toEqual([expect.stringContaining("no published measure")]);
  });

  it("refuses a held measure with figures or with no reason", () => {
    const filled = { winners_losers: [{}], poverty: [{}], council_tax_bands: [{}], scotland_vs_rest_of_uk: [{}], ruk_better_off: [{}], ruk_income_histogram: [{}], households: [{}], income_tax_curve: [{}] };
    const measures = [
      { id: "a", status: "published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] },
      { id: "figures", status: "held", reason: "Under review.", budgetary_impact: [{ year: 2027, value_bn: 0.1 }] },
      { id: "silent", status: "held", reason: null, budgetary_impact: null },
    ];
    expect(releaseResultsProblems(file({ meta: { status: "published" }, measures, ...filled }, "results.json"), true)).toEqual([
      expect.stringContaining("measure figures is held but carries figures"),
      expect.stringContaining("measure silent is held without a reason"),
    ]);
  });

  it("refuses a pending measure that is not held for a model change, and any other status", () => {
    const filled = { winners_losers: [{}], poverty: [{}], council_tax_bands: [{}], scotland_vs_rest_of_uk: [{}], ruk_better_off: [{}], ruk_income_histogram: [{}], households: [{}], income_tax_curve: [{}] };
    const measures = [
      { id: "a", status: "published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] },
      // Not run: no parameter values yet, or a baseline change only (#36)
      { id: "unrun", status: "pending", route: "dashboard-param", reason: "Not run yet: no parameter values or modifier.", budgetary_impact: null },
      { id: "draft", status: "draft", budgetary_impact: null },
      { id: "cased", status: "Published", budgetary_impact: [{ year: 2027, value_bn: -0.1 }] },
      { id: "empty", status: "published", budgetary_impact: null },
    ];
    const problems = releaseResultsProblems(file({ meta: { status: "published" }, measures, ...filled }, "results.json"), true);
    expect(problems).toEqual([
      expect.stringContaining("measure unrun is pending but has not been run (route dashboard-param)"),
      expect.stringContaining("measure draft is draft"),
      expect.stringContaining("measure cased is Published"),
      expect.stringContaining("measure empty is published without figures"),
    ]);
  });
});
