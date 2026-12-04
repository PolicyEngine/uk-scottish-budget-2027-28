import { describe, expect, it } from "vitest";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import { NO_EFFECT, NO_MEASURES, cardMeasures, changeSeries, examplePlace, moreText } from "./exampleCards";
import { curveOf } from "./incomePosition";

// Synthetic measures and rows only, never model output. Alpha raises
// revenue, the others cost it; delta is in the calculator alone
const measure = (id, name, value_bn) => ({ id, name, calculator: true, status: "published", budgetary_impact: [{ year: 2027, value_bn }] });
const CATALOGUE = buildMeasureCatalogue([
  measure("alpha", "Alpha rate up", 1),
  measure("beta", "Beta payment raised", -2),
  measure("gamma", "Gamma freeze", -1),
]);
const colorOf = (id) => CATALOGUE.byId.get(id).color;

/** A row whose measures' parts in the Budget year, and in each later year, are those given. */
const row = (now, later = {}, overrides = {}) => ({
  id: "single_test",
  label: "Single adult, test",
  year: 2027,
  baseline_net_income: 20000,
  reform_net_income: 20000 + Object.values(now).reduce((a, b) => a + b, 0),
  change: Object.values(now).reduce((a, b) => a + b, 0),
  by_measure: Object.entries(now).map(([id, change]) => ({ id, name: `${id}, as the row names it`, change })),
  by_year: [
    { year: 2027, baseline: 20000, reform: 20000, change: 0, by_measure: now },
    ...[2028, 2029, 2030, 2031].map((year) => ({ year, baseline: 20000, reform: 20000, change: 0, by_measure: later[year] ?? {} })),
  ],
  ...overrides,
});

describe("a card's bars", () => {
  it("are the change in each policy year", () => {
    const by_year = [2027, 2028].map((year, i) => ({ year, baseline: 1, reform: 2, change: i * 10, by_measure: {} }));
    expect(changeSeries(row({}, {}, { by_year }))).toEqual([
      { year: 2027, change: 0 },
      { year: 2028, change: 10 },
    ]);
  });

  it("are left out for a row without them: an older file, or the pre-release one", () => {
    expect(changeSeries(row({}, {}, { by_year: undefined }))).toBeNull();
    expect(changeSeries(row({}, {}, { by_year: null }))).toBeNull();
    expect(changeSeries(row({}, {}, { by_year: [{ year: 2027, change: null }] }))).toBeNull();
  });
});

describe("a card's chips", () => {
  it("are the two measures with the largest effect this year, by absolute amount, each in its colour with its signed part", () => {
    const { chips, more, accent } = cardMeasures(row({ gamma: 41.06, beta: 8.96, alpha: -135.56 }), CATALOGUE);
    expect(chips).toEqual([
      { id: "alpha", name: "Alpha rate up", part: -135.56, from: null, color: colorOf("alpha") },
      { id: "gamma", name: "Gamma freeze", part: 41.06, from: null, color: colorOf("gamma") },
    ]);
    // The card takes the largest one's colour
    expect(accent).toBe(colorOf("alpha"));
    // A third or more is for the chips' tip
    expect(more.map(({ id }) => id)).toEqual(["beta"]);
    expect(moreText(more, "2027-28")).toBe("Also in 2027-28: Beta payment raised (+£9).");
  });

  it("leave out a measure worth under £1, and say nothing more of two or fewer", () => {
    const { chips, more } = cardMeasures(row({ alpha: 0.4, beta: 83.2, gamma: -0.5 }), CATALOGUE);
    expect(chips.map(({ id }) => id)).toEqual(["beta"]);
    expect(more).toEqual([]);
    expect(moreText(more, "2027-28")).toBeNull();
  });

  it("say when the first measure to move it starts, when none does this year", () => {
    // Beta moves it in 2030-31 only; in 2029-30 alpha and gamma do, gamma more
    const later = { 2029: { alpha: 3, gamma: -20 }, 2030: { beta: 500 } };
    const { chips, more, accent } = cardMeasures(row({ alpha: 0, beta: 0, gamma: 0.2 }, later), CATALOGUE);
    expect(chips).toEqual([{ id: "gamma", name: "Gamma freeze", part: null, from: 2029, color: colorOf("gamma") }]);
    expect(accent).toBe(colorOf("gamma"));
    expect(more).toEqual([]);
  });

  it("say the earlier year a measure moved it in, when none does this year or later", () => {
    const by_year = [
      { year: 2026, baseline: 20000, reform: 20100, change: 100, by_measure: { beta: 100, alpha: 0 } },
      { year: 2027, baseline: 20000, reform: 20000, change: 0, by_measure: { beta: 0, alpha: 0 } },
      { year: 2028, baseline: 20000, reform: 20000, change: 0, by_measure: { beta: 0, alpha: 0 } },
    ];
    const { chips, accent } = cardMeasures(row({ beta: 0, alpha: 0 }, {}, { by_year }), CATALOGUE);
    expect(chips).toEqual([{ id: "beta", name: "Beta payment raised", part: null, from: null, past: 2026, color: colorOf("beta") }]);
    expect(accent).toBe(colorOf("beta"));
    // Beside one that moves it this year, where there is room; a later year comes before an earlier one
    const both = cardMeasures(
      row({ alpha: -50, beta: 0 }, {}, { by_year: [by_year[0], { ...by_year[1], by_measure: { alpha: -50 } }, { ...by_year[2], by_measure: { gamma: 20 } }] }),
      CATALOGUE,
    );
    expect(both.chips.map(({ id, from, past }) => ({ id, from, past }))).toEqual([
      { id: "alpha", from: null, past: undefined },
      { id: "gamma", from: 2028, past: undefined },
    ]);
  });

  it("name a later measure the Budget year's rows do not have", () => {
    const household = row({ alpha: 0 }, { 2028: { beta: 12 } });
    expect(cardMeasures(household, CATALOGUE).chips).toMatchObject([{ name: "Beta payment raised", from: 2028 }]);
  });

  it("say so when no measure ever moves it, with no colour of a measure's", () => {
    const { chips, accent } = cardMeasures(row({ alpha: 0, beta: 0 }), CATALOGUE);
    expect(chips).toEqual([{ id: "none", name: NO_EFFECT, part: null, from: null, color: null }]);
    expect(accent).toBeNull();
  });

  it("never say no effect beside a change: parts under £1 can add up to one", () => {
    expect(cardMeasures(row({ alpha: 0.4, beta: 0.4 }), CATALOGUE)).toEqual(NO_MEASURES);
  });

  it("are left out for a row that does not say: an older file, or the pre-release one", () => {
    expect(cardMeasures(row({ alpha: 5 }, {}, { by_measure: undefined, by_year: undefined }), CATALOGUE)).toEqual(NO_MEASURES);
    expect(cardMeasures(row({ alpha: 5 }, {}, { by_measure: null, by_year: null, change: null }), CATALOGUE)).toEqual(NO_MEASURES);
    // With this year's parts and no later years, only this year is known
    expect(cardMeasures(row({ alpha: 5 }, {}, { by_year: undefined }), CATALOGUE).chips.map(({ id }) => id)).toEqual(["alpha"]);
    expect(cardMeasures(row({ alpha: 0 }, {}, { by_year: undefined }), CATALOGUE)).toEqual(NO_MEASURES);
  });

  it("read this year's parts from the years when the row has no split of its own", () => {
    expect(cardMeasures(row({ alpha: 5, beta: -7 }, {}, { by_measure: null }), CATALOGUE).chips.map(({ id, part }) => [id, part])).toEqual([
      ["beta", -7],
      ["alpha", 5],
    ]);
  });

  it("take the row's own name for a measure the catalogue does not list", () => {
    expect(cardMeasures(row({ omega: 5 }), CATALOGUE).chips).toMatchObject([{ name: "omega, as the row names it", color: null }]);
    expect(cardMeasures(row({}, { 2028: { omega: 5 } }), CATALOGUE).chips).toMatchObject([{ name: "omega", from: 2028 }]);
  });
});

describe("where an example sits", () => {
  // A straight curve: percentile p at £p,000 a year, adjusted
  const rows = ["baseline", "reform"].flatMap((side) =>
    Array.from({ length: 99 }, (_, i) => ({ year: 2027, side, percentile: i + 1, value: (i + 1) * 1000, survey_households: "30+" })),
  );
  const curves = { before: curveOf(rows, { year: 2027, side: "baseline" }), after: curveOf(rows, { year: 2027, side: "reform" }) };
  const household = { baseline_net_income: 18000, reform_net_income: 18100, people: { adults: 1, child_ages: [] } };

  it("is its percentile after the measures, with its equivalisation", () => {
    // One adult: £18,100 adjusted to a couple's (÷ 0.67) is £27,015, the 27th
    expect(examplePlace(household, curves)).toEqual({ at: 27, label: "27th percentile" });
    // A couple with a child of 4: ÷ 1.2, £15,083, the 15th
    expect(examplePlace({ ...household, people: { adults: 2, child_ages: [4] } }, curves)).toEqual({ at: 15, label: "15th percentile" });
  });

  it("is the end it is past, off the published range", () => {
    const at = (net) => examplePlace({ ...household, baseline_net_income: net, reform_net_income: net }, curves);
    expect(at(200000)).toEqual({ at: 99, label: "Top 1%" });
    expect(at(100)).toEqual({ at: 1, label: "Bottom 1%" });
    // The highest percentiles left out: too few survey households
    const cut = { before: curves.before.slice(2, 97), after: curves.after.slice(2, 97) };
    expect(examplePlace({ ...household, baseline_net_income: 70000, reform_net_income: 70000 }, cut)).toEqual({ at: 97, label: "Top 3%" });
    expect(examplePlace({ ...household, baseline_net_income: 1000, reform_net_income: 1000 }, cut)).toEqual({ at: 3, label: "Bottom 3%" });
  });

  it("is left out without its people, its net income or the curves", () => {
    expect(examplePlace({ ...household, people: undefined }, curves)).toBeNull();
    expect(examplePlace({ ...household, reform_net_income: null }, curves)).toBeNull();
    expect(examplePlace(household, { before: [], after: [] })).toBeNull();
  });
});
