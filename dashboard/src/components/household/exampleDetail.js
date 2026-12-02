// An example household's full result, as results.json's households[] rows
// carry it once the measures have run (src/scottish_budget/
// household_examples.py): beside the five figures, the measures applied,
// each tax and benefit, each measure's own change and what the measures do
// together beyond their sum, the council tax the result started from, and
// net income as the first adult's earnings vary. It is the calculator
// service's answer for a visitor's household, so the cards that draw a
// visitor's (YourHouseholdResult.jsx) draw an example's from
// `exampleAnswer`.
//
// Three states a part can be in:
//   ready   - the row holds it
//   pending - the model has not run yet: the pre-release file
//             (meta.placeholder), or a part held as null
//   absent  - an older file, whose rows have the five figures only, or a
//             part this page cannot read
import { buildChartCsv } from "../../utils/chartCsv";
import { formatGbp } from "../../utils/format";
import { HOUSEHOLD_COLUMNS } from "./householdFigures";

export const READY = "ready";
export const PENDING = "pending";
export const ABSENT = "absent";

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const isRows = (value, valid) => Array.isArray(value) && value.every((row) => row && typeof row === "object" && valid(row));

const validMeasures = (measures) => isRows(measures, (m) => typeof m.id === "string" && typeof m.name === "string");
const validSplit = (rows) => isRows(rows, (row) => typeof row.name === "string" && isNumber(row.change));
const validProgrammes = (rows) =>
  isRows(rows, (row) => typeof row.id === "string" && typeof row.label === "string" && [row.baseline, row.reform, row.change].every(isNumber));
const validCurve = (rows) => Array.isArray(rows) && rows.length > 1 && isRows(rows, (row) => [row.gross, row.baseline, row.reform].every(isNumber));

/** One part's state from the row's values it needs: any missing is an older file, any null is not run yet. */
function partState(values, placeholder, valid) {
  if (placeholder) return PENDING;
  if (values.some((value) => value === undefined)) return ABSENT;
  if (values.some((value) => value === null)) return PENDING;
  return valid ? READY : ABSENT;
}

/**
 * The state of each part of an example's result that the page draws.
 *
 * @param {Object} household - One of results.json's households[]
 * @param {boolean} placeholder - meta.placeholder (the pre-release file)
 * @returns {{byMeasure: string, programmes: string, curve: string}}
 */
export function exampleStates(household, placeholder) {
  const { measures, by_measure: split, interaction, programmes, earnings_curve: curve } = household;
  return {
    // Each measure's part is read against the row's own change
    byMeasure: partState(
      [measures, split, interaction, household.change],
      placeholder,
      validMeasures(measures) && validSplit(split) && isNumber(interaction) && isNumber(household.change) && split.length === measures.length,
    ),
    programmes: partState([programmes], placeholder, validProgrammes(programmes)),
    curve: partState([curve], placeholder, validCurve(curve)),
  };
}

/**
 * An example's row as the calculator service's answer, which the cards of
 * a visitor's result read (MeasureByMeasure, TaxesAndBenefits): the
 * `answer` and, for each measure's part, the `detail`.
 */
export function exampleAnswer(household) {
  return {
    answer: {
      measures: household.measures ?? [],
      figures: Object.fromEntries(HOUSEHOLD_COLUMNS.map(({ key }) => [key, household[key]])),
      programmes: household.programmes ?? [],
      council_tax: household.council_tax ?? null,
    },
    detail: { status: "done", data: { by_measure: household.by_measure ?? [], interaction: household.interaction ?? 0 }, error: null, startingUp: false },
  };
}

/**
 * Which council tax bill an example's result started from: Scotland's
 * average Band D for its band, less the single person discount for one
 * adult, for 2026-27, grown to the year by each side's council tax growth.
 */
export function exampleCouncilTaxLine(council, yearLabel) {
  if (!council || !isNumber(council.bill)) return null;
  if (council.exempt) return "Council tax: none, as a home where everyone is under 18, or 18 or 19 and at school or college, is exempt.";
  const bill = formatGbp(council.bill);
  const grown = `grown to ${yearLabel} under current law and with the measures`;
  if (council.basis !== "scotland") return `Council tax: a ${council.year_label} bill of ${bill}, ${grown}.`;
  const band = council.band ? `band ${council.band}` : "the household's band";
  const discount = council.single_person_discount > 0 ? `, less the ${Math.round(council.single_person_discount * 100)}% single person discount` : "";
  return `Council tax: estimated at ${bill} for ${council.year_label} from Scotland's average Band D and ${band}${discount}, ${grown}.`;
}

/** The curve's rows with the change the measures make at each level of earnings, £ a year. */
export function earningsRows(curve) {
  return curve.map((point) => ({
    gross: point.gross,
    baseline: point.baseline,
    reform: point.reform,
    change: Math.round((point.reform - point.baseline) * 100) / 100,
  }));
}

/** The CSV of both across-earnings cards: net income on each side and the change, by earnings. */
export function earningsCsv(rows, label, yearLabel) {
  return buildChartCsv({
    title: `Net income across earnings: ${label}, ${yearLabel}`,
    units: "£ a year",
    columns: [
      { key: "gross", label: "First adult's gross earnings (£ a year)", decimals: 0 },
      { key: "baseline", label: "Net income, current law", decimals: 2 },
      { key: "reform", label: "Net income, with the measures", decimals: 2 },
      { key: "change", label: "Change", decimals: 2 },
    ],
    rows,
  });
}
