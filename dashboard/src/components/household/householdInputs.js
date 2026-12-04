// The household form's answers: the starting values, the seven steps'
// fields (as the Autumn Budget 2026 dashboard's FORM_GROUPS), and the
// checks the page makes before it asks the calculator. The service makes
// the same checks and names any field it refuses (householdApi.js).
import councils from "./scottishCouncils.json";
import { OLDEST_CHILD_AGE, asksEducation, isRenting, parseAmount } from "./householdApi";
import { awardGiven } from "./ctrAward";
import { money as pounds } from "./singleYear";

export { parseAmount };

/** The year a council tax bill is for: the service grows it to the year asked about. */
export const COUNCIL_TAX_YEAR = "2026-27";

/** Every answer starts at a typical value, as the Autumn Budget's form. */
export const DEFAULT_INPUTS = Object.freeze({
  age: "40",
  employment_income: "35000",
  local_authority: "",
  has_partner: false,
  partner_age: "40",
  partner_employment_income: "0",
  children: [],
  tenure: "OWNED_WITH_MORTGAGE",
  rent_from: "RENT_PRIVATELY",
  monthly_rent: "650",
  council_tax_band: "D",
  council_tax: "",
  // Not awarded until the household says so: most households are not
  claims_council_tax_reduction: false,
  council_tax_reduction_award: "",
  claims_universal_credit: true,
  is_carer: false,
  care_hours_per_week: "35",
  savings_interest_income: "0",
  dividend_income: "0",
  property_income: "0",
  self_employment_income: "0",
  state_pension: "0",
  private_pension_income: "0",
  student_loan_plan: "NONE",
  energy_spending: "0",
  fuel_spending: "0",
});

/** A new child's age, by place in the family. */
const CHILD_AGES = [4, 7, 10, 13, 2, 0];
export const MAX_CHILDREN = 6;

export const YES_NO = [
  { value: true, label: "Yes" },
  { value: false, label: "No" },
];

const NO_YES = [
  { value: false, label: "No" },
  { value: true, label: "Yes" },
];

// A council as the list shows it: "City of Edinburgh" as "Edinburgh, City
// of", so it sorts, and typing E finds it, under E
const listed = (name) => (name.startsWith("City of ") ? `${name.slice("City of ".length)}, City of` : name);
export const COUNCIL_OPTIONS = councils
  .map(({ id, name }) => ({ value: id, label: listed(name) }))
  .sort((a, b) => a.label.localeCompare(b.label, "en-GB"));

/** "Rent", "Mortgage" or "Own outright", from the tenure. */
export function housingOf(tenure) {
  if (isRenting(tenure)) return "rent";
  return tenure === "OWNED_OUTRIGHT" ? "owned" : "mortgage";
}

const money = (key, label, suffix = "a year", extra = {}) => ({ key, label, kind: "money", suffix, min: 0, max: 10_000_000, ...extra });

/**
 * The steps, top to bottom, as AB's FORM_GROUPS: a key, a title, one line
 * under it and the step's fields. A field is a choice (`options`, shown as
 * joined tiles), a `select`, a count or age (`kind: "count"`, with − and +)
 * or an amount (`kind: "money"`). `shown(inputs)` hides a field the
 * answers make irrelevant (a partner's pay without a partner).
 */
export const FORM_GROUPS = [
  {
    key: "you",
    title: "You",
    hint: "Your age, your pay before tax, and where you live.",
    open: true,
    fields: [
      { key: "age", label: "Age", kind: "count", min: 16, max: 100 },
      money("employment_income", "Salary", "a year", { hint: "Your pay before tax in the year shown" }),
      { key: "local_authority", label: "Council", kind: "select", options: COUNCIL_OPTIONS, empty: "Your council in Scotland" },
    ],
  },
  {
    key: "household",
    title: "Household",
    hint: "Who lives with you, and your home.",
    open: true,
    fields: [
      { key: "has_partner", label: "Partner", kind: "choice", options: NO_YES },
      { key: "partner_age", label: "Partner's age", kind: "count", min: 16, max: 100, shown: (i) => i.has_partner },
      money("partner_employment_income", "Partner's salary", "a year", { shown: (i) => i.has_partner }),
      {
        key: "children",
        label: "Children",
        kind: "children",
        options: Array.from({ length: MAX_CHILDREN + 1 }, (_, n) => ({ value: n, label: String(n) })),
      },
      {
        key: "housing",
        label: "Housing",
        kind: "housing",
        options: [
          { value: "rent", label: "Rent" },
          { value: "mortgage", label: "Mortgage" },
          { value: "owned", label: "Own outright" },
        ],
      },
      {
        key: "rent_from",
        label: "Rent from",
        kind: "select",
        // The landlord is the tenure the service reads: choosing one sets both
        alsoSets: "tenure",
        options: [
          { value: "RENT_PRIVATELY", label: "Private landlord" },
          { value: "RENT_FROM_COUNCIL", label: "Council" },
          { value: "RENT_FROM_HA", label: "Housing association" },
        ],
        shown: (i) => isRenting(i.tenure),
      },
      money("monthly_rent", "Rent", "a month", { max: 100_000, shown: (i) => isRenting(i.tenure) }),
    ],
  },
  {
    key: "spending",
    title: "Spending",
    hint: "What you spend on energy and fuel.",
    fields: [money("energy_spending", "Electricity and gas", "a year", { max: 100_000 }), money("fuel_spending", "Petrol and diesel", "a year", { max: 100_000 })],
  },
  {
    key: "savings",
    title: "Savings and other income",
    hint: "Your own income from savings, investments, property and self-employment, before tax.",
    fields: [
      money("savings_interest_income", "Savings interest"),
      money("dividend_income", "Dividends"),
      money("property_income", "Property income", "a year", { hint: "Rental profit, after allowable expenses and before tax." }),
      money("self_employment_income", "Self-employment income", "a year", { hint: "Profit: receipts less allowable expenses" }),
    ],
  },
  {
    key: "home",
    title: "Council tax",
    hint: "Your home's band, your bill and any Council Tax Reduction, as on your council tax bill.",
    fields: [
      {
        key: "council_tax_band",
        label: "Council tax band",
        kind: "choice",
        options: ["A", "B", "C", "D", "E", "F", "G", "H"].map((band) => ({ value: band, label: band })),
      },
      // This year's bill: the service grows it to the year asked about, so
      // a freeze or a cap on bills shows. Empty: estimated from the
      // council's Band D and the band
      money("council_tax", "Council tax this year", "a year", {
        max: 100_000,
        optional: true,
        hint: "Your 2026-27 bill as charged, after any single person discount, before any Council Tax Reduction and without water and sewerage charges. Leave it empty and we estimate it from your council, band and household.",
      }),
      // Awarded or not, as the council tax bill shows (María's review of
      // #65): an award is the household's reduction, and in Bands E to H
      // the £100 payment goes with it, which the model alone can miss there
      {
        key: "claims_council_tax_reduction",
        label: "Council Tax Reduction for this home",
        hint: "Has your council awarded your household Council Tax Reduction? It shows on your council tax bill. In Bands E to H, the £100 payment goes with it.",
        kind: "choice",
        options: YES_NO,
      },
      // Yes: the annual award from the bill, if the household has it. Only
      // an amount it gives is used; left blank, the £100 still counts and the
      // figures leave the reduction out (the result says so)
      money("council_tax_reduction_award", "Your Council Tax Reduction", "a year", {
        min: 1,
        max: 100_000,
        optional: true,
        shown: (inputs) => inputs.claims_council_tax_reduction === true,
        hint: "Optional: the annual award on your council tax bill. Left blank, your figures leave the reduction out.",
      }),
    ],
  },
  {
    key: "benefits",
    title: "Benefits and loans",
    hint: "Yes to Universal Credit counts what your answers entitle you to.",
    fields: [
      { key: "claims_universal_credit", label: "Universal Credit", kind: "choice", options: YES_NO },
      {
        key: "is_carer",
        label: "You care for someone, unpaid",
        hint: "At least 35 hours a week, for someone who gets a disability benefit such as Adult Disability Payment. Not paid care work. If your partner is the carer, enter them as You.",
        kind: "choice",
        options: NO_YES,
      },
      { key: "care_hours_per_week", label: "Hours of care a week", kind: "count", min: 0, max: 168, shown: (i) => i.is_carer },
    ],
  },
  {
    key: "pensions",
    title: "Pensions and student loan",
    hint: "Pensions you receive before tax, and any student loan.",
    fields: [
      money("state_pension", "State Pension", "a year", { max: 100_000, hint: "The State Pension you receive, if any" }),
      money("private_pension_income", "Private pension"),
      {
        key: "student_loan_plan",
        label: "Student loan plan",
        kind: "choice",
        layout: "grid",
        options: [
          { value: "NONE", label: "No loan" },
          { value: "PLAN_1", label: "Plan 1" },
          { value: "PLAN_2", label: "Plan 2" },
          { value: "PLAN_4", label: "Plan 4", hint: "Scotland" },
          { value: "PLAN_5", label: "Plan 5" },
          { value: "POSTGRADUATE", label: "Postgraduate" },
        ],
      },
    ],
  },
];

/** The children with one more or fewer, keeping those already entered. */
export function withChildren(children, count) {
  const kept = children.slice(0, count);
  for (let i = kept.length; i < count; i += 1) kept.push({ age: String(CHILD_AGES[i] ?? 5), in_education: true });
  return kept;
}

/** The tenure a Housing tile chooses: renting keeps the landlord chosen. */
export function tenureFor(housing, inputs) {
  if (housing === "rent") return inputs.rent_from || "RENT_PRIVATELY";
  return housing === "owned" ? "OWNED_OUTRIGHT" : "OWNED_WITH_MORTGAGE";
}

function rangeProblem(value, { min, max, whole }) {
  const number = parseAmount(value);
  if (!Number.isFinite(number)) return "Enter a number";
  if (whole && !Number.isInteger(number)) return "Enter a whole number";
  if (number < min || number > max) return `Enter a number from ${min.toLocaleString("en-GB")} to ${max.toLocaleString("en-GB")}`;
  return null;
}

/**
 * What the page refuses before asking, by field key (children's by
 * "children.<n>"): amounts that aren't numbers or are out of range, as the
 * service refuses them. Hidden fields are not checked.
 */
export function inputProblems(inputs) {
  const problems = {};
  for (const group of FORM_GROUPS) {
    for (const field of group.fields) {
      if (field.shown && !field.shown(inputs)) continue;
      if (field.kind !== "money" && field.kind !== "count") continue;
      // An optional amount may be left empty
      if (field.optional && String(inputs[field.key] ?? "").trim() === "") continue;
      const problem = rangeProblem(inputs[field.key], { min: field.min, max: field.max, whole: field.kind === "count" });
      if (problem) problems[field.key] = problem;
    }
  }
  (inputs.children ?? []).forEach((child, index) => {
    const problem = rangeProblem(child.age, { min: 0, max: OLDEST_CHILD_AGE, whole: true });
    if (problem) problems[`children.${index}`] = problem;
  });
  return problems;
}

/**
 * Answers that conflict, by field key: a warning under the field that does
 * not stop Calculate (María's review of #65). The result says so too where
 * it is calculated with them (basedOn.js awardConflict). Today: a Council
 * Tax Reduction award above the bill entered, a zero bill included (the bill
 * is before any reduction, so an award is at most the bill).
 */
export function inputWarnings(inputs) {
  const warnings = {};
  if (awardGiven(inputs) && String(inputs.council_tax ?? "").trim() !== "") {
    const award = parseAmount(inputs.council_tax_reduction_award);
    const bill = parseAmount(inputs.council_tax);
    if (Number.isFinite(award) && Number.isFinite(bill) && award > bill + 0.005) {
      warnings.council_tax_reduction_award = `This is more than the council tax bill you entered (${pounds(bill)}), and an award cannot be more than the bill. Enter your bill before any reduction, and the award for the year.`;
    }
  }
  return warnings;
}

/** Whether a child of this (typed) age is asked about education. */
export const childAsksEducation = (age) => asksEducation(parseAmount(age));
