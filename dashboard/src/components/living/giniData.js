// The change in income inequality with the policies: results.json's
// gini_change, one row per policy (or the package), year and basis, its
// `value` the Gini coefficient with the policy less the Gini under current
// law (a number such as -0.0012), for people in Scotland on equivalised
// household income before or after housing costs. The table does not add up
// across policies, so the card reads one set of rows
// (utils/selectionRun.js). A row held back by the disclosure rules has its
// value null and `withheld` set: it reads "withheld" everywhere, never a
// figure or 0.
import { buildChartCsv } from "../../utils/chartCsv";
import { basisWords } from "./growthData";

export const WITHHELD = "withheld";

const MINUS = "−";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * One point per year shown, from one set of rows: {year, label, missing,
 * withheld, value}; `missing` where the set has no row for the year.
 *
 * @param {Array<Object>} rows - One measure_id's rows of gini_change
 * @param {Array<{year: number, label: string}>} years - meta.years
 */
export function giniPoints(rows, years, basis) {
  return years.map((y) => {
    const row = (rows ?? []).find((r) => r.year === y.year && r.basis === basis);
    if (!row) return { year: y.year, label: y.label, missing: true, withheld: false, value: null };
    const withheld = Boolean(row.withheld) || !isNumber(row.value);
    return { year: y.year, label: y.label, missing: false, withheld, value: withheld ? null : row.value };
  });
}

/** A change in the Gini coefficient, signed with a true minus: "−0.0012"; "withheld" without one. */
export function formatGiniChange(value, decimals = 4) {
  if (!isNumber(value)) return WITHHELD;
  const text = Math.abs(value).toFixed(decimals);
  const sign = Number(text) === 0 ? "" : value < 0 ? MINUS : "+";
  return `${sign}${text}`;
}

/**
 * The card's sentence for the band's year; null when the year has no row
 * or is withheld, so a withheld figure is never put into words.
 *
 * @param {{plural?: boolean}} [options] - All the policies together (true) or one policy (false)
 */
export function giniSentence(point, basis, { plural = true } = {}) {
  if (!point || point.missing || point.withheld) return null;
  const who = plural ? "the policies" : "this policy";
  const verb = (base) => (plural ? base : `${base}s`);
  const what = `inequality in household income ${basisWords(basis)}`;
  const size = Math.abs(point.value).toFixed(4);
  if (Number(size) === 0) return `In ${point.label}, ${who} ${verb("leave")} ${what} almost unchanged.`;
  const down = point.value < 0;
  return `In ${point.label}, ${who} ${verb(down ? "lower" : "raise")} ${what}: the Gini coefficient ${down ? "falls" : "rises"} by ${size}.`;
}

/** The CSV of what the chart plots: a row per year, "withheld" written in a withheld year. */
export function giniCsv(points, { title }) {
  const shown = points.filter((p) => !p.missing);
  return buildChartCsv({
    title,
    units: "change in the Gini coefficient (0 is equal incomes, 1 is all income to one person)",
    columns: [
      { key: "label", label: "Year" },
      { key: "value", label: "Change in the Gini coefficient", decimals: 5 },
    ],
    rows: shown.map((p) => ({ label: p.label, value: p.withheld ? WITHHELD : p.value })),
    notes: [
      shown.some((p) => p.withheld) && "withheld: the figure rests on too few survey households to publish",
      "These figures do not add up across policies",
    ].filter(Boolean),
  });
}
