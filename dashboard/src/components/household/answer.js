// One household's answer in the page's own shape, whichever it comes from:
// an example's row of results.json (src/scottish_budget/
// household_examples.py) or the calculator service's answer for a
// visitor's household (householdApi.js). Every part of the results reads
// this one shape, which is the Autumn Budget 2026 dashboard's
// `normaliseHouseholdImpact` (utils/householdImpactApi.js there) with what
// is Scottish added: the people (for the modified OECD scale), the council
// tax the result started from, and the same household under the rest of
// the UK's rules.
//
// A part the file or service does not hold (an older one), holds as null
// (not run yet) or holds in a form this page cannot read is null here, so
// the page can tell "not there" from "none", and a null figure is never
// drawn as 0.
import { yearLabel as labelOfYear } from "../../utils/displayYears";
import { parseAmount } from "./householdApi";
import { GROUPS } from "./singleYear";

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const numOrNull = (value) => (isNumber(value) ? value : null);
const isRows = (value, valid) => Array.isArray(value) && value.every((row) => row && typeof row === "object" && valid(row));

const GROUP_IDS = new Set(GROUPS.map((group) => group.id));
const isAmounts = (row) => typeof row.id === "string" && typeof row.label === "string" && isNumber(row.baseline) && isNumber(row.reform);
// An older file's rows have a `kind`, "tax" or "benefit", in place of the
// group, and no market income: they do not add up to net income
const isProgramme = (row) => isAmounts(row) && GROUP_IDS.has(row.group);

function programme(row, group) {
  return {
    id: row.id,
    group,
    label: row.label,
    note: row.note ?? null,
    before: row.baseline,
    after: row.reform,
    // The answer's own change: before and after are each rounded to the penny
    change: isNumber(row.change) ? row.change : row.reform - row.baseline,
    children: isRows(row.children, isAmounts) ? row.children.map((child) => programme(child, group)) : [],
  };
}

const programmesOf = (rows) => (isRows(rows, isProgramme) ? rows.map((row) => programme(row, row.group)) : null);

// Each net income is rounded to the penny, so a change of a penny or two in
// one can be rounding alone (singleYear.js SAME_CHANGE)
const isRounding = (change) => Math.abs(change) < 0.025;
const isMoved = (row) => typeof row.id === "string" && typeof row.label === "string" && isNumber(row.change);

/**
 * Each measure's own change and what they do together beyond their sum, or
 * null. `count` is how many measures the answer applies: a split of some of
 * them is not a split. A measure that leaves net income where it was does
 * not affect the household, though it may move amounts that cancel out (a
 * council tax freeze, for a household whose Council Tax Reduction falls
 * with its bill). A measure's `programmes` (the taxes and benefits it moves
 * alone) are null on an older file or service.
 */
function byPolicyOf(rows, interaction, net, count) {
  if (!isRows(rows, (row) => typeof row.id === "string" && isNumber(row.change)) || rows.length !== count || !isNumber(interaction)) return null;
  return {
    measures: rows.map((row) => {
      const programmes = isRows(row.programmes, isMoved)
        ? row.programmes.map(({ id, label, group, change }) => ({ id, label, group, change }))
        : null;
      return {
        id: row.id,
        name: row.name ?? null,
        change: row.change,
        status: isRounding(row.change) ? "not_affected" : "affected",
        note: row.note ?? null,
        noteKind: row.note_kind ?? null,
        programmes,
      };
    }),
    residual: interaction,
    combined: net.change,
  };
}

/**
 * The marginal rate's parts on each sweep step and at the household's own
 * earnings, before and after, or null when the answer has none, so the
 * page draws the totals alone.
 */
function rateParts(raw) {
  if (!raw || !Array.isArray(raw.parts) || !Array.isArray(raw.baseline) || !Array.isArray(raw.reform)) return null;
  const step = (values) => Object.fromEntries(raw.parts.map((name) => [name, numOrNull(values?.[name]) ?? 0]));
  const own = raw.own_point;
  return {
    names: raw.parts,
    before: raw.baseline.map(step),
    after: raw.reform.map(step),
    own: own?.baseline && own?.reform ? { before: step(own.baseline), after: step(own.reform) } : null,
  };
}

/** Net income's parts at each sweep point, before and after, in £ with taxes negative, or null. */
function netIncomeParts(raw, count) {
  if (!raw || !Array.isArray(raw.parts) || raw.baseline?.length !== count || raw.reform?.length !== count) return null;
  const point = (values) => Object.fromEntries(raw.parts.map((name) => [name, numOrNull(values?.[name]) ?? 0]));
  return { names: raw.parts, before: raw.baseline.map(point), after: raw.reform.map(point) };
}

/** Net income and the marginal tax rate as the first adult's earnings vary, or null. */
function sweepOf(raw) {
  const isPoint = (point) => [point.employment_income, point.baseline, point.reform].every(isNumber);
  if (!raw || !isRows(raw.points, isPoint) || raw.points.length < 2) return null;
  const points = raw.points.map((point) => ({
    income: point.employment_income,
    before: point.baseline,
    after: point.reform,
    change: isNumber(point.change) ? point.change : point.reform - point.baseline,
  }));
  const isRate = (rate) => [rate.from, rate.to, rate.baseline, rate.reform].every(isNumber);
  const own = raw.own_point;
  return {
    points,
    rates: isRows(raw.marginal_rates, isRate)
      ? raw.marginal_rates.map((rate) => ({ income: rate.from, to: rate.to, before: rate.baseline, after: rate.reform }))
      : [],
    parts: rateParts(raw.marginal_rate_parts),
    netParts: netIncomeParts(raw.net_income_parts, points.length),
    own:
      own && isPoint(own)
        ? {
            income: own.employment_income,
            before: own.baseline,
            after: own.reform,
            beforeRate: numOrNull(own.baseline_marginal_rate),
            afterRate: numOrNull(own.reform_marginal_rate),
          }
        : null,
    min: points[0].income,
    max: points[points.length - 1].income,
  };
}

/** The five figures (a households[] row's, or the service's `figures`) as net income and the rest-of-UK twin. */
function figuresOf(figures) {
  return {
    net: {
      before: numOrNull(figures?.baseline_net_income),
      after: numOrNull(figures?.reform_net_income),
      change: numOrNull(figures?.change),
    },
    // The same household under the rest of the UK's rules, with its own
    // council tax and Council Tax Reduction, and net income in Scotland,
    // with the measures in force, less its
    restOfUk: { net: numOrNull(figures?.rest_of_uk_net_income), gap: numOrNull(figures?.scotland_minus_rest_of_uk) },
  };
}

const measureIds = (measures) => (measures ?? []).map((measure) => measure.id);

/** The household's people from a row's `people`, or null (an older file). */
function peopleOf(raw) {
  if (!isNumber(raw?.adults) || !Array.isArray(raw.child_ages) || !raw.child_ages.every(isNumber)) return null;
  return { adults: raw.adults, childAges: raw.child_ages };
}

/** Whether net income on both sides and its change are known (a withheld or pending figure is null). */
export const hasNet = (answer) => [answer.net.before, answer.net.after, answer.net.change].every(isNumber);

/**
 * An example's row of results.json households[] as the page's answer.
 *
 * @param {Object} row
 */
export function exampleToAnswer(row) {
  const { net, restOfUk } = figuresOf(row);
  const included = measureIds(row.measures);
  const sweep = sweepOf(row.sweep);
  return {
    year: row.year,
    yearLabel: labelOfYear(row.year),
    net,
    included,
    programmes: programmesOf(row.programmes),
    byPolicy: byPolicyOf(row.by_measure, row.interaction, net, included.length),
    sweep,
    salaryUsed: numOrNull(row.earnings) ?? sweep?.own?.income ?? null,
    councilTax: row.council_tax ?? null,
    people: peopleOf(row.people),
    restOfUk,
  };
}

/**
 * The split by measure of an answer that applies at most one measure, for
 * which the page asks no second question: that measure's part is the
 * change itself, and what it moves is what changes.
 */
function wholeAsSplit(measures, net, programmes) {
  const moved = programmes && programmes.filter((row) => Math.abs(row.change) >= 0.005);
  return byPolicyOf(
    measures.map(({ id, name }) => ({ id, name, change: net.change, programmes: moved })),
    0,
    net,
    measures.length,
  );
}

/**
 * The calculator service's answer as the page's: the headline's, with
 * `by_measure` and `interaction` from the second one once it is in.
 *
 * @param {Object} answer - The service's answer (householdApi.js checks its shape)
 * @param {Object} inputs - The form's answers it was made from (householdInputs.js)
 */
export function serviceToAnswer(answer, inputs) {
  const { net, restOfUk } = figuresOf(answer.figures);
  const programmes = programmesOf(answer.programmes);
  const sweep = sweepOf(answer.sweep);
  return {
    year: answer.year,
    yearLabel: answer.year_label ?? labelOfYear(answer.year),
    net,
    included: measureIds(answer.measures),
    programmes,
    byPolicy:
      answer.measures.length > 1
        ? byPolicyOf(answer.by_measure, answer.interaction, net, answer.measures.length)
        : wholeAsSplit(answer.measures, net, programmes),
    sweep,
    salaryUsed: sweep?.own?.income ?? numOrNull(parseAmount(inputs?.employment_income)),
    councilTax: answer.council_tax ?? null,
    people: inputs
      ? { adults: inputs.has_partner ? 2 : 1, childAges: (inputs.children ?? []).map((child) => parseAmount(child.age)) }
      : null,
    restOfUk,
  };
}
