import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DATA, EXAMPLE, MEASURES, without } from "../../test/householdResultFixture";
import { exampleToAnswer } from "./answer";
import { bandShares } from "./incomePosition";
import {
  ADDED_BACK,
  NO_PEOPLE_REASON,
  NO_TABLE_REASON,
  PENDING_REASON,
  PERCENTILE_DEFINITION,
  comparableNet,
  logEdges,
  percentileWords,
  positionFor,
  positionSummary,
  shortPlace,
  signedPct,
  tenthTotals,
  tenthsLeftOut,
} from "./incomePlace";

const answer = exampleToAnswer(EXAMPLE);
const IDS = MEASURES.map((m) => m.id);
const at = (percentile) => ({ percentile, below: false, above: false });

describe("a household's place", () => {
  it("is read off the curve of its own side, adjusted for who lives there", () => {
    const place = positionFor(answer, DATA);
    expect(place.status).toBe("ready");
    // A single adult: £20,455.60 / 0.67 = £30,531, the 43rd of £5,000 + £600 × p
    expect(place.position.factor).toBeCloseTo(0.67);
    expect(place.position.before.percentile).toBeCloseTo((20455.6 / 0.67 - 5000) / 600);
    expect(place.position.after.percentile).toBeCloseTo((20563.6 / 0.67 - 5040) / 600);
    expect(place.curves.before).toHaveLength(99);
  });

  it("adds the household's own fuel duty back, as the distribution leaves it out of everyone's income", () => {
    // The pipeline's list names the same taxes (national.py, ADDED_BACK_BY_THE_PAGE)
    const pipeline = readFileSync(resolve(__dirname, "../../../../src/scottish_budget/national.py"), "utf8");
    expect(pipeline).toMatch(new RegExp(`ADDED_BACK_BY_THE_PAGE = \\(${ADDED_BACK.map((id) => `"${id}"`).join(", ")},\\)`));
    const duty = { id: "fuel_duty", group: "tax", label: "Fuel duty", before: 600, after: 600, change: 0, children: [] };
    const withPetrol = { ...answer, programmes: [...(answer.programmes ?? []), duty] };
    expect(comparableNet(answer)).toEqual({ before: answer.net.before, after: answer.net.after });
    expect(comparableNet(withPetrol)).toEqual({ before: answer.net.before + 600, after: answer.net.after + 600 });
    expect(comparableNet({ ...answer, programmes: null })).toEqual({ before: answer.net.before, after: answer.net.after });
    const place = positionFor(withPetrol, DATA);
    expect(place.position.before.percentile).toBeCloseTo(((20455.6 + 600) / 0.67 - 5000) / 600);
    expect(place.position.after.percentile).toBeCloseTo(((20563.6 + 600) / 0.67 - 5040) / 600);
  });

  it("is drawn from the percentiles there are", () => {
    const thin = DATA.income_distribution.filter((row) => row.percentile > 2 && row.percentile !== 43);
    const place = positionFor(answer, { ...DATA, income_distribution: thin });
    expect(place.curves.before).toHaveLength(96);
    expect(place.position.before.percentile).toBeCloseTo((20455.6 / 0.67 - 5000) / 600);
  });

  it("is not there without the table, the year's rows or the people, and says which", () => {
    for (const rows of [undefined, [], DATA.income_distribution.filter((row) => row.year !== 2027), DATA.income_distribution.filter((row) => row.side === "baseline")]) {
      expect(positionFor(answer, { ...DATA, income_distribution: rows })).toEqual({ status: "absent", reason: NO_TABLE_REASON });
    }
    expect(positionFor(answer, undefined).reason).toBe(NO_TABLE_REASON);
    const nobody = exampleToAnswer(without(EXAMPLE, ["people"]));
    expect(positionFor(nobody, DATA)).toEqual({ status: "absent", reason: NO_PEOPLE_REASON });
  });

  it("waits for the measures on the pre-release file", () => {
    expect(positionFor(answer, DATA, true)).toEqual({ status: "pending", reason: PENDING_REASON });
  });

  it("leaves an income of £0 or less off the curves, whose axis is a log scale", () => {
    const rows = DATA.income_distribution.map((row) => (row.percentile === 1 ? { ...row, value: -200 } : row));
    expect(positionFor(answer, { ...DATA, income_distribution: rows }).curves.before[0].percentile).toBe(2);
  });
});

describe("each tenth's average change", () => {
  it("adds up the answer's measures, as the income deciles do", () => {
    expect(tenthTotals(DATA.decile_impact, IDS, 2027, "avg_change_gbp")[5]).toBe(30);
    expect(tenthTotals(DATA.decile_impact, IDS, 2027, "pct_change")[10]).toBeCloseTo(0.3);
    expect(tenthTotals(DATA.decile_impact, ["alpha"], 2027, "avg_change_gbp")[5]).toBe(20);
  });

  it.each([
    ["a withheld cell", { avg_change_gbp: null, pct_change: null, withheld: "too few survey households" }],
    ["a cell with no value", { avg_change_gbp: null, pct_change: null }],
  ])("leaves %s out of its tenth's total, whichever measure comes first, and is withheld only with no figure at all", (_, held) => {
    for (const id of ["alpha", "delta"]) {
      const cells = DATA.decile_impact.map((cell) => (cell.measure_id === id && cell.decile === 3 ? { ...cell, ...held } : cell));
      const others = IDS.filter((other) => other !== id);
      expect(tenthTotals(cells, IDS, 2027, "avg_change_gbp")[3]).toBe(tenthTotals(DATA.decile_impact, others, 2027, "avg_change_gbp")[3]);
      expect(tenthTotals(cells, IDS, 2027, "avg_change_gbp")[2]).toBe(12);
      expect(tenthsLeftOut(cells, IDS, 2027)).toEqual([{ id, tenths: [3] }]);
      // A measure the answer does not apply is not named
      expect(tenthsLeftOut(cells, others, 2027)).toEqual([]);
      // Nothing but the withheld cell: no figure, so withheld, and nothing is left out of one
      expect(tenthTotals(cells, [id], 2027, "avg_change_gbp")[3]).toBeNull();
      expect(tenthsLeftOut(cells, [id], 2027)).toEqual([]);
    }
  });

  it("is null without a cell for the measures or the year", () => {
    expect(tenthTotals(DATA.decile_impact, IDS, 2031, "pct_change")).toBeNull();
    expect(tenthTotals(undefined, IDS, 2027, "pct_change")).toBeNull();
  });
});

describe("a place in words", () => {
  const chip = (summary, key) => summary.chips.find((c) => c.key === key).value;

  it("captions the percentile tile in a few words, on people in Scotland", () => {
    const s = positionSummary({ before: at(11.7), after: at(11.8) }, 87.84, 18778.1);
    expect(s.headline).toBe("Among people in Scotland, with the policies");
    const m = positionSummary({ before: at(29.2), after: at(29.6) }, 167.2, 25600);
    expect(positionSummary({ before: at(29.2), after: at(29.6) }, 167.2, 25600, "before").headline).toBe("Among people in Scotland, under current law");
    expect(chip(m, "change")).toBe("+£167 a year");
    expect(chip(m, "share")).toBe("+0.65%");
    expect(chip(m, "place")).toBe("29th → 30th percentile");
    expect(m.moved).toBe(true);
  });

  it("says the top and the bottom the same way, with one rounding", () => {
    const top = { percentile: null, below: false, above: true, edge: 99 };
    expect(chip(positionSummary({ before: top, after: top }, 87.84, 70000), "place")).toBe("unchanged (top 1%)");
    const bottom = { percentile: null, below: true, above: false, edge: 1 };
    const b = positionSummary({ before: bottom, after: at(1.4) }, -20, 5000);
    expect(chip(b, "change")).toBe("−£20 a year");
    expect(chip(b, "share")).toBe("−0.40%");
    expect(chip(b, "place")).toBe("bottom 1% → 1st percentile");
    expect([top, bottom, at(43.6)].map(shortPlace)).toEqual(["Top 1%", "Bottom 1%", "44th"]);
    expect([top, bottom, at(43.6), at(12.2)].map(percentileWords)).toEqual(["the top 1%", "the bottom 1%", "44th percentile", "12th percentile"]);
    // The published range's own end, where the first percentiles are left out
    expect(shortPlace({ percentile: null, below: true, above: false, edge: 3 })).toBe("Bottom 3%");
  });

  it("defines the percentile once, and writes a share with its sign", () => {
    expect(PERCENTILE_DEFINITION).toBe("Percentile: the share of people with a lower household income, adjusted for household size.");
    expect([0.454, -1.4, 0.001].map((v) => signedPct(v))).toEqual(["+0.45%", "−1.40%", "0.00%"]);
  });

  it("spaces edges evenly on a log scale, with no empty band at either end", () => {
    expect(logEdges(1000, 100000, 2).map(Math.round)).toEqual([1000, 10000, 100000]);
    for (let income = 3001; income < 9000; income += 37) {
      const curve = [1, 50, 99].map((percentile) => ({ percentile, income: income * percentile }));
      const edges = logEdges(income, income * 99, 26);
      expect([edges[0], edges.at(-1)]).toEqual([income, income * 99]);
      expect(Math.min(...bandShares(curve, edges))).toBeGreaterThan(0);
    }
  });
});
