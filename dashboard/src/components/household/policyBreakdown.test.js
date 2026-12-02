import { describe, expect, it } from "vitest";
import { CANCEL_OUT_LABEL, INTERACTION_LABEL, parameterChange, parameterRowsFor, policyBridge, policyTabs, reconcileParts } from "./policyBreakdown";
import { groupTotals, headlineTotals, policyRows, programmeGroups, roundProgrammeGroups } from "./singleYear";

// Made-up measures and a made-up family: no figure here is a model's
const point = (year, before, after) => ({ key: String(year), label: `${year}`, year, before, after });
const row = (label, unit, points, primary = true) => ({ label, unit, primary, points, source: null });
const measures = [
  {
    id: "thresholds",
    name: "Starter and basic rate thresholds raised",
    description: "Both thresholds rise.",
    color: "var(--x)",
    what_changes: {
      display: "path",
      rows: [
        row("Top of the starter rate band, £ of income a year", "currency-GBP", [point(2027, 16600, 17116), point(2028, 17000, 17116)]),
        row("Top of the basic rate band, £ of income a year", "currency-GBP", [point(2027, 30000, 30559), point(2028, 30700, 30559)], false),
        // Moves in 2028-29 only
        row("Top of the intermediate rate band, £ of income a year", "currency-GBP", [point(2027, 43662, 43662), point(2028, 43662, 44000)], false),
      ],
    },
  },
  {
    id: "intermediate",
    name: "Intermediate rate up 1p",
    description: "From 21% to 22%.",
    color: "var(--y)",
    what_changes: { display: "before-after", rows: [row("Intermediate rate of Scottish income tax", "/1", [point(2027, 0.21, 0.22)])] },
  },
  {
    id: "scp",
    name: "Scottish Child Payment raised",
    description: "To £30.00 a week.",
    color: "var(--z)",
    what_changes: { display: "path", rows: [row("Scottish Child Payment, £ a week for each child", "currency-GBP", [point(2027, 29.2, 30)])] },
  },
  { id: "freeze", name: "Council tax freeze", description: "Bills held flat.", color: "var(--w)", what_changes: null },
];
const programme = (id, group, before, after, children = []) => ({ id, group, label: id, note: null, before, after, change: after - before, children });
const programmes = [
  programme("employment_income", "income", 32000, 32000),
  programme("income_tax", "tax", 3900, 3942.4),
  programme("national_insurance", "tax", 1554.4, 1554.4),
  programme("council_tax", "tax", 1380.2, 1380.2),
  programme("universal_credit", "benefit", 4200, 4188.2),
  programme("scottish_child_payment", "benefit", 3036.8, 3120),
];
// Each alone against current law: the rows it moves, as the amounts move (a tax that falls has a negative change)
const byPolicy = {
  measures: [
    { id: "thresholds", name: "Starter and basic rate thresholds raised", change: 10.6, status: "affected", programmes: [{ id: "income_tax", label: "Income Tax", group: "tax", change: -10.6 }] },
    {
      id: "intermediate",
      name: "Intermediate rate up 1p",
      change: -64.8,
      status: "affected",
      programmes: [
        { id: "income_tax", label: "Income Tax", group: "tax", change: 53 },
        { id: "universal_credit", label: "Universal Credit", group: "benefit", change: -11.8 },
      ],
    },
    { id: "scp", name: "Scottish Child Payment raised", change: 83.2, status: "affected", programmes: [{ id: "scottish_child_payment", label: "SCP", group: "benefit", change: 83.2 }] },
    { id: "freeze", name: "Council tax freeze", change: 0, status: "not_affected", programmes: [] },
  ],
  residual: 0,
  combined: 29,
};
const net = (list, side) => list.reduce((sum, p) => sum + (p.group === "tax" || p.group === "pension" ? -1 : 1) * p[side], 0);

const build = ({ rows = programmes, split = byPolicy, year = 2027 } = {}) => {
  const totals = headlineTotals({ before: net(rows, "before"), after: net(rows, "after"), change: net(rows, "change") });
  const bars = policyRows(split, totals.change, measures, year);
  const groups = groupTotals(roundProgrammeGroups(programmeGroups(rows), totals, bars.all));
  const { tabs, noEffect } = policyTabs({ split: bars, byPolicy: split, groups, measures, year });
  return { totals, bars, groups, tabs, noEffect, bridge: policyBridge({ split: bars, tabs, groups, totals }) };
};
const tabOf = (tabs, id) => tabs.find((tab) => tab.id === id);
const shownRow = (groups, id) => groups.flatMap((group) => group.rows).find((r) => r.id === id);

describe("parameterRowsFor and parameterChange", () => {
  it("gives the measure's parameters that change in the year, as the Policies cards write them", () => {
    const rows = parameterRowsFor(measures[0], 2027);
    expect(rows.map((r) => r.label)).toEqual(["Top of the starter rate band, £ of income a year", "Top of the basic rate band, £ of income a year"]);
    expect(rows[0]).toMatchObject({ style: "pounds", before: 16600, after: 17116 });
    expect(rows.map(parameterChange)).toEqual(["+£516", "+£559"]);
    // Another year's own values, and those that only then move
    expect(parameterRowsFor(measures[0], 2028).map(parameterChange)).toEqual(["+£116", "−£141", "+£338"]);
  });

  it("writes a rate's change as its two values, and a weekly amount's with its pence", () => {
    expect(parameterRowsFor(measures[1], 2027).map(parameterChange)).toEqual(["21% → 22%"]);
    expect(parameterRowsFor(measures[2], 2027).map(parameterChange)).toEqual(["+£0.80"]);
  });

  it("is empty for a measure without the values, and for a year the file does not have", () => {
    expect(parameterRowsFor(measures[3], 2027)).toEqual([]);
    expect(parameterRowsFor({ id: "older", name: "From an older file" }, 2027)).toEqual([]);
    expect(parameterRowsFor(measures[1], 2031)).toEqual([]);
  });
});

describe("policyTabs", () => {
  it("gives each policy that changes the household a tab, in the answer's order, and folds the rest into no effect", () => {
    const { tabs, noEffect } = build();
    expect(tabs.map((tab) => tab.id)).toEqual(["thresholds", "intermediate", "scp"]);
    expect(noEffect.map((item) => item.id)).toEqual(["freeze"]);
    expect(tabs[0].measure).toBe(measures[0]);
    expect(tabs[0].how).toBe("Both thresholds rise.");
  });

  it("reconciles each tab's rows with its effect, and the effects with the Summary's change", () => {
    const { tabs, bars, totals } = build();
    for (const tab of tabs) {
      expect(tab.effect).toBe(bars.all.find((bar) => bar.id === tab.id).rounded);
      expect(tab.household.reduce((sum, part) => sum + part.change, 0), tab.id).toBe(tab.effect);
      for (const part of tab.household) expect(part.after - part.before, `${tab.id} ${part.id}`).toBe(part.change);
    }
    expect(tabs.reduce((sum, tab) => sum + tab.effect, 0)).toBe(totals.change);
  });

  it("signs a tax as the Summary does: a rise is a loss, before and after negative", () => {
    const { tabs, groups } = build();
    const [tax, credit] = tabOf(tabs, "intermediate").household;
    expect(tax).toMatchObject({ id: "income_tax", label: "Income tax", before: shownRow(groups, "income_tax").shown.before, change: -53 });
    expect(tax.before).toBe(-3900);
    expect(credit).toMatchObject({ id: "universal_credit", label: "Universal Credit", before: 4200, change: -12 });
  });

  it("lists a policy's rows in the Summary's order, whatever order the answer has them in", () => {
    const split = {
      ...byPolicy,
      measures: byPolicy.measures.map((m) => (m.id === "intermediate" ? { ...m, programmes: [...m.programmes].reverse() } : m)),
    };
    expect(tabOf(build({ split }).tabs, "intermediate").household.map((part) => part.id)).toEqual(["income_tax", "universal_credit"]);
  });

  it("shows a row only one policy moves at the Summary's own pounds", () => {
    const { tabs, groups } = build();
    expect(tabOf(tabs, "scp").household[0].change).toBe(shownRow(groups, "scottish_child_payment").shown.change);
  });

  it("leaves out a row that rounds to £0, and gives a row the Summary does not show its change alone", () => {
    const split = {
      measures: [
        {
          id: "scp",
          name: "Scottish Child Payment raised",
          change: 83.5,
          status: "affected",
          programmes: [
            { id: "scottish_child_payment", label: "SCP", group: "benefit", change: 83.2 },
            { id: "universal_credit", label: "UC", group: "benefit", change: 0.3 },
          ],
        },
      ],
      residual: 0,
    };
    const onlyScp = programmes.map((p) => (p.id === "scottish_child_payment" ? p : { ...p, after: p.before, change: 0 }));
    expect(build({ rows: onlyScp, split }).tabs[0].household.map((part) => part.id)).toEqual(["scottish_child_payment"]);
    const other = { ...split, measures: [{ ...split.measures[0], change: 40, programmes: [{ id: "best_start_foods", label: "Best Start Foods", group: "benefit", change: 40 }] }] };
    const [part] = build({ rows: onlyScp, split: other }).tabs[0].household;
    expect(part).toMatchObject({ label: "Best Start Foods", before: null, after: null });
  });

  it("gives a policy whose rows do not add up to its change only its effect", () => {
    const split = { ...byPolicy, measures: byPolicy.measures.map((m) => (m.id === "scp" ? { ...m, programmes: [{ ...m.programmes[0], change: 50 }] } : m)) };
    const tab = tabOf(build({ split }).tabs, "scp");
    expect(tab.household).toEqual([]);
    expect(tab.effect).toBe(83);
  });

  it("gives an older answer's policies, with no rows of their own, their parameters and effect", () => {
    const split = { ...byPolicy, measures: byPolicy.measures.map((m) => ({ id: m.id, name: m.name, change: m.change, status: m.status })) };
    const { tabs, bridge } = build({ split });
    expect(tabs.map((tab) => tab.household)).toEqual([[], [], []]);
    expect(tabs[0].parameters).toHaveLength(2);
    expect(bridge.rows.map((step) => step.parts)).toEqual([[], [], []]);
  });

  it("names a measure the catalogue does not have by the answer's own name", () => {
    const split = { measures: [{ id: "new_one", name: "A new payment", change: 29, status: "affected", programmes: [] }], residual: 0 };
    const [tab] = build({ split }).tabs;
    expect(tab).toMatchObject({ label: "A new payment", name: "A new payment", how: null, parameters: [] });
  });

  it("is empty before the split by policy is in", () => {
    expect(policyTabs({ split: null, byPolicy: null, groups: [], measures, year: 2027 })).toEqual({ tabs: [], noEffect: [] });
  });
});

describe("reconcileParts", () => {
  const part = (raw, pin = null) => ({ id: "x", label: "x", before: 100, raw, pin });

  it("adds up to the effect in whole pounds, nudging the part furthest from its rounding", () => {
    expect(reconcileParts([part(10.4), part(5.4)], 15.8, 16).map((p) => p.change)).toEqual([11, 5]);
  });

  it("keeps a pinned part at the Summary's pounds and lets the others take the rounding", () => {
    expect(reconcileParts([part(545.48, 545), part(-160.2)], 385.28, 385).map((p) => p.change)).toEqual([545, -160]);
    // Pins that cannot reach the effect give way
    expect(reconcileParts([part(10.4, 10), part(5.4, 5)], 15.8, 16).map((p) => p.change)).toEqual([11, 5]);
  });

  it("is empty unless the parts add up to the effect to within £1", () => {
    expect(reconcileParts([part(10)], 12, 12)).toEqual([]);
    expect(reconcileParts([], 12, 12)).toEqual([]);
  });
});

describe("policyBridge: the By policy tab", () => {
  it("has the waterfall's steps in its order, each with the rows its tab says it moves, then the change", () => {
    const { bridge, bars, totals } = build();
    expect(bridge.rows.map((step) => [step.id, step.rounded])).toEqual(bars.rows.map((step) => [step.id, step.rounded]));
    expect(bridge.rows.map((step) => step.id)).toEqual(["scp", "intermediate", "thresholds"]);
    expect(bridge.rows.find((step) => step.id === "intermediate").parts).toEqual([
      { id: "income_tax", label: "Income tax", change: -53 },
      { id: "universal_credit", label: "Universal Credit", change: -12 },
    ]);
    for (const step of bridge.rows) expect(step.parts.reduce((sum, part) => sum + part.change, 0)).toBe(step.rounded);
    expect(bridge.rows.reduce((sum, step) => sum + step.rounded, 0)).toBe(bridge.total);
    expect(bridge.total).toBe(totals.change);
  });

  it("names what the policies do together beyond their sum, with the rows it moves", () => {
    // Together, Universal Credit falls by £6 more than from each alone
    const rows = programmes.map((p) => (p.id === "universal_credit" ? { ...p, after: p.after - 6, change: p.change - 6 } : p));
    const { bridge, tabs } = build({ rows, split: { ...byPolicy, residual: -6 } });
    const step = bridge.rows.find((s) => s.id === "interaction");
    expect(step.label).toBe(INTERACTION_LABEL);
    expect(step.label).toBe("Interaction between policies");
    expect(step.rounded).toBe(-6);
    expect(step.parts).toEqual([{ id: "universal_credit", label: "Universal Credit", change: -6 }]);
    expect(tabs.some((tab) => tab.id === "interaction")).toBe(false);
    expect(bridge.rows.reduce((sum, s) => sum + s.rounded, 0)).toBe(bridge.total);
  });

  it("has no such row under £1", () => {
    const { bridge } = build({ split: { ...byPolicy, residual: 0.9 } });
    expect(bridge.rows.some((step) => step.id === "interaction")).toBe(false);
  });

  it("shows changes that cancel out when they are £1 or more, never the rows' own rounding", () => {
    // Together, income tax is £20 higher and Universal Credit £20 higher than from each alone
    const rows = programmes.map((p) =>
      p.id === "income_tax" || p.id === "universal_credit" ? { ...p, after: p.after + 20, change: p.change + 20 } : p,
    );
    const { bridge } = build({ rows });
    const step = bridge.rows.find((s) => s.id === "cancel_out");
    expect(step.label).toBe(CANCEL_OUT_LABEL);
    expect(step.rounded).toBe(0);
    expect(step.parts).toEqual([
      { id: "income_tax", label: "Income tax", change: -20 },
      { id: "universal_credit", label: "Universal Credit", change: 20 },
    ]);
    // Four changes whose pounds round to different rows: no such step
    const dusty = [
      programme("employment_income", "income", 20000, 20000),
      programme("income_tax", "tax", 1500, 1484.2),
      programme("scottish_child_payment", "benefit", 3000, 3005.8),
    ];
    const four = ["a", "b", "c", "d"].map((id, i) => ({
      id,
      name: id,
      change: [10.4, 5.4, 3.4, 2.4][i],
      status: "affected",
      programmes: [i < 2 ? { id: "income_tax", label: "Income Tax", group: "tax", change: -[10.4, 5.4][i] } : { id: "scottish_child_payment", label: "SCP", group: "benefit", change: [3.4, 2.4][i - 2] }],
    }));
    const dust = build({ rows: dusty, split: { measures: four, residual: 0 } });
    expect(dust.bridge.rows.map((s) => s.id)).toEqual(["a", "b", "c", "d"]);
    expect(dust.bridge.rows.reduce((sum, s) => sum + s.rounded, 0)).toBe(dust.totals.change);
  });
});

describe("a policy whose rows cancel out", () => {
  // A council tax freeze, for a household whose Council Tax Reduction covers the bill
  const rows = [
    programme("state_pension", "benefit", 13000, 13000),
    programme("council_tax", "tax", 1300, 1253.8),
    programme("council_tax_reduction", "benefit", 1300, 1253.8),
    programme("scottish_child_payment", "benefit", 3000, 3083.2),
  ];
  const moved = [
    { id: "council_tax", label: "Council tax", group: "tax", change: -46.2 },
    { id: "council_tax_reduction", label: "Council Tax Reduction", group: "benefit", change: -46.2 },
  ];
  const scp = byPolicy.measures.find((m) => m.id === "scp");
  const split = (status) => ({
    measures: [
      { id: "freeze", name: "Council tax freeze", change: 0, status, programmes: moved },
      scp,
      { id: "intermediate", name: "Intermediate rate up 1p", change: 0, status: "not_affected", programmes: [] },
    ],
    residual: 0,
  });

  it.each(["not_affected", "affected"])("has a tab that says why it has no effect on net income, and is not counted as no effect (%s)", (status) => {
    const { tabs, noEffect, totals } = build({ rows, split: split(status) });
    // In the answer's order
    expect(tabs.map((tab) => tab.id)).toEqual(["freeze", "scp"]);
    const tab = tabOf(tabs, "freeze");
    expect(tab.effect).toBe(0);
    expect(tab.household.map((part) => [part.label, part.before, part.after, part.change])).toEqual([
      ["Council tax", -1300, -1254, 46],
      ["Council Tax Reduction", 1300, 1254, -46],
    ]);
    expect(noEffect.map((item) => item.id)).toEqual(["intermediate"]);
    expect(tabs.reduce((sum, t) => sum + t.effect, 0)).toBe(totals.change);
  });

  it.each(["not_affected", "affected"])("is a £0 step in By policy, after the others, named with its rows (%s)", (status) => {
    const { bridge } = build({ rows, split: split(status) });
    expect(bridge.rows.map((step) => [step.id, step.label, step.rounded])).toEqual([
      ["scp", "Scottish Child Payment raised", 83],
      ["freeze", "Council tax freeze", 0],
    ]);
    expect(bridge.rows[1].parts).toEqual([
      { id: "council_tax", label: "Council tax", change: 46 },
      { id: "council_tax_reduction", label: "Council Tax Reduction", change: -46 },
    ]);
    expect(bridge.rows.reduce((sum, step) => sum + step.rounded, 0)).toBe(bridge.total);
  });

  it("is folded into no effect in an older answer, which does not say what it moves", () => {
    const older = { ...split("not_affected"), measures: split("not_affected").measures.map((m) => ({ ...m, programmes: undefined })) };
    const { tabs, noEffect, bridge } = build({ rows, split: older });
    expect(tabs.map((tab) => tab.id)).toEqual(["scp"]);
    expect(noEffect.map((item) => item.id)).toEqual(["freeze", "intermediate"]);
    expect(bridge.rows.map((step) => step.id)).toEqual(["scp"]);
  });
});
