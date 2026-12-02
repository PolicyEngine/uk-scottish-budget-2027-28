// The comparison with the Scottish Fiscal Commission's costings, from
// results.json's official_costings ({measure_id, year, official_value_bn,
// official_post_behavioural_bn, source, basis}) and each measure's own
// figure, in the shapes the Autumn Budget 2026 dashboard's comparison reads (OBRComparisonTable.jsx
// comparisonRows and comparisonSentence; OBRDumbbellChart.jsx's formats).
// A withheld figure of ours is never differenced: official minus a shown
// difference would give it back, so its difference reads "withheld" too.
// The official figure compared is the Commission's static costing where it
// publishes one; its figure after behaviour (afterBehaviour) rides beside
// it, on hover, in the panel and the table, and is never differenced.
import { buildChartCsv, CSV_SOURCE } from "../../utils/chartCsv";
import { shortNameOf } from "../../utils/policyDetails";
import { figureIn, WITHHELD } from "./revenueData";
import { formatBnOrM, formatSignedBnOrM } from "./moneyFormat";

const isValue = (value) => typeof value === "number" && Number.isFinite(value);

// Ours within this share of the official costing reads as close: the
// threshold reconcile holds every gap to (src/scottish_budget/reconcile.py
// THRESHOLD), so the page and the reconciliation call the same gaps large
// (María Juaristi, 2 December 2026). Before, any gap up to £20m read as
// close, which most Scottish measures are whatever their size.
export const CLOSE_SHARE = 0.1;

/** Whether ours is within CLOSE_SHARE of the official costing (equal to it, where that is zero). */
export function isClose(pe, official) {
  if (typeof pe !== "number" || typeof official !== "number" || !Number.isFinite(pe) || !Number.isFinite(official)) return false;
  if (official === 0) return pe === 0;
  return Math.abs(pe - official) <= CLOSE_SHARE * Math.abs(official) + 1e-12;
}

// Under this the official costing has no meaningful % (and none at zero),
// in £bn: the Autumn Budget dashboard's £50m, scaled to Scottish measures
export const MIN_PCT_BASE = 0.005;

export const COMPARISON_TITLE = "How our estimates compare with the Scottish Fiscal Commission's costings";
export const COMPARISON_PENDING = "Filled from the Scottish Fiscal Commission's costings when they are published.";

/** −£30m / −£3.1bn / £0 (moneyFormat). */
export const formatBn = (value, decimals = 1) => formatBnOrM(value, decimals);
/** +£25m / −£0.3bn / £0, always signed; "—" without a value. */
export const formatDifference = (value, decimals = 1) => formatSignedBnOrM(value, decimals);

/** A row's precision: two decimals where the two figures round equal to £0.1bn but not to £0.01bn. */
export function rowDecimals(pe, official) {
  if (!isValue(pe) || !isValue(official)) return 1;
  return formatBn(pe) === formatBn(official) && formatBn(pe, 2) !== formatBn(official, 2) ? 2 : 1;
}

/**
 * Ours minus official, each rounded to the nearest £1m first, at any size
 * (rounded to £0.1bn, £1.04bn against £1.06bn would read £100m apart);
 * null without both.
 */
export function shownDifference(pe, official) {
  if (!isValue(pe) || !isValue(official)) return null;
  const millions = (value) => Math.round(value * 1000) / 1000;
  return Math.round((millions(pe) - millions(official)) * 1000) / 1000;
}

/** Ours as a % of the official costing, or null. */
export function pctOfOfficial(pe, official) {
  if (!isValue(pe) || !isValue(official) || Math.abs(official) < MIN_PCT_BASE) return null;
  return (pe / official) * 100;
}

/**
 * The official basis in the legend's words: static, post-behavioural, or
 * as written. The costings file's `basis` cell says which figure
 * `official_value_bn` is, in its first word: "static" for a tax measure's
 * static costing, "post-behavioural" where the Commission gives one figure
 * (data_inputs/official/README.md). Anything after the first word is a
 * note, so "post-behavioural; static not published" reads post-behavioural.
 */
export function basisKind(basis) {
  const text = String(basis ?? "").trim();
  const first = text.toLowerCase().split(/[\s;,(]/)[0];
  if (first === "static") return "static";
  if (/^post-?behaviou?ral$/.test(first)) return "post-behavioural";
  return text || null;
}

/** The official costings for a year: whether any row exists. */
export const hasCostings = (costings, year) => (costings ?? []).some((row) => row.year === year);

/**
 * One row per selected measure the official costings cover in `year`,
 * largest official costing first (by size, either sign), ties in the
 * catalogue's order: {id, name, measure, pe, peWithheld, official,
 * afterBehaviour, kind, basis, source}, null for a missing figure.
 *
 * @param {Array<Object>} costings - results.json official_costings
 * @param {Array<Object>} measures - The selected catalogue measures
 * @param {number} year
 */
export function comparisonRows(costings, measures, year) {
  const rows = [];
  for (const measure of [...measures].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    const costing = (costings ?? []).find((row) => row.measure_id === measure.id && row.year === year);
    if (!costing) continue;
    const ours = figureIn(measure, year);
    rows.push({
      id: measure.id,
      name: shortNameOf(measure),
      measure,
      pe: ours.value,
      peWithheld: Boolean(ours.withheld),
      official: isValue(costing.official_value_bn) ? costing.official_value_bn : null,
      afterBehaviour: isValue(costing.official_post_behavioural_bn) ? costing.official_post_behavioural_bn : null,
      kind: basisKind(costing.basis),
      basis: costing.basis ?? null,
      source: costing.source ?? null,
    });
  }
  const size = (row) => (row.official === null ? -1 : Math.abs(row.official));
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => size(b.row) - size(a.row) || a.index - b.index)
    .map(({ row }) => row);
}

/** Whether any row has the Commission's figure after behaviour to show beside it. */
export const hasAfterBehaviour = (rows) => rows.some((row) => row.afterBehaviour !== null);

/** The legend's kind for a set of rows: one kind when they share it, else none. */
export function rowsKind(rows) {
  const kinds = [...new Set(rows.map((row) => row.kind).filter(Boolean))];
  return kinds.length === 1 ? kinds[0] : null;
}

// A word joiner after the minus, so "−£6.5bn" never wraps after its sign
const keep = (text) => text.replace("−", "−⁠");

/**
 * The card's one sentence: how many of the paired measures we put within
 * CLOSE_SHARE of the official costing, and where the two are furthest apart.
 * Descriptive only. Null with nothing paired. A withheld estimate is never
 * paired, and the sentence counts it apart.
 */
export function comparisonSentence(rows) {
  const paired = rows.filter((row) => row.pe !== null && row.official !== null);
  const withheld = rows.filter((row) => row.peWithheld).length;
  const heldText = withheld > 0 ? `; ${withheld} of ours ${withheld === 1 ? "is" : "are"} withheld` : "";
  if (paired.length === 0) return withheld > 0 ? `Our estimates for the policies costed are withheld.` : null;
  const costing = "the Commission's costing";
  if (paired.length === 1) {
    const [row] = paired;
    return `For ${row.name}, our static estimate is ${keep(formatBn(row.pe))} and ${costing} is ${keep(formatBn(row.official))}${heldText}.`;
  }
  // Ranked and counted on the difference the chart and table show
  const gap = (row) => Math.abs(shownDifference(row.pe, row.official));
  const close = paired.filter((row) => isClose(row.pe, row.official)).length;
  const share = `${Math.round(CLOSE_SHARE * 100)}%`;
  const largest = paired.reduce((best, row) => (gap(row) > gap(best) ? row : best));
  const all = paired.length;
  const lead =
    close === all
      ? `For all ${all} policies compared our static estimate is within ${share} of ${costing}`
      : `For ${close} of the ${all} policies compared our static estimate is within ${share} of ${costing}`;
  if (formatBn(largest.pe) === formatBn(largest.official)) return `${lead}${heldText}.`;
  return `${lead}; the largest gap is ${largest.name} (${keep(formatBn(largest.pe))} vs ${keep(formatBn(largest.official))})${heldText}.`;
}

/** The CSV behind both views: "withheld" for a withheld estimate and its difference. */
export function comparisonCsv(rows, { title, placeholder = false } = {}) {
  return buildChartCsv({
    title,
    units: "£ billion a year; positive values raise revenue, negative values are costs",
    source: `${CSV_SOURCE}; official figures from the Scottish Fiscal Commission`,
    columns: [
      { key: "name", label: "Policy" },
      { key: "pe", label: "Ours, static (£bn)", decimals: 4 },
      { key: "official", label: "Scottish Fiscal Commission (£bn)", decimals: 4 },
      { key: "difference", label: "Difference, ours minus official, each to the nearest £1m (£bn)", decimals: 4 },
      { key: "afterBehaviour", label: "Scottish Fiscal Commission after behaviour (£bn)", decimals: 4 },
      { key: "basis", label: "Official basis" },
      { key: "source", label: "Official source" },
    ],
    rows: rows.map((row) => ({
      name: row.name,
      pe: row.peWithheld ? WITHHELD : row.pe ?? undefined,
      official: row.official ?? undefined,
      // The difference the chart and table show: of the two figures to the nearest £1m
      difference: row.peWithheld ? WITHHELD : row.pe !== null && row.official !== null ? shownDifference(row.pe, row.official) : undefined,
      afterBehaviour: row.afterBehaviour ?? undefined,
      basis: row.basis ?? undefined,
      source: row.source ?? undefined,
    })),
    notes: [
      rows.some((row) => row.peWithheld) &&
        "withheld: our estimate rests on too few survey households to publish, so it is not differenced",
      placeholder && "Placeholder figures: not a costing of the Scottish Budget 2027-28",
    ].filter(Boolean),
  });
}

/** The card's "About this chart". */
export const COMPARISON_INFO = {
  shows:
    "Our estimate of each policy's effect on the Scottish Government's revenue beside the Scottish Fiscal Commission's costing for the same year, in £m under £1bn and £bn above; positive values raise revenue. Largest official costing first.",
  how: [
    "Our figures are static: no one changes their behaviour. We compare them with the Commission's static costing where it publishes one (its tax measures). Its figure after behavioural responses, the one in its headline tables, shows beside it when you point at a policy, in the policy's panel and in the table; it is not differenced. For social security the Commission publishes one figure.",
    "Our estimate as % of the official costing: each official costing is 100%. A policy whose official costing is under £5m has no %.",
    "Difference is ours minus the official figure.",
  ],
  definitions: [
    { term: "Static costing", meaning: "The direct effect, with no change in behaviour." },
    {
      term: "After behaviour",
      meaning:
        "The Commission's static costing plus the responses it expects, such as changes in the hours people work or the income they declare: the figure in its headline tables.",
    },
    { ref: "withheld" },
  ],
  caveats: [
    "The two can differ in the data, the economic forecast, take-up, timing and the parts of a policy each models.",
    "A withheld estimate of ours is shown as withheld and has no difference: the two published figures would otherwise give it back.",
  ],
  sources: [{ label: "PolicyEngine UK microsimulation" }, { label: "Scottish Fiscal Commission", href: "https://fiscalcommission.scot/" }],
  method: { anchor: "basis", label: "The basis of the costings" },
};
