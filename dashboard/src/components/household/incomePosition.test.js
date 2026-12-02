import { describe, expect, it } from "vitest";
import {
  bandEdges,
  bandShares,
  curveOf,
  decileOf,
  describePosition,
  equivalenceFactor,
  householdPosition,
  incomeAt,
  ordinal,
  percentileOn,
} from "./incomePosition";

// results.json income_distribution, out of order, with another year's row
// and the band text each row carries
const row = (side, percentile, income, year = 2027) => ({ year, side, percentile, income, survey_households: "100 or more" });
const ROWS = [
  row("baseline", 95, 90000),
  row("baseline", 5, 10000),
  row("baseline", 50, 30000),
  row("reform", 5, 10100),
  row("reform", 50, 30100),
  row("reform", 95, 90100),
  row("baseline", 50, 31000, 2028),
];

const CURVE = [
  { percentile: 5, income: 10000 },
  { percentile: 50, income: 30000 },
  { percentile: 95, income: 90000 },
];

describe("equivalenceFactor", () => {
  it("weighs the HBAI modified OECD scale by age", () => {
    expect(equivalenceFactor({ adults: 1, childAges: [] })).toBeCloseTo(0.67);
    // A couple is 1
    expect(equivalenceFactor({ adults: 2, childAges: [] })).toBeCloseTo(1);
    // Children under 14 weigh 0.2, from 14 (adult or dependent child) 0.33
    expect(equivalenceFactor({ adults: 2, childAges: [3, 13, 14, 18] })).toBeCloseTo(1 + 0.2 + 0.2 + 0.33 + 0.33);
  });

  it("is null when the people are not known", () => {
    expect(equivalenceFactor(null)).toBeNull();
    expect(equivalenceFactor(undefined)).toBeNull();
    expect(equivalenceFactor({})).toBeNull();
  });
});

describe("curveOf", () => {
  it("reads one year's curve for a side, in percentile order", () => {
    expect(curveOf(ROWS, { year: 2027, side: "baseline" })).toEqual(CURVE);
    expect(curveOf(ROWS, { year: 2027, side: "reform" })).toEqual([
      { percentile: 5, income: 10100 },
      { percentile: 50, income: 30100 },
      { percentile: 95, income: 90100 },
    ]);
    expect(curveOf(ROWS, { year: 2028, side: "baseline" })).toEqual([{ percentile: 50, income: 31000 }]);
    expect(curveOf(ROWS, { year: 2028, side: "reform" })).toEqual([]);
  });

  it("is empty when the file has no table, or no figures in it yet", () => {
    expect(curveOf(undefined, { year: 2027, side: "baseline" })).toEqual([]);
    expect(curveOf([], { year: 2027, side: "baseline" })).toEqual([]);
    expect(curveOf([row("baseline", 50, null)], { year: 2027, side: "baseline" })).toEqual([]);
  });
});

describe("percentileOn", () => {
  it("interpolates between points", () => {
    // £20,000 is halfway from the 5th (£10,000) to the 50th (£30,000)
    expect(percentileOn(CURVE, 20000).percentile).toBeCloseTo(27.5);
    expect(percentileOn(CURVE, 30000).percentile).toBeCloseTo(50);
    expect(percentileOn(CURVE, 90000).percentile).toBeCloseTo(95);
  });

  it("says when an income is off the published range", () => {
    expect(percentileOn(CURVE, 5000)).toEqual({ percentile: null, below: true, above: false, edge: 5 });
    expect(percentileOn(CURVE, 100000)).toEqual({ percentile: null, below: false, above: true, edge: 95 });
    expect(describePosition(percentileOn(CURVE, 100000))).toBe("the top 5%");
    expect(describePosition(percentileOn(CURVE, 5000))).toBe("the bottom 5%");
  });

  it("has no place on an empty curve, or for an income not known", () => {
    expect(percentileOn([], 20000)).toEqual({ percentile: null, below: false, above: false });
    expect(describePosition(percentileOn([], 20000))).toBeNull();
    expect(percentileOn(CURVE, NaN).percentile).toBeNull();
  });
});

describe("incomeAt", () => {
  it("reads the income at a percentile, linear between points and flat past the ends", () => {
    expect(incomeAt(CURVE, 27.5)).toBeCloseTo(20000);
    expect(incomeAt(CURVE, 50)).toBeCloseTo(30000);
    expect(incomeAt(CURVE, 1)).toBe(10000);
    expect(incomeAt(CURVE, 99)).toBe(90000);
    expect(incomeAt([], 50)).toBeNull();
  });
});

describe("householdPosition", () => {
  const before = curveOf(ROWS, { year: 2027, side: "baseline" });
  const after = curveOf(ROWS, { year: 2027, side: "reform" });

  it("ranks before on the curve before and after on the curve after", () => {
    // A single adult: £20,100 / 0.67 = £30,000 before, the 50th on the
    // curve before. £20,167 / 0.67 = £30,100 after, the 50th on the curve
    // after: everyone gained £100, so the position does not change.
    const position = householdPosition({
      net: { before: 20100, after: 20167 },
      people: { adults: 1, childAges: [] },
      before,
      after,
    });
    expect(position.incomeBefore).toBeCloseTo(30000);
    expect(position.incomeAfter).toBeCloseTo(30100);
    expect(position.before.percentile).toBeCloseTo(50);
    expect(position.after.percentile).toBeCloseTo(50);
    expect(position.unchanged).toBe(true);
    expect(position.pointChange).toBe(0);
  });

  it("moves up when the household gains more than the curve shifts", () => {
    // A couple: £30,000 before (50th); £32,100 after, £2,000 above the
    // curve after's 50th, a third of the way to its 95th: 50 + 45 * 2000 / 60000 = 51.5
    const position = householdPosition({
      net: { before: 30000, after: 32100 },
      people: { adults: 2, childAges: [] },
      before,
      after,
    });
    expect(position.after.percentile).toBeCloseTo(51.5);
    expect(position.pointChange).toBe(2);
    expect(position.unchanged).toBe(false);
  });

  it("is null when the household's people are not known", () => {
    expect(householdPosition({ net: { before: 30000, after: 32100 }, people: null, before, after })).toBeNull();
  });
});

describe("ordinal", () => {
  it("names percentiles", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 47].map(ordinal)).toEqual([
      "1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "47th",
    ]);
  });
});

describe("bandShares", () => {
  it("splits people into round bands inside the published range", () => {
    expect(bandEdges(CURVE, 20000)).toEqual([20000, 40000, 60000, 80000]);
    // 20k is the 27.5th, 40k the 57.5th, 60k the 72.5th, 80k the 87.5th
    const shares = bandShares(CURVE, [20000, 40000, 60000, 80000]);
    expect(shares.map((s) => Math.round(s * 1000) / 10)).toEqual([30, 15, 15]);
  });
});

describe("decileOf", () => {
  it("reads a decile from a percentile or the end it is off", () => {
    expect(decileOf({ percentile: 9.9, below: false, above: false })).toBe(1);
    expect(decileOf({ percentile: 29.6, below: false, above: false })).toBe(3);
    expect(decileOf({ percentile: null, below: true, above: false })).toBe(1);
    expect(decileOf({ percentile: null, below: false, above: true })).toBe(10);
    expect(decileOf({ percentile: null, below: false, above: false })).toBeNull();
  });
});
