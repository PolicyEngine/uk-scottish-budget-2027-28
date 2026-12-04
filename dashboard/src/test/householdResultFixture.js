// A household's result for tests: an example's row of results.json, the
// service's answer for the same household, and the tables beside them.
// Synthetic, never model output. By the contract (docs/RESULTS_SCHEMA.md,
// docs/HOUSEHOLD_API.md): on each side market income less taxes plus
// benefits is net income, to the penny.
import results from "./templateResults.json";
import { REST_OF_UK_BASIS } from "../components/household/householdApi";

const row = (id, label, group, baseline, reform, children = []) => ({
  id,
  label,
  group,
  kind: group,
  baseline,
  reform,
  change: Math.round((reform - baseline) * 100) / 100,
  children,
});

/** The measures, as the catalogue's registry rows: two move the household, one by pennies, one not at all. */
export const MEASURES = [
  { id: "alpha", name: "Alpha rise", description: "Alpha.", topic: "income_tax", calculator: true, status: "published", first_year: null, budgetary_impact: [{ year: 2027, label: "2027-28", value_bn: -0.23, survey_households: "30+" }] },
  { id: "beta", name: "Beta freeze", description: "Beta.", topic: "council_tax", calculator: true, status: "published", first_year: null, budgetary_impact: [{ year: 2027, label: "2027-28", value_bn: -0.1, survey_households: "30+" }] },
  { id: "gamma", name: "Gamma payment", description: "Gamma.", topic: "social_security", calculator: true, status: "published", first_year: null, budgetary_impact: [{ year: 2027, label: "2027-28", value_bn: -0.05, survey_households: "30+" }] },
  { id: "delta", name: "Delta allowance", description: "Delta.", topic: "income_tax", calculator: true, status: "published", first_year: null, budgetary_impact: [{ year: 2027, label: "2027-28", value_bn: 0.01, survey_households: "30+" }] },
];
const APPLIED = MEASURES.map(({ id, name }) => ({ id, name, placeholder: false }));

const FIGURES = {
  baseline_net_income: 20455.6,
  reform_net_income: 20563.6,
  change: 108,
  rest_of_uk_net_income: 20518.6,
  scotland_minus_rest_of_uk: 45,
};

const PROGRAMMES = [
  row("employment_income", "Employment income", "income", 25000, 25000),
  row("income_tax", "Income Tax", "tax", 2400, 2337.7, [
    { id: "earned_income_tax", label: "On earnings", baseline: 2400, reform: 2337.7, change: -62.3 },
  ]),
  row("national_insurance", "National Insurance", "tax", 994.4, 994.4),
  row("council_tax", "Council tax", "tax", 1150, 1104.3),
];

const BY_MEASURE = [
  { id: "alpha", name: "Alpha rise", change: 62, programmes: [{ id: "income_tax", label: "Income Tax", group: "tax", change: -62 }] },
  { id: "beta", name: "Beta freeze", change: 44.5, programmes: [{ id: "council_tax", label: "Council tax", group: "tax", change: -44.5 }] },
  { id: "gamma", name: "Gamma payment", change: 0, programmes: [] },
  { id: "delta", name: "Delta allowance", change: 0.3, programmes: [{ id: "income_tax", label: "Income Tax", group: "tax", change: -0.3 }] },
];

// Net income that rises with earnings, and measures that add £108 below
// £50,000 and take £60 from there
const POINTS = Array.from({ length: 31 }, (_, i) => {
  const baseline = 9000 + i * 3500;
  const change = i < 10 ? 108 : -60;
  return { employment_income: i * 5000, baseline, reform: baseline + change, change };
});
const rates = POINTS.slice(1).map((point, i) => ({
  from: POINTS[i].employment_income,
  to: point.employment_income,
  baseline: 0.3,
  reform: 1 - (point.reform - POINTS[i].reform) / 5000,
}));
export const SWEEP = {
  variable: "employment_income",
  person: "first_adult",
  points: POINTS,
  marginal_rates: rates,
  own_point: { employment_income: 25000, baseline: 20455.6, reform: 20563.6, baseline_marginal_rate: 0.29, reform_marginal_rate: 0.28 },
  net_income_parts: {
    parts: ["employment_income", "income_tax"],
    baseline: POINTS.map((p) => ({ employment_income: p.employment_income, income_tax: p.baseline - p.employment_income })),
    reform: POINTS.map((p) => ({ employment_income: p.employment_income, income_tax: p.reform - p.employment_income })),
  },
  marginal_rate_parts: {
    parts: ["income_tax", "other"],
    baseline: rates.map(() => ({ income_tax: 0.3 })),
    reform: rates.map((rate) => ({ income_tax: 0.2, other: rate.reform - 0.2 })),
    own_point: { baseline: { income_tax: 0.29 }, reform: { income_tax: 0.28 } },
  },
};

const COUNCIL_TAX = { year_label: "2026-27", bill: 1100, basis: "scotland", single_person_discount: 0.25, exempt: false, band: "C" };

/** An example's row of results.json households[]. */
export const EXAMPLE = {
  id: "single_test",
  label: "Single adult, test",
  short: "Single, test",
  description: "Aged 35, working",
  icon: "briefcase",
  year: 2027,
  people: { adults: 1, child_ages: [] },
  earnings: 25000,
  ...FIGURES,
  measures: APPLIED,
  programmes: PROGRAMMES,
  by_measure: BY_MEASURE,
  interaction: 1.2,
  council_tax: COUNCIL_TAX,
  sweep: SWEEP,
};

/** What a row holds beyond the five figures. */
export const DETAIL_KEYS = ["measures", "programmes", "by_measure", "interaction", "council_tax", "sweep", "people", "earnings"];
export const without = (value, keys) => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));

/** An older file's row: the five figures, and the parts in the form they had. */
export const OLDER = {
  ...without(EXAMPLE, ["short", "description", "icon", "people", "earnings", "sweep"]),
  programmes: PROGRAMMES.filter((p) => p.group === "tax").map((p) => without(p, ["group", "children"])),
  by_measure: BY_MEASURE.map((m) => without(m, ["programmes"])),
  earnings_curve: POINTS.map((p) => ({ gross: p.employment_income, baseline: p.baseline, reform: p.reform })),
};

/** The calculator service's answer for the same household: the headline's. */
export const ANSWER = {
  year: 2027,
  year_label: "2027-28",
  mode: "published",
  placeholder: false,
  measures: APPLIED,
  figures: FIGURES,
  programmes: PROGRAMMES,
  council_tax: { year_label: "2026-27", bill: 1100, basis: "scotland", single_person_discount: 0.25, exempt: false },
  by_measure: null,
  interaction: null,
  sweep: SWEEP,
  rest_of_uk_basis: REST_OF_UK_BASIS,
  engine: { policyengine: results.meta.policyengine, policyengine_uk: results.meta.policyengine_uk, policyengine_core: "x" },
  git_sha: null,
};
/** What the second answer adds. */
export const SPLIT = { by_measure: BY_MEASURE, interaction: 1.2 };

// Percentile p has an adjusted income of £5,000 + £600 × p under current
// law and £40 more with the policies
const DISTRIBUTION = ["baseline", "reform"].flatMap((side) =>
  Array.from({ length: 99 }, (_, i) => ({
    year: 2027,
    side,
    percentile: i + 1,
    value: 5000 + 600 * (i + 1) + (side === "reform" ? 40 : 0),
    survey_households: "30+",
  })),
);

// Each measure's average in each tenth: alpha 0.02% and £4 times the
// tenth's number, beta half of it, the others nothing
const DECILES = MEASURES.flatMap(({ id }, m) =>
  Array.from({ length: 10 }, (_, i) => ({
    measure_id: id,
    year: 2027,
    decile: i + 1,
    avg_change_gbp: [4, 2, 0, 0][m] * (i + 1),
    pct_change: [0.02, 0.01, 0, 0][m] * (i + 1),
    survey_households: "30+",
  })),
);

/** A model file with the example, its measures and the two tables. */
export const DATA = {
  ...results,
  meta: { ...results.meta, placeholder: false, status: "published" },
  measures: MEASURES,
  households: [EXAMPLE],
  income_distribution: DISTRIBUTION,
  decile_impact: DECILES,
};

/** The form's answers for the same household (householdInputs.js). */
export const INPUTS = {
  age: "35",
  employment_income: "25,000",
  local_authority: "",
  has_partner: false,
  partner_age: "40",
  partner_employment_income: "0",
  children: [],
  tenure: "OWNED_WITH_MORTGAGE",
  rent_from: "RENT_PRIVATELY",
  monthly_rent: "650",
  council_tax_band: "C",
  council_tax: "",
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
};

/** Reduced motion, so a counted-up figure and a growing bar are at once their own. */
export const reducedMotion = (query) => ({
  matches: String(query).includes("reduce"),
  media: query,
  addEventListener() {},
  removeEventListener() {},
});
