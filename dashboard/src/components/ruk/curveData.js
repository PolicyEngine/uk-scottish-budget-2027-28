// The income curves' data (results.json income_tax_curves, one per household
// type, and income_tax_curve, a single adult's): at each £1,000 of income,
// each side's income tax and net income in Scotland under current law and
// with the measures, and under England's rules, in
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
 * Per £1,000 step: net income in Scotland minus England (above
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

// Within £1 a year counts as the same, as in who is better or worse off (RukSharesCard.jsx)
const SAME = 1;

/**
 * Where the household stops being better off in Scotland, on one line of
 * the difference (`gap_after`, with the measures, unless given): the £1,000
 * between the last run at which it is better off by more than £1 a year and
 * the next, once it is worse off by more than £1 at a higher income. The
 * model runs at each £1,000, so that is as close as it goes: where a benefit
 * stops all at once inside the step (Universal Credit and the Scottish Child
 * Payment for the lone parent, a winter payment for the pensioner), a
 * straight line between the two runs puts the change in the wrong place
 * (juaristi22's review of #74, 7 December 2026). Null for a household never
 * better off, or never worse off after it.
 *
 * @returns {{from: number, to: number}|null}
 */
export function crossover(rows, key = "gap_after") {
  const worse = rows.findIndex((row, i) => row[key] < -SAME && rows.slice(0, i).some((before) => before[key] > SAME));
  if (worse < 1) return null;
  let last = worse - 1;
  while (last > 0 && !(rows[last][key] > SAME)) last -= 1;
  return { from: rows[last].gross, to: rows[last + 1].gross };
}

/** Whether the measures leave the difference as it is under current law at every income (to the penny). */
export const sameLines = (rows) => rows.length > 0 && rows.every((row) => Math.abs(row.gap_now - row.gap_after) < 0.005);

// A step at least this many points above the steps either side is a narrow spike
const SPIKE = 10;

/**
 * The narrow spikes in the marginal rates drawn (`keys`): a £1,000 step
 * whose rate is at least 10 points above the steps either side and within
 * the axis (`cap`), where an allowance or payment is lost all at once.
 * Each as the line's key and the incomes the step runs from and to.
 */
export function rateSpikes(rows, keys, cap = 100) {
  return keys.flatMap((key) =>
    rows
      .map((row, i) => ({ key, from: rows[i - 1]?.gross, gross: row.gross, value: row[key], before: rows[i - 1]?.[key], after: rows[i + 1]?.[key] }))
      .filter((s) => [s.value, s.before, s.after].every(Number.isFinite) && s.value <= cap && s.value - Math.max(s.before, s.after) >= SPIKE)
      .map(({ key: line, from, gross }) => ({ key: line, from, gross })),
  );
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
    title: `Net income in Scotland and England: ${curve.label.charAt(0).toLowerCase()}${curve.label.slice(1)}, ${yearLabel}`,
    units: "£ a year (difference); per cent (marginal effective tax rates, each over the £1,000 up to the row's income)",
    columns: [
      { key: "gross", label: `${curve.income_label} (£ a year)`, decimals: 0 },
      { key: "gap_now", label: "Net income, Scotland minus England, current law", decimals: 2 },
      { key: "gap_after", label: "Net income, Scotland minus England, with the measures", decimals: 2 },
      { key: "rate_scotland_now", label: "Marginal effective tax rate, Scotland under current law (%)", decimals: 1 },
      { key: "rate_scotland", label: "Marginal effective tax rate, Scotland with the measures (%)", decimals: 1 },
      { key: "rate_ruk", label: "Marginal effective tax rate, England (%)", decimals: 1 },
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
