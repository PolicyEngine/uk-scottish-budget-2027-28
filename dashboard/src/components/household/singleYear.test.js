import { describe, expect, it } from "vitest";
import { ANSWER, EXAMPLE, MEASURES, SPLIT } from "../../test/householdResultFixture";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import { exampleToAnswer, serviceToAnswer } from "./answer";
import {
  PROGRAMME_LABELS,
  consistentRound,
  groupTotals,
  headlineTotals,
  keepClause,
  marginalRateSentence,
  money,
  netIncomeDrops,
  outOfForceReason,
  pinnedRound,
  policyRows,
  programmeGroups,
  programmeNotes,
  rateAt,
  roundProgrammeGroups,
  signedMoney,
} from "./singleYear";

// The Autumn Budget 2026 dashboard's tests of these helpers
// (utils/householdImpactApi.test.js, utils/singleYear.test.js and
// components/personal/SingleYear.test.jsx there), on synthetic figures
const { measures: CATALOGUE } = buildMeasureCatalogue(MEASURES);
const answer = () => exampleToAnswer(EXAMPLE);

describe("whole pounds", () => {
  it("writes an amount, and a change with its sign, with a true minus", () => {
    expect(money(1234.4)).toBe("£1,234");
    expect(money(-12.6)).toBe("−£13");
    expect(signedMoney(40.2)).toBe("+£40");
    expect(signedMoney(-430)).toBe("−£430");
    expect(signedMoney(-0.4)).toBe("£0");
  });

  it("totals: the change is the rounded change, never the difference of two rounded totals", () => {
    expect(headlineTotals({ before: 70049.53, after: 70157.91, change: 108.38 })).toEqual({ before: 70050, after: 70158, change: 108 });
    expect(headlineTotals({ before: 100, after: 90.4 })).toEqual({ before: 100, after: 90, change: -10 });
  });

  it("rounds rows so they add up to the rounded total, none by more than £1", () => {
    // Naive rounding gives 0 + 0 + 0 = 0, not 1
    expect(consistentRound([0.4, 0.4, 0.4], 1.2)).toEqual([1, 0, 0]);
    expect(consistentRound([-0.4, -0.4, -0.4], -1.2)).toEqual([-1, 0, 0]);
    const rounded = consistentRound([-143.64, -147.15, -36, 40], -286.79);
    expect(rounded.reduce((a, b) => a + b, 0)).toBe(-287);
    expect(consistentRound([3881.89, -95.05, -24.42, 2.37], 3765)).toEqual([3882, -95, -24, 2]);
  });
});

describe("policyRows", () => {
  const measure = (id, change) => ({ id, change, status: change === 0 ? "not_affected" : "affected" });

  it("gives each measure its own bar and the interaction, adding up to the tile, largest first", () => {
    const { byPolicy, net } = answer();
    const totals = headlineTotals(net);
    const { all, rows, noEffect, underAPound } = policyRows(byPolicy, totals.change, CATALOGUE);
    expect(rows.map((row) => [row.name, row.rounded])).toEqual([
      ["Alpha rise", 62],
      ["Beta freeze", 45],
      ["Interaction between policies", 1],
    ]);
    expect(rows.reduce((sum, row) => sum + row.rounded, 0)).toBe(totals.change);
    expect(noEffect).toEqual(["Gamma payment"]);
    // Under £1 a year, apart from those with no effect
    expect(underAPound).toEqual(["Delta allowance"]);
    expect(all.map((row) => row.id)).toEqual(["alpha", "beta", "delta", "interaction"]);
    // The catalogue's colour, as every chart has it
    expect(rows[0].color).toBe(CATALOGUE.find((m) => m.id === "alpha").color);
  });

  it("shows the interaction between policies from £1, so the bars still add up", () => {
    const byPolicy = { measures: [measure("alpha", -100.4), measure("beta", 400.2), measure("gamma", 0)], residual: -20.3 };
    const { rows } = policyRows(byPolicy, 279.5, CATALOGUE);
    expect(rows.map((row) => [row.name, row.rounded])).toEqual([
      ["Beta freeze", 400],
      ["Alpha rise", -100],
      ["Interaction between policies", -20],
    ]);
    const small = policyRows({ ...byPolicy, residual: 0.6 }, 300.4, CATALOGUE);
    expect(small.rows.some((row) => row.id === "interaction")).toBe(false);
    expect(small.rows.reduce((sum, row) => sum + row.rounded, 0)).toBe(300);
  });

  it("says why a measure out of force in the year has no effect", () => {
    expect(outOfForceReason({ first_year: 2028 }, 2027)).toBe("From 2028-29");
    expect(outOfForceReason({ first_year: 2028 }, 2028)).toBeNull();
    expect(outOfForceReason({ first_year: null }, 2027)).toBeNull();
    // A measure with no first year starts in the Budget year
    expect(outOfForceReason({ first_year: null }, 2026, 2027)).toBe("From 2027-28");
    expect(outOfForceReason({}, 2027, 2027)).toBeNull();
    // Paid once: not in force after its last year, nor before its first
    const once = { first_year: 2026, last_year: 2026 };
    expect(outOfForceReason(once, 2026, 2027)).toBeNull();
    expect(outOfForceReason(once, 2027, 2027)).toBe("In 2026-27 only");
    expect(outOfForceReason({ first_year: 2027, last_year: 2028 }, 2029)).toBe("To 2028-29");
    expect(outOfForceReason({ first_year: 2027, last_year: 2028 }, 2028)).toBeNull();
    const later = CATALOGUE.map((m) => (m.id === "gamma" ? { ...m, first_year: 2028 } : m));
    const { noEffectItems } = policyRows(answer().byPolicy, 108, later, 2027);
    expect(noEffectItems).toEqual([expect.objectContaining({ id: "gamma", name: "Gamma payment", reason: "From 2028-29" })]);
  });

  it("names a measure the catalogue does not hold as the answer does", () => {
    const { rows } = policyRows(answer().byPolicy, 108, []);
    expect(rows[0].name).toBe("Alpha rise");
  });

  it("keeps a note on a measure's figure, an employer cost's apart from no effect", () => {
    const byPolicy = {
      measures: [
        { id: "alpha", change: 0, status: "not_affected", note: "No household effect (employer cost): wages are held fixed.", noteKind: "employer_cost" },
        { id: "beta", change: 100, status: "affected", note: "If received: £100.", noteKind: "if_received" },
      ],
      residual: 0,
    };
    const { noEffect, notes } = policyRows(byPolicy, 100, CATALOGUE);
    expect(noEffect).toEqual([]);
    expect(notes.map((note) => [note.id, note.kind])).toEqual([
      ["alpha", "employer_cost"],
      ["beta", "if_received"],
    ]);
  });
});

describe("programmeGroups", () => {
  it("shows taxes as negative amounts, in sentence case, and hides rows that are £0 throughout", () => {
    const groups = programmeGroups([
      ...answer().programmes,
      { id: "housing_benefit", group: "benefit", label: "Housing Benefit", before: 0, after: 0.2, change: 0.2, children: [] },
    ]);
    expect(groups.map((group) => group.label)).toEqual(["Market income", "Taxes"]);
    const tax = groups.find((group) => group.id === "tax").rows.find((row) => row.id === "income_tax");
    expect(tax.label).toBe("Income tax");
    expect(tax.before).toBeCloseTo(-2400);
    expect(tax.change).toBeCloseTo(62.3);
    expect(groups.flatMap((group) => group.rows).map((row) => row.id)).not.toContain("housing_benefit");
  });

  it("names the Scottish programmes, and leaves a row it does not know its own name", () => {
    expect(PROGRAMME_LABELS.scottish_child_payment).toBe("Scottish Child Payment");
    expect(PROGRAMME_LABELS.carer_support_payment).toBe("Carer Support Payment");
    const mitigation = { id: "energy_bills_rebate", group: "benefit", label: "Benefit cap mitigation, if the council awards one", before: 10, after: 10, children: [] };
    expect(programmeGroups([mitigation])[0].rows[0].label).toBe("Benefit cap mitigation, if the council awards one");
  });

  it("puts pension contributions on their own, as negative amounts", () => {
    const groups = programmeGroups([{ id: "pension_contributions", group: "tax", label: "Pension contributions", before: 1200, after: 1200, change: 0, children: [] }]);
    expect(groups.map((group) => group.id)).toEqual(["pension"]);
    expect(groups[0].rows[0].before).toBe(-1200);
  });

  it("keeps a note only for a row it shows, and one about a part only with that part", () => {
    const uc = (children) => [{ id: "universal_credit", group: "benefit", label: "Universal Credit", before: 900, after: 900, children }];
    const element = { id: "uc_standard_allowance", label: "Standard allowance", before: 5000, after: 5000, children: [] };
    expect(programmeNotes(programmeGroups(uc([element]))).map((note) => note.id)).toEqual(["universal_credit"]);
    expect(programmeNotes(programmeGroups(uc([])))).toEqual([]);
    // Income tax's is about the High Income Child Benefit Charge
    expect(programmeNotes(programmeGroups(answer().programmes))).toEqual([]);
  });

  it("says why a couple's income tax is below its parts: the Marriage Allowance", () => {
    const tax = (total) => [
      {
        id: "income_tax",
        group: "tax",
        label: "Income Tax",
        before: total,
        after: total,
        children: [{ id: "earned_income_tax", label: "On earnings", before: 1044.97, after: 1040.54, children: [] }],
      },
    ];
    const notes = programmeNotes(programmeGroups(tax(792.97)));
    expect(notes.map((note) => note.id)).toEqual(["income_tax_reductions"]);
    expect(notes[0].note).toMatch(/Marriage Allowance/);
    expect(programmeNotes(programmeGroups(tax(1044.97)))).toEqual([]);
  });
});

describe("the programme table's whole pounds", () => {
  // A pensioner: one policy takes £3.60 off council tax, another adds £2.40
  // to income tax. Each rounded on its own, the table would say +£4 and −£2
  // against a tile of +£1
  const byPolicy = {
    measures: [
      { id: "beta", name: "Beta freeze", change: 3.6, status: "affected" },
      { id: "alpha", name: "Alpha rise", change: -2.4, status: "affected" },
    ],
    residual: 0,
  };
  const programmes = [
    { id: "income_tax", group: "tax", before: 43.75, after: 46.15, children: [] },
    { id: "fuel_duty", group: "tax", before: 339.49, after: 335.89, children: [] },
    { id: "state_pension", group: "benefit", before: 13696.98, after: 13696.98, children: [] },
    { id: "dividend_income", group: "income", before: 1000, after: 1000, children: [] },
  ];
  const net = { before: 14313.74, after: 14314.94 };

  it("adds up to the tiles and shows a policy's change as its bar does", () => {
    const totals = headlineTotals(net);
    expect(totals.change).toBe(1);
    const bars = policyRows(byPolicy, totals.change, CATALOGUE);
    const rows = roundProgrammeGroups(programmeGroups(programmes), totals, bars.all).flatMap((group) => group.rows);
    const shown = (id) => rows.find((row) => row.id === id).shown;
    const bar = (id) => bars.all.find((row) => row.id === id).rounded;
    expect(shown("fuel_duty").change).toBe(bar("beta"));
    expect(shown("income_tax").change).toBe(bar("alpha"));
    for (const side of ["before", "after", "change"]) {
      expect(rows.reduce((sum, row) => sum + row.shown[side], 0)).toBe(totals[side]);
    }
    for (const row of rows) expect(row.shown.after).toBe(row.shown.before + row.shown.change);
  });

  it("adds up to the tiles before the split by policy is in, and the groups to net income", () => {
    const { programmes: rows, net: own } = answer();
    const totals = headlineTotals(own);
    const groups = groupTotals(roundProgrammeGroups(programmeGroups(rows), totals));
    for (const side of ["before", "after", "change"]) {
      expect(groups.reduce((sum, group) => sum + group.shown[side], 0)).toBe(totals[side]);
    }
    // Income tax's part adds up to it
    const tax = groups.flatMap((group) => group.rows).find((row) => row.id === "income_tax");
    expect(tax.children.reduce((sum, child) => sum + child.shown.change, 0)).toBe(tax.shown.change);
  });

  it("keeps a council tax bill's own pounds, an exact 50p up to the next", () => {
    const home = [
      { id: "employment_income", group: "income", before: 30000.2, after: 30000.2, children: [] },
      { id: "council_tax", group: "tax", before: 2628.5, after: 2628.5, children: [] },
    ];
    const totals = headlineTotals({ before: 27371.7, after: 27371.7 });
    const rows = roundProgrammeGroups(programmeGroups(home), totals).flatMap((group) => group.rows);
    expect(rows.find((row) => row.id === "council_tax").shown.before).toBe(-2629);
    expect(rows.reduce((sum, row) => sum + row.shown.before, 0)).toBe(totals.before);
  });

  it("pins each bar to one row at most, a penny's rounding apart, and falls back when pins cannot reach the total", () => {
    const bars = [{ id: "a", change: 3.5, rounded: 3 }];
    expect(pinnedRound([3.5, 3.5], 7, bars)).toEqual([3, 4]);
    // The only row pinned to £3 but the tile says £4: plain rounding instead
    expect(pinnedRound([3.5], 4, bars)).toEqual([4]);
    expect(pinnedRound([4.6, 10.4], 15, [{ id: "a", change: 4.61, rounded: 4 }])).toEqual([4, 11]);
  });
});

describe("across earnings", () => {
  it("reads the marginal rate on the step that holds an income", () => {
    const { rates } = serviceToAnswer({ ...ANSWER, ...SPLIT }, null).sweep;
    expect(rateAt(rates, 2500).income).toBe(0);
    expect(rateAt(rates, 5000).income).toBe(5000);
    expect(rateAt(rates, 1e6)).toBe(rates.at(-1));
    expect(rateAt([], 0)).toBeNull();
  });

  it("says the marginal rate and what is kept of the next £1,000", () => {
    expect(marginalRateSentence({ salary: 25000, before: 0.29, after: 0.28, keepBefore: 0.29, keepAfter: 0.28 })).toBe(
      "At £25,000 your marginal tax rate falls from 29% to 28%, so of your next £1,000 you keep £720 instead of £710.",
    );
    expect(marginalRateSentence({ salary: 0, before: 0.17, after: 0, keepBefore: 0.17, keepAfter: 0 })).toBe(
      "On your first £200 of earnings, your marginal tax rate falls from 17% to 0%, so you keep £200 instead of £166.",
    );
    expect(marginalRateSentence({ salary: 25000, before: 0.284, after: 0.281 })).toBe("At £25,000 your marginal tax rate stays at 28%.");
  });

  it("says a cliff about the next £200 itself, and a fall in net income as a loss", () => {
    expect(keepClause(0.3, 3)).toBe("of your next £200 you lose £400 instead of keeping £140");
    expect(keepClause(0.4, 0.4)).toBe("of your next £1,000 you keep £600");
    expect(keepClause(null, 0.4)).toBeNull();
  });

  it("finds where net income falls as earnings rise", () => {
    const { points } = answer().sweep;
    expect(netIncomeDrops(points)).toEqual([]);
    const cliff = points.map((point) => (point.income === 50000 ? { ...point, after: 20000 } : point));
    expect(netIncomeDrops(cliff)).toEqual([{ from: 45000, to: 50000, drop: 9000 + 9 * 3500 + 108 - 20000 }]);
  });
});
