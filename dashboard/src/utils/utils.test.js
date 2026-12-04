import { describe, expect, it } from "vitest";
import { decileRows } from "../components/households/decileData";
import { curveRows } from "../components/ruk/curveData";
import { calculatorMeasures, chartedMeasures } from "./calculatorOnlyMeasures";
import { formatBn, formatBnTick, formatChangeGbp, toCsv } from "./format";
import { policyDetail, shortNameOf } from "./policyDetails";

describe("utils", () => {
  it("policy text is ignored once the description changes", () => {
    const details = { a: { writtenFor: "old", summary: "text" } };
    expect(policyDetail({ id: "a", description: "old" }, details)).toBe("text");
    expect(policyDetail({ id: "a", description: "new" }, details)).toBeNull();
    // A short name alone adds no text to the card
    const named = { a: { writtenFor: "old", shortName: "Short" } };
    expect(policyDetail({ id: "a", description: "old" }, named)).toBeNull();
    expect(shortNameOf({ id: "a", name: "A long name", description: "old" }, named)).toBe("Short");
    expect(shortNameOf({ id: "a", name: "A long name", description: "new" }, named)).toBe("A long name");
  });

  it("charted and calculator measures come from the catalogue", () => {
    const ms = [
      { id: "a", calculator: true, status: "placeholder", budgetary_impact: [] },
      { id: "b", calculator: false, status: "placeholder", budgetary_impact: null },
      { id: "c", calculator: true, status: "pending", budgetary_impact: null },
      { id: "d", calculator: true, status: "not-computable", first_year: 2028, budgetary_impact: null },
    ];
    expect(chartedMeasures(ms).map((m) => m.id)).toEqual(["a"]);
    expect(calculatorMeasures(ms).map((m) => m.id)).toEqual(["a"]);
  });

  it("the example households name only measures whose effects are in them", () => {
    // Final file: an unsigned measure keeps "provisional" but has no
    // figures, and the pipeline leaves it out of the household rows.
    const ms = [
      { id: "signed", status: "published", calculator: true, budgetary_impact: [] },
      { id: "unsigned", status: "provisional", calculator: true, budgetary_impact: null },
      { id: "later", status: "published", calculator: true, budgetary_impact: [], first_year: 2028 },
    ];
    expect(calculatorMeasures(ms).map((m) => m.id)).toEqual(["signed"]);
  });

  it("the example households include a measure held from the population results, which no chart has", () => {
    const ms = [
      { id: "scored", status: "published", calculator: true, budgetary_impact: [] },
      { id: "held", status: "held", calculator: true, budgetary_impact: null },
      { id: "held-elsewhere", status: "held", calculator: false, budgetary_impact: null },
    ];
    expect(calculatorMeasures(ms).map((m) => m.id)).toEqual(["scored", "held"]);
    expect(chartedMeasures(ms).map((m) => m.id)).toEqual(["scored"]);
  });

  it("a withheld cell withholds its decile, and years are kept apart", () => {
    const cells = [
      { measure_id: "a", year: 2027, decile: 1, avg_change_gbp: 5 },
      { measure_id: "a", year: 2028, decile: 1, avg_change_gbp: 7 },
      { measure_id: "b", year: 2027, decile: 1, avg_change_gbp: null },
    ];
    expect(decileRows(cells, ["a"], 2027)[0].value).toBe(5);
    expect(decileRows(cells, ["a"], 2028)[0].value).toBe(7);
    // b's cell is withheld: it is left out of the sum, which says so; b alone leaves nothing to show
    expect(decileRows(cells, ["a", "b"], 2027)[0]).toMatchObject({ value: 5, partial: true, withheld: false });
    expect(decileRows(cells, ["b"], 2027)[0]).toMatchObject({ value: null, withheld: true });
  });

  it("income curve gives the difference in net income and the marginal effective rates", () => {
    const rows = curveRows([
      { gross: 0, scotland_current_law_net: 0, scotland_with_measures_net: 0, rest_of_uk_net: 0 },
      { gross: 1000, scotland_current_law_net: 790, scotland_with_measures_net: 780, rest_of_uk_net: 800 },
    ]);
    expect(rows[1].gap_now).toBe(-10);
    expect(rows[1].gap_after).toBe(-20);
    expect(rows[1].rate_scotland).toBe(22);
    expect(rows[1].rate_ruk).toBe(20);
  });

  it("formats and exports", () => {
    expect(formatBn(-0.2)).toBe("−£0.20bn");
    expect(formatBn(null)).toBe("–");
    expect(formatBn(-0.003)).toBe("−£3m");
    expect(formatBn(0.004)).toBe("+£4m");
    expect(formatBn(0.005)).toBe("+£0.01bn");
    expect(formatBn(0)).toBe("£0.00bn");
    expect(formatBn(0.1 + 0.2 - 0.3)).toBe("£0.00bn");
    expect(formatBn(-0.0004)).toBe("£0.00bn");
    expect(formatBnTick(0.002)).toBe("+£0.002bn");
    expect(formatBnTick(-0.25)).toBe("−£0.25bn");
    expect(formatBnTick(0)).toBe("£0.00bn");
    expect(toCsv([{ a: 1, b: "x,y" }])).toBe('a,b\n1,"x,y"');
  });

  // Colours: src/colourGuard.test.js checks every file (docs/COLOURS.md)
});

describe("formatChangeGbp", () => {
  it("takes the sign from the rounded pounds", () => {
    expect(formatChangeGbp(0.03)).toBe("£0");
    expect(formatChangeGbp(-0.4)).toBe("£0");
    expect(formatChangeGbp(0.6)).toBe("+£1");
    expect(formatChangeGbp(-1234.5)).toBe("−£1,234");
    expect(formatChangeGbp(null)).toBe("withheld");
  });
});
