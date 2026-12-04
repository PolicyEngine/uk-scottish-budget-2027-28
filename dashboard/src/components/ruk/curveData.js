// The income tax curve's data (results.json income_tax_curve, a single
// adult's, and income_tax_curves, one per household type): income tax at
// each £1,000 of income, in Scotland under current law and with the
// measures, and on the rest-of-UK schedule.
import { buildChartCsv } from "../../utils/chartCsv";

/**
 * Per £1,000 step: Scotland minus the rest of the UK, under current law
 * and with the measures, and the marginal rates (per cent) with the
 * measures and in the rest of the UK. The first row has no marginal rate.
 * The Scottish template's curveRows (utils.test.js checks it).
 */
export function curveRows(rows) {
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    const step = prev ? r.gross - prev.gross : 1;
    const rate = (key) => (prev ? Math.round((1000 * (r[key] - prev[key])) / step) / 10 : null);
    return {
      gross: r.gross,
      gap_now: r.scotland_current_law - r.rest_of_uk,
      gap_after: r.scotland_with_measures - r.rest_of_uk,
      rate_scotland_now: rate("scotland_current_law"),
      rate_scotland: rate("scotland_with_measures"),
      rate_ruk: rate("rest_of_uk"),
    };
  });
}

/** The single adult's curve as one of the household types, for a file with that one alone. */
export const curveOf = (rows) => ({
  id: "single_earner",
  label: "Single adult, earnings",
  description: "A single adult with earnings only",
  income_label: "Gross earnings",
  rows,
});

/** The CSV of the gap and the marginal rates, by income, for a household type (a single adult with earnings unless given). */
export function curveCsv(rows, yearLabel, curve = curveOf(rows)) {
  return buildChartCsv({
    title: `Income tax in Scotland and the rest of the UK: ${curve.label.charAt(0).toLowerCase()}${curve.label.slice(1)}, ${yearLabel}`,
    units: "£ a year (gap); per cent (marginal rates)",
    columns: [
      { key: "gross", label: `${curve.income_label} (£ a year)`, decimals: 0 },
      { key: "gap_now", label: "Scotland minus rest of UK, current law", decimals: 2 },
      { key: "gap_after", label: "Scotland minus rest of UK, with the measures", decimals: 2 },
      { key: "rate_scotland_now", label: "Marginal rate, Scotland under current law (%)", decimals: 1 },
      { key: "rate_scotland", label: "Marginal rate, Scotland with the measures (%)", decimals: 1 },
      { key: "rate_ruk", label: "Marginal rate, rest of UK (%)", decimals: 1 },
    ],
    rows,
  });
}
