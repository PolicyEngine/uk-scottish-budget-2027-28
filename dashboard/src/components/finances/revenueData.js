// The Revenue impact card's data, sentence and download, from results.json
// (measures[].budgetary_impact), in the shapes the Autumn Budget 2026
// dashboard's BudgetaryImpactChart reads (its utils/budgetData.js,
// plainSentences.js and chartCsv.js revenueCsv), with the Scottish rule for
// a withheld figure: no bar, the word "withheld" wherever its value would
// be, and left out of every total (never counted as 0, never blank).
import { buildChartCsv, CSV_SOURCE } from "../../utils/chartCsv";
import { yearLabel } from "../../utils/displayYears";
import { formatBnOrM } from "./moneyFormat";

export const WITHHELD = "withheld";

/** A measure's figure for a year: {value} (a number or null), or {withheld: reason}. */
export function figureIn(measure, year) {
  const figure = measure?.budgetary_impact?.find((f) => f.year === year);
  if (!figure) return { value: null, withheld: null };
  if (figure.withheld) return { value: null, withheld: String(figure.withheld) };
  return { value: typeof figure.value_bn === "number" ? figure.value_bn : null, withheld: null };
}

/**
 * One point per policy year: each selected measure's figure under its
 * series key (null where it has none that year or its figure is withheld),
 * `netImpact` (the figures shown, added up; null when every figure that
 * year is withheld), `withheld` (the series keys withheld that year) and
 * `label` ("2027-28").
 *
 * @param {Array<Object>} measures - The selected catalogue measures
 * @param {Array<{year: number, label: string}>} years - results.json meta.years
 */
export function revenueChartData(measures, years) {
  return years.map(({ year, label }) => {
    const point = { year, label: label ?? yearLabel(year), withheld: [] };
    let net = 0;
    let shown = 0;
    for (const measure of measures) {
      const { value, withheld } = figureIn(measure, year);
      point[measure.seriesKey] = value;
      if (withheld) point.withheld.push(measure.seriesKey);
      if (value !== null) {
        net += value;
        shown += 1;
      }
    }
    // No net, never 0, when no selected policy has a figure for the year
    // (withheld, or not computed); rounded to remove floating-point noise only
    point.netImpact = shown === 0 ? null : Math.round(net * 1e6) / 1e6;
    return point;
  });
}

/** Every withheld figure among the selected measures: {measure, year, label, reason}. */
export function withheldFigures(measures, years) {
  return years.flatMap(({ year, label }) =>
    measures
      .map((measure) => ({ measure, ...figureIn(measure, year) }))
      .filter((entry) => entry.withheld)
      .map(({ measure, withheld }) => ({ measure, year, label: label ?? yearLabel(year), reason: withheld })),
  );
}

// A net under this, in £bn, reads as balanced: £0.5m, under which the
// chart's own rounding shows "under £1m"
const BALANCE_BN = 0.0005;

/**
 * The card's plain sentence for the selected year (the Autumn Budget
 * dashboard's revenueSentence, for the Scottish Government): null without
 * a figure. `withheldCount` figures left out of the net are said so.
 */
export function revenueSentence(net, yearText, withheldCount = 0) {
  const leftOut =
    withheldCount > 0
      ? ` This leaves out ${withheldCount} withheld figure${withheldCount === 1 ? "" : "s"}.`
      : "";
  if (net == null || !Number.isFinite(net)) {
    return withheldCount > 0 ? `In ${yearText}, every selected figure is withheld.` : `In ${yearText}, no selected policy has a figure yet.`;
  }
  // The chart's own rounding (£m to the nearest £1m under £1bn, £bn to one
  // decimal), in words, so the text and the tooltip agree
  const amount = formatBnOrM(Math.abs(net)).replace(/m$/, " million").replace(/bn$/, " billion");
  if (net === 0) return `In ${yearText}, the selected policies change no revenue.${leftOut}`;
  // A net under £0.5m that is not zero. The Autumn Budget dashboard said
  // "roughly balance" for any net under £50m; many Scottish measures are
  // smaller than that on their own, so here every other net is stated.
  if (Math.abs(net) < BALANCE_BN) {
    return `In ${yearText}, the selected policies roughly balance: their net effect on revenue is under £1 million.${leftOut}`;
  }
  return net > 0
    ? `In ${yearText}, the selected policies raise ${amount} for the Scottish Government.${leftOut}`
    : `In ${yearText}, the selected policies cost the Scottish Government ${amount}.${leftOut}`;
}

// "Later years differ", as on the Autumn Budget dashboard (plainSentences.js
// laterRevenueNote): a pointer when a later year turns the selected year's
// picture round. It names the year and the direction only, never a figure.
// The Autumn Budget dashboard called a later year clear at £100m, for UK
// measures. Scottish measures are an order of magnitude smaller, so £10m
// (as officialCostings.js scales CLOSE_BN; an open decision for review).
const CLEAR_REVENUE_CHANGE = 0.01;
const sign = (r) => (r > 0 ? "gain" : r < 0 ? "loss" : "none");
const revenueRounded = (net) => (Math.abs(net) < BALANCE_BN ? 0 : net);

function turnTo(wasRounded, nowRounded) {
  if (Math.abs(nowRounded) < CLEAR_REVENUE_CHANGE - 1e-9) return null;
  const was = sign(wasRounded);
  const now = sign(nowRounded);
  return was === "none" || was !== now ? now : null;
}

/**
 * @param {number|null} net - The selected year's net (£bn)
 * @param {Array<{yearLabel: string, net: number|null}>} later - Later years, in order
 * @returns {string|null}
 */
export function laterRevenueNote(net, later) {
  if (net == null || !Number.isFinite(net)) return null;
  const was = revenueRounded(net);
  const points = (later ?? []).filter((point) => point.net != null && Number.isFinite(point.net));
  const at = points.findIndex((point) => turnTo(was, revenueRounded(point.net)));
  if (at < 0) return null;
  const now = turnTo(was, revenueRounded(points[at].net));
  // The first later year whose own sentence already shows the turn
  const first = points.find((point) => sign(revenueRounded(point.net)) === now) ?? points[at];
  const words = now === "gain" ? "raise revenue" : "cost revenue";
  return `Later years differ: in ${first.yearLabel}, the selected policies ${words}.`;
}

/**
 * The CSV behind the chart: one row per year, a column per selected
 * measure and the net change, "withheld" in place of a withheld figure.
 */
export function revenueCsv(data, measures, { placeholder = false } = {}) {
  return buildChartCsv({
    title: "Net effect of the selected policies on Scottish Government revenue",
    units: "£ billion a year: the static change in households' net income, sign reversed; positive values are revenue for the Scottish Government, negative values are costs",
    source: CSV_SOURCE,
    columns: [
      { key: "fiscal_year", label: "Fiscal year" },
      ...measures.map((measure) => ({ key: measure.seriesKey, label: measure.label ?? measure.name, decimals: 4 })),
      { key: "netImpact", label: "Net change, figures shown", decimals: 4 },
    ],
    rows: data.map((point) => ({
      ...Object.fromEntries(
        measures.map((measure) => [measure.seriesKey, point.withheld.includes(measure.seriesKey) ? WITHHELD : point[measure.seriesKey]]),
      ),
      fiscal_year: point.label,
      // Withheld where a figure is; blank where no selected policy has one
      netImpact: point.netImpact === null ? (point.withheld.length ? WITHHELD : undefined) : point.netImpact,
    })),
    notes: [
      data.some((point) => point.withheld.length) &&
        "withheld: the figure rests on too few survey households to publish; the net change leaves it out",
      data.some((point) => point.netImpact === null && !point.withheld.length) && "blank: no selected policy has a figure for the year",
      placeholder && "Placeholder figures: not a costing of the Scottish Budget 2027-28",
    ].filter(Boolean),
  });
}

/**
 * The card's "About this chart" (InfoSections), with the declared basis
 * from results.json (meta.basis) in the Scottish template's words.
 */
export function revenueInfo(basis = {}, { headlineFloor } = {}) {
  return {
    shows: "The change in the Scottish Government's revenue each year from each selected policy, in £m under £1bn and £bn above. Above zero raises revenue; below zero is a cost.",
    how: [
      "Each bar is one policy on its own against current law; the net line adds up the bars, so it leaves out how the policies interact.",
      "Each year's shading marks the year chosen in the title band.",
    ],
    definitions: [
      basis.gross_or_net && { term: "Gross", meaning: basis.gross_or_net },
      basis.cash_or_accrued && { term: "Cash", meaning: basis.cash_or_accrued },
      basis.behaviour && { term: "Static", meaning: basis.behaviour },
      basis.period && { term: "Year", meaning: basis.period },
      { ref: "ownRuns" },
      { ref: "withheld" },
    ].filter(Boolean),
    caveats: [
      "Each figure is the static change in households' net income, with its sign reversed. Where a measure also moves Universal Credit (assessed on income after tax) or council tax, part of that change falls on the UK Government or councils, not the Scottish Government.",
      `A figure that rests on fewer than ${headlineFloor ?? 3} survey households is withheld: it has no bar, reads "withheld" in the download, and the net line leaves it out.`,
    ],
    sources: [{ label: "PolicyEngine UK microsimulation" }],
    method: { anchor: "basis", label: "The basis of the costings" },
  };
}
