import { describe, expect, it } from "vitest";
import { ANSWER, EXAMPLE, INPUTS, MEASURES } from "../../test/householdResultFixture";
import { exampleToAnswer, serviceToAnswer } from "./answer";
import {
  exampleBasis,
  exampleCouncilTax,
  mostlyFromEstimatedCouncilTax,
  yourBasis,
  yourCouncilTax,
  awardConflict,
  awardConflictText,
  yourReduction,
} from "./basedOn";

const GROWN = "grown to 2027-28 under current law and with the policies.";
const byId = (items) => Object.fromEntries(items.map(({ id, ...item }) => [id, item]));

describe("an example's council tax", () => {
  it("says which bill the result started from", () => {
    expect(exampleCouncilTax(EXAMPLE.council_tax, "2027-28")).toEqual({
      id: "council-tax",
      label: "Council tax in 2026-27",
      value: "£1,100 · band C",
      detail: `Estimated from Scotland's average Band D and band C, less the 25% single person discount, ${GROWN}`,
    });
    expect(exampleCouncilTax({ ...EXAMPLE.council_tax, single_person_discount: 0, band: undefined }, "2027-28")).toMatchObject({
      value: "£1,100",
      detail: `Estimated from Scotland's average Band D and the household's band, ${GROWN}`,
    });
  });

  it("is the bill itself in the bill's own year", () => {
    expect(exampleCouncilTax(EXAMPLE.council_tax, "2026-27").detail).toBe(
      "Estimated from Scotland's average Band D and band C, less the 25% single person discount.",
    );
    expect(exampleCouncilTax({ ...EXAMPLE.council_tax, basis: "entered" }, "2026-27").detail).toBe("The bill.");
  });

  it("is left out without a bill, and says an exempt home pays none", () => {
    expect(exampleCouncilTax(null, "2027-28")).toBeNull();
    expect(exampleCouncilTax({ ...EXAMPLE.council_tax, bill: null }, "2027-28")).toBeNull();
    expect(exampleCouncilTax({ ...EXAMPLE.council_tax, bill: 0, exempt: true }, "2027-28")).toMatchObject({
      value: "None",
      detail: "A home where everyone is under 18, or 18 or 19 and at school or college, is exempt.",
    });
    expect(exampleCouncilTax({ ...EXAMPLE.council_tax, basis: "entered" }, "2027-28").detail).toBe(`The bill, ${GROWN}`);
  });
});

describe("your council tax", () => {
  const council = (changes) => yourCouncilTax({ ...ANSWER.council_tax, single_person_discount: 0, ...changes }, { ...INPUTS, council_tax_band: "D", local_authority: "FIFE" }, "2027-28");

  it("says the estimate from your council's Band D and your band, and how to change it", () => {
    expect(council({ bill: 1450, basis: "council" })).toEqual({
      id: "council-tax",
      label: "Council tax in 2026-27",
      value: "£1,450 · band D",
      detail: `Estimated from Fife's Band D and band D, ${GROWN} Enter your bill in the form if it differs.`,
    });
  });

  it("says the single person discount taken off, from Scotland's average without a council", () => {
    expect(council({ bill: 1240, single_person_discount: 0.25 }).detail).toBe(
      `Estimated from Scotland's average Band D (choose your council for its own) and band D, less the 25% single person discount, ${GROWN} Enter your bill in the form if it differs.`,
    );
  });

  it("says the bill entered, and that an exempt home pays none", () => {
    expect(council({ bill: 1600, basis: "entered" })).toMatchObject({ value: "£1,600", detail: `Your bill, ${GROWN}` });
    expect(council({ bill: 0, exempt: true })).toMatchObject({
      value: "None",
      detail: "A home where everyone is under 18, or 18 or 19 and at school or college, is exempt. Enter your bill in the form if you pay one.",
    });
    expect(yourCouncilTax(undefined, INPUTS, "2027-28")).toBeNull();
  });
});

describe("Council Tax Reduction", () => {
  const reduction = (amount) => [{ id: "council_tax_benefit", label: "Council Tax Reduction", group: "benefit", kind: "benefit", baseline: amount, reform: amount, change: 0, children: [] }];
  const answer = (amount) => serviceToAnswer({ ...ANSWER, programmes: [...ANSWER.programmes, ...reduction(amount)] }, INPUTS);

  it("says the award given, or that an award with no amount is left out of the figures", () => {
    const awarded = { ...INPUTS, claims_council_tax_reduction: true };
    expect(yourReduction(answer(843.2), { ...awarded, council_tax_reduction_award: "843.20" })).toEqual({
      id: "council-tax-reduction",
      label: "Council Tax Reduction in 2027-28",
      value: "£843",
      detail: "Your award, as you gave it.",
    });
    expect(yourReduction(answer(0.01), { ...awarded, council_tax_reduction_award: "" })).toMatchObject({
      value: "Left out",
      detail: "Awarded, with no amount given: your figures leave it out, and what goes with it is counted.",
    });
    // An older service's answer does not say what makes up net income
    expect(yourReduction({ ...answer(0), programmes: null }, { ...awarded, council_tax_reduction_award: "843" })).toBeNull();
  });

  it("says none where none is awarded, and nothing of an amount", () => {
    expect(yourReduction(answer(0), { ...INPUTS, claims_council_tax_reduction: false })).toMatchObject({ value: "None", detail: "Not awarded, so nor what goes with it." });
  });

  it("finds an award above the year's bill, a zero bill included, and whether the bill was an estimate", () => {
    const withBill = (award, bill, basis = "entered") =>
      serviceToAnswer(
        {
          ...ANSWER,
          council_tax: { year_label: "2026-27", bill: bill ?? 0, basis, single_person_discount: 0, exempt: false },
          programmes: [
            ...ANSWER.programmes.filter(({ id }) => id !== "council_tax"),
            ...reduction(award),
            // The service leaves out a council tax row of nothing
            ...(bill ? [{ id: "council_tax", label: "Council tax", group: "tax", kind: "tax", baseline: bill, reform: bill, change: 0, children: [] }] : []),
          ],
        },
        INPUTS,
      );
    const given = (amount) => ({ ...INPUTS, claims_council_tax_reduction: true, council_tax_reduction_award: String(amount) });
    // María's cases: a zero bill and £900, and £400 and £900
    expect(awardConflict(withBill(900, 0), given(900))).toEqual({ award: 900, bill: 0, estimated: false });
    expect(awardConflict(withBill(900, 400), given(900))).toEqual({ award: 900, bill: 400, estimated: false });
    expect(awardConflictText({ award: 900, bill: 400, estimated: false }, "2026-27")).toBe(
      "Your Council Tax Reduction of £900 a year is more than your council tax bill for 2026-27, £400, so these figures count £500 more reduction than you can get. Check that the bill is before any reduction, and the award is the one for the year.",
    );
    // The bill the service estimated: ask for the real one
    expect(awardConflict(withBill(900, 780, "council"), given(900))).toEqual({ award: 900, bill: 780, estimated: true });
    expect(awardConflictText({ award: 900, bill: 780, estimated: true }, "2026-27")).toBe(
      "Your Council Tax Reduction of £900 a year is more than our estimate of your council tax bill for 2026-27, £780, so these figures may count up to £120 more reduction than you can get. Enter your bill before any reduction in the form, so the award can be checked against it.",
    );
    // Within the bill, no amount, or no award: nothing
    expect(awardConflict(withBill(700, 1727.31), given(700))).toBeNull();
    expect(awardConflict(withBill(0.01, 0), { ...INPUTS, claims_council_tax_reduction: true })).toBeNull();
    expect(awardConflict(withBill(0, 0), INPUTS)).toBeNull();
  });

  it("is an example's where it gets one, and not said where it does not", () => {
    const items = (amount) => byId(exampleBasis(exampleToAnswer({ ...EXAMPLE, programmes: [...EXAMPLE.programmes, ...reduction(amount)] })));
    expect(items(1843.16)["council-tax-reduction"]).toEqual({
      label: "Council Tax Reduction in 2027-28",
      value: "£1,843",
      detail: "What its income and its bill entitle it to, under current law.",
    });
    expect(items(0)).not.toHaveProperty("council-tax-reduction");
  });
});

describe("what a result is based on", () => {
  it("for an example, what its row says", () => {
    const items = byId(exampleBasis(exampleToAnswer(EXAMPLE)));
    expect(Object.keys(items)).toEqual(["earnings", "council-tax"]);
    expect(items.earnings).toEqual({ label: "Earnings in 2027-28", value: "£25,000", detail: "The first adult's pay before tax." });
    // A pensioner with no earnings, in an older file
    expect(exampleBasis(exampleToAnswer({ ...EXAMPLE, earnings: 0, council_tax: null }))).toEqual([]);
  });

  it("for your household, the form's answers", () => {
    const items = byId(yourBasis(serviceToAnswer(ANSWER, INPUTS), INPUTS));
    expect(Object.keys(items)).toEqual(["earnings", "council-tax", "council-tax-reduction", "benefits"]);
    expect(items.earnings.value).toBe("£25,000");
    expect(items.benefits).toMatchObject({ label: "Universal Credit", value: "Claimed if entitled" });
  });

  it("with a partner, rent and no claim, says so", () => {
    const inputs = { ...INPUTS, has_partner: true, partner_employment_income: "12000", tenure: "RENT_FROM_COUNCIL", monthly_rent: "540", claims_universal_credit: false };
    const items = byId(yourBasis(serviceToAnswer(ANSWER, inputs), inputs));
    expect(items.earnings.value).toBe("£25,000, partner £12,000");
    expect(items.rent).toEqual({ label: "Rent", value: "£540 a month", detail: "From the council." });
    expect(items.benefits.value).toBe("Not claimed");
  });
});

describe("the caveat on an estimated council tax bill", () => {
  const caveat = (changes, net = {}) => {
    const answer = exampleToAnswer({ ...EXAMPLE, ...changes });
    return mostlyFromEstimatedCouncilTax({ ...answer, net: { ...answer.net, ...net } }, MEASURES);
  };
  const mostlyBeta = [EXAMPLE.by_measure[0], { ...EXAMPLE.by_measure[1], change: 80 }, ...EXAMPLE.by_measure.slice(2)];

  it("is made when a council tax policy is most of the change and the bill is an estimate", () => {
    expect(caveat({ by_measure: mostlyBeta })).toBe(true);
    expect(caveat({})).toBe(false);
    expect(caveat({ by_measure: mostlyBeta, council_tax: { ...EXAMPLE.council_tax, basis: "entered" } })).toBe(false);
    expect(caveat({ by_measure: mostlyBeta }, { change: 0 })).toBe(false);
    // Its part pulls the other way
    expect(caveat({ by_measure: mostlyBeta }, { change: -108 })).toBe(false);
  });

  it("is not made for a payment through the council tax account, which does not rest on the bill", () => {
    const beta = (id) => [mostlyBeta[0], { ...mostlyBeta[1], programmes: [{ id, label: id, group: "benefit", change: 80 }] }, ...mostlyBeta.slice(2)];
    expect(caveat({ by_measure: beta("household_energy_payment") })).toBe(false);
    expect(caveat({ by_measure: beta("council_tax") })).toBe(true);
  });
});
