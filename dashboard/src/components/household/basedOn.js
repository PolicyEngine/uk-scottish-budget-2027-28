// What a household's result is based on: the short facts of "About this
// result" (AboutResult.jsx), each a label, its value and how it was chosen,
// as the Autumn Budget 2026 dashboard's assumptionItems
// (personal/SingleYearResults.jsx there). An example's come from its row of
// results.json, your own household's from the form's answers; a fact
// neither holds is left out.
import { isRenting, parseAmount } from "./householdApi";
import councils from "./scottishCouncils.json";
import { money } from "./singleYear";
import { awardGiven, isAwarded } from "./ctrAward";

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

/**
 * Your household's Council Tax Reduction: the award it gave, or, awarded
 * with no amount, left out of its figures (with what goes with it, the £100
 * in Bands E to H, counted), or none where it has no award.
 */
export function yourReduction(answer, inputs) {
  const item = { id: "council-tax-reduction", label: `Council Tax Reduction in ${answer.yearLabel}` };
  if (!isAwarded(inputs)) return { ...item, value: "None", detail: "Not awarded, so nor what goes with it." };
  if (!awardGiven(inputs)) return { ...item, value: "Left out", detail: "Awarded, with no amount given: your figures leave it out, and what goes with it is counted." };
  const amount = reductionOf(answer);
  if (amount === null) return null;
  return { ...item, value: money(amount), detail: "Your award, as you gave it." };
}

/** What the result says beside its totals where the household is awarded the reduction and gives no amount (María's review of #65). */
export const AWARD_LEFT_OUT = "Your council tax and net income figures exclude your Council Tax Reduction. Enter the annual award from your bill to include it.";

/**
 * An award given above the household's council tax bill for the year asked
 * about: {award, bill, estimated}, or null (María's review of #65). The bill
 * is before any reduction, so an award is at most the bill: above it, the
 * figures count more reduction than the household can get. The year's bill
 * is the answer's council tax row, which the service leaves out when it is
 * nothing; `estimated` where the bill is the service's estimate, not the one
 * entered. The award is the one entered.
 */
export function awardConflict(answer, inputs) {
  if (!awardGiven(inputs) || !answer?.programmes) return null;
  const award = parseAmount(inputs.council_tax_reduction_award);
  if (!Number.isFinite(award)) return null;
  const bill = answer.programmes.find(({ id }) => id === "council_tax")?.before ?? 0;
  if (award <= bill + 0.005) return null;
  return { award, bill, estimated: answer.councilTax?.basis !== "entered" };
}

/** What the result says where awardConflict holds: how much too much it counts, and what to enter. */
export const awardConflictText = ({ award, bill, estimated }, yearLabel) =>
  estimated
    ? `Your Council Tax Reduction of ${money(award)} a year is more than our estimate of your council tax bill for ${yearLabel}, ${money(bill)}, so these figures may count up to ${money(award - bill)} more reduction than you can get. Enter your bill before any reduction in the form, so the award can be checked against it.`
    : `Your Council Tax Reduction of ${money(award)} a year is more than your council tax bill for ${yearLabel}, ${money(bill)}, so these figures count ${money(award - bill)} more reduction than you can get. Check that the bill is before any reduction, and the award is the one for the year.`;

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
