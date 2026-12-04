import { describe, expect, it } from "vitest";
import { ANSWER, EXAMPLE, INPUTS, MEASURES } from "../../test/householdResultFixture";
import { exampleToAnswer, serviceToAnswer } from "./answer";
import {
  CTR_PAYMENT_ID,
  exampleBasis,
  exampleCouncilTax,
  mostlyFromEstimatedCouncilTax,
  paymentNotAssessed,
  paymentNotAssessedText,
  yourBasis,
  yourCouncilTax,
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

  it("says what your answers entitle you to, or that they entitle you to none", () => {
    expect(yourReduction(answer(843.2), INPUTS)).toEqual({
      id: "council-tax-reduction",
      label: "Council Tax Reduction in 2027-28",
      value: "£843",
      detail: "What your answers entitle you to, under current law.",
    });
    expect(yourReduction(answer(0), { ...INPUTS, council_tax_band: "D" })).toMatchObject({ value: "None", detail: "Your answers do not entitle you to it." });
    // The relief for lower incomes in Bands E to H is not in the model
    expect(yourReduction(answer(0), { ...INPUTS, council_tax_band: "E" }).detail).toBe(
      "Your answers do not entitle you to it. Our model leaves out the extra relief for lower incomes in Bands E to H.",
    );
    expect(yourReduction(answer(500), { ...INPUTS, council_tax_band: "E" }).detail).toBe("What your answers entitle you to, under current law.");
    expect(yourReduction(serviceToAnswer(ANSWER, INPUTS), INPUTS)).toMatchObject({ value: "None" });
    // An older service's answer does not say what makes up net income
    expect(yourReduction({ ...answer(0), programmes: null }, INPUTS)).toBeNull();
  });

  it("says you do not claim it, and nothing of an amount", () => {
    expect(yourReduction(answer(0), { ...INPUTS, claims_council_tax_reduction: false })).toMatchObject({ value: "Not claimed" });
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

describe("the £100 in Bands E to H, where the model can miss the reduction it goes with", () => {
  const payment = { id: CTR_PAYMENT_ID, first_year: 2026, last_year: 2026 };
  const answer = (reduction, year = 2026) => ({ year, programmes: [{ id: "council_tax_benefit", before: reduction }] });
  const inputs = (band, claims = true) => ({ council_tax_band: band, claims_council_tax_reduction: claims });

  it("is not assessed for a home in Bands E to H that claims the reduction and gets none in the model, in the year it is paid", () => {
    expect(paymentNotAssessed(answer(0), inputs("E"), [payment], 2027)).toBe(true);
    expect(paymentNotAssessed(answer(0.4), inputs("H"), [payment], 2027)).toBe(true);
  });

  it("is assessed with a modelled reduction, below Band E, after a No, or in a year without the payment", () => {
    expect(paymentNotAssessed(answer(250), inputs("E"), [payment], 2027)).toBe(false);
    expect(paymentNotAssessed(answer(0), inputs("D"), [payment], 2027)).toBe(false);
    expect(paymentNotAssessed(answer(0), inputs("F", false), [payment], 2027)).toBe(false);
    expect(paymentNotAssessed(answer(0, 2027), inputs("F"), [payment], 2027)).toBe(false);
    expect(paymentNotAssessed(answer(0), inputs("F"), [], 2027)).toBe(false);
    // An answer without its programmes says nothing either way
    expect(paymentNotAssessed({ year: 2026, programmes: null }, inputs("F"), [payment], 2027)).toBe(false);
  });

  it("says what a household awarded the reduction gets", () => {
    expect(paymentNotAssessedText("2026-27")).toBe(
      "The £100 Household Energy Payment is not assessed for your household in 2026-27. In Bands E to H it goes to households that get Council Tax Reduction, and our model leaves out the reduction for lower incomes in those bands, so it cannot tell whether you would get it. If your council has awarded you Council Tax Reduction, you get the £100 as well.",
    );
  });
});

