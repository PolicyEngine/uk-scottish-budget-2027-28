import { describe, expect, it } from "vitest";
import { ABSENT, PENDING, READY, earningsCsv, earningsRows, exampleAnswer, exampleCouncilTaxLine, exampleStates } from "./exampleDetail";

// Synthetic rows, never model output
const ROW = {
  id: "single_test",
  label: "Single adult, test",
  year: 2027,
  baseline_net_income: 20000,
  reform_net_income: 20150,
  change: 150,
  rest_of_uk_net_income: 20300,
  scotland_minus_rest_of_uk: -150,
  measures: [
    { id: "alpha", name: "Alpha rise", placeholder: false },
    { id: "beta", name: "Beta payment", placeholder: false },
  ],
  programmes: [{ id: "income_tax", label: "Income tax", kind: "tax", baseline: 5000, reform: 4850, change: -150 }],
  by_measure: [
    { id: "alpha", name: "Alpha rise", change: 100 },
    { id: "beta", name: "Beta payment", change: 45 },
  ],
  interaction: 5,
  council_tax: { year_label: "2026-27", bill: 1100, basis: "scotland", single_person_discount: 0.25, exempt: false, band: "C" },
  earnings_curve: [
    { gross: 0, baseline: 9000, reform: 9000 },
    { gross: 5000, baseline: 12500.1, reform: 12650.4 },
    { gross: 10000, baseline: 16000, reform: 15940 },
  ],
};
const DETAIL = ["measures", "programmes", "by_measure", "interaction", "council_tax", "earnings_curve"];
const without = (row, keys) => Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
const all = (state) => ({ byMeasure: state, programmes: state, curve: state });

describe("an example's parts", () => {
  it("are ready when the row holds them", () => {
    expect(exampleStates(ROW, false)).toEqual(all(READY));
  });

  it("wait for the run on the pre-release file, whatever the row holds", () => {
    expect(exampleStates(ROW, true)).toEqual(all(PENDING));
    expect(exampleStates(without(ROW, DETAIL), true)).toEqual(all(PENDING));
  });

  it("wait for the run where the row holds them as null", () => {
    const nulls = { ...ROW, ...Object.fromEntries(DETAIL.map((key) => [key, null])) };
    expect(exampleStates(nulls, false)).toEqual(all(PENDING));
  });

  it("are absent from an older file's row", () => {
    expect(exampleStates(without(ROW, DETAIL), false)).toEqual(all(ABSENT));
    // Each part on its own
    expect(exampleStates(without(ROW, ["earnings_curve"]), false)).toEqual({ byMeasure: READY, programmes: READY, curve: ABSENT });
    expect(exampleStates(without(ROW, ["interaction"]), false)).toEqual({ byMeasure: ABSENT, programmes: READY, curve: READY });
  });

  it("are absent where the page cannot read them, so a null is never drawn as 0", () => {
    const state = (changes) => exampleStates({ ...ROW, ...changes }, false);
    expect(state({ by_measure: [{ id: "alpha", name: "Alpha rise", change: null }, ROW.by_measure[1]] }).byMeasure).toBe(ABSENT);
    expect(state({ by_measure: [ROW.by_measure[0]] }).byMeasure).toBe(ABSENT);
    expect(state({ interaction: "5" }).byMeasure).toBe(ABSENT);
    expect(state({ programmes: [{ ...ROW.programmes[0], baseline: null }] }).programmes).toBe(ABSENT);
    expect(state({ programmes: "none" }).programmes).toBe(ABSENT);
    expect(state({ earnings_curve: [{ gross: 0, baseline: 9000 }] }).curve).toBe(ABSENT);
    expect(state({ earnings_curve: [] }).curve).toBe(ABSENT);
  });

  it("each measure's part waits for the row's own change", () => {
    expect(exampleStates({ ...ROW, change: null }, false).byMeasure).toBe(PENDING);
    expect(exampleStates({ ...ROW, change: null }, false).programmes).toBe(READY);
  });

  it("with no measure applied are ready, with nothing to split", () => {
    expect(exampleStates({ ...ROW, measures: [], by_measure: [], interaction: 0 }, false).byMeasure).toBe(READY);
  });
});

describe("an example's row as the calculator's answer", () => {
  it("has the shape the visitor's cards read", () => {
    const { answer, detail } = exampleAnswer(ROW);
    expect(answer.measures).toBe(ROW.measures);
    expect(answer.programmes).toBe(ROW.programmes);
    expect(answer.council_tax).toBe(ROW.council_tax);
    expect(answer.figures).toEqual({
      baseline_net_income: 20000,
      reform_net_income: 20150,
      change: 150,
      rest_of_uk_net_income: 20300,
      scotland_minus_rest_of_uk: -150,
    });
    expect(detail).toEqual({ status: "done", data: { by_measure: ROW.by_measure, interaction: 5 }, error: null, startingUp: false });
  });

  it("is empty, not broken, for an older file's row", () => {
    const { answer, detail } = exampleAnswer(without(ROW, DETAIL));
    expect(answer.measures).toEqual([]);
    expect(answer.programmes).toEqual([]);
    expect(answer.council_tax).toBeNull();
    expect(detail.data).toEqual({ by_measure: [], interaction: 0 });
  });
});

describe("an example's council tax line", () => {
  it("says which bill the result started from", () => {
    expect(exampleCouncilTaxLine(ROW.council_tax, "2027-28")).toBe(
      "Council tax: estimated at £1,100 for 2026-27 from Scotland's average Band D and band C, less the 25% single person discount, grown to 2027-28 under current law and with the measures.",
    );
    expect(exampleCouncilTaxLine({ ...ROW.council_tax, single_person_discount: 0, band: undefined }, "2027-28")).toBe(
      "Council tax: estimated at £1,100 for 2026-27 from Scotland's average Band D and the household's band, grown to 2027-28 under current law and with the measures.",
    );
  });

  it("is left out without a bill, and says an exempt home pays none", () => {
    expect(exampleCouncilTaxLine(null, "2027-28")).toBeNull();
    expect(exampleCouncilTaxLine({ ...ROW.council_tax, bill: null }, "2027-28")).toBeNull();
    expect(exampleCouncilTaxLine({ ...ROW.council_tax, bill: 0, exempt: true }, "2027-28")).toMatch(/^Council tax: none/);
    expect(exampleCouncilTaxLine({ ...ROW.council_tax, basis: "entered" }, "2027-28")).toBe(
      "Council tax: a 2026-27 bill of £1,100, grown to 2027-28 under current law and with the measures.",
    );
  });
});

describe("an example across earnings", () => {
  it("adds the change the measures make at each level of earnings", () => {
    expect(earningsRows(ROW.earnings_curve)).toEqual([
      { gross: 0, baseline: 9000, reform: 9000, change: 0 },
      { gross: 5000, baseline: 12500.1, reform: 12650.4, change: 150.3 },
      { gross: 10000, baseline: 16000, reform: 15940, change: -60 },
    ]);
  });

  it("writes the CSV of both cards: net income on each side and the change", () => {
    const lines = earningsCsv(earningsRows(ROW.earnings_curve), ROW.label, "2027-28").trim().split(/\r\n/);
    expect(lines[0]).toBe('"# Net income across earnings: Single adult, test, 2027-28"');
    expect(lines[1]).toContain("# Units: £ a year | Source: ");
    expect(lines[2]).toBe("First adult's gross earnings (£ a year),\"Net income, current law\",\"Net income, with the measures\",Change");
    expect(lines.slice(3)).toEqual(["0,9000,9000,0", "5000,12500.1,12650.4,150.3", "10000,16000,15940,-60"]);
  });
});
