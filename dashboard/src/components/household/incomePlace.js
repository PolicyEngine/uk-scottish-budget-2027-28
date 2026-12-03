/**
 * Where a household sits among people in Scotland, for the result's tiles
 * and the "Where you sit" cards: its place on results.json's
 * income_distribution (incomePosition.js), and its tenth's average change
 * from decile_impact. The words are the Autumn Budget 2026 dashboard's
 * (utils/incomePosition.js there), with Scotland in place of the UK. Left
 * out, as nothing here feeds it: who moves percentile (income mobility).
 */
import { HIGHEST_PERCENTILE, LOWEST_PERCENTILE, curveOf, householdPosition, ordinal } from "./incomePosition";
import { signedMoney } from "./singleYear";

/** The income percentile's one definition, in the tile's tip. */
export const PERCENTILE_DEFINITION = "Percentile: the share of people with a lower household income, adjusted for household size.";

// Why there is no place, in one short line in the percentile tile
export const PENDING_REASON = "Shown once the measures are run";
export const NO_TABLE_REASON = "The income distribution in Scotland is not available yet.";
export const NO_PEOPLE_REASON = "Who lives in this household is not known.";

/**
 * The edges of `bands` bands spaced evenly on a log scale from `lo` to
 * `hi`, its ends exactly those, so the first and last bands never fall off
 * a curve that ends there by a rounding (and so read as empty).
 */
export function logEdges(lo, hi, bands) {
  const a = Math.log(lo);
  const b = Math.log(hi);
  return Array.from({ length: bands + 1 }, (_, i) => (i === 0 ? lo : i === bands ? hi : Math.exp(a + ((b - a) * i) / bands)));
}

/** A position's short name: "12th percentile", "top 1%", "bottom 1%". */
export function placeLabel(pos) {
  if (pos.above) return `top ${100 - (pos.edge ?? HIGHEST_PERCENTILE)}%`;
  if (pos.below) return `bottom ${pos.edge ?? LOWEST_PERCENTILE}%`;
  return `${ordinal(pos.percentile)} percentile`;
}

/** The tile's figure: "47th", "Top 1%", "Bottom 1%". */
export function shortPlace(pos) {
  if (pos.above) return `Top ${100 - (pos.edge ?? HIGHEST_PERCENTILE)}%`;
  if (pos.below) return `Bottom ${pos.edge ?? LOWEST_PERCENTILE}%`;
  return ordinal(pos.percentile);
}

/** "44th percentile", or "the top 2%" / "the bottom 2%" off the published range. */
export function percentileWords(pos) {
  if (pos.below || pos.above) return `the ${placeLabel(pos)}`;
  return pos.percentile === null ? null : placeLabel(pos);
}

/**
 * The card's text: a short caption and three labelled chips (your change,
 * its share of your net income, your place before and after). Each fact
 * once. `side` is "before" or "after".
 */
export function positionSummary(position, change, netBefore, side = "after") {
  const headline = `Among people in Scotland, ${side === "before" ? "under current law" : "with the policies"}`;
  const before = placeLabel(position.before);
  const now = placeLabel(position.after);
  const moved = before !== now;
  const share = netBefore > 0 ? (change / netBefore) * 100 : null;
  const chips = [
    { key: "change", label: "Your change", value: `${signedMoney(change)} a year` },
    {
      key: "share",
      label: "Share of your income",
      value: share === null ? "Not available" : signedPct(share),
    },
    {
      key: "place",
      label: "Income percentile",
      value: moved ? `${before.replace(" percentile", "")} → ${now}` : `unchanged (${now})`,
    },
  ];
  return { headline, chips, moved };
}

/** "+0.45%", "−1.40%", "0.00%": a change as a share of income, two decimals. */
export function signedPct(value, dp = 2) {
  const rounded = Number(value.toFixed(dp));
  return `${rounded > 0 ? "+" : rounded < 0 ? "−" : ""}${Math.abs(rounded).toFixed(dp)}%`;
}

/**
 * Average change by tenth of people, as results.json's decile_impact gives
 * it for each measure, added up over the answer's measures: { 1: value, …
 * 10: value }. A withheld cell is left out of its tenth's total, as the
 * income decile card leaves its block out (María Juaristi's ruling, 2
 * December 2026: a withheld block does not withhold the tenth), and the card
 * says which (tenthsLeftOut). A tenth with no figure at all is null. A tenth
 * with no cell is left out, and with none at all the answer is null.
 *
 * @param {Array<Object>} cells - results.json decile_impact
 * @param {string[]} ids - The answer's measures
 * @param {number} year
 * @param {"pct_change"|"avg_change_gbp"} metric
 */
export function tenthTotals(cells, ids, year, metric) {
  const totals = {};
  for (const cell of cells ?? []) {
    if (cell.year !== year || !ids.includes(cell.measure_id)) continue;
    const value = cell[metric];
    const withheld = Boolean(cell.withheld) || typeof value !== "number";
    totals[cell.decile] = withheld ? (totals[cell.decile] ?? null) : (totals[cell.decile] ?? 0) + value;
  }
  return Object.keys(totals).length ? totals : null;
}

/**
 * The withheld cells left out of a tenth that still shows a figure, by
 * measure: [{ id, tenths }], in the answer's order of measures.
 */
export function tenthsLeftOut(cells, ids, year) {
  const shown = tenthTotals(cells, ids, year, "pct_change") ?? {};
  return ids
    .map((id) => ({
      id,
      tenths: (cells ?? [])
        .filter((cell) => cell.year === year && cell.measure_id === id && (cell.withheld || typeof cell.pct_change !== "number"))
        .map((cell) => cell.decile)
        .filter((tenth) => typeof shown[tenth] === "number")
        .sort((a, b) => a - b),
    }))
    .filter((entry) => entry.tenths.length > 0);
}

// The income distribution leaves these taxes out of everyone's income
// (national.py, NOT_IN_CALCULATOR_TAXES): the form does not ask about most
// of them. Fuel duty is the one a household of the calculator can have, from
// the petrol spending it gives, so its own is added back before it is placed
// (national.py, ADDED_BACK_BY_THE_PAGE: a test ties the two lists).
export const ADDED_BACK = ["fuel_duty"];

/**
 * The household's net income as the distribution counts it, each side:
 * its net income with its own ADDED_BACK taxes added back. An answer with
 * no rows (an older file) has none to add.
 */
export function comparableNet(answer) {
  const rows = (answer.programmes ?? []).filter((row) => ADDED_BACK.includes(row.id));
  const added = (side) => rows.reduce((sum, row) => sum + (Number.isFinite(row[side]) ? row[side] : 0), 0);
  return { before: answer.net.before + added("before"), after: answer.net.after + added("after") };
}

/**
 * The household's place and its tenth, or why there is none.
 *
 * @param {Object} answer - answer.js's shape, its net income known
 * @param {Object} data - results.json
 * @param {boolean} [pending] - The measures have not been run
 * @returns {{status: "ready"|"pending"|"absent", reason?: string, curves?, position?}}
 */
export function positionFor(answer, data, pending = false) {
  if (pending) return { status: "pending", reason: PENDING_REASON };
  // The charts' income axis is a log scale, so it starts above £0
  const curve = (side) => curveOf(data?.income_distribution, { year: answer.year, side }).filter((point) => point.income > 0);
  const curves = { before: curve("baseline"), after: curve("reform") };
  if (curves.before.length < 2 || curves.after.length < 2) return { status: "absent", reason: NO_TABLE_REASON };
  const position = householdPosition({ net: comparableNet(answer), people: answer.people, ...curves });
  if (!position) return { status: "absent", reason: NO_PEOPLE_REASON };
  return { status: "ready", curves, position };
}
