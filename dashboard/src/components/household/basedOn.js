// What a household's result is based on: the short facts of "About this
// result" (AboutResult.jsx), each a label, its value and how it was chosen,
// as the Autumn Budget 2026 dashboard's assumptionItems
// (personal/SingleYearResults.jsx there). An example's come from its row of
// results.json, your own household's from the form's answers; a fact
// neither holds is left out.
import { isRenting, parseAmount } from "./householdApi";
import councils from "./scottishCouncils.json";
import { money, outOfForceReason } from "./singleYear";

const COUNCIL_NAMES = new Map(councils.map(({ id, name }) => [id, name]));
const LANDLORDS = { RENT_PRIVATELY: "a private landlord", RENT_FROM_COUNCIL: "the council", RENT_FROM_HA: "a housing association" };

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const exempt = "A home where everyone is under 18, or 18 or 19 and at school or college, is exempt.";
// The bill is for one year: in that year it is the bill itself
const grownTo = (council, yearLabel) =>
  council.year_label === yearLabel ? "" : `, grown to ${yearLabel} under current law and with the policies`;
const lessDiscount = (council) =>
  council.single_person_discount > 0 ? `, less the ${Math.round(council.single_person_discount * 100)}% single person discount` : "";

/**
 * Which council tax bill an example's result started from: Scotland's
 * average Band D for its band, less the single person discount for one
 * adult, for 2026-27, grown to the year by each side's council tax growth.
 */
export function exampleCouncilTax(council, yearLabel) {
  if (!council || !isNumber(council.bill)) return null;
  const item = { id: "council-tax", label: `Council tax in ${council.year_label}` };
  if (council.exempt) return { ...item, value: "None", detail: exempt };
  const value = `${money(council.bill)}${council.band ? ` · band ${council.band}` : ""}`;
  if (council.basis !== "scotland") return { ...item, value, detail: `The bill${grownTo(council, yearLabel)}.` };
  const band = council.band ? `band ${council.band}` : "the household's band";
  return {
    ...item,
    value,
    detail: `Estimated from Scotland's average Band D and ${band}${lessDiscount(council)}${grownTo(council, yearLabel)}.`,
  };
}

/**
 * Which council tax bill your household's result started from: your own,
 * or the estimate from your council's Band D (or Scotland's average) and
 * band, for 2026-27, grown to the year by each side's council tax growth.
 */
export function yourCouncilTax(council, inputs, yearLabel) {
  if (!council || !isNumber(council.bill)) return null;
  const item = { id: "council-tax", label: `Council tax in ${council.year_label}` };
  if (council.basis === "entered") return { ...item, value: money(council.bill), detail: `Your bill${grownTo(council, yearLabel)}.` };
  // Nobody counts as a resident: everyone is under 18, or 18 or 19 and at
  // school or college (a student), and such a home is exempt
  // (calculator.council_tax_estimate)
  if (council.exempt) return { ...item, value: "None", detail: `${exempt} Enter your bill in the form if you pay one.` };
  const from =
    council.basis === "council"
      ? `${COUNCIL_NAMES.get(inputs?.local_authority) ?? "your council"}'s Band D`
      : "Scotland's average Band D (choose your council for its own)";
  const band = inputs?.council_tax_band ?? "";
  return {
    ...item,
    value: `${money(council.bill)} · band ${band}`,
    detail: `Estimated from ${from} and band ${band}${lessDiscount(council)}${grownTo(council, yearLabel)}. Enter your bill in the form if it differs.`,
  };
}

/**
 * The Council Tax Reduction a result counts, £ a year under current law, or
 * null for an answer that does not say what makes up net income.
 */
const reductionOf = ({ programmes }) =>
  programmes ? (programmes.find(({ id }) => id === "council_tax_benefit")?.before ?? 0) : null;

/** An example's Council Tax Reduction, where it gets one. */
function exampleReduction(answer) {
  const amount = reductionOf(answer);
  if (!amount || Math.round(amount) === 0) return null;
  return {
    id: "council-tax-reduction",
    label: `Council Tax Reduction in ${answer.yearLabel}`,
    value: money(amount),
    detail: "What its income and its bill entitle it to, under current law.",
  };
}

const UPPER_BANDS = new Set(["E", "F", "G", "H"]);

/**
 * Your household's Council Tax Reduction: what the answers entitle it to,
 * or none, so it is clear whether what goes with it (the £100 in Bands E to
 * H) can be counted.
 */
export function yourReduction(answer, inputs) {
  const item = { id: "council-tax-reduction", label: `Council Tax Reduction in ${answer.yearLabel}` };
  if (inputs.claims_council_tax_reduction === false) return { ...item, value: "Not claimed", detail: "Nor what goes with it." };
  const amount = reductionOf(answer);
  if (amount === null) return null;
  if (Math.round(amount) > 0) return { ...item, value: money(amount), detail: "What your answers entitle you to, under current law." };
  // Bands E to H have a relief of their own, which policyengine-uk does not have
  const relief = UPPER_BANDS.has(inputs.council_tax_band) ? " Our model leaves out the extra relief for lower incomes in Bands E to H." : "";
  return { ...item, value: "None", detail: `Your answers do not entitle you to it.${relief}` };
}

/** The measure paid with Council Tax Reduction in Bands E to H (reforms.py: council_tax_energy_credit, its ctr_bands). */
export const CTR_PAYMENT_ID = "council_tax_energy_credit";

/**
 * Whether the calculator cannot assess the £100 Household Energy Payment for
 * your household in the answer's year: the payment is in force then, the
 * home is in Bands E to H and claims Council Tax Reduction, and the model
 * gives it none. In those bands the payment goes with the reduction, and the
 * model leaves out the reduction for lower incomes there, so a household on
 * that alone would show no payment (María's review of #65).
 *
 * @param {Object} answer - serviceToAnswer's: its year and programmes
 * @param {Object} inputs - The form's answers
 * @param {Array<Object>} measures - results.json measures (first_year, last_year)
 * @param {number|null} [budgetYear] - meta.budget_year
 */
export function paymentNotAssessed(answer, inputs, measures = [], budgetYear = null) {
  if (!UPPER_BANDS.has(inputs.council_tax_band) || inputs.claims_council_tax_reduction === false) return false;
  const payment = measures.find((measure) => measure.id === CTR_PAYMENT_ID);
  if (!payment || outOfForceReason(payment, answer.year, budgetYear) !== null) return false;
  const amount = reductionOf(answer);
  return amount !== null && Math.round(amount) === 0;
}

/** What the result says where paymentNotAssessed holds. */
export const paymentNotAssessedText = (yearLabel) =>
  `The £100 Household Energy Payment is not assessed for your household in ${yearLabel}. In Bands E to H it goes to households that get Council Tax Reduction, and our model leaves out the reduction for lower incomes in those bands, so it cannot tell whether you would get it. If your council has awarded you Council Tax Reduction, you get the £100 as well.`;

/** An example's facts: what its row of results.json says. */
export function exampleBasis(answer) {
  const { salaryUsed, yearLabel } = answer;
  return [
    salaryUsed > 0 && {
      id: "earnings",
      label: `Earnings in ${yearLabel}`,
      value: money(salaryUsed),
      detail: "The first adult's pay before tax.",
    },
    exampleCouncilTax(answer.councilTax, yearLabel),
    exampleReduction(answer),
  ].filter(Boolean);
}

/** Your household's facts: the form's answers, and the council tax they gave. */
export function yourBasis(answer, inputs) {
  const { yearLabel } = answer;
  const own = parseAmount(inputs.employment_income);
  const partner = inputs.has_partner ? parseAmount(inputs.partner_employment_income) : null;
  return [
    (own > 0 || partner > 0) && {
      id: "earnings",
      label: `Earnings in ${yearLabel}`,
      value: partner === null ? money(own) : `${money(own)}, partner ${money(partner)}`,
      detail: "Pay before tax, as you entered it.",
    },
    yourCouncilTax(answer.councilTax, inputs, yearLabel),
    yourReduction(answer, inputs),
    isRenting(inputs.tenure) && {
      id: "rent",
      label: "Rent",
      value: `${money(parseAmount(inputs.monthly_rent))} a month`,
      detail: `From ${LANDLORDS[inputs.tenure]}.`,
    },
    inputs.claims_universal_credit
      ? {
          id: "benefits",
          label: "Universal Credit",
          value: "Claimed if entitled",
          detail: "What your answers entitle you to, and the Scottish Child Payment that goes with it.",
        }
      : {
          id: "benefits",
          label: "Universal Credit",
          value: "Not claimed",
          detail: "Nor the Scottish Child Payment that goes with it.",
        },
  ].filter(Boolean);
}

// Whether a council tax measure's part moves the bill (a freeze, a cap). A
// payment made through the council tax account does not rest on the bill.
const movesBill = (row) => !row.programmes || row.programmes.some(({ id }) => id === "council_tax");

/**
 * Whether most of a change comes from policies that act on the council tax
 * bill while the bill is an estimate, as the Autumn Budget's caveat on
 * assumed fuel and electricity spending: their part has the change's sign
 * and is more than half of it.
 *
 * @param {Object} answer
 * @param {Array<{id: string, topic: string}>} measures - The catalogue's
 */
export function mostlyFromEstimatedCouncilTax(answer, measures) {
  const { byPolicy, councilTax, net } = answer;
  if (!byPolicy || !net.change || !councilTax || councilTax.basis === "entered") return false;
  const topics = new Map(measures.map((measure) => [measure.id, measure.topic]));
  const part = byPolicy.measures
    .filter((row) => topics.get(row.id) === "council_tax" && movesBill(row))
    .reduce((sum, row) => sum + row.change, 0);
  return part / net.change > 0.5;
}
