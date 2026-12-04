// Growth across the distribution with the policies: results.json's
// growth_effect, one row per policy (or the package), year, basis and income
// group, its `value` the change the policy makes to that group's real
// income growth on the year before, as a fraction (0.004 is 0.4 percentage
// points). A tenth's row has `decile` (1 to 10), a fifth's `quintile` (1 to
// 5); a file without fifth rows has tenths only (growthGroups.js). The
// current-law outlook (outlook.json's income_growth_by_decile and
// income_growth_by_quintile) gives growth under current law, g, for the
// same year, basis and group; growth with the policies is
// (1 + g) * (1 + value) - 1. Without the outlook the card shows the effect
// alone.
//
// The table does not add up across policies, so the card reads one set of
// rows (utils/selectionRun.js). A row held back by the disclosure rules has
// its value null and `withheld` set: it reads "withheld" everywhere, never
// a figure or 0. Growth with the policies is withheld wherever either of
// the two figures it is made from is, so neither can be worked back out.
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";
import { basisLabel } from "./housingCosts";
import { TENTHS } from "./growthGroups";

export const WITHHELD = "withheld";
// A figure the files do not have (growth under current law for a year the outlook does not reach)
const NOT_AVAILABLE = "not available";

const MINUS = "−";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** "after housing costs" or "before housing costs". */
export const basisWords = (basis) => basisLabel(basis).toLowerCase();

/** A figure with its sign and a true minus; one that rounds to zero has no sign. */
function signed(value, decimals, unit) {
  if (!isNumber(value)) return "–";
  const text = Math.abs(value).toFixed(decimals);
  const sign = Number(text) === 0 ? "" : value < 0 ? MINUS : "+";
  return `${sign}${text}${unit}`;
}

/** Real growth as a signed percentage to two decimals: 0.0123 is "+1.23%"; "–" without a figure. */
export const formatGrowth = (fraction) => signed(isNumber(fraction) ? fraction * 100 : null, 2, "%");

/** An effect on growth in percentage points to two decimals: 0.004 is "+0.40 points" ("+0.40" with `unit` ""). */
export const formatEffect = (fraction, unit = " points") => signed(isNumber(fraction) ? fraction * 100 : null, 2, unit);

/** A fraction as the chart's bar (per cent, or percentage points), without floating-point noise. */
const scaled = (value) => (isNumber(value) ? Math.round(value * 1e8) / 1e6 : null);

/**
 * Growth under current law for one year and basis, from the outlook file:
 * a Map of income group to {value, withheld}. Null when the file is not
 * loaded or has no figure for that year, basis and grouping (its first
 * year has no year before; an older file has no fifths).
 */
export function currentLawGrowth(outlook, year, basis, groups = TENTHS) {
  const cells = (outlook?.[groups.outlookTable] ?? []).filter((c) => c.year === year && c.basis === basis);
  if (!cells.length) return null;
  return new Map(
    cells.map((c) => {
      const withheld = Boolean(c.withheld) || !isNumber(c.value);
      return [c[groups.key], { value: withheld ? null : c.value, withheld }];
    }),
  );
}

/**
 * One point per income group for a year and basis, from one set of rows
 * (a policy's own, or the package's):
 * {group, missing, effect, effectIsRatio, effectWithheld, baseline,
 * baselineWithheld, reform, reformWithheld}, every figure a fraction or
 * null. `missing`: the set has no row for the group. `baseline` is growth
 * under current law and `reform` growth with the policies; both null
 * without `currentLaw`. `effect` is `reform` less `baseline`, in
 * percentage points as a fraction; where `baseline` is null the file's
 * ratio stands in (`effectIsRatio`).
 *
 * @param {Array<Object>} rows - One measure_id's rows of growth_effect
 * @param {Map<number, {value: number|null, withheld: boolean}>|null} [currentLaw] - currentLawGrowth
 * @param {Object} [groups] - The grouping (growthGroups.js): its rows are the ones with its key
 */
export function growthPoints(rows, year, basis, currentLaw = null, groups = TENTHS) {
  return groups.numbers.map((group) => {
    const row = (rows ?? []).find((r) => r.year === year && r.basis === basis && r[groups.key] === group);
    const base = currentLaw?.get(group);
    const effectWithheld = Boolean(row) && (Boolean(row.withheld) || !isNumber(row.value));
    // The file's value: the change in the growth factor, (1 + with) / (1 + current law) - 1
    const ratio = row && !effectWithheld ? row.value : null;
    const baselineWithheld = Boolean(base?.withheld);
    const baseline = base && !base.withheld ? base.value : null;
    const reform = ratio !== null && baseline !== null ? (1 + baseline) * (1 + ratio) - 1 : null;
    return {
      group,
      missing: !row,
      // The effect in percentage points: growth with the policies less growth
      // under current law, (1 + baseline) * ratio (exactly 0 where the ratio
      // is). Without current law's growth (not in the outlook, or withheld)
      // the ratio stands in, within a few hundredths of a point
      effect: reform !== null ? ratio * (1 + baseline) : ratio,
      effectIsRatio: ratio !== null && reform === null,
      effectWithheld,
      baseline,
      baselineWithheld,
      reform,
      reformWithheld: Boolean(row) && Boolean(base) && (effectWithheld || baselineWithheld),
    };
  });
}

/** The years a set of rows covers, for a card given no list of years: [{year, label}] in order. */
export const yearsIn = (rows) =>
  [...new Set((rows ?? []).map((r) => r.year))]
    .filter(isNumber)
    .sort((a, b) => a - b)
    .map((year) => ({ year, label: fiscalYear(year) }));

/**
 * The card's years: one per policy year the set of rows has a figure for,
 * for the basis and grouping, so the years sit side by side:
 * {year, label, hasBaseline, points (growthPoints)}. `hasBaseline`: the
 * outlook gives growth under current law for the year.
 *
 * @param {Array<Object>} rows - One measure_id's rows of growth_effect
 * @param {Array<{year: number, label: string}>} years - The policy years (results.json meta.years)
 * @param {Object|null} outlook - outlook.json, or null
 */
export function growthByYear(rows, years, basis, outlook = null, groups = TENTHS) {
  return (years ?? [])
    .map(({ year, label }) => {
      const currentLaw = currentLawGrowth(outlook, year, basis, groups);
      return { year, label, hasBaseline: currentLaw !== null, points: growthPoints(rows, year, basis, currentLaw, groups) };
    })
    .filter((y) => y.points.some((p) => !p.missing));
}

/**
 * What the chart, its tooltip and its table draw, a row per year in the
 * shape the Pre-measures forecast's growth chart reads (outlookData.js
 * growthRows): {year, label, points: [{group, value, withheld}], g1 to gN,
 * withheld: [groups]}. `value` is a fraction; the g keys are the bars, in
 * per cent or percentage points.
 *
 * @param {"effect"|"growth"} mode - "effect": the policies' effect on
 *   growth, every year; "growth": growth with the policies, the years the
 *   outlook has growth under current law for
 */
export function chartRows(byYear, mode, groups = TENTHS) {
  return byYear
    .filter((y) => mode === "effect" || y.hasBaseline)
    .map(({ year, label, points: all }) => {
      const points = all.map((p) =>
        mode === "effect" ? { group: p.group, value: p.effect, withheld: p.effectWithheld } : { group: p.group, value: p.reform, withheld: p.reformWithheld },
      );
      return {
        year,
        label,
        points,
        ...Object.fromEntries(points.map((p) => [groups.dataKey(p.group), scaled(p.value)])),
        withheld: points.filter((p) => p.withheld).map((p) => p.group),
      };
    });
}

/** Every effect of every year is exactly zero, none withheld: the policies do not move this income. */
export const changesNothing = (byYear) =>
  byYear.length > 0 && byYear.every((y) => y.points.every((p) => p.missing || (!p.effectWithheld && p.effect === 0)));

// An effect this small rounds to 0.00 percentage points: "almost unchanged"
const MOVES = 0.00005;

/**
 * The card's sentence on the policies' effect: for the first and the last
 * year shown, in how many of the income groups the policies raise real
 * income growth and in how many they lower it. Counts only, never one
 * group's figure; a withheld group is left out of the count ("of the 9
 * tenths shown"). Null when no year has a row.
 *
 * @param {Array<Object>} rows - chartRows(byYear, "effect")
 * @param {{basis: string, plural?: boolean, groups?: Object}} options -
 *   `plural`: all the policies together (true) or one policy (false)
 */
export function growthSentence(rows, { basis, plural = true, groups = TENTHS }) {
  const present = rows.filter((row) => row.points.some((p) => p.value !== null || p.withheld));
  if (!present.length) return null;
  const ends = present.length > 1 ? [present[0], present.at(-1)] : present;
  const verb = (base) => (plural ? base : `${base}s`);
  const count = (n) => (n === 0 ? "none" : String(n));
  let named = false;
  const clauses = ends.map((row) => {
    const shown = row.points.filter((p) => p.value !== null);
    if (!shown.length) return `in ${row.label} every ${groups.share}'s figure is withheld`;
    const who = named ? (plural ? "they" : "it") : plural ? "the policies" : "this policy";
    const growth = named ? "growth" : `real income growth ${basisWords(basis)}`;
    named = true;
    const up = shown.filter((p) => p.value >= MOVES).length;
    const down = shown.filter((p) => p.value <= -MOVES).length;
    const of = `the ${shown.length} ${shown.length === 1 ? groups.share : groups.plural}${shown.length < row.points.length ? " shown" : ""}`;
    if (!up && !down) return `in ${row.label} ${who} ${verb("leave")} ${growth} almost unchanged in ${shown.length === 1 ? "" : "each of "}${of}`;
    const [first, second] =
      up >= down
        ? [
            ["raise", up],
            ["lower", down],
          ]
        : [
            ["lower", down],
            ["raise", up],
          ];
    return `in ${row.label} ${who} ${verb(first[0])} ${growth} in ${first[1]} of ${of} and ${verb(second[0])} it in ${count(second[1])}`;
  });
  const text = clauses.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * The CSV of what the card holds: per policy year and income group, growth
 * under current law and with the policies (when the outlook gives current
 * law) and the policies' effect, as fractions, with "withheld" written in a
 * withheld cell and "not available" where the outlook has no growth.
 *
 * @param {Array<Object>} byYear - growthByYear
 * @param {{title: string, withBaseline: boolean, withLabel: string, groups?: Object, notes?: string[]}} options
 */
export function growthCsv(byYear, { title, withBaseline, withLabel, groups = TENTHS, notes = [] }) {
  const cell = (value, withheld) => (withheld ? WITHHELD : value === null ? NOT_AVAILABLE : value);
  const points = byYear.flatMap((y) => y.points);
  const anyWithheld = points.some((p) => p.effectWithheld || (withBaseline && (p.baselineWithheld || p.reformWithheld)));
  return buildChartCsv({
    title,
    units: withBaseline
      ? "fractions: 0.012 is real growth of 1.2% on the year before; an effect of 0.004 is 0.4 percentage points"
      : "the effect on real income growth on the year before, as a fraction: 0.004 is 0.4 percentage points",
    columns: [
      { key: "label", label: "Financial year" },
      { key: "group", label: `Income ${groups.noun}` },
      ...(withBaseline
        ? [
            { key: "baseline", label: "Current law", decimals: 5 },
            { key: "reform", label: withLabel, decimals: 5 },
          ]
        : []),
      { key: "effect", label: "Effect on growth", decimals: 5 },
    ],
    rows: byYear.flatMap((y) =>
      y.points
        .filter((p) => !p.missing)
        .map((p) => ({
          label: y.label,
          group: String(p.group),
          baseline: cell(p.baseline, p.baselineWithheld),
          reform: cell(p.reform, p.reformWithheld),
          effect: cell(p.effect, p.effectWithheld),
        })),
    ),
    notes: [
      anyWithheld && "withheld: the figure rests on too few survey households to publish",
      points.some((p) => p.effectIsRatio) &&
        "Where growth under current law is not available, the effect is the change in the growth factor, within a few hundredths of a percentage point of the difference in growth",
      !withBaseline && "Growth under current law is not available here, so this file has the effect on growth alone",
      withBaseline && byYear.some((y) => !y.hasBaseline) && "not available: the forecast has no growth under current law for that year",
      "These figures do not add up across policies",
      ...notes,
    ].filter(Boolean),
  });
}
