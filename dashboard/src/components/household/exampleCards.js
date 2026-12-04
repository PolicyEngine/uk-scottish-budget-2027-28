// What an example household's card shows, from its row of results.json's
// households[] (src/scottish_budget/household_examples.py): the change in
// each year for the bars, the measures that change it for the chips, and
// its place among people in Scotland for the strip. As the Autumn Budget
// 2026 dashboard's personal/HouseholdCards.jsx (cardFigures,
// examplePercentile). Each gives nothing for a row that does not hold its
// part: an older file, or the pre-release one.
import { shortNameOf } from "../../utils/policyDetails";
import { formatChangeGbp } from "../../utils/format";
import { householdPosition, ordinal } from "./incomePosition";

/** The most measures a card names; a third or more is said in its chips' tip. */
export const MOST_CHIPS = 2;
export const NO_EFFECT = "No effect from these measures";
/** A card with nothing to say about the measures: no chips, the default colour. */
export const NO_MEASURES = Object.freeze({ chips: [], more: [], accent: null });

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** The change in net income in each policy year, for the bars: [{ year, change }], or null without them. */
export function changeSeries(household) {
  const series = (household.by_year ?? []).filter((point) => isNumber(point.change)).map(({ year, change }) => ({ year, change }));
  return series.length > 0 ? series : null;
}

/**
 * The measures that change the household by £1 or more in `year`, each on
 * its own against current law, largest first: [{ id, part }]. Null when
 * the row does not say.
 */
function partsIn(household, year) {
  // The row's own year's are the result page's own rows (by_measure)
  const rows = year === household.year && Array.isArray(household.by_measure) ? household.by_measure : null;
  const byId = household.by_year?.find((point) => point.year === year)?.by_measure;
  if (!rows && !byId) return null;
  const parts = rows ? rows.map(({ id, change }) => ({ id, part: change })) : Object.entries(byId).map(([id, part]) => ({ id, part }));
  return parts.filter(({ part }) => Math.round(part) !== 0).sort((a, b) => Math.abs(b.part) - Math.abs(a.part));
}

/** The years of a row, other than its own, in which a measure moves it, nearest first: the later ones, then the earlier. */
function otherYears(household) {
  const points = (household.by_year ?? []).filter((point) => point.year !== household.year && partsIn(household, point.year)?.length > 0);
  const later = points.filter((point) => point.year > household.year).sort((a, b) => a.year - b.year);
  const earlier = points.filter((point) => point.year < household.year).sort((a, b) => b.year - a.year);
  return [...later, ...earlier].map((point) => point.year);
}

/** When a measure moves the example, as a muted chip says it: from a later year, or in an earlier one. */
const when = (household, year) => (year > household.year ? { from: year } : { from: null, past: year });

/**
 * What a card's chips say, and its colour. The Autumn Budget's examples
 * each feature one measure, whose colour and chip the card takes; ours are
 * general households, so the rule here is by size: the chips are the (up
 * to two) measures with the largest effect on this household in the row's
 * year, by absolute amount and at least £1 after rounding, each with its
 * signed part, and the card takes the largest one's colour. With room left,
 * a muted chip says when another measure moves it: from a later year ("from
 * 2029-30"), or in an earlier one ("in 2026-27", a payment made once). If
 * none moves it that year, the first such chip stands alone; if none ever
 * does, one muted chip says so.
 *
 * @param {Object} household - One of results.json's households[]
 * @param {Object} catalogue - The measure catalogue (names and colours)
 * @returns {{ chips: Array<{id, name, part, from, color, past?: number}>, more: Array, accent: string|null }}
 *   `more`: this year's other measures, for the chips' tip
 */
export function cardMeasures(household, catalogue) {
  const named = ({ id, part }) => {
    const measure = catalogue.byId.get(id);
    const name = measure ? shortNameOf(measure) : (household.by_measure?.find((row) => row.id === id)?.name ?? id);
    return { id, name, part, from: null, color: measure?.color ?? null };
  };
  const now = partsIn(household, household.year);
  if (!now) return NO_MEASURES;
  const others = otherYears(household);
  if (now.length > 0) {
    const all = now.map(named);
    const chips = all.slice(0, MOST_CHIPS);
    for (const year of others) {
      const part = partsIn(household, year).find(({ id }) => !now.some((own) => own.id === id) && !chips.some((chip) => chip.id === id));
      if (part && chips.length < MOST_CHIPS) chips.push({ ...named(part), part: null, ...when(household, year) });
    }
    return { chips, more: all.slice(MOST_CHIPS), accent: all[0].color };
  }
  if (others.length > 0) {
    const first = named(partsIn(household, others[0])[0]);
    return { chips: [{ ...first, part: null, ...when(household, others[0]) }], more: [], accent: first.color };
  }
  // Said only when the row gives the other years, and the change is nothing
  // too: parts under £1 each can add up to one
  if (!Array.isArray(household.by_year) || Math.round(household.change) !== 0) return NO_MEASURES;
  return { ...NO_MEASURES, chips: [{ id: "none", name: NO_EFFECT, part: null, from: null, color: null }] };
}

/** The chips' tip: this year's other measures, with their parts, or null. */
export function moreText(more, yearLabel) {
  if (more.length === 0) return null;
  return `Also in ${yearLabel}: ${more.map(({ name, part }) => `${name} (${formatChangeGbp(part)})`).join(", ")}.`;
}

/**
 * Where an example sits among people in Scotland, after the measures: the
 * percentile of its net income adjusted for household size, on the same
 * curves and equivalisation as "Where you sit" (incomePosition.js). Off
 * the published range, the end it is past, in the result's words ("Top
 * 2%"): AB's examples are all inside it, one of ours need not be. Null
 * without its net income, its people or the curves.
 *
 * @param {Object} household - One of results.json's households[]
 * @param {{before: Array, after: Array}} curves - The year's two curves (curveOf)
 * @returns {{ at: number, label: string }|null} The dot's percentile, and its words
 */
export function examplePlace(household, { before, after }) {
  const { baseline_net_income: net, reform_net_income: reform, people } = household;
  if (!isNumber(net) || !isNumber(reform) || before.length < 2 || after.length < 2) return null;
  const position = householdPosition({
    net: { before: net, after: reform },
    people: people ? { adults: people.adults, childAges: people.child_ages } : null,
    before,
    after,
  });
  if (!position) return null;
  const { percentile, below, above, edge } = position.after;
  if (above) return { at: edge, label: `Top ${100 - edge}%` };
  if (below) return { at: edge, label: `Bottom ${edge}%` };
  const at = Math.min(99, Math.max(1, Math.round(percentile)));
  return { at, label: `${ordinal(at)} percentile` };
}
