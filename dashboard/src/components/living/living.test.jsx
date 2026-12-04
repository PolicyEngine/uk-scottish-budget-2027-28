import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../../test/templateResults.json";
import LivingStandardsView from "../../views/LivingStandardsView";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { LivingCards, STATE_PENSION_AGE_NOTE } from "../outlook/OutlookCards";
import { shortYearLabels } from "./YearTick";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";
import { ONE_OR_ALL_NOTICE } from "../../utils/selectionRun";
import GiniChangeCard, { GINI_FALLBACK } from "./GiniChangeCard";
import GrowthWithPoliciesCard, { GROWTH_FALLBACK, GROWTH_TITLE, SHOWS } from "./GrowthWithPoliciesCard";
import { formatGiniChange, giniCsv, giniPoints, giniSentence } from "./giniData";
import { changesNothing, chartRows, currentLawGrowth, formatEffect, formatGrowth, growthByYear, growthCsv, growthPoints, growthSentence, yearsIn } from "./growthData";
import { FIFTHS, GROUPING_PARAM, GROUPINGS, TENTHS, groupingsIn, readGrouping } from "./growthGroups";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead. It has no
// pointer either: a test opens a chart's tooltip on one year by setting
// `tooltip.year` to that year's place in the chart (Recharts' defaultIndex)
const tooltip = vi.hoisted(() => ({ year: undefined }));
vi.mock("recharts", async (original) => {
  const actual = await original();
  const ChartTooltip = actual.Tooltip;
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
    Tooltip: (props) => <ChartTooltip {...props} defaultIndex={tooltip.year} />,
  };
});

// What each card hands its Download menu (chartDownloads), kept so a test can read the image's key and
// notes and the CSV as the card builds them; the downloads themselves are untouched
const downloads = vi.hoisted(() => ({ specs: [] }));
vi.mock("../../utils/chartDownloads", async (original) => {
  const actual = await original();
  return {
    ...actual,
    chartDownloads: (spec) => {
      downloads.specs.push(spec);
      return actual.chartDownloads(spec);
    },
  };
});
const downloadOf = (name) => downloads.specs.findLast((spec) => spec.name === name);

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=living"));
afterEach(() => {
  cleanup();
  downloads.specs.length = 0;
  tooltip.year = undefined;
});

// A phone: the growth chart keeps each year's cluster readable, so it is wider than its card and scrolls
function onAPhone(run) {
  const width = (name, value) =>
    Object.defineProperty(HTMLDivElement.prototype, name, {
      configurable: true,
      get() {
        return this.classList.contains("outlook-growth-scroll") ? value : 0;
      },
    });
  width("scrollWidth", 560);
  width("clientWidth", 311);
  try {
    run();
  } finally {
    delete HTMLDivElement.prototype.scrollWidth;
    delete HTMLDivElement.prototype.clientWidth;
  }
}

// Synthetic policies, rows and outlook, in the contract's format: illustrative figures, not results
const WITHHELD = "rests on too few survey households";
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const FIVE = [2027, 2028, 2029, 2030, 2031].map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
const BASES = ["ahc", "bhc"];
const impact = YEARS.map(({ year }) => ({ year, value_bn: -0.1, survey_households: "30+" }));
const catalogue = buildMeasureCatalogue(
  ["a", "b", "c"].map((id) => ({ id, name: `Policy ${id.toUpperCase()}`, description: id, topic: "income_tax", budgetary_impact: impact })),
);
const [A, B, C] = ["a", "b", "c"].map((id) => catalogue.byId.get(id));
const ALL = [A, B, C];
const DECILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const QUINTILES = [1, 2, 3, 4, 5];
const RUNS = ["a", "b", "c", "package"];
const held = (keys) => ({ ...keys, value: null, survey_households: null, withheld: WITHHELD });
const shown = (keys, value) => ({ ...keys, value, survey_households: "30+" });

// Tenths. Policy A adds 0.004 to deciles 1 to 4 and nothing above; the package adds 0.01 to 1 to 5 and takes 0.002 from 6 to 10.
// Decile 3 of the package after housing costs in 2028-29 is withheld.
const effect = (measure_id, decile) => (measure_id === "package" ? (decile <= 5 ? 0.01 : -0.002) : measure_id === "a" ? (decile <= 4 ? 0.004 : 0) : 0.001);
const tenthRows = (years) =>
  RUNS.flatMap((measure_id) => years.flatMap(({ year }) => BASES.flatMap((basis) => DECILES.map((decile) => shown({ measure_id, year, basis, decile }, effect(measure_id, decile))))));
const GROWTH = tenthRows(YEARS).map((r) => (r.measure_id === "package" && r.year === 2028 && r.basis === "ahc" && r.decile === 3 ? held(r) : r));
// Fifths, the contract's rows with a `quintile` key and no `decile`. Policy A adds 0.003 to fifths 1 and 2; the package adds
// 0.006 to 1 to 3 and takes 0.001 from 4 and 5. Fifth 2 of the package after housing costs in 2028-29 is withheld.
const fifthEffect = (measure_id, quintile) => (measure_id === "package" ? (quintile <= 3 ? 0.006 : -0.001) : measure_id === "a" ? (quintile <= 2 ? 0.003 : 0) : 0.001);
const fifthRows = (years) =>
  RUNS.flatMap((measure_id) => years.flatMap(({ year }) => BASES.flatMap((basis) => QUINTILES.map((quintile) => shown({ measure_id, year, basis, quintile }, fifthEffect(measure_id, quintile))))));
const FIFTH_ROWS = fifthRows(YEARS).map((r) => (r.measure_id === "package" && r.year === 2028 && r.basis === "ahc" && r.quintile === 2 ? held(r) : r));
// The file the next run writes: both groupings in the one table
const BOTH = [...GROWTH, ...FIFTH_ROWS];

// Growth under current law by tenths for 2028-29 only (as a file whose first year is 2027-28: no year before it); decile 7 withheld
const OUTLOOK = {
  meta: { years: YEARS },
  median_income: [],
  income_growth_by_decile: BASES.flatMap((basis) => DECILES.map((decile) => (decile === 7 ? held({ year: 2028, basis, decile }) : shown({ year: 2028, basis, decile }, 0.02)))),
};
// The same with growth by fifths for both years: the lowest fifth falls by 1%, the rest rise by 2%; fifth 5 is withheld in 2028-29
const OUTLOOK_BOTH = {
  ...OUTLOOK,
  income_growth_by_quintile: YEARS.flatMap(({ year }) =>
    BASES.flatMap((basis) =>
      QUINTILES.map((quintile) => (year === 2028 && quintile === 5 ? held({ year, basis, quintile }) : shown({ year, basis, quintile }, quintile === 1 ? -0.01 : 0.02))),
    ),
  ),
};
// Five policy years, nothing withheld, with growth under current law for each
const FIVE_ROWS = [...tenthRows(FIVE), ...fifthRows(FIVE)];
const FIVE_OUTLOOK = {
  meta: { years: FIVE },
  median_income: [],
  income_growth_by_decile: FIVE.flatMap(({ year }) => BASES.flatMap((basis) => DECILES.map((decile) => shown({ year, basis, decile }, 0.02)))),
  income_growth_by_quintile: FIVE.flatMap(({ year }) => BASES.flatMap((basis) => QUINTILES.map((quintile) => shown({ year, basis, quintile }, 0.02)))),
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
  it("reads growth under current law from the outlook, by tenths or fifths, or says there is none for the year", () => {
    expect(currentLawGrowth(null, 2028, "ahc")).toBeNull();
    expect(currentLawGrowth(OUTLOOK, 2027, "ahc")).toBeNull();
    const law = currentLawGrowth(OUTLOOK, 2028, "ahc");
    expect(law.get(1)).toEqual({ value: 0.02, withheld: false });
    expect(law.get(7)).toEqual({ value: null, withheld: true });
    // Fifths come from their own table; a file without it has none
    expect(currentLawGrowth(OUTLOOK, 2028, "ahc", FIFTHS)).toBeNull();
    const fifths = currentLawGrowth(OUTLOOK_BOTH, 2028, "ahc", FIFTHS);
    expect(fifths.size).toBe(5);
    expect(fifths.get(1)).toEqual({ value: -0.01, withheld: false });
    expect(fifths.get(5)).toEqual({ value: null, withheld: true });
  });

  it("applies the effect to growth under current law, and withholds the result where either is withheld", () => {
    const points = growthPoints(only(GROWTH, "package"), 2028, "ahc", currentLawGrowth(OUTLOOK, 2028, "ahc"));
    expect(points).toHaveLength(10);
    // (1 + 0.02) * (1 + 0.01) - 1; the effect is its difference from current law, in points
    expect(points[0]).toMatchObject({ group: 1, missing: false, effectIsRatio: false, baseline: 0.02, reformWithheld: false });
    expect(points[0].reform).toBeCloseTo(0.0302, 10);
    expect(points[0].effect).toBeCloseTo(0.0102, 10);
    // The effect is withheld: current law is still known, growth with the policies is withheld
    expect(points[2]).toMatchObject({ effect: null, effectWithheld: true, baseline: 0.02, reform: null, reformWithheld: true });
    // Current law is withheld: the effect is still shown, the file's ratio standing in, growth with the policies is not
    expect(points[6]).toMatchObject({ effect: -0.002, effectIsRatio: true, baseline: null, baselineWithheld: true, reform: null, reformWithheld: true });
  });

  it("gives the effect alone without the outlook, and no point for a year with no rows", () => {
    const points = growthPoints(only(GROWTH, "a"), 2027, "bhc", null);
    expect(points[0]).toMatchObject({ effect: 0.004, effectIsRatio: true, baseline: null, reform: null, baselineWithheld: false, reformWithheld: false });
    expect(growthPoints(only(GROWTH, "a"), 2031, "ahc", null).every((p) => p.missing)).toBe(true);
  });

  it("reads fifths from the rows with a quintile and tenths from the rows with a decile, never one for the other", () => {
    expect(groupingsIn(BOTH)).toEqual(["fifths", "tenths"]);
    expect(groupingsIn(GROWTH)).toEqual(["tenths"]);
    expect(groupingsIn(FIFTH_ROWS)).toEqual(["fifths"]);
    expect(groupingsIn(undefined)).toEqual([]);
    const fifths = growthPoints(only(BOTH, "package"), 2027, "ahc", currentLawGrowth(OUTLOOK_BOTH, 2027, "ahc", FIFTHS), FIFTHS);
    // Each effect is growth with the policies less growth under current law
    for (const p of fifths) expect(p.effect).toBeCloseTo(p.reform - p.baseline, 12);
    // (1 - 0.01) * (1 + 0.006) - 1, so 0.006 of the growth factor is 0.594 points
    expect(fifths[0].reform).toBeCloseTo(-0.00406, 10);
    expect(fifths[0].effect).toBeCloseTo(0.00594, 10);
    // The tenths of a file with both are the tenths of a file with tenths only
    expect(growthPoints(only(BOTH, "package"), 2027, "ahc")).toEqual(growthPoints(only(GROWTH, "package"), 2027, "ahc"));
    // A file without fifth rows has no fifth points
    expect(growthPoints(only(GROWTH, "package"), 2027, "ahc", null, FIFTHS).every((p) => p.missing)).toBe(true);
  });

  it("gives the effect in percentage points, growth with the policies less growth under current law, in the chart and the CSV", () => {
    // María's case (#65): the lowest tenth in 2027-28, after housing costs
    const baseline = -0.0191;
    const withPolicies = -0.02822237;
    const ratio = (1 + withPolicies) / (1 + baseline) - 1;
    const rows = [{ measure_id: "package", year: 2027, basis: "ahc", decile: 1, value: ratio, survey_households: "30+" }];
    const currentLaw = new Map([[1, { value: baseline, withheld: false }]]);
    const [point] = growthPoints(rows, 2027, "ahc", currentLaw);
    expect(point.reform).toBeCloseTo(withPolicies, 10);
    // -0.91 points, not the ratio's -0.93
    expect(point.effect).toBeCloseTo(-0.00912237, 8);
    expect((100 * point.effect).toFixed(2)).toBe("-0.91");
    expect((100 * ratio).toFixed(2)).toBe("-0.93");
    const csv = growthCsv([{ year: 2027, label: "2027-28", hasBaseline: true, points: [point] }], { title: "t", withBaseline: true, withLabel: "With the policies" });
    expect(csv.trim().split(/\r?\n/).find((line) => line.startsWith("2027-28,1,"))).toBe("2027-28,1,-0.0191,-0.02822,-0.00912");
    expect(csv).not.toContain("change in the growth factor");
  });

  it("puts every policy year side by side: the effect for each, growth with the policies where current law is known", () => {
    const byYear = growthByYear(only(BOTH, "package"), YEARS, "ahc", OUTLOOK_BOTH, FIFTHS);
    expect(byYear.map((y) => [y.label, y.hasBaseline])).toEqual([
      ["2027-28", true],
      ["2028-29", true],
    ]);
    const effects = chartRows(byYear, "effect", FIFTHS);
    // The bars are in percentage points, growth with the policies less growth
    // under current law; the points keep the fractions. Fifth 1: 0.006 of the
    // growth factor on current law's -1% is 0.594 points
    const base5 = byYear[0].points[4].baseline;
    expect(effects[0]).toMatchObject({ label: "2027-28", withheld: [] });
    expect(effects[0].g1).toBeCloseTo(0.594, 10);
    expect(effects[0].g5).toBeCloseTo(-0.1 * (1 + base5), 10);
    expect(effects[0].points[0]).toEqual({ group: 1, value: expect.closeTo(0.00594, 12), withheld: false });
    expect(effects[1]).toMatchObject({ g2: null, withheld: [2] });
    // Growth with the policies is withheld where the effect (fifth 2) or current law (fifth 5) is
    const growth = chartRows(byYear, "growth", FIFTHS);
    expect(growth[1]).toMatchObject({ g2: null, g5: null, withheld: [2, 5] });
    expect(growth[0].g1).toBeCloseTo(-0.406, 6);
    // Tenths: the outlook has growth under current law for 2028-29 only, so growth is drawn for that year alone
    const tenths = growthByYear(only(BOTH, "package"), YEARS, "ahc", OUTLOOK_BOTH, TENTHS);
    expect(chartRows(tenths, "effect").map((r) => r.label)).toEqual(["2027-28", "2028-29"]);
    expect(chartRows(tenths, "growth").map((r) => r.label)).toEqual(["2028-29"]);
    expect(chartRows(tenths, "growth")[0].withheld).toEqual([3, 7]);
    // Every year the file lists, however many; a year with no row is left out; without a list, the rows' own years
    expect(growthByYear(only(FIVE_ROWS, "package"), FIVE, "bhc", FIVE_OUTLOOK, FIFTHS).map((y) => y.label)).toEqual(FIVE.map((y) => y.label));
    expect(growthByYear(only(GROWTH, "a"), FIVE, "ahc").map((y) => y.label)).toEqual(["2027-28", "2028-29"]);
    expect(yearsIn(only(GROWTH, "a"))).toEqual(YEARS);
  });

  it("counts the groups that gain and lose in the first and the last year, and never words a withheld figure", () => {
    const rows = (measure, basis, groups = TENTHS, table = BOTH) => chartRows(growthByYear(only(table, measure), YEARS, basis, null, groups), "effect", groups);
    expect(growthSentence(rows("package", "ahc"), { basis: "ahc", plural: true })).toBe(
      "In 2027-28 the policies raise real income growth after housing costs in 5 of the 10 tenths and lower it in 5; in 2028-29 they lower growth in 5 of the 9 tenths shown and raise it in 4.",
    );
    expect(growthSentence(rows("package", "ahc", FIFTHS), { basis: "ahc", plural: true, groups: FIFTHS })).toBe(
      "In 2027-28 the policies raise real income growth after housing costs in 3 of the 5 fifths and lower it in 2; in 2028-29 they raise growth in 2 of the 4 fifths shown and lower it in 2.",
    );
    expect(growthSentence(rows("a", "bhc"), { basis: "bhc", plural: false })).toBe(
      "In 2027-28 this policy raises real income growth before housing costs in 4 of the 10 tenths and lowers it in none; in 2028-29 it raises growth in 4 of the 10 tenths and lowers it in none.",
    );
    // One year: that year alone
    expect(growthSentence(rows("a", "bhc", FIFTHS).slice(0, 1), { basis: "bhc", plural: false, groups: FIFTHS })).toBe(
      "In 2027-28 this policy raises real income growth before housing costs in 2 of the 5 fifths and lowers it in none.",
    );
    const flat = rows("a", "bhc").map((row) => ({ ...row, points: row.points.map((p) => ({ ...p, value: 0.00001 })) }));
    expect(growthSentence(flat, { basis: "bhc", plural: false })).toBe(
      "In 2027-28 this policy leaves real income growth before housing costs almost unchanged in each of the 10 tenths; in 2028-29 it leaves growth almost unchanged in each of the 10 tenths.",
    );
    const allHeld = rows("package", "ahc", FIFTHS).map((row, i) => (i === 0 ? { ...row, points: row.points.map((p) => ({ ...p, value: null, withheld: true })) } : row));
    expect(growthSentence(allHeld, { basis: "ahc", groups: FIFTHS })).toBe(
      "In 2027-28 every fifth's figure is withheld; in 2028-29 the policies raise real income growth after housing costs in 2 of the 4 fifths shown and lower it in 2.",
    );
    expect(growthSentence([], { basis: "ahc" })).toBeNull();
  });

  it("formats growth and the effect with a sign, none on a rounded zero, and a dash without a figure", () => {
    expect(formatGrowth(0.0302)).toBe("+3.02%");
    expect(formatGrowth(-0.004)).toBe("−0.40%");
    expect(formatEffect(0.004)).toBe("+0.40 points");
    expect(formatEffect(0.004, "")).toBe("+0.40");
    expect(formatEffect(-0.00001)).toBe("0.00 points");
    expect(formatGrowth(null)).toBe("–");
    expect(formatEffect(null, "")).toBe("–");
  });

  it("knows a policy that moves no group in any year, and not one with a withheld figure", () => {
    const zero = YEARS.flatMap(({ year }) => DECILES.map((decile) => shown({ measure_id: "a", year, basis: "ahc", decile }, 0)));
    expect(changesNothing(growthByYear(zero, YEARS, "ahc"))).toBe(true);
    expect(changesNothing(growthByYear([...zero.slice(1), held(zero[0])], YEARS, "ahc"))).toBe(false);
    expect(changesNothing(growthByYear(only(GROWTH, "a"), YEARS, "ahc"))).toBe(false);
    expect(changesNothing([])).toBe(false);
  });

  it("writes the CSV a row per year and group, withheld in words, never a blank or 0", () => {
    const lines = (csv) => csv.replace(/^﻿/, "").trim().split("\r\n");
    const tenths = growthByYear(only(BOTH, "package"), YEARS, "ahc", OUTLOOK_BOTH, TENTHS);
    const csv = growthCsv(tenths, { title: "Growth", withBaseline: true, withLabel: "With the policies" });
    const rows = lines(csv);
    expect(rows[2]).toBe("Financial year,Income decile,Current law,With the policies,Effect on growth");
    // The outlook has no growth by tenths for 2027-28: said in words, with the effect beside it
    expect(rows[3]).toBe("2027-28,1,not available,not available,0.01");
    // The effect is growth with the policies less current law: 0.0302 - 0.02
    expect(rows[13]).toBe("2028-29,1,0.02,0.0302,0.0102");
    expect(rows[15]).toBe("2028-29,3,0.02,withheld,withheld");
    expect(rows[19]).toBe("2028-29,7,withheld,withheld,-0.002");
    expect(rows.filter((line) => /^20\d\d-\d\d,/.test(line))).toHaveLength(20);
    expect(csv).toContain("# withheld: the figure rests on too few survey households to publish");
    expect(csv).toContain("# not available: the forecast has no growth under current law for that year");
    expect(csv).toContain("These figures do not add up across policies");
    // Fifths: a column of quintiles, five rows a year
    const fifths = lines(growthCsv(growthByYear(only(BOTH, "package"), YEARS, "ahc", OUTLOOK_BOTH, FIFTHS), { title: "Growth", withBaseline: true, withLabel: "With the policies", groups: FIFTHS }));
    expect(fifths[2]).toBe("Financial year,Income quintile,Current law,With the policies,Effect on growth");
    expect(fifths[3]).toBe("2027-28,1,-0.01,-0.00406,0.00594");
    expect(fifths[9]).toBe("2028-29,2,0.02,withheld,withheld");
    expect(fifths[12]).toBe("2028-29,5,withheld,withheld,-0.001");
    expect(fifths.filter((line) => /^20\d\d-\d\d,/.test(line))).toHaveLength(10);
    // Without the outlook: the effect alone
    const alone = growthCsv(growthByYear(only(GROWTH, "a"), YEARS, "ahc"), { title: "Growth", withBaseline: false, withLabel: "With this policy" });
    expect(lines(alone)[2]).toBe("Financial year,Income decile,Effect on growth");
    expect(lines(alone)[3]).toBe("2027-28,1,0.004");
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
  const bars = () => card().querySelectorAll("path.recharts-rectangle");
  const sentence = () => card().querySelector(".chart-description").textContent;
  const openOptions = () => fireEvent.click(within(card()).getByRole("button", { name: /^Options:/ }));
  const choose = (name) => fireEvent.click(screen.getByRole("radio", { name }));
  const show = (rows, props = {}) =>
    withCatalogue(<GrowthWithPoliciesCard rows={rows} selected={ALL} years={YEARS} outlook={OUTLOOK_BOTH} basis="ahc" {...props} />);

  it("is not available in a file without the table, and pending while the table is empty", () => {
    withCatalogue(<GrowthWithPoliciesCard rows={undefined} selected={ALL} years={YEARS} />);
    expect(within(card()).getByText(NOT_AVAILABLE)).toBeTruthy();
    cleanup();
    withCatalogue(<GrowthWithPoliciesCard rows={[]} selected={ALL} years={YEARS} />);
    expect(within(card()).getByText(PENDING)).toBeTruthy();
    expect(card().textContent).toContain(GROWTH_FALLBACK);
  });

  it("draws every policy year side by side, a bar per fifth, whichever the Show choice", () => {
    show(FIVE_ROWS, { years: FIVE, outlook: FIVE_OUTLOOK });
    expect(within(card()).getByRole("heading", { name: GROWTH_TITLE })).toBeTruthy();
    // Five years of five fifths
    expect(bars()).toHaveLength(25);
    const plot = () => card().querySelector(".recharts-surface").textContent;
    for (const { label } of FIVE) expect(plot()).toContain(label);
    expect(plot()).toContain("Real change on the year before (%)");
    expect(sentence()).toContain("With the policies, in 2027-28 real income after housing costs rises in 5 of the 5 fifths and falls in 0; in 2031-32 it rises in 5 of the 5 fifths and falls in 0.");
    openOptions();
    choose("Effect (pp)");
    expect(bars()).toHaveLength(25);
    for (const { label } of FIVE) expect(plot()).toContain(label);
    expect(plot()).toContain("Effect on growth (percentage points)");
    expect(sentence()).toContain(
      "In 2027-28 the policies raise real income growth after housing costs in 3 of the 5 fifths and lower it in 2; in 2031-32 they raise growth in 3 of the 5 fifths and lower it in 2.",
    );
    // Tenths: ten bars a year
    choose("Tenths");
    expect(bars()).toHaveLength(50);
  });

  it("offers the Autumn Budget's two Show options in its order, each explained, and opens on growth with the policies", () => {
    expect(SHOWS.map((option) => option.label)).toEqual(["Effect (pp)", "Growth with the policies (%)"]);
    expect(SHOWS.every((option) => option.description)).toBe(true);
    show(BOTH);
    expect(within(card()).getByRole("button", { name: "Options: Growth (%) · Fifths · After housing costs" })).toBeTruthy();
    openOptions();
    const radios = within(screen.getByRole("dialog")).getAllByRole("radio");
    expect(radios.map((radio) => radio.textContent)).toEqual(["Effect (pp)", "Growth with the policies (%)", "Fifths", "Tenths", "After housing costs", "Before housing costs"]);
    expect(radios.filter((radio) => radio.getAttribute("aria-checked") === "true").map((radio) => radio.textContent)).toEqual([
      "Growth with the policies (%)",
      "Fifths",
      "After housing costs",
    ]);
    choose("Effect (pp)");
    expect(within(card()).getByRole("button", { name: "Options: Effect (pp) · Fifths · After housing costs" })).toBeTruthy();
  });

  it("draws fifths by default, with the key from the lowest fifth to the highest, and tenths when chosen", () => {
    show(BOTH);
    // Growth with the policies: 2027-28 whole; in 2028-29 fifth 2 (the effect) and fifth 5 (current law) are withheld
    expect(bars()).toHaveLength(8);
    expect(sentence()).toContain(
      "With the policies, in 2027-28 real income after housing costs rises in 4 of the 5 fifths and falls in 1; in 2028-29 it rises in 2 of the 3 fifths shown and falls in 1.",
    );
    const key = within(card()).getByTestId("growth-ramp-key");
    expect(key.textContent).toBe("Lowest fifthHighest fifth");
    expect(key.querySelectorAll(".outlook-ramp-swatches > span")).toHaveLength(5);
    expect(card().textContent).not.toMatch(/decile|quintile/i);
    openOptions();
    choose("Tenths");
    expect(new URLSearchParams(window.location.search).get(GROUPING_PARAM)).toBe("tenths");
    // The outlook has growth by tenths for 2028-29 only: ten tenths less the two withheld
    expect(bars()).toHaveLength(8);
    expect(within(card()).getByTestId("growth-ramp-key").textContent).toBe("Lowest tenthHighest tenth");
    expect(within(card()).getByTestId("growth-ramp-key").querySelectorAll(".outlook-ramp-swatches > span")).toHaveLength(10);
    expect(sentence()).toContain("With the policies, in 2028-29 real income after housing costs rises in 8 of the 8 tenths shown and falls in 0.");
    choose("Fifths");
    expect(new URLSearchParams(window.location.search).has(GROUPING_PARAM)).toBe(false);
    expect(bars()).toHaveLength(8);
    expect(within(card()).getByTestId("growth-ramp-key").textContent).toBe("Lowest fifthHighest fifth");
  });

  it("draws tenths and offers no choice of groups for a file with no fifth rows, whatever the address asks", () => {
    for (const search of ["/?tab=dashboard&sub=living", `/?tab=dashboard&sub=living&${GROUPING_PARAM}=fifths`]) {
      window.history.replaceState(null, "", search);
      show(GROWTH, { outlook: OUTLOOK });
      expect(within(card()).getByRole("button", { name: "Options: Growth (%) · After housing costs" })).toBeTruthy();
      expect(within(card()).getByTestId("growth-ramp-key").textContent).toBe("Lowest tenthHighest tenth");
      expect(bars()).toHaveLength(8);
      openOptions();
      expect(screen.queryByRole("radio", { name: "Fifths" })).toBeNull();
      expect(screen.queryByRole("radio", { name: "Tenths" })).toBeNull();
      choose("Effect (pp)");
      // Two years of ten tenths, less decile 3 in 2028-29
      expect(bars()).toHaveLength(19);
      cleanup();
    }
  });

  it("shows a withheld figure as withheld in the note, the tooltip and the table, never a bar, 0 or a blank", () => {
    tooltip.year = 1;
    show(BOTH);
    expect(within(card()).getByTestId("growth-withheld-note").textContent).toBe(
      "Withheld: the 2nd and 5th fifths in 2028-29. Each rests on too few survey households (disclosure).",
    );
    const tip = card().querySelector(".recharts-wrapper .chart-tooltip");
    expect(tip.querySelector(".chart-tooltip-label").textContent).toBe("2028-29, real change on the year before, with the policies");
    expect([...tip.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent)).toEqual([
      "1st fifth (lowest)−0.41%",
      "2nd fifthwithheld",
      "3rd fifth+2.61%",
      "4th fifth+1.90%",
      "5th fifth (highest)withheld",
    ]);
    // The effect: only the effect's own withheld cell
    openOptions();
    choose("Effect (pp)");
    expect(within(card()).getByTestId("growth-withheld-note").textContent).toBe(
      "Withheld: the 2nd fifth in 2028-29. It rests on too few survey households (disclosure).",
    );
    const effectTip = card().querySelector(".recharts-wrapper .chart-tooltip");
    expect(effectTip.querySelector(".chart-tooltip-label").textContent).toBe("2028-29, effect on real income growth, in percentage points");
    expect([...effectTip.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent)).toEqual([
      // In percentage points: the file's 0.006 of the growth factor on each fifth's own current law
      "1st fifth (lowest)+0.59",
      "2nd fifthwithheld",
      "3rd fifth+0.61",
      "4th fifth−0.10",
      "5th fifth (highest)−0.10",
    ]);
    // The table: a row per year, a column per fifth
    fireEvent.click(within(card()).getByRole("radio", { name: "Show as table" }));
    const table = within(card()).getByTestId("growth-with-policies-table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual([
      "Financial year",
      "Income fifth 1",
      "Income fifth 2",
      "Income fifth 3",
      "Income fifth 4",
      "Income fifth 5",
    ]);
    expect(card().textContent).toContain("Effect on real income growth, in percentage points, by income fifth: 1 is the lowest fifth, 5 the highest.");
    const second = within(table).getByRole("rowheader", { name: "2028-29" }).closest("tr");
    expect([...second.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["+0.59", "withheld", "+0.61", "−0.10", "−0.10"]);
    // No bars, so no key of their colours; the withheld cell is still named
    expect(within(card()).queryByTestId("growth-ramp-key")).toBeNull();
    expect(within(card()).getByTestId("growth-withheld-note")).toBeTruthy();
  });

  it("reads one policy's own rows when one is selected, and the package's for all of them", () => {
    show(BOTH, { selected: [A] });
    openOptions();
    choose("Effect (pp)");
    expect(sentence()).toContain(
      "In 2027-28 this policy raises real income growth after housing costs in 2 of the 5 fifths and lowers it in none; in 2028-29 it raises growth in 2 of the 5 fifths and lowers it in none.",
    );
    // Policy A's own rows have nothing withheld; the package's do
    expect(within(card()).queryByTestId("growth-withheld-note")).toBeNull();
    cleanup();
    show(BOTH, { selected: ALL });
    openOptions();
    choose("Effect (pp)");
    expect(sentence()).toContain("In 2027-28 the policies raise real income growth after housing costs in 3 of the 5 fifths and lower it in 2;");
    expect(within(card()).getByTestId("growth-withheld-note")).toBeTruthy();
  });

  it("shows a notice, not a chart, for some but not all of the policies", () => {
    show(BOTH, { selected: [A, B] });
    expect(within(card()).getByTestId("selection-notice").textContent).toBe(ONE_OR_ALL_NOTICE);
    expect(card().querySelector(".recharts-surface")).toBeNull();
    expect(card().textContent).toContain(GROWTH_FALLBACK);
    expect(within(card()).queryByRole("button", { name: /^Options:/ })).toBeNull();
  });

  it("gives the image the key and the notes, and the CSV every year, group and column", () => {
    show(BOTH);
    const spec = downloadOf("growth-with-policies-growth-by-quintile-ahc");
    expect(spec.exportOptions.title).toBe(GROWTH_TITLE);
    expect(spec.exportOptions.legendItems.map((item) => item.label)).toEqual(["1 Lowest fifth", "2", "3", "4", "5 Highest fifth"]);
    expect(new Set(spec.exportOptions.legendItems.map((item) => item.color)).size).toBe(5);
    expect(spec.exportOptions.notes).toEqual([
      "Withheld: the 2nd and 5th fifths in 2028-29.",
      "From 2028-29 the State Pension age is 67 for everyone in the model, which overstates the fall in the lowest incomes.",
    ]);
    const csv = spec.csv().replace(/^﻿/, "").split("\r\n");
    expect(csv[0]).toBe('"# Growth across the distribution, with the policies, 2027-28 to 2028-29: all the policies together, after housing costs"');
    expect(csv[2]).toBe("Financial year,Income quintile,Current law,With the policies,Effect on growth");
    expect(csv.filter((line) => /^20\d\d-\d\d,/.test(line))).toHaveLength(10);
    expect(csv).toContain("2028-29,2,0.02,withheld,withheld");
    expect(csv).toContain("2028-29,5,withheld,withheld,-0.001");
    // The effect by tenths: its own file name
    openOptions();
    choose("Effect (pp)");
    choose("Tenths");
    expect(downloadOf("growth-with-policies-effect-by-decile-ahc").exportOptions.legendItems).toHaveLength(10);
  });

  it("shows the effect alone, and says so, when the outlook has no growth under current law", () => {
    // An outlook without growth for these years, by either grouping
    show(BOTH, { outlook: { meta: { years: YEARS }, median_income: [] } });
    expect(screen.getByTestId("growth-current-law-note").textContent).toBe(
      "Growth under current law is not available, so this shows the policies' effect on growth alone.",
    );
    expect(within(card()).getByRole("button", { name: "Options: Effect (pp) · Fifths · After housing costs" })).toBeTruthy();
    expect(bars()).toHaveLength(9);
    openOptions();
    expect(screen.getByRole("radio", { name: "Growth with the policies (%)" }).disabled).toBe(true);
    cleanup();
    // The same without the file at all
    show(BOTH, { selected: [A], outlook: null });
    expect(screen.getByTestId("growth-current-law-note").textContent).toContain("this policy's effect on growth alone");
    cleanup();
    // An outlook with tenths only, and a results file with both: fifths show the effect alone, tenths show growth
    show(BOTH, { outlook: OUTLOOK });
    expect(screen.getByTestId("growth-current-law-note")).toBeTruthy();
    openOptions();
    choose("Tenths");
    expect(within(card()).getByRole("button", { name: "Options: Growth (%) · Tenths · After housing costs" })).toBeTruthy();
  });

  it("leaves out of growth with the policies a year the outlook has no growth for, and says which", () => {
    window.history.replaceState(null, "", `/?tab=dashboard&sub=living&${GROUPING_PARAM}=tenths`);
    show(BOTH);
    const plot = card().querySelector(".recharts-surface").textContent;
    expect(plot).toContain("2028-29");
    expect(plot).not.toContain("2027-28");
    expect(screen.getByTestId("growth-current-law-note").textContent).toBe(
      "Growth under current law is not available for 2027-28, so that year is not drawn. Effect (pp) shows it.",
    );
    openOptions();
    choose("Effect (pp)");
    expect(card().querySelector(".recharts-surface").textContent).toContain("2027-28");
    expect(screen.queryByTestId("growth-current-law-note")).toBeNull();
  });

  it("notes the State Pension age where growth itself is drawn for 2028-29, worded for the groups shown", () => {
    show(BOTH);
    expect(screen.getByTestId("growth-pension-age").textContent).toBe(
      "From 2028-29 the State Pension age is 67 for everyone in the model, which overstates the fall in the lowest incomes (see Caveats).",
    );
    openOptions();
    choose("Tenths");
    expect(screen.getByTestId("growth-pension-age").textContent).toBe(STATE_PENSION_AGE_NOTE);
    // The effect is a difference between two runs with the same State Pension age: no note
    choose("Effect (pp)");
    expect(screen.queryByTestId("growth-pension-age")).toBeNull();
    cleanup();
    // Growth by fifths for 2027-28 alone: the years do not reach it
    window.history.replaceState(null, "", "/?tab=dashboard&sub=living");
    show(BOTH, { years: YEARS.slice(0, 1) });
    expect(bars()).toHaveLength(5);
    expect(screen.queryByTestId("growth-pension-age")).toBeNull();
  });

  it("says a policy that moves no group's growth does not change it, in place of an empty chart", () => {
    const zero = YEARS.flatMap(({ year }) => DECILES.map((decile) => shown({ measure_id: "a", year, basis: "ahc", decile }, 0)));
    show([...zero, ...only(GROWTH, "package")], { selected: [A], outlook: OUTLOOK });
    expect(screen.getByTestId("growth-no-effect").textContent).toBe(
      "This policy does not change real income growth after housing costs in any year from 2027-28 to 2028-29.",
    );
    expect(card().querySelector(".recharts-surface")).toBeNull();
    expect(screen.queryByTestId("growth-current-law-note")).toBeNull();
    expect(within(card()).queryByRole("radio", { name: "Show as table" })).toBeNull();
  });

  it("does not say growth under current law is missing while the outlook is still being fetched", () => {
    show(BOTH, { outlook: null, outlookPending: true });
    expect(screen.queryByTestId("growth-current-law-note")).toBeNull();
    expect(card().querySelector(".recharts-surface")).toBeTruthy();
  });

  it("says when the selection has no figures for the housing costs chosen", () => {
    show(BOTH.filter((r) => r.basis === "bhc"), { selected: [A] });
    expect(card().textContent).toContain("No figures after housing costs for this selection.");
    expect(card().querySelector(".recharts-surface")).toBeNull();
  });

  it("scrolls sideways inside its card on a phone where the years do not fit, and lists the tapped year under the plot", () => {
    tooltip.year = 0;
    onAPhone(() => {
      window.history.replaceState(null, "", `/?tab=dashboard&sub=living&${GROUPING_PARAM}=tenths`);
      show(FIVE_ROWS, { years: FIVE, outlook: FIVE_OUTLOOK });
      expect(within(card()).getByTestId("growth-with-policies-scroll-hint").textContent).toBe(
        "Scroll sideways to see every year. Tap a year for each tenth's figure.",
      );
      const scroller = within(card()).getByTestId("growth-with-policies-scroll");
      expect(scroller.getAttribute("tabindex")).toBe("0");
      // Five clusters of 80px and the axis: wider than a 375px phone's card
      expect(parseInt(scroller.firstChild.style.getPropertyValue("--growth-min-width"), 10)).toBeGreaterThan(400);
      const panel = within(card()).getByTestId("growth-with-policies-year-panel");
      expect(scroller.contains(panel)).toBe(false);
      expect(panel.querySelector(".chart-tooltip-label").textContent).toBe(
        "2027-28, real change on the year before, with the policies, by income tenth (1 is the lowest)",
      );
      expect(panel.querySelectorAll(".chart-tooltip-row")).toHaveLength(10);
    });
    cleanup();
    // Five fifths a year keep 44px a cluster: five years fit a 375px phone's card (about 310px) with the axis,
    // whichever the bars are
    onAPhone(() => {
      window.history.replaceState(null, "", "/?tab=dashboard&sub=living");
      show(FIVE_ROWS, { years: FIVE, outlook: FIVE_OUTLOOK });
      const leastWidth = () => parseInt(within(card()).getByTestId("growth-with-policies-scroll").firstChild.style.getPropertyValue("--growth-min-width"), 10);
      expect(leastWidth()).toBeLessThan(311);
      openOptions();
      choose("Effect (pp)");
      expect(leastWidth()).toBeLessThan(311);
    });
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
    expect(growth.textContent).toContain("real income after housing costs");
    fireEvent.click(within(gini).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Before housing costs" }));
    expect(window.location.search).toContain("living=bhc");
    expect(gini.textContent).toContain("before housing costs: the Gini coefficient falls by 0.0006.");
    expect(growth.textContent).toContain("real income before housing costs");
  });

  it("draws every policy year on the growth card whichever year the page's Year pill is on", () => {
    const seen = (year) => {
      view({ ...results, growth_effect: BOTH, gini_change: GINI }, ALL, year, OUTLOOK_BOTH);
      const growth = screen.getByTestId("growth-with-policies-card");
      const out = { text: growth.textContent, bars: growth.querySelectorAll("path.recharts-rectangle").length };
      cleanup();
      return out;
    };
    const first = seen(YEARS[0]);
    expect(first.bars).toBe(8);
    expect(first.text).toContain("in 2027-28 real income after housing costs rises in 4 of the 5 fifths");
    expect(seen(YEARS[1])).toEqual(first);
  });

  it("shares one choice of fifths or tenths between the card and its twin on the Pre-measures forecast", () => {
    expect(readGrouping()).toBe("fifths");
    // Both views are kept mounted once visited: the two cards side by side
    withCatalogue(
      <>
        <LivingStandardsView data={{ ...results, growth_effect: BOTH, gini_change: GINI }} selected={ALL} year={YEARS[1]} years={YEARS} outlook={OUTLOOK_BOTH} onOpenTab={() => {}} />
        <LivingCards doc={OUTLOOK_BOTH} />
      </>,
    );
    const withPolicies = screen.getByTestId("growth-with-policies-card");
    const twin = screen.getByTestId("outlook-decile-growth");
    const keyOf = (node) => node.querySelector(".outlook-ramp-key").textContent;
    expect([keyOf(withPolicies), keyOf(twin)]).toEqual(["Lowest fifthHighest fifth", "Lowest fifthHighest fifth"]);
    // Chosen on the twin: the card with the policies follows, and the address keeps it
    fireEvent.click(within(twin).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Tenths" }));
    expect(new URLSearchParams(window.location.search).get(GROUPING_PARAM)).toBe("tenths");
    expect([keyOf(withPolicies), keyOf(twin)]).toEqual(["Lowest tenthHighest tenth", "Lowest tenthHighest tenth"]);
    expect(within(withPolicies).getByRole("button", { name: "Options: Growth (%) · Tenths · After housing costs" })).toBeTruthy();
    // The other parameters of the address are kept
    expect(window.location.search).toContain("tab=dashboard");
    expect(Object.keys(GROUPINGS)).toEqual(["fifths", "tenths"]);
  });
});
