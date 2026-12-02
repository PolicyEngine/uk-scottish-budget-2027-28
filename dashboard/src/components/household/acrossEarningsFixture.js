import { fireEvent, within } from "@testing-library/react";

// For the Across earnings tests: a made-up family across earnings, and how
// a test picks a card's view. The family is never model output. Its
// taxes and benefits follow simple rules, so every part adds up to net
// income and to the marginal rate at each step, and the Scottish Child
// Payment stops at the salary where Universal Credit does (the cliff whose
// step has a rate of several hundred per cent). In the page's own shape of
// an answer's sweep (docs/HOUSEHOLD_API.md).

const STEP = 1000;
const MAX = 150000;
const ALLOWANCE = 12570;

/** Tax on `income` with `allowance`, at 20% and then 42%. */
const taxOn = (income, allowance) => {
  const taxable = Math.max(0, income - allowance);
  const atHigher = Math.max(0, income - 43662);
  return 0.2 * (taxable - Math.min(taxable, atHigher)) + 0.42 * Math.min(taxable, atHigher);
};

/** Net income's parts at one salary; the policies raise the allowance by £500 and the payment by £200 a year. */
function partsAt(income, withPolicies) {
  const full = ALLOWANCE + (withPolicies ? 500 : 0);
  const allowance = Math.max(0, full - Math.max(0, income - 100000) / 2);
  const universalCredit = Math.max(0, 14000 - 0.55 * Math.max(0, income - 8000));
  const net = {
    employment_income: income,
    other_income: 0,
    universal_credit: universalCredit,
    child_benefit: 2300,
    scottish_child_payment: universalCredit > 0 ? (withPolicies ? 3200 : 3000) : 0,
    state_pension: 0,
    council_tax_reduction: Math.max(0, 900 - 0.2 * Math.max(0, income - 10000)),
    other_benefits: 0,
    income_tax: -taxOn(income, allowance),
    national_insurance: -(0.08 * Math.max(0, Math.min(income, 50270) - ALLOWANCE) + 0.02 * Math.max(0, income - 50270)),
    student_loan: 0,
    council_tax: -1500,
    child_benefit_charge: -2300 * Math.min(1, Math.max(0, income - 60000) / 20000),
    pension_contributions: 0,
    other_taxes: 0,
  };
  return { net, taper: taxOn(income, allowance) - taxOn(income, full) };
}

const total = (parts) => Object.values(parts).reduce((sum, value) => sum + value, 0);

/** The marginal rate and its parts between two salaries. */
function stepBetween(from, to, withPolicies) {
  const [a, b] = [partsAt(from, withPolicies), partsAt(to, withPolicies)];
  const lost = (name) => -(b.net[name] - a.net[name]) / (to - from);
  const taper = (b.taper - a.taper) / (to - from);
  return {
    rate: 1 - (total(b.net) - total(a.net)) / (to - from),
    parts: {
      income_tax: lost("income_tax") - taper,
      child_benefit_charge: lost("child_benefit_charge"),
      personal_allowance_taper: taper,
      national_insurance: lost("national_insurance"),
      student_loan: 0,
      universal_credit: lost("universal_credit"),
      scottish_child_payment: lost("scottish_child_payment"),
      council_tax_reduction: lost("council_tax_reduction"),
      other_benefits: 0,
      other: 0,
    },
  };
}

/** The salary where the family's Universal Credit, and so its Scottish Child Payment, ends: in this step. */
export const CLIFF = { from: 33000, to: 34000 };

/** The family's sweep with its own salary marked, as answer.sweep. */
export function familySweep(salary = 25000) {
  const incomes = Array.from({ length: MAX / STEP + 1 }, (_, i) => i * STEP);
  const before = incomes.map((income) => partsAt(income, false).net);
  const after = incomes.map((income) => partsAt(income, true).net);
  const steps = incomes.slice(0, -1).map((from, i) => ({
    from,
    to: incomes[i + 1],
    before: stepBetween(from, incomes[i + 1], false),
    after: stepBetween(from, incomes[i + 1], true),
  }));
  const own = { before: stepBetween(salary, salary + 200, false), after: stepBetween(salary, salary + 200, true) };
  return {
    points: incomes.map((income, i) => ({ income, before: total(before[i]), after: total(after[i]), change: total(after[i]) - total(before[i]) })),
    rates: steps.map((step) => ({ income: step.from, to: step.to, before: step.before.rate, after: step.after.rate })),
    parts: {
      names: Object.keys(steps[0].before.parts),
      before: steps.map((step) => step.before.parts),
      after: steps.map((step) => step.after.parts),
      own: { before: own.before.parts, after: own.after.parts },
    },
    netParts: { names: Object.keys(before[0]), before, after },
    own: {
      income: salary,
      before: total(partsAt(salary, false).net),
      after: total(partsAt(salary, true).net),
      beforeRate: own.before.rate,
      afterRate: own.after.rate,
    },
    min: 0,
    max: MAX,
  };
}

/** The same sweep from a service or file without the parts. */
export function bareSweep(salary) {
  return { ...familySweep(salary), parts: null, netParts: null };
}

/** Choose `label` in a card's Options pill: opens it, picks the option and closes it. */
export function chooseOption(scope, label) {
  fireEvent.click(scope.querySelector(".control-bar-button"));
  const dialog = within(scope).getByRole("dialog");
  fireEvent.click(within(dialog).getByRole("radio", { name: label }));
  fireEvent.keyDown(dialog, { key: "Escape" });
}

/** The label of a card's Options pill: its current view. */
export const optionsLabel = (scope) => scope.querySelector(".control-bar-summary").textContent;
