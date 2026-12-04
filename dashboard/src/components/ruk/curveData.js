// The income curves' data (results.json income_tax_curves, one per household
// type, and income_tax_curve, a single adult's): at each £1,000 of income,
// each side's income tax and net income in Scotland under current law and
// with the measures, and under the rest of the UK's rules (England's), in
// every policy year (each row's `year`). Net income (`*_net`) is what a
// comparison counts: council tax, Council Tax Reduction and what the model
// gives one side only are left out of both sides
// (src/scottish_budget/household.py, ruk_left_out).
import { buildChartCsv } from "../../utils/chartCsv";

const NET_KEYS = ["scotland_current_law_net", "scotland_with_measures_net", "rest_of_uk_net"];

/** Whether the rows give each side's net income (a file made before 4 December 2026 has income tax only). */
export const hasNet = (rows) => rows.length > 0 && rows.every((row) => NET_KEYS.every((key) => Number.isFinite(row[key])));

/** The rows of one year: all of them in a file whose rows have no year (the Budget year's alone). */
export const rowsInYear = (rows, year) => (rows.some((row) => row.year !== undefined) ? rows.filter((row) => row.year === year) : rows);

/**
 * Per £1,000 step: net income in Scotland minus the rest of the UK (above
 * zero, better off in Scotland), under current law and with the measures,
 * and the marginal effective tax rates (per cent): of each extra pound of
 * income, the share the household does not keep, after taxes and benefits.
 * The first row has no marginal rate.
 */
export function curveRows(rows) {
  return rows.map((r, i) => {
    const prev = rows[i - 1];
    const step = prev ? r.gross - prev.gross : 1;
    const rate = (key) => (prev ? Math.round(1000 * (1 - (r[key] - prev[key]) / step)) / 10 : null);
    return {
      gross: r.gross,
      gap_now: r.scotland_current_law_net - r.rest_of_uk_net,
      gap_after: r.scotland_with_measures_net - r.rest_of_uk_net,
      rate_scotland_now: rate("scotland_current_law_net"),
      rate_scotland: rate("scotland_with_measures_net"),
      rate_ruk: rate("rest_of_uk_net"),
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

/** The CSV of the difference and the marginal rates, by income, for a household type (a single adult with earnings unless given). */
export function curveCsv(rows, yearLabel, curve = curveOf(rows)) {
  return buildChartCsv({
    title: `Net income in Scotland and the rest of the UK: ${curve.label.charAt(0).toLowerCase()}${curve.label.slice(1)}, ${yearLabel}`,
    units: "£ a year (difference); per cent (marginal effective tax rates)",
    columns: [
      { key: "gross", label: `${curve.income_label} (£ a year)`, decimals: 0 },
      { key: "gap_now", label: "Net income, Scotland minus rest of UK, current law", decimals: 2 },
      { key: "gap_after", label: "Net income, Scotland minus rest of UK, with the measures", decimals: 2 },
      { key: "rate_scotland_now", label: "Marginal effective tax rate, Scotland under current law (%)", decimals: 1 },
      { key: "rate_scotland", label: "Marginal effective tax rate, Scotland with the measures (%)", decimals: 1 },
      { key: "rate_ruk", label: "Marginal effective tax rate, rest of UK (%)", decimals: 1 },
    ],
    rows,
  });
}

// Who each household type's histogram counts (results.json ruk_income_histogram)
export const POPULATION_OF = {
  single_earner: "earners",
  couple_one_earner: "earners",
  lone_parent: "earners",
  couple_two_earners: "couples",
  pensioner: "pensioners",
  landlord: "landlords",
};

// Who each histogram counts, by what, and its axis' one word
export const POPULATIONS = {
  earners: { who: "Adults with earnings", by: "their own gross earnings", unit: "adults", axis: "Adults" },
  couples: { who: "Couples with earnings", by: "their joint gross earnings", unit: "couples", axis: "Couples" },
  pensioners: { who: "Pensioners with a private pension", by: "their own private pension", unit: "pensioners", axis: "Pensioners" },
  landlords: { who: "Adults with rental profit", by: "their rental profit", unit: "adults", axis: "Adults" },
};

/**
 * The histogram for a household type in a year: its population's bands up
 * to the curves' axis, each as the step it draws from its lower edge
 * (`people`, null where withheld), a closing point at the axis' end, and
 * apart the open band above it. Null when the file has none.
 */
export function histogramOf(rows, curveId, year) {
  const population = POPULATION_OF[curveId];
  const own = rows.filter((row) => row.population === population && row.year === year);
  if (!population || own.length === 0) return null;
  const bands = own.filter((row) => row.band_to !== null).sort((a, b) => a.band_from - b.band_from);
  const above = own.find((row) => row.band_to === null) ?? null;
  const points = bands.map((row) => ({ gross: row.band_from, band_to: row.band_to, people: row.people_in_band ?? null, withheld: Boolean(row.withheld) }));
  const last = bands[bands.length - 1];
  if (last) points.push({ gross: last.band_to, band_to: null, people: last.people_in_band ?? null, withheld: Boolean(last.withheld), end: true });
  return {
    population,
    ...POPULATIONS[population],
    points,
    above: above ? { from: above.band_from, people: above.people_in_band ?? null, withheld: Boolean(above.withheld) } : null,
    withheld: bands.filter((row) => row.withheld).length,
  };
}
