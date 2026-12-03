import { describe, expect, it } from "vitest";
import { budgetYearOf, effectYears, onlyYear, openingYear } from "./displayYears";

const entries = (...years) => years.map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
const meta = { budget_year: 2027, years: entries(2026, 2027, 2028) };
const measure = (...values) => ({
  budgetary_impact: values.map((value, i) => (value === "withheld" ? { year: 2026 + i, value_bn: null, withheld: "withheld" } : { year: 2026 + i, value_bn: value })),
});

describe("the Budget year", () => {
  it("is results.json's, not the first year shown", () => {
    expect(budgetYearOf(meta)).toEqual({ year: 2027, label: "2027-28" });
  });

  it("is the first year in a file from before the field, and null with no years", () => {
    expect(budgetYearOf({ years: entries(2027, 2028) })).toEqual({ year: 2027, label: "2027-28" });
    expect(budgetYearOf({})).toBeNull();
    expect(budgetYearOf(undefined)).toBeNull();
  });
});

describe("the year the page opens on", () => {
  it("is the Budget year where a measure has an effect in it", () => {
    expect(openingYear(meta, [measure(-0.2, 0, 0), measure(0, 0.1, 0.1)])).toBe(2027);
    expect(openingYear(meta, [measure(0, "withheld", 0)])).toBe(2027);
  });

  it("is the first year with an effect where the Budget year has none", () => {
    expect(openingYear(meta, [measure(-0.2, -0, 0)])).toBe(2026);
    expect(openingYear(meta, [measure(0, 0, 0.3)])).toBe(2028);
  });

  it("is the Budget year with no figures at all", () => {
    expect(openingYear(meta, [])).toBe(2027);
    expect(openingYear(meta, [{ budgetary_impact: null }, measure(null, null, null)])).toBe(2027);
  });
});

describe("a measure with an effect in one year only", () => {
  it("names the year, and is null otherwise", () => {
    expect(onlyYear(measure(-0.2, 0, -0))).toBe(2026);
    expect(onlyYear(measure(0, 0.1, 0.1))).toBeNull();
    expect(onlyYear(measure(0, 0, 0))).toBeNull();
  });

  it("is the year a measure starts and ends in, with or without figures", () => {
    expect(onlyYear({ first_year: 2026, last_year: 2026, budgetary_impact: null })).toBe(2026);
    expect(onlyYear({ first_year: 2026, last_year: 2028, budgetary_impact: null })).toBeNull();
    expect(onlyYear({ first_year: 2028, last_year: null, budgetary_impact: null })).toBeNull();
    expect(onlyYear({})).toBeNull();
    // One figure in all says nothing about other years
    expect(onlyYear(measure(0.1))).toBeNull();
    expect(onlyYear({ budgetary_impact: null })).toBeNull();
    expect(onlyYear({})).toBeNull();
  });

  it("counts a withheld figure as an effect", () => {
    expect(effectYears(measure(-0.2, "withheld", 0))).toEqual([2026, 2027]);
    expect(onlyYear(measure(-0.2, "withheld", 0))).toBeNull();
  });
});
