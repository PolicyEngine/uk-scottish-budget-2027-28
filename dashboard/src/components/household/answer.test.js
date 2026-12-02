import { describe, expect, it } from "vitest";
import { ANSWER, EXAMPLE, INPUTS, OLDER, SPLIT, SWEEP, without } from "../../test/householdResultFixture";
import { exampleToAnswer, hasNet, serviceToAnswer } from "./answer";

describe("an example's row as the page's answer", () => {
  const answer = exampleToAnswer(EXAMPLE);

  it("has the headline, the measures, the people and the rest-of-UK twin", () => {
    expect(answer).toMatchObject({
      year: 2027,
      yearLabel: "2027-28",
      net: { before: 20455.6, after: 20563.6, change: 108 },
      included: ["alpha", "beta", "gamma", "delta"],
      salaryUsed: 25000,
      people: { adults: 1, childAges: [] },
      restOfUk: { net: 20518.6, gap: 45 },
    });
    expect(answer.councilTax).toBe(EXAMPLE.council_tax);
    expect(hasNet(answer)).toBe(true);
  });

  it("has each tax and benefit with its parts, which add up to net income on both sides", () => {
    expect(answer.programmes.find((row) => row.id === "income_tax")).toEqual({
      id: "income_tax",
      group: "tax",
      label: "Income Tax",
      note: null,
      before: 2400,
      after: 2337.7,
      change: -62.3,
      children: [{ id: "earned_income_tax", group: "tax", label: "On earnings", note: null, before: 2400, after: 2337.7, change: -62.3, children: [] }],
    });
    const sign = { income: 1, benefit: 1, tax: -1, pension: -1 };
    for (const side of ["before", "after"]) {
      expect(answer.programmes.reduce((sum, row) => sum + sign[row.group] * row[side], 0)).toBeCloseTo(answer.net[side], 2);
    }
  });

  it("has each measure's own change, the taxes and benefits it moves, and what they do together beyond their sum", () => {
    expect(answer.byPolicy.measures.map(({ id, change, status }) => [id, change, status])).toEqual([
      ["alpha", 62, "affected"],
      ["beta", 44.5, "affected"],
      ["gamma", 0, "not_affected"],
      ["delta", 0.3, "affected"],
    ]);
    expect(answer.byPolicy.measures[0]).toMatchObject({
      name: "Alpha rise",
      note: null,
      noteKind: null,
      programmes: [{ id: "income_tax", label: "Income Tax", group: "tax", change: -62 }],
    });
    expect(answer.byPolicy).toMatchObject({ residual: 1.2, combined: 108 });
  });

  it("says a measure whose amounts cancel out does not affect the household, and keeps what it moves", () => {
    // A council tax freeze on a home whose Council Tax Reduction falls with its bill
    const offset = [
      { id: "council_tax", label: "Council tax", group: "tax", change: -48 },
      { id: "council_tax_benefit", label: "Council Tax Reduction", group: "benefit", change: -48 },
    ];
    const beta = (change) => {
      const rows = [EXAMPLE.by_measure[0], { id: "beta", name: "Beta freeze", change, programmes: offset }, ...EXAMPLE.by_measure.slice(2)];
      return exampleToAnswer({ ...EXAMPLE, by_measure: rows }).byPolicy.measures[1];
    };
    expect(beta(0)).toMatchObject({ status: "not_affected", programmes: offset });
    // A penny is the rounding of each net income
    expect(beta(-0.01).status).toBe("not_affected");
    expect(beta(-0.03).status).toBe("affected");
  });

  it("has the sweep: the points, the rates, both sets of parts and the household's own point", () => {
    const { sweep } = answer;
    expect(sweep.points).toHaveLength(SWEEP.points.length);
    expect(sweep.points[5]).toEqual({ income: 25000, before: 26500, after: 26608, change: 108 });
    expect(sweep.rates[0]).toEqual({ income: 0, to: 5000, before: 0.3, after: 1 - 3500 / 5000 });
    expect(sweep.own).toEqual({ income: 25000, before: 20455.6, after: 20563.6, beforeRate: 0.29, afterRate: 0.28 });
    expect([sweep.min, sweep.max]).toEqual([0, 150000]);
    expect(sweep.netParts.names).toEqual(["employment_income", "income_tax"]);
    expect(sweep.netParts.after[5].income_tax).toBe(26608 - 25000);
    // A part a step does not name is 0 there
    expect(sweep.parts.before[0]).toEqual({ income_tax: 0.3, other: 0 });
    expect(sweep.parts.own.after).toEqual({ income_tax: 0.28, other: 0 });
  });

  it("draws the totals alone from a sweep without its parts, or with a side short of points", () => {
    const bare = exampleToAnswer({ ...EXAMPLE, sweep: without(SWEEP, ["net_income_parts", "marginal_rate_parts"]) }).sweep;
    expect(bare.points).toHaveLength(31);
    expect([bare.parts, bare.netParts]).toEqual([null, null]);
    const short = { ...SWEEP.net_income_parts, baseline: SWEEP.net_income_parts.baseline.slice(1) };
    expect(exampleToAnswer({ ...EXAMPLE, sweep: { ...SWEEP, net_income_parts: short } }).sweep.netParts).toBeNull();
  });
});

describe("an older file's row, and one not run yet", () => {
  it("keeps the headline and leaves each part it cannot draw as null", () => {
    const answer = exampleToAnswer(OLDER);
    expect(answer.net.change).toBe(108);
    // Taxes and benefits with a kind in place of a group, and no income:
    // they do not add up to net income
    expect(answer.programmes).toBeNull();
    // `earnings_curve` in place of the sweep
    expect(answer.sweep).toBeNull();
    expect(answer.people).toBeNull();
    expect(answer.salaryUsed).toBeNull();
    // Each measure's own change, without what it moves
    expect(answer.byPolicy.measures[0]).toMatchObject({ change: 62, status: "affected", programmes: null });
    expect(answer.byPolicy.measures[2].status).toBe("not_affected");
  });

  it("reads the five figures alone", () => {
    const answer = exampleToAnswer(without(OLDER, ["measures", "programmes", "by_measure", "interaction", "council_tax"]));
    expect(answer).toMatchObject({ included: [], programmes: null, byPolicy: null, sweep: null, councilTax: null, people: null });
  });

  it("has no figures before the run: nulls, never 0", () => {
    const nulls = Object.fromEntries(Object.keys(EXAMPLE).map((key) => [key, null]));
    const answer = exampleToAnswer({ ...nulls, id: "single_test", label: "Single adult, test", year: 2027 });
    expect(answer.net).toEqual({ before: null, after: null, change: null });
    expect(answer.restOfUk).toEqual({ net: null, gap: null });
    expect(answer).toMatchObject({ included: [], programmes: null, byPolicy: null, sweep: null, people: null, salaryUsed: null });
    expect(hasNet(answer)).toBe(false);
  });

  it("leaves a part with a figure it cannot read as null, so a null is never drawn as 0", () => {
    const part = (changes) => exampleToAnswer({ ...EXAMPLE, ...changes });
    expect(part({ programmes: [{ ...EXAMPLE.programmes[0], baseline: null }] }).programmes).toBeNull();
    expect(part({ programmes: "none" }).programmes).toBeNull();
    expect(part({ by_measure: [{ id: "alpha", name: "Alpha rise", change: null }, ...EXAMPLE.by_measure.slice(1)] }).byPolicy).toBeNull();
    // A split of some of the measures is not a split
    expect(part({ by_measure: EXAMPLE.by_measure.slice(1) }).byPolicy).toBeNull();
    expect(part({ interaction: "1.2" }).byPolicy).toBeNull();
    expect(part({ sweep: { ...SWEEP, points: [{ employment_income: 0, baseline: null, reform: 9000 }, SWEEP.points[1]] } }).sweep).toBeNull();
    expect(part({ sweep: { ...SWEEP, points: [] } }).sweep).toBeNull();
  });
});

describe("the service's answer as the page's", () => {
  const CHILDREN = { ...INPUTS, has_partner: true, children: [{ age: "4", in_education: true }, { age: "15", in_education: true }] };

  it("is an example's answer, for the same household", () => {
    const example = exampleToAnswer(EXAMPLE);
    const { councilTax, ...own } = serviceToAnswer({ ...ANSWER, ...SPLIT }, INPUTS);
    expect(own).toEqual(without(example, ["councilTax"]));
    expect(councilTax).toBe(ANSWER.council_tax);
  });

  it("has no split until the second answer is in", () => {
    expect(serviceToAnswer(ANSWER, INPUTS).byPolicy).toBeNull();
  });

  it("takes one measure's part as the change itself, as the page asks no second question", () => {
    const one = serviceToAnswer({ ...ANSWER, measures: ANSWER.measures.slice(0, 1) }, INPUTS).byPolicy;
    expect(one).toMatchObject({ residual: 0, combined: 108 });
    expect(one.measures).toEqual([
      {
        id: "alpha",
        name: "Alpha rise",
        change: 108,
        status: "affected",
        note: null,
        noteKind: null,
        programmes: [
          { id: "income_tax", label: "Income Tax", group: "tax", change: -62.3 },
          { id: "council_tax", label: "Council tax", group: "tax", change: 1104.3 - 1150 },
        ].map((row) => ({ ...row, change: Math.round(row.change * 100) / 100 })),
      },
    ]);
    expect(serviceToAnswer({ ...ANSWER, measures: [] }, INPUTS).byPolicy).toEqual({ measures: [], residual: 0, combined: 108 });
  });

  it("takes the people from the form's answers: the partner, and each child's age", () => {
    expect(serviceToAnswer(ANSWER, CHILDREN).people).toEqual({ adults: 2, childAges: [4, 15] });
    expect(serviceToAnswer(ANSWER, INPUTS).people).toEqual({ adults: 1, childAges: [] });
  });

  it("reads the salary typed, when the sweep does not say", () => {
    expect(serviceToAnswer(without(ANSWER, ["sweep"]), INPUTS).salaryUsed).toBe(25000);
  });

  it("from an older service keeps the headline and leaves the rest as null", () => {
    const older = without({ ...ANSWER, programmes: OLDER.programmes }, ["sweep"]);
    const answer = serviceToAnswer(older, INPUTS);
    expect(answer.net.change).toBe(108);
    expect(answer).toMatchObject({ programmes: null, sweep: null, byPolicy: null });
  });
});
