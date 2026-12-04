// The income decile card's data, from results.json's decile_impact: one
// cell per measure, year and Scottish income decile, which add across
// measures (docs/RESULTS_SCHEMA.md). A cell held back by the disclosure
// rules has its values null and `withheld` set. Only that measure's block is
// left out of its decile: the other selected measures' blocks are drawn, and
// the net change adds the figures shown and says so (María Juaristi,
// 2 December 2026). Before, one withheld cell withheld the whole decile, and
// on the first real figures one thin measure blanked eight deciles of ten.
// Nothing new is published this way: each block shown is a cell the file
// already gives, and the file never holds a withheld cell's value. A decile
// is withheld as a whole only when no selected measure has a figure for it.
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";

export const DECILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** The survey-household bands under 30: a figure on one is shown, and said to be uncertain. */
export const THIN_BANDS = new Set(["<10", "10–29"]);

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
 * selected measures' figures: [{decile, value, withheld, partial}]. A
 * withheld cell is left out of the sum (`partial`); a decile with no figure
 * at all among them is withheld (value null). Years are kept apart; `year`
 * undefined reads every year (the template's decileRows).
 */
export function decileRows(cells, selectedIds, year, metric = "avg_change_gbp") {
  return DECILES.map((decile) => {
    const mine = cells.filter(
      (c) => c.decile === decile && selectedIds.includes(c.measure_id) && (year === undefined || c.year === year),
    );
    const shown = mine.filter((c) => typeof c[metric] === "number");
    const held = mine.length - shown.length;
    const withheld = shown.length === 0 && held > 0;
    return { decile, value: shown.length ? shown.reduce((s, c) => s + c[metric], 0) : null, withheld, partial: shown.length > 0 && held > 0 };
  });
}

/**
 * The chart's points: per decile, each selected measure's own value under
 * its series key (null where it has no cell, or a withheld one), the net
 * change of the figures shown, and `leftOut`: the series keys of the
 * measures whose cell is withheld there. `withheld` is true only when the
 * decile has a withheld cell and no figure at all: no bar, no net, no dot.
 * `thin` is true where a figure shown that is not 0 rests on fewer than 30
 * survey households (its band, "<10" or "10–29"): the card says so, and its
 * sentence does not lead with it.
 *
 * @param {Array<Object>} cells - results.json decile_impact
 * @param {Array<{id: string, seriesKey: string}>} measures - The selected measures, in the catalogue's order
 */
export function decilePoints(cells, measures, year, metric) {
  return DECILES.map((decile) => {
    const point = { decile, withheld: false, netChange: null, leftOut: [], thin: false };
    let net = 0;
    let any = false;
    for (const measure of measures) {
      const cell = cells.find((c) => c.measure_id === measure.id && c.year === year && c.decile === decile);
      const value = cell?.[metric];
      if (cell && (value === null || value === undefined)) point.leftOut.push(measure.seriesKey);
      point[measure.seriesKey] = typeof value === "number" ? value : null;
      if (typeof value === "number") {
        net += value;
        any = true;
        if (value !== 0 && THIN_BANDS.has(cell.survey_households)) point.thin = true;
      }
    }
    if (any) point.netChange = net;
    else point.withheld = point.leftOut.length > 0;
    return point;
  });
}

/** Whether a decile shows figures but leaves a withheld one out. */
export const isPartial = (point) => !point.withheld && point.leftOut.length > 0;

/**
 * The withheld blocks, by measure: [{measure, deciles}] for the measures
 * with a withheld cell in a decile that still shows other figures, in the
 * measures' order. The card's note names them.
 */
export function leftOutBlocks(points, measures) {
  return measures
    .map((measure) => ({
      measure,
      deciles: points.filter((p) => isPartial(p) && p.leftOut.includes(measure.seriesKey)).map((p) => p.decile),
    }))
    .filter((entry) => entry.deciles.length > 0);
}

/** "2 to 9", "1, 3 and 5": a list of deciles in words, a run of three or more as a range. */
export function decileList(deciles) {
  const runs = [];
  for (const d of deciles) {
    const last = runs.at(-1);
    if (last && d === last[1] + 1) last[1] = d;
    else runs.push([d, d]);
  }
  const parts = runs.flatMap(([a, b]) => (b - a >= 2 ? [`${a} to ${b}`] : a === b ? [`${a}`] : [`${a}`, `${b}`]));
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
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
 * tenths, rounded. Null when either end has no net change, withheld or not
 * computed. An end whose figure rests on fewer than 30 survey households
 * (`thin`) is not put into words: the sentence gives the other end alone,
 * or is null when both are thin.
 */
export function decileSentence(points, kind) {
  const ends = [points[0], points[points.length - 1]];
  if (ends.some((p) => !p || p.withheld || typeof p.netChange !== "number")) return null;
  const [low, high] = ends.map((p) => rounded(p.netChange, kind));
  const unit = UNIT[kind];
  const one = (which, value) =>
    value === 0
      ? `The ${which}-income tenth sees almost no change.`
      : `The ${which}-income tenth ${value > 0 ? "gains" : "loses"} ${amount(value, kind)}${unit}.`;
  if (ends[0].thin && ends[1].thin) return null;
  if (ends[0].thin) return one("highest", high);
  if (ends[1].thin) return one("lowest", low);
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

/** The note on the deciles whose figures rest on fewer than 30 survey households, or null. */
export function thinNote(points) {
  const thin = points.filter((p) => p.thin && !p.withheld).map((p) => p.decile);
  if (!thin.length) return null;
  const many = thin.length > 1;
  return `Income decile${many ? "s" : ""} ${decileList(thin)} rest${many ? "" : "s"} on fewer than 30 survey households whose income changes, so ${many ? "their figures" : "its figure"}, and the differences between deciles, are uncertain.`;
}

/**
 * The Scottish Government's own finding by income decile for a measure, beside
 * ours where our lowest deciles rest on few survey households (Vahid's review
 * of #65): by measure id, from the year it describes. Its deciles are
 * households ranked by household income, so its figures and ours differ.
 */
export const OFFICIAL_DECILE_FINDINGS = {
  scottish_property_income_rates: {
    from: 2027,
    text: "The Scottish Government's distributional analysis finds the property income rates progressive: higher-income households lose most, in cash and as a share of income (around £150 a year, about 0.13%, in the top tenth in 2027-28), and lower-income households' losses are negligible.",
    source: {
      label: "Scottish Budget 2027-28: distributional analysis, Part Two",
      href: "https://www.gov.scot/publications/scottish-budget-2027-2028-distributional-analysis/pages/4/",
    },
  },
};

/** The official findings for the selected measures in `year`: [{text, source}]. */
export const officialFindings = (measures, year) =>
  measures.map((measure) => OFFICIAL_DECILE_FINDINGS[measure.id]).filter((finding) => finding && year >= finding.from);

/**
 * The CSV of what the chart plots: the decile, each selected measure's own
 * value and the net change of the figures shown, with "withheld" written
 * in a withheld cell (never a blank or 0) and for the net of a decile with
 * no figure at all.
 */
export function decileCsv(points, measures, { metric, year }) {
  const spec = DECILE_METRICS[metric];
  const partial = points.some(isPartial);
  const rows = points.map((point) => {
    const row = { decile: String(point.decile), netChange: point.withheld ? "withheld" : point.netChange };
    for (const measure of measures) {
      row[measure.seriesKey] = point.withheld || point.leftOut.includes(measure.seriesKey) ? "withheld" : point[measure.seriesKey];
    }
    return row;
  });
  return buildChartCsv({
    title: `Impact by income decile, ${fiscalYear(year)}`,
    units: spec.csvUnits,
    columns: [
      { key: "decile", label: "Income decile" },
      ...measures.map((measure) => ({ key: measure.seriesKey, label: measure.label ?? measure.name, decimals: spec.decimals })),
      { key: "netChange", label: partial ? "Net change, figures shown" : "Net change", decimals: spec.decimals },
    ],
    rows,
    notes: [
      partial && "A withheld figure is left out of its decile's net change",
      thinNote(points),
      ...officialFindings(measures, year).map((finding) => `${finding.text} Source: ${finding.source.label}, ${finding.source.href}`),
    ].filter(Boolean),
  });
}
