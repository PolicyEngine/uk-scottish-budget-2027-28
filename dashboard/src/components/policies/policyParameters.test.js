import { describe, expect, it } from "vitest";
import {
  changeLines,
  changeView,
  describeSegment,
  differs,
  fiscalLabel,
  formatChange,
  formatValue,
  hasPence,
  mainRow,
  segmentsFor,
  styleOf,
  timelineFor,
  variesByPeriod,
  whatChangesOf,
  whatChangesState,
} from "./policyParameters";

// Synthetic rows in the contract's shape: no figure here is a model's
const point = (year, before, after) => ({
  key: String(year),
  label: fiscalLabel(year),
  year,
  before,
  after,
});
const row = (label, unit, points, primary = true) => ({ label, unit, primary, points, source: null });

const threshold = row("Top of the starter rate band, £ of income a year", "currency-GBP", [
  point(2027, 14000.4, 14500),
  point(2028, 14100, 14500),
]);
const rate = row("Intermediate rate of Scottish income tax", "/1", [point(2027, 0.21, 0.22), point(2028, 0.21, 0.22)]);
const weekly = row("Scottish Child Payment, £ a week for each child", "currency-GBP", [
  point(2027, 20.3, 25),
  point(2028, 21.05, 26.4),
]);
const flag = row("New rule in effect", "bool", [point(2027, false, true), point(2028, false, true)]);

describe("words", () => {
  it("writes a rate as a percentage, a threshold to the pound and a weekly amount with its pence", () => {
    expect(styleOf(rate)).toBe("percent");
    expect(styleOf(threshold)).toBe("pounds");
    expect(styleOf(weekly)).toBe("pence");
    expect(styleOf(flag)).toBe("switch");
    expect(styleOf(row("Hours", "text", []))).toBe("text");
    expect(formatValue(0.21, "percent")).toBe("21%");
    expect(formatValue(0.0373, "percent")).toBe("3.73%");
    expect(formatValue(14000.4, "pounds")).toBe("£14,000");
    expect(formatValue(25, "pence")).toBe("£25.00");
    expect(formatValue(20.3, "pence")).toBe("£20.30");
    expect(formatValue(true, "switch")).toBe("Yes");
    expect(formatValue(false, "switch")).toBe("No");
    expect(formatValue("16", "text")).toBe("16");
    expect(formatValue(null, "pounds")).toBe("none");
  });

  it("keeps the pence only where a value under £1,000 has them", () => {
    expect(hasPence(weekly)).toBe(true);
    // A threshold's pence are not written; a whole weekly amount has none
    expect(hasPence(threshold)).toBe(false);
    expect(hasPence(row("Top-up, £ a week", "currency-GBP", [point(2027, 0, 10)]))).toBe(false);
    expect(hasPence(rate)).toBe(false);
  });

  it("signs an amount's change, and gives a rate's or a switch's as the two values", () => {
    expect(formatChange(14000.4, 14500, "pounds")).toBe("+£500");
    expect(formatChange(26.4, 25, "pence")).toBe("−£1.40");
    expect(formatChange(0.21, 0.22, "percent")).toBe("21% → 22%");
    expect(formatChange(false, true, "switch")).toBe("No → Yes");
    expect(formatChange("16", "20", "text")).toBe("16 → 20");
    expect(formatChange(0.21, 0.21000000001, "percent")).toBe("no change");
    expect(differs({ before: 1, after: 1 })).toBe(false);
    expect(differs({ before: false, after: true })).toBe(true);
  });

  it("says a year for the tooltip and the plot's text alternative", () => {
    expect(describeSegment({ label: "2027-28", before: 14000.4, after: 14500 }, "pounds")).toBe("2027-28: £14,000 → £14,500 (+£500)");
    expect(describeSegment({ label: "2027-28", before: 0.21, after: 0.22 }, "percent")).toBe("2027-28: 21% → 22%");
    expect(describeSegment({ label: "2029-30", before: 0.21, after: 0.21 }, "percent")).toBe("2029-30: 21%, as under current law");
  });
});

describe("time", () => {
  it("takes the plot's years from the file's, two or five, else from the row", () => {
    expect(timelineFor(rate, [2027, 2028])).toEqual({ first: 2027, count: 2 });
    expect(timelineFor(rate, [2027, 2028, 2029, 2030, 2031])).toEqual({ first: 2027, count: 5 });
    expect(timelineFor(rate)).toEqual({ first: 2027, count: 2 });
    expect(timelineFor(row("x", "/1", []), [])).toBeNull();
    expect(fiscalLabel(2027)).toBe("2027-28");
    expect(fiscalLabel(2027, true)).toBe("27-28");
    expect(fiscalLabel(2099)).toBe("2099-00");
  });

  it("draws a row as one step a year, in the years' order", () => {
    const backwards = { ...threshold, points: [...threshold.points].reverse() };
    const steps = segmentsFor(backwards, { first: 2027, count: 2 });
    expect(steps).toEqual([
      { start: 0, end: 1, before: 14000.4, after: 14500, label: "2027-28" },
      { start: 1, end: 2, before: 14100, after: 14500, label: "2028-29" },
    ]);
    // A year the timeline does not hold is left out
    expect(segmentsFor(threshold, { first: 2028, count: 1 })).toHaveLength(1);
    expect(segmentsFor(threshold, null)).toEqual([]);
  });
});

describe("lines", () => {
  it("says a change the same in every year once, over its years", () => {
    expect(changeLines([rate]).map((line) => [line.label, line.period, line.before, line.after, line.style])).toEqual([
      ["Intermediate rate of Scottish income tax", "2027-28 to 2028-29", 0.21, 0.22, "percent"],
    ]);
    // A change that varies keeps a line a year
    expect(changeLines([weekly]).map((line) => line.period)).toEqual(["2027-28", "2028-29"]);
    // A row that does not change has no line
    expect(changeLines([row("Same", "/1", [point(2027, 0.1, 0.1)])])).toEqual([]);
    expect(variesByPeriod(rate)).toBe(false);
    expect(variesByPeriod(weekly)).toBe(true);
  });
});

describe("a measure's entry", () => {
  const entry = (rows, display = "path") => ({ display, rows });

  it("is read only where the page can draw it", () => {
    expect(whatChangesOf({ what_changes: entry([rate]) })).toEqual(entry([rate]));
    expect(whatChangesOf({ what_changes: null })).toBeNull();
    expect(whatChangesOf({})).toBeNull();
    expect(whatChangesOf({ what_changes: entry([rate], "something-new") })).toBeNull();
    expect(whatChangesOf({ what_changes: entry([]) })).toBeNull();
    expect(mainRow(entry([{ ...weekly, primary: false }, rate]))).toBe(rate);
    expect(mainRow(entry([{ ...rate, primary: false }]))).toBeNull();
  });

  it("plots a rate or an amount, and tables a switch", () => {
    const plotted = changeView(entry([threshold, { ...weekly, primary: false }]), [2027, 2028]);
    expect(plotted).toMatchObject({ plotted: true, varies: true, everyChange: true, style: "pounds" });
    expect(plotted.segments).toHaveLength(2);
    // A change that holds is plotted too, with no table of years
    expect(changeView(entry([rate]), [2027, 2028])).toMatchObject({ plotted: true, varies: false, everyChange: false });
    expect(changeView(entry([flag]), [2027, 2028])).toMatchObject({ plotted: false, style: "switch" });
    // Nothing differs from current law: nothing to show
    expect(changeView(entry([row("Same", "/1", [point(2027, 0.1, 0.1)])]), [2027])).toBeNull();
    expect(changeView(entry([{ ...rate, primary: false }]), [2027])).toBeNull();
  });

  it("says what a card shows: the chart, the pending line, not available, or nothing", () => {
    const charted = { status: "provisional", what_changes: entry([rate]) };
    expect(whatChangesState(charted)).toBe("chart");
    expect(whatChangesState(charted, { preRun: true })).toBe("chart");
    // No values yet, before the run: the file is a pre-run one, or the measure is still a placeholder
    expect(whatChangesState({ status: "provisional", what_changes: null }, { preRun: true })).toBe("pending");
    expect(whatChangesState({ status: "placeholder", what_changes: null })).toBe("pending");
    // The run found nothing to chart: no line that would never come true
    expect(whatChangesState({ status: "provisional", what_changes: null })).toBe("none");
    expect(whatChangesState({ status: "published", what_changes: entry([rate], "something-new") })).toBe("none");
    // An older file, with no such field
    expect(whatChangesState({ status: "published" })).toBe("not-available");
    expect(whatChangesState({ status: "placeholder" }, { preRun: true })).toBe("not-available");
  });
});
