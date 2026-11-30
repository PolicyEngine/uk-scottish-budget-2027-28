// The income decile card's data, from results.json's decile_impact: one
// cell per measure, year and Scottish income decile, which add across
// measures (docs/RESULTS_SCHEMA.md). A cell held back by the disclosure
// rules has its values null and `withheld` set; a decile with any such cell
// among the selected measures is withheld as a whole, so no total of the
// cells shown is ever given as the selection's.
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";

export const DECILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The two ways the card shows the change (its Options), as on the Autumn Budget dashboard. */
export const DECILE_METRICS = {
  avg_change_gbp: {
    kind: "absolute",
    option: "absolute",
    label: "£ per household (absolute)",
    summary: "£ per household",
    unit: "Average change per household (£)",
    csvUnits: "£ per household per year (average change in household net income)",
    decimals: 2,
  },
  pct_change: {
    kind: "relative",
    option: "relative",
    label: "% of net income (relative)",
    summary: "% of net income",
    unit: "Change in net income (%)",
    csvUnits: "% change in household net income",
    decimals: 4,
  },
};

/** The metric key for the card's option ("absolute" or "relative"). */
export const metricFor = (option) => (option === "relative" ? "pct_change" : "avg_change_gbp");

/**
 * Change in household net income by decile for one year, summed over the
 * selected measures: [{decile, value, withheld}]. A decile with any
 * withheld cell among them is withheld (value null). Years are kept apart;
 * `year` undefined reads every year (the template's decileRows).
 */
export function decileRows(cells, selectedIds, year, metric = "avg_change_gbp") {
  return DECILES.map((decile) => {
    const mine = cells.filter(
      (c) => c.decile === decile && selectedIds.includes(c.measure_id) && (year === undefined || c.year === year),
    );
    const withheld = mine.some((c) => c[metric] === null || c[metric] === undefined);
    return { decile, value: withheld ? null : mine.reduce((s, c) => s + c[metric], 0), withheld };
  });
}

/**
 * The chart's points: per decile, each selected measure's own value under
 * its series key (null where it has no cell), the net change, and whether
 * the decile is withheld. A withheld decile has no values at all: no bar,
 * no net, no dot.
 *
 * @param {Array<Object>} cells - results.json decile_impact
 * @param {Array<{id: string, seriesKey: string}>} measures - The selected measures, in the catalogue's order
 */
export function decilePoints(cells, measures, year, metric) {
  return DECILES.map((decile) => {
    const point = { decile, withheld: false, netChange: null };
    let net = 0;
    let any = false;
    for (const measure of measures) {
      const cell = cells.find((c) => c.measure_id === measure.id && c.year === year && c.decile === decile);
      const value = cell?.[metric];
      if (cell && (value === null || value === undefined)) point.withheld = true;
      point[measure.seriesKey] = typeof value === "number" ? value : null;
      if (typeof value === "number") {
        net += value;
        any = true;
      }
    }
    if (point.withheld) {
      for (const measure of measures) point[measure.seriesKey] = null;
    } else if (any) {
      point.netChange = net;
    }
    return point;
  });
}

/** Whether a measure moves any decile in `year` (a non-zero or withheld cell). */
export function decileHasEffect(cells, id, year, metric) {
  return cells.some(
    (c) =>
      c.measure_id === id &&
      c.year === year &&
      (c[metric] === null || c[metric] === undefined || Math.abs(c[metric]) > 0),
  );
}

/**
 * The y axis's extent: the lowest and highest stacks of the deciles shown
 * (gains and losses stack apart), always including 0.
 */
export function stackExtent(points, measures) {
  let min = 0;
  let max = 0;
  for (const point of points) {
    if (point.withheld) continue;
    let up = 0;
    let down = 0;
    for (const measure of measures) {
      const value = point[measure.seriesKey];
      if (typeof value !== "number") continue;
      if (value > 0) up += value;
      else down += value;
    }
    min = Math.min(min, down);
    max = Math.max(max, up);
  }
  return [min, max];
}

const gbp = (v) => `£${Math.round(Math.abs(v)).toLocaleString("en-GB")}`;
const rounded = (v, kind) => (kind === "relative" ? Math.round(v * 10) / 10 : Math.round(v / 10) * 10);
const amount = (r, kind) => (kind === "relative" ? `${Math.abs(r).toFixed(1)}%` : `about ${gbp(r)}`);
const UNIT = { absolute: " a year", relative: " of net income" };

/**
 * The card's one plain sentence, as on the Autumn Budget dashboard
 * (plainSentences.js decileSentence): the lowest- and highest-income
 * tenths, rounded. Null when either end has no net change, withheld
 * included, so a withheld figure is never put into words.
 */
export function decileSentence(points, kind) {
  const ends = [points[0], points[points.length - 1]];
  if (ends.some((p) => !p || p.withheld || typeof p.netChange !== "number")) return null;
  const [low, high] = ends.map((p) => rounded(p.netChange, kind));
  const unit = UNIT[kind];
  if (low === 0 && high === 0) return "The lowest- and highest-income tenths see almost no change.";
  if (low === high) return `The lowest- and highest-income tenths each ${low > 0 ? "gain" : "lose"} ${amount(low, kind)}${unit}.`;
  if (low === 0) {
    return `The lowest-income tenth sees almost no change and the highest ${high > 0 ? "gains" : "loses"} ${amount(high, kind)}${unit}.`;
  }
  const verb = low > 0 ? "gains" : "loses";
  const highPart =
    high === 0
      ? "almost nothing"
      : `${Math.sign(high) === Math.sign(low) ? "" : `${high > 0 ? "gains" : "loses"} `}${amount(high, kind)}`;
  return `The lowest-income tenth ${verb} ${amount(low, kind)}${unit} and the highest ${highPart}.`;
}

/**
 * The CSV of what the chart plots: the decile, each selected measure's own
 * value and the net change, with "withheld" written in every cell of a
 * withheld decile (never a blank or 0).
 */
export function decileCsv(points, measures, { metric, year }) {
  const spec = DECILE_METRICS[metric];
  const rows = points.map((point) => {
    const row = { decile: String(point.decile), netChange: point.withheld ? "withheld" : point.netChange };
    for (const measure of measures) row[measure.seriesKey] = point.withheld ? "withheld" : point[measure.seriesKey];
    return row;
  });
  return buildChartCsv({
    title: `Impact by income decile, ${fiscalYear(year)}`,
    units: spec.csvUnits,
    columns: [
      { key: "decile", label: "Income decile" },
      ...measures.map((measure) => ({ key: measure.seriesKey, label: measure.label ?? measure.name, decimals: spec.decimals })),
      { key: "netChange", label: "Net change", decimals: spec.decimals },
    ],
    rows,
  });
}
