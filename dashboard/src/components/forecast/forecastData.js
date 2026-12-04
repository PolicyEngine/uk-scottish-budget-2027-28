// The Forecast changes sub-tab's data: the Scottish Fiscal Commission's
// headline economy forecasts as it publishes them with each Budget
// (public/data/sfc_forecasts.json, written by scripts/sfc_forecasts.py from
// the Commission's workbook). Each series is drawn in the forecast before
// (January 2026) and the new one (December 2026, from 3 December). None of
// it is modelled, and none of it feeds the dashboard's figures, which use
// the OBR forecast in results.json meta.forecast.

import { buildChartCsv } from "../../utils/chartCsv";

/** The cards, in pairs: prices and pay, then real pay and the economy, then jobs. */
export const CARD_ORDER = ["cpi_inflation", "nominal_earnings", "real_earnings", "gdp", "unemployment_rate"];

/** Series the file holds that the page does not draw (María Juaristi, 4 December 2026). */
export const NOT_SHOWN = ["employment"];

// The Commission bases it on payroll and other indicators, given its
// concerns about the Labour Force Survey's quality
const LABOUR_MARKET =
  "The Commission bases the unemployment rate on a range of indicators, including payroll data, because of concerns about the quality of the Labour Force Survey.";

/** Per series: its card's icon, what it shows, a caveat of its own, and its name where it is not the Commission's row label. */
export const SERIES_INFO = {
  cpi_inflation: { icon: "tag", shows: "The rise in consumer prices over each financial year, on the Consumer Prices Index." },
  nominal_earnings: { icon: "briefcase", shows: "The growth in average earnings over each financial year, before allowing for price rises." },
  real_earnings: {
    icon: "coins",
    shows: "The growth in average earnings after allowing for price rises.",
    caveat: "The Commission adjusts earnings for prices with the consumer expenditure deflator, not the Consumer Prices Index.",
  },
  gdp: { icon: "trend", label: "Real GDP", shows: "The growth of Scotland's economy, GDP, in real terms." },
  unemployment_rate: {
    icon: "users",
    shows: "The share of people in the labour force who are out of work and looking for it.",
    caveat: LABOUR_MARKET,
  },
};

/** A figure to one decimal place with `minus` as its sign, or null for none. */
function oneDecimal(value, minus) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const text = Math.abs(value).toFixed(1);
  return `${value < 0 && text !== "0.0" ? minus : ""}${text}`;
}

/** One decimal place and a per cent sign, with a true minus; a dash for none. */
export function formatPct(value) {
  const text = oneDecimal(value, "−");
  return text === null ? "—" : `${text}%`;
}

/**
 * The two forecasts a card compares: the one before and the new one. Until
 * the new one is published the file holds one forecast, drawn as the one
 * before, and names the one to come (`pending`).
 */
export function forecastPair(data) {
  const forecasts = data?.forecasts ?? [];
  if (forecasts.length >= 2) return { earlier: forecasts.at(-2), latest: forecasts.at(-1), pending: null };
  return { earlier: forecasts[0] ?? null, latest: null, pending: data?.pending ?? null };
}

/** The series in card order, each under its page name: the known ones first, then any the file adds, but none of NOT_SHOWN. */
export function orderedSeries(data) {
  const series = (data?.series ?? []).filter((s) => !NOT_SHOWN.includes(s.key));
  const rank = (s) => (CARD_ORDER.includes(s.key) ? CARD_ORDER.indexOf(s.key) : CARD_ORDER.length);
  return [...series].sort((a, b) => rank(a) - rank(b)).map((s) => ({ ...s, label: SERIES_INFO[s.key]?.label ?? s.label }));
}

/** One row per financial year with a figure: {year, earlier, latest}. */
export function forecastRows(data, key) {
  const { earlier, latest } = forecastPair(data);
  return (data?.years ?? [])
    .map((year, i) => ({
      year,
      earlier: earlier?.figures?.[key]?.[i] ?? null,
      latest: latest?.figures?.[key]?.[i] ?? null,
    }))
    .filter((row) => row.earlier !== null || row.latest !== null);
}

/**
 * The card's sentence, on one year (the Budget year chosen in the title
 * band, else the first year both forecasts cover): the new forecast against
 * the one before, or the one before alone until the new one is out.
 */
export function forecastSentence(data, series, yearLabel) {
  const rows = forecastRows(data, series.key);
  const { earlier, latest } = forecastPair(data);
  if (!earlier || !rows.length) return null;
  const row =
    rows.find((r) => r.year === yearLabel && (latest ? r.latest !== null : r.earlier !== null)) ??
    rows.find((r) => (latest ? r.latest !== null && r.earlier !== null : r.earlier !== null));
  if (!row) return null;
  if (!latest) return `${series.label}, ${row.year}: ${formatPct(row.earlier)} in the ${earlier.label} forecast.`;
  if (row.earlier === null) return `${series.label}, ${row.year}: ${formatPct(row.latest)} in the ${latest.label} forecast.`;
  // "The same" only for equal figures; figures that only round alike say so
  if (row.latest === row.earlier) {
    return `${series.label}, ${row.year}: ${formatPct(row.latest)} in the ${latest.label} forecast, the same as in ${earlier.label}.`;
  }
  if (formatPct(row.latest) === formatPct(row.earlier)) {
    return `${series.label}, ${row.year}: ${formatPct(row.latest)} in the ${latest.label} forecast and in ${earlier.label}, each rounded to one decimal place.`;
  }
  return `${series.label}, ${row.year}: ${formatPct(row.latest)} in the ${latest.label} forecast, against ${formatPct(row.earlier)} in ${earlier.label}.`;
}

/** Notes on the years that are outturn, not forecast, one per forecast that has one. */
export function outturnNotes(data) {
  const { earlier, latest } = forecastPair(data);
  return [earlier, latest]
    .filter((f) => f?.outturn_year)
    .map((f) => `In the ${f.label} forecast, ${f.outturn_year} is outturn, not a forecast.`);
}

/** The source line for a card's downloads. */
export function sourceText(data) {
  const labels = (data?.forecasts ?? []).map((f) => f.label).join(" and ");
  return `${data?.source ?? "Scottish Fiscal Commission"}${labels ? `, ${labels}` : ""}${data?.table ? ` (${data.table})` : ""}`;
}

/** A card's CSV: a row per financial year, a column per forecast. */
export function forecastCsv(data, series) {
  const { earlier, latest } = forecastPair(data);
  const unit = series.measure === "level" ? "Per cent" : "Annual growth (%)";
  return buildChartCsv({
    title: `${series.label}: Scottish Fiscal Commission forecasts`,
    units: `${unit}; financial years`,
    source: sourceText(data),
    columns: [
      { key: "year", label: "Financial year" },
      earlier && { key: "earlier", label: `${earlier.label} forecast (%)` },
      latest && { key: "latest", label: `${latest.label} forecast (%)` },
    ].filter(Boolean),
    // Rounded as on the page, so the two never differ
    rows: forecastRows(data, series.key).map((row) => ({
      year: row.year,
      earlier: oneDecimal(row.earlier, "-"),
      latest: oneDecimal(row.latest, "-"),
    })),
    notes: outturnNotes(data),
  });
}
