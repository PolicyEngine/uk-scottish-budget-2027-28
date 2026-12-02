import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../../test/templateResults.json";
import LivingStandardsView from "../../views/LivingStandardsView";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { shortYearLabels } from "../poverty/ChildPovertyCard";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";
import { ONE_OR_ALL_NOTICE } from "../../utils/selectionRun";
import GiniChangeCard, { GINI_FALLBACK } from "./GiniChangeCard";
import GrowthWithPoliciesCard, { GROWTH_FALLBACK } from "./GrowthWithPoliciesCard";
import { formatGiniChange, giniCsv, giniPoints, giniSentence } from "./giniData";
import { currentLawGrowth, formatEffect, formatGrowth, growthCsv, growthPoints, growthSentence } from "./growthData";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=living"));
afterEach(cleanup);

// Synthetic policies, rows and outlook, in the contract's format: illustrative figures, not results
const WITHHELD = "rests on too few survey households";
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const impact = YEARS.map(({ year }) => ({ year, value_bn: -0.1, survey_households: "30+" }));
const catalogue = buildMeasureCatalogue(
  ["a", "b", "c"].map((id) => ({ id, name: `Policy ${id.toUpperCase()}`, description: id, topic: "income_tax", budgetary_impact: impact })),
);
const [A, B, C] = ["a", "b", "c"].map((id) => catalogue.byId.get(id));
const ALL = [A, B, C];
const DECILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// Policy A adds 0.004 to deciles 1 to 4 and nothing above; the package adds 0.01 to 1 to 5 and takes 0.002 from 6 to 10.
// Decile 3 of the package after housing costs in 2028-29 is withheld.
const effect = (measure_id, decile) => (measure_id === "package" ? (decile <= 5 ? 0.01 : -0.002) : measure_id === "a" ? (decile <= 4 ? 0.004 : 0) : 0.001);
const GROWTH = ["a", "b", "c", "package"].flatMap((measure_id) =>
  YEARS.flatMap(({ year }) =>
    ["ahc", "bhc"].flatMap((basis) =>
      DECILES.map((decile) =>
        measure_id === "package" && year === 2028 && basis === "ahc" && decile === 3
          ? { measure_id, year, basis, decile, value: null, survey_households: null, withheld: WITHHELD }
          : { measure_id, year, basis, decile, value: effect(measure_id, decile), survey_households: "30+" },
      ),
    ),
  ),
);
// Growth under current law for 2028-29 only (the outlook's first year has no year before); decile 7 withheld
const OUTLOOK = {
  meta: { years: YEARS },
  median_income: [],
  income_growth_by_decile: ["ahc", "bhc"].flatMap((basis) =>
    DECILES.map((decile) =>
      decile === 7
        ? { year: 2028, basis, decile, value: null, survey_households: null, withheld: WITHHELD }
        : { year: 2028, basis, decile, value: 0.02, survey_households: "30+" },
    ),
  ),
};
// The Gini falls by 0.0012 with the package and by 0.0004 with policy A; policy B's 2028-29 figure is withheld
const giniValue = { a: -0.0004, b: 0.0002, c: 0, package: -0.0012 };
const GINI = ["a", "b", "c", "package"].flatMap((measure_id) =>
  YEARS.flatMap(({ year }) =>
    ["ahc", "bhc"].map((basis) =>
      measure_id === "b" && year === 2028
        ? { measure_id, year, basis, value: null, survey_households: null, withheld: WITHHELD }
        : { measure_id, year, basis, value: giniValue[measure_id] * (basis === "bhc" ? 0.5 : 1), survey_households: "30+" },
    ),
  ),
);

const only = (rows, measure_id) => rows.filter((r) => r.measure_id === measure_id);
const withCatalogue = (node) => render(<MeasureCatalogueProvider catalogue={catalogue}>{node}</MeasureCatalogueProvider>);

describe("growth across the distribution, the data", () => {
  it("reads growth under current law from the outlook, or says there is none for the year", () => {
    expect(currentLawGrowth(null, 2028, "ahc")).toBeNull();
    expect(currentLawGrowth(OUTLOOK, 2027, "ahc")).toBeNull();
    const law = currentLawGrowth(OUTLOOK, 2028, "ahc");
    expect(law.get(1)).toEqual({ value: 0.02, withheld: false });
    expect(law.get(7)).toEqual({ value: null, withheld: true });
  });

  it("applies the effect to growth under current law, and withholds the result where either is withheld", () => {
    const points = growthPoints(only(GROWTH, "package"), 2028, "ahc", currentLawGrowth(OUTLOOK, 2028, "ahc"));
    expect(points).toHaveLength(10);
    // (1 + 0.02) * (1 + 0.01) - 1
    expect(points[0]).toMatchObject({ decile: 1, missing: false, effect: 0.01, baseline: 0.02, reformWithheld: false });
    expect(points[0].reform).toBeCloseTo(0.0302, 10);
    // The effect is withheld: current law is still shown, growth with the policies is not
    expect(points[2]).toMatchObject({ effect: null, effectWithheld: true, baseline: 0.02, reform: null, reformWithheld: true });
    // Current law is withheld: the effect is still shown, growth with the policies is not
    expect(points[6]).toMatchObject({ effect: -0.002, baseline: null, baselineWithheld: true, reform: null, reformWithheld: true });
  });

  it("gives the effect alone without the outlook, and no point for a year with no rows", () => {
    const points = growthPoints(only(GROWTH, "a"), 2027, "bhc", null);
    expect(points[0]).toMatchObject({ effect: 0.004, baseline: null, reform: null, baselineWithheld: false, reformWithheld: false });
    expect(growthPoints(only(GROWTH, "a"), 2031, "ahc", null).every((p) => p.missing)).toBe(true);
  });

  it("counts the deciles that gain and lose in its sentence, and never words a withheld figure", () => {
    const all = growthPoints(only(GROWTH, "package"), 2027, "ahc");
    expect(growthSentence(all, { yearLabel: "2027-28", basis: "ahc", plural: true })).toBe(
      "In 2027-28, the policies raise real income growth after housing costs in 5 of the 10 income deciles and lower it in 5.",
    );
    const held = growthPoints(only(GROWTH, "package"), 2028, "ahc");
    expect(growthSentence(held, { yearLabel: "2028-29", basis: "ahc", plural: true })).toBe(
      "In 2028-29, the policies lower real income growth after housing costs in 5 of the 9 income deciles shown and raise it in 4. 1 of the 10 is withheld.",
    );
    const one = growthPoints(only(GROWTH, "a"), 2027, "bhc");
    expect(growthSentence(one, { yearLabel: "2027-28", basis: "bhc", plural: false })).toBe(
      "In 2027-28, this policy raises real income growth before housing costs in 4 of the 10 income deciles and lowers it in none.",
    );
    const flat = one.map((p) => ({ ...p, effect: 0.00001 }));
    expect(growthSentence(flat, { yearLabel: "2027-28", basis: "bhc", plural: false })).toBe(
      "In 2027-28, this policy leaves real income growth before housing costs almost unchanged in each of the 10 income deciles.",
    );
    expect(growthSentence(growthPoints([], 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" })).toBeNull();
  });

  it("formats growth and the effect with a sign, and none on a rounded zero", () => {
    expect(formatGrowth(0.0302)).toBe("+3.02%");
    expect(formatGrowth(-0.004)).toBe("−0.40%");
    expect(formatEffect(0.004)).toBe("+0.40 points");
    expect(formatEffect(-0.00001)).toBe("0.00 points");
  });

  it("writes withheld in the CSV, never a blank or 0, and the effect alone without the outlook", () => {
    const points = growthPoints(only(GROWTH, "package"), 2028, "ahc", currentLawGrowth(OUTLOOK, 2028, "ahc"));
    const csv = growthCsv(points, { title: "Growth", withBaseline: true, withLabel: "With the policies" });
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[2]).toBe("Income decile,Current law,With the policies,Effect on growth");
    expect(lines[3]).toBe("1,0.02,0.0302,0.01");
    expect(lines[5]).toBe("3,0.02,withheld,withheld");
    expect(lines[9]).toBe("7,withheld,withheld,-0.002");
    expect(csv).toContain("These figures do not add up across policies");
    const alone = growthCsv(growthPoints(only(GROWTH, "a"), 2027, "ahc"), { title: "Growth", withBaseline: false, withLabel: "With this policy" });
    const aloneLines = alone.replace(/^﻿/, "").trim().split("\r\n");
    expect(aloneLines[2]).toBe("Income decile,Effect on growth");
    expect(aloneLines[3]).toBe("1,0.004");
    expect(alone).toContain("the effect on growth alone");
  });
});

describe("the change in income inequality, the data", () => {
  it("gives one point per year, withheld where the row is, missing where there is none", () => {
    expect(giniPoints(only(GINI, "package"), YEARS, "ahc")).toEqual([
      { year: 2027, label: "2027-28", missing: false, withheld: false, value: -0.0012 },
      { year: 2028, label: "2028-29", missing: false, withheld: false, value: -0.0012 },
    ]);
    expect(giniPoints(only(GINI, "b"), YEARS, "ahc")[1]).toEqual({ year: 2028, label: "2028-29", missing: false, withheld: true, value: null });
    expect(giniPoints([], YEARS, "ahc").every((p) => p.missing)).toBe(true);
  });

  it("words the band's year, and never a withheld or missing figure", () => {
    const [first] = giniPoints(only(GINI, "package"), YEARS, "ahc");
    expect(giniSentence(first, "ahc", { plural: true })).toBe(
      "In 2027-28, the policies lower inequality in household income after housing costs: the Gini coefficient falls by 0.0012.",
    );
    const [rise, held] = giniPoints(only(GINI, "b"), YEARS, "bhc");
    expect(giniSentence(rise, "bhc", { plural: false })).toBe(
      "In 2027-28, this policy raises inequality in household income before housing costs: the Gini coefficient rises by 0.0001.",
    );
    expect(giniSentence(held, "bhc", { plural: false })).toBeNull();
    const [flat] = giniPoints(only(GINI, "c"), YEARS, "ahc");
    expect(giniSentence(flat, "ahc", { plural: false })).toBe("In 2027-28, this policy leaves inequality in household income after housing costs almost unchanged.");
    expect(giniSentence(giniPoints([], YEARS, "ahc")[0], "ahc")).toBeNull();
  });

  it("formats a change with its sign, and writes withheld in the CSV", () => {
    expect(formatGiniChange(-0.0012)).toBe("−0.0012");
    expect(formatGiniChange(0.00004)).toBe("0.0000");
    expect(formatGiniChange(null)).toBe("withheld");
    const csv = giniCsv(giniPoints(only(GINI, "b"), YEARS, "ahc"), { title: "Gini" });
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines.slice(2, 5)).toEqual(["Year,Change in the Gini coefficient", "2027-28,0.0002", "2028-29,withheld"]);
    expect(csv).toContain("These figures do not add up across policies");
  });
});

describe("Growth across the distribution, with the policies", () => {
  const card = () => screen.getByTestId("growth-with-policies-card");

  it("is not available in a file without the table, and pending while the table is empty", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={undefined} selected={ALL} year={YEARS[0]} />);
    expect(within(card()).getByText(NOT_AVAILABLE)).toBeTruthy();
    cleanup();
    withCatalogue(<GrowthWithPoliciesCard rows={[]} selected={ALL} year={YEARS[0]} />);
    expect(within(card()).getByText(PENDING)).toBeTruthy();
    expect(card().textContent).toContain(GROWTH_FALLBACK);
  });

  it("shows the package for all the policies, with growth under current law beside it", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={ALL} year={YEARS[1]} outlook={OUTLOOK} basis="bhc" />);
    expect(card().textContent).toContain("Growth across the distribution, with the policies, 2028-29");
    expect(card().textContent).toContain("In 2028-29, the policies raise real income growth before housing costs in 5 of the 10 income deciles and lower it in 5.");
    expect(card().querySelector(".recharts-surface")).toBeTruthy();
    // The two bars' key, and no "effect alone" note
    expect(within(card()).getByRole("button", { name: /Current law/ })).toBeTruthy();
    expect(within(card()).getByRole("button", { name: /With the policies/ })).toBeTruthy();
    expect(screen.queryByTestId("growth-effect-only-note")).toBeNull();
    // Current law is withheld for decile 7: no bar there, and the note names it
    expect(screen.getByTestId("growth-withheld-note").textContent).toContain("Withheld: income decile 7.");
    expect(card().querySelector(".recharts-surface").textContent).toContain("withheld");
  });

  it("marks a decile whose effect is withheld, and names it", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={ALL} year={YEARS[1]} outlook={OUTLOOK} basis="ahc" />);
    const note = screen.getByTestId("growth-withheld-note").textContent;
    expect(note).toContain("Withheld: income decile 7.");
    expect(note).toContain("Withheld (marked *): growth with the policies in income decile 3.");
    expect(card().querySelector(".recharts-surface").textContent).toContain("3*");
    expect(card().querySelector(".chart-description").textContent).toContain("1 of the 10 is withheld.");
  });

  it("shows the effect alone, and says so, when the outlook has no growth for the year", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={ALL} year={YEARS[0]} outlook={OUTLOOK} basis="ahc" />);
    expect(screen.getByTestId("growth-effect-only-note").textContent).toBe(
      "Growth under current law is not available for 2027-28, so this shows the policies' effect on growth alone.",
    );
    expect(within(card()).queryByRole("button", { name: /Current law/ })).toBeNull();
    expect(within(card()).getByRole("button", { name: /^Options: Effect alone · After housing costs/ })).toBeTruthy();
    cleanup();
    // The same without the file at all
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={[A]} year={YEARS[1]} outlook={null} basis="ahc" />);
    expect(screen.getByTestId("growth-effect-only-note").textContent).toContain("this policy's effect on growth alone");
  });

  it("reads one policy's own rows when one is selected", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={[A]} year={YEARS[1]} outlook={OUTLOOK} basis="ahc" />);
    expect(card().textContent).toContain("In 2028-29, this policy raises real income growth after housing costs in 4 of the 10 income deciles and lowers it in none.");
    expect(within(card()).getByRole("button", { name: /With this policy/ })).toBeTruthy();
  });

  it("shows a notice, not a chart, for some but not all of the policies", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={[A, B]} year={YEARS[1]} outlook={OUTLOOK} basis="ahc" />);
    expect(within(card()).getByTestId("selection-notice").textContent).toBe(ONE_OR_ALL_NOTICE);
    expect(card().querySelector(".recharts-surface")).toBeNull();
    expect(card().textContent).toContain(GROWTH_FALLBACK);
  });

  it("says a policy that moves no decile's growth does not change it, in place of an empty chart", () => {
    const zero = DECILES.map((decile) => ({ measure_id: "a", year: 2027, basis: "ahc", decile, value: 0, survey_households: "30+" }));
    withCatalogue(<GrowthWithPoliciesCard rows={[...zero, ...only(GROWTH, "package")]} selected={[A]} year={YEARS[0]} outlook={null} basis="ahc" />);
    expect(screen.getByTestId("growth-no-effect").textContent).toBe("This policy does not change real income growth after housing costs in 2027-28.");
    expect(card().querySelector(".recharts-surface")).toBeNull();
    expect(screen.queryByTestId("growth-effect-only-note")).toBeNull();
  });

  it("does not say growth under current law is missing while the outlook is still being fetched", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={GROWTH} selected={ALL} year={YEARS[1]} outlook={null} outlookPending basis="ahc" />);
    expect(screen.queryByTestId("growth-effect-only-note")).toBeNull();
    expect(card().querySelector(".recharts-surface")).toBeTruthy();
  });

  it("says when the selection has no figures for the year", () => {
    const later = GROWTH.filter((r) => r.year === 2028);
    withCatalogue(<GrowthWithPoliciesCard rows={later} selected={[A]} year={YEARS[0]} outlook={OUTLOOK} basis="ahc" />);
    expect(card().textContent).toContain("No figures after housing costs for 2027-28.");
    expect(card().querySelector(".recharts-surface")).toBeNull();
  });
});

describe("Change in income inequality", () => {
  const card = () => screen.getByTestId("gini-change-card");

  it("is not available in a file without the table, and pending while the table is empty", () => {
    withCatalogue(<GiniChangeCard rows={undefined} selected={ALL} years={YEARS} year={YEARS[0]} />);
    expect(within(card()).getByText(NOT_AVAILABLE)).toBeTruthy();
    cleanup();
    withCatalogue(<GiniChangeCard rows={[]} selected={ALL} years={YEARS} year={YEARS[0]} />);
    expect(within(card()).getByText(PENDING)).toBeTruthy();
    expect(card().textContent).toContain(GINI_FALLBACK);
  });

  it("draws the package's change for each year when all the policies are selected", () => {
    withCatalogue(<GiniChangeCard rows={GINI} selected={ALL} years={YEARS} year={YEARS[0]} basis="ahc" />);
    expect(card().textContent).toContain("Change in income inequality, 2027-28");
    expect(card().textContent).toContain("In 2027-28, the policies lower inequality in household income after housing costs: the Gini coefficient falls by 0.0012.");
    const surface = card().querySelector(".recharts-surface");
    expect(surface.textContent).toContain("2027-28");
    expect(surface.textContent).toContain("2028-29");
    expect(surface.textContent).not.toContain("withheld");
  });

  it("draws every policy year the file lists, however many, from a table with the package's rows only", () => {
    const FIVE = [2027, 2028, 2029, 2030, 2031].map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
    const rows = FIVE.map(({ year }, i) => ({ measure_id: "package", year, basis: "ahc", value: -0.001 * (i + 1), survey_households: "30+" }));
    expect(giniPoints(rows, FIVE, "ahc").map((p) => [p.label, p.missing])).toEqual(FIVE.map((y) => [y.label, false]));
    withCatalogue(<GiniChangeCard rows={rows} selected={ALL} years={FIVE} year={FIVE[3]} basis="ahc" />);
    expect(card().textContent).toContain("In 2030-31, the policies lower inequality in household income after housing costs: the Gini coefficient falls by 0.0040.");
    const surface = card().querySelector(".recharts-surface").textContent;
    for (const { label } of FIVE) expect(surface).toContain(label);
    // On a phone five full labels would touch: short ones there, the full ones for three years or fewer
    expect([...shortYearLabels(giniPoints(rows, FIVE, "ahc"), true).values()]).toEqual(["27–28", "28–29", "29–30", "30–31", "31–32"]);
    expect(shortYearLabels(giniPoints(rows, FIVE, "ahc"), false)).toBeNull();
    expect(shortYearLabels(giniPoints(rows, FIVE.slice(0, 2), "ahc"), true)).toBeNull();
  });

  it("shows a withheld year as withheld, never in words", () => {
    withCatalogue(<GiniChangeCard rows={GINI} selected={[B]} years={YEARS} year={YEARS[1]} basis="ahc" />);
    expect(card().querySelector(".recharts-surface").textContent).toContain("withheld");
    expect(card().querySelector(".chart-description").textContent).toBe(GINI_FALLBACK);
  });

  it("shows a notice, not a chart, for some but not all of the policies", () => {
    withCatalogue(<GiniChangeCard rows={GINI} selected={[B, C]} years={YEARS} year={YEARS[0]} basis="ahc" />);
    expect(within(card()).getByTestId("selection-notice").textContent).toBe(ONE_OR_ALL_NOTICE);
    expect(card().querySelector(".recharts-surface")).toBeNull();
  });
});

describe("Living standards", () => {
  const view = (data, selected = ALL, year = YEARS[1], outlook = OUTLOOK) =>
    withCatalogue(<LivingStandardsView data={data} selected={selected} year={year} years={YEARS} outlook={outlook} onOpenTab={() => {}} />);

  it("says both cards are not available for a file without the tables", () => {
    const { growth_effect: _growth, gini_change: _gini, ...older } = results;
    view(older);
    expect(within(screen.getByTestId("living-standards-view")).getAllByText(NOT_AVAILABLE)).toHaveLength(2);
    expect(screen.getByText(/Without the policies/)).toBeTruthy();
  });

  it("says both cards are pending while the tables are empty", () => {
    view({ ...results, growth_effect: [], gini_change: [] });
    expect(within(screen.getByTestId("living-standards-view")).getAllByText(PENDING)).toHaveLength(2);
  });

  it("draws both cards from the tables, and one housing costs choice moves both", () => {
    view({ ...results, growth_effect: GROWTH, gini_change: GINI });
    const growth = screen.getByTestId("growth-with-policies-card");
    const gini = screen.getByTestId("gini-change-card");
    expect(within(screen.getByTestId("living-standards-view")).queryByText(NOT_AVAILABLE)).toBeNull();
    expect(gini.textContent).toContain("after housing costs: the Gini coefficient falls by 0.0012.");
    fireEvent.click(within(gini).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Before housing costs" }));
    expect(window.location.search).toContain("living=bhc");
    expect(gini.textContent).toContain("before housing costs: the Gini coefficient falls by 0.0006.");
    expect(growth.textContent).toContain("real income growth before housing costs");
  });
});
