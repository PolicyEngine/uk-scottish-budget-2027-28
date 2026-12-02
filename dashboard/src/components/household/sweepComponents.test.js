import { describe, expect, it } from "vitest";
import { NET_LAYERS } from "./netIncomeParts";
import { RATE_PARTS } from "./marginalRateParts";
import { SWEEP_COMPONENTS, TOTAL_TIP, componentEffect, componentOf, noEffectNote, sharedChipTip, sharedSweepChips } from "./sweepComponents";

const component = (key) => SWEEP_COMPONENTS.find((c) => c.key === key);
const tipOf = (chips, key) => chips.find((chip) => chip.key === key).tip;

describe("the two cards' components", () => {
  // The answer's parts (the brief's data contract: docs/HOUSEHOLD_API.md)
  const NET_PARTS = [
    "employment_income",
    "other_income",
    "universal_credit",
    "child_benefit",
    "scottish_child_payment",
    "state_pension",
    "council_tax_reduction",
    "other_benefits",
    "income_tax",
    "national_insurance",
    "student_loan",
    "council_tax",
    "child_benefit_charge",
    "pension_contributions",
    "other_taxes",
  ];
  const RATE_PART_NAMES = [
    "income_tax",
    "child_benefit_charge",
    "personal_allowance_taper",
    "national_insurance",
    "student_loan",
    "universal_credit",
    "scottish_child_payment",
    "council_tax_reduction",
    "other_benefits",
    "other",
  ];

  it("draw every part the answer sends, in its order, each once", () => {
    expect(NET_LAYERS.flatMap((layer) => layer.from ?? [layer.key])).toEqual(NET_PARTS);
    expect(RATE_PARTS.map((part) => part.name)).toEqual(RATE_PART_NAMES);
  });

  it("give every layer and part a chip, in its colour", () => {
    for (const layer of NET_LAYERS) expect(componentOf("net", layer.key)?.color, layer.key).toBe(layer.color);
    for (const part of RATE_PARTS) expect(componentOf("rate", part.name)?.color, part.name).toBe(part.color);
  });

  it("keep one colour for each, so a layer is never taken for another", () => {
    const colours = SWEEP_COMPONENTS.map((c) => c.color);
    expect(new Set(colours).size).toBe(colours.length);
  });
});

describe("the shared Across earnings key's no-effect tips", () => {
  // A household with earnings, income tax and NI on both charts, council
  // tax on net income only, and the allowance taper on the rate only
  const net = new Set(["market_income", "income_tax", "national_insurance", "council_tax"]);
  const rate = new Set(["income_tax", "national_insurance", "personal_allowance_taper"]);
  const chips = sharedSweepChips(net, rate);

  it("finds, per component, which chart it has an effect on", () => {
    expect(componentEffect(component("income_tax"), net, rate)).toEqual({ net: true, rate: true });
    expect(componentEffect(component("council_tax"), net, rate)).toEqual({ net: true, rate: false });
    expect(componentEffect(component("pa_taper"), net, rate)).toEqual({ net: false, rate: true });
    expect(componentEffect(component("universal_credit"), net, rate)).toEqual({ net: false, rate: false });
    // Child Benefit is two net parts: either one counts
    expect(componentEffect(component("child_benefit"), new Set(["child_benefit_charge"]), new Set())).toEqual({ net: true, rate: false });
    // The Scottish Child Payment is on both: a level, and the step where it stops
    expect(componentEffect(component("scottish_child_payment"), new Set(["scottish_child_payment"]), new Set(["scottish_child_payment"]))).toEqual({ net: true, rate: true });
  });

  it("says where a component has no effect, and which chart it is on", () => {
    expect(noEffectNote(component("income_tax"), { net: true, rate: true })).toBeNull();
    expect(noEffectNote(component("council_tax"), { net: true, rate: false })).toBe(
      "Council tax: no effect on your marginal tax rate — appears on Household net income only.",
    );
    expect(noEffectNote(component("universal_credit"), { net: false, rate: true })).toBe(
      "Universal Credit: no effect on your net income — appears on Marginal tax rate across earnings only.",
    );
    expect(noEffectNote(component("universal_credit"), { net: false, rate: false })).toBe("Universal Credit: no effect on either chart for you.");
    // Never on a chart for anyone: why, not "no effect"
    expect(noEffectNote(component("pa_taper"), { net: false, rate: true })).toBe(
      "Personal allowance taper: appears on Marginal tax rate across earnings only — on net income it is part of income tax.",
    );
    expect(noEffectNote(component("earnings"), { net: true, rate: false })).toBe(
      "Earnings and other income: appears on Household net income only — the marginal tax rate applies to earnings, which are not part of it.",
    );
  });

  it("gives every chip a tip: what it is, after the no-effect note where there is one", () => {
    expect(tipOf(chips, "income_tax")).toBe("Tax on income above the personal allowance.");
    expect(tipOf(chips, "council_tax")).toBe(
      "Council tax: no effect on your marginal tax rate — appears on Household net income only. The local tax on your home, which your council sets.",
    );
    expect(tipOf(chips, "scottish_child_payment")).toMatch(/^Scottish Child Payment: no effect on either chart for you\. /);
    expect(tipOf(chips, "total")).toBe(TOTAL_TIP);
    // Every component has a description, and every chip a tip
    SWEEP_COMPONENTS.forEach((c) => expect(c.about).toMatch(/^[A-Z].+\.$/));
    chips.forEach((chip) => expect(chip.tip).toBeTruthy());
    expect(sharedChipTip(component("income_tax"), { net: true, rate: true })).toBe(component("income_tax").about);
  });

  it("folds the components with no effect on either chart, and only those", () => {
    const folded = chips.filter((chip) => chip.folded).map((chip) => chip.key);
    expect(folded).toContain("student_loan");
    expect(folded).toContain("scottish_child_payment");
    expect(folded).not.toContain("council_tax");
    expect(folded).not.toContain("pa_taper");
  });
});
