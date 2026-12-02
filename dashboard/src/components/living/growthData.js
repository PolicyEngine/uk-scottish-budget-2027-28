// Growth across the distribution with the policies: results.json's
// growth_effect, one row per policy (or the package), year, basis and
// income decile, its `value` the change the policy makes to that decile's
// real income growth on the year before, as a fraction (0.004 is 0.4
// percentage points). The current-law outlook (outlook.json's
// income_growth_by_decile) gives growth under current law, g, for the same
// year, basis and decile; growth with the policies is
// (1 + g) * (1 + value) - 1. Without the outlook the card shows the effect
// alone.
//
// The table does not add up across policies, so the card reads one set of
// rows (utils/selectionRun.js). A row held back by the disclosure rules has
// its value null and `withheld` set: it reads "withheld" everywhere, never
// a figure or 0. Growth with the policies is withheld wherever either of
// the two figures it is made from is, so neither can be worked back out.
import { buildChartCsv } from "../../utils/chartCsv";
import { basisLabel } from "../poverty/povertyData";

export const WITHHELD = "withheld";
export const DECILES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const MINUS = "−";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** "after housing costs" or "before housing costs". */
export const basisWords = (basis) => basisLabel(basis).toLowerCase();

/** A figure with its sign and a true minus; one that rounds to zero has no sign. */
function signed(value, decimals, unit) {
  const text = Math.abs(value).toFixed(decimals);
  const sign = Number(text) === 0 ? "" : value < 0 ? MINUS : "+";
  return `${sign}${text}${unit}`;
}

/** Real growth as a signed percentage to two decimals: 0.0123 is "+1.23%". */
export const formatGrowth = (fraction) => signed(fraction * 100, 2, "%");

/** An effect on growth in percentage points to two decimals: 0.004 is "+0.40 points". */
export const formatEffect = (fraction) => signed(fraction * 100, 2, " points");

/**
 * Growth under current law for one year and basis, from the outlook file:
 * a Map of decile to {value, withheld}. Null when the file is not loaded or
 * has no figure for that year and basis (its first year has no year before).
 */
export function currentLawGrowth(outlook, year, basis) {
  const cells = (outlook?.income_growth_by_decile ?? []).filter((c) => c.year === year && c.basis === basis);
  if (!cells.length) return null;
  return new Map(
    cells.map((c) => {
      const withheld = Boolean(c.withheld) || !isNumber(c.value);
      return [c.decile, { value: withheld ? null : c.value, withheld }];
    }),
  );
}

/**
 * One point per income decile for a year and basis, from one set of rows
 * (a policy's own, or the package's):
 * {decile, missing, effect, effectWithheld, baseline, baselineWithheld,
 * reform, reformWithheld}, every figure a fraction or null. `missing`: the
 * set has no row for the decile. `baseline` is growth under current law
 * and `reform` growth with the policies; both null without `currentLaw`.
 *
 * @param {Array<Object>} rows - One measure_id's rows of growth_effect
 * @param {Map<number, {value: number|null, withheld: boolean}>|null} [currentLaw] - currentLawGrowth
 */
export function growthPoints(rows, year, basis, currentLaw = null) {
  return DECILES.map((decile) => {
    const row = (rows ?? []).find((r) => r.year === year && r.basis === basis && r.decile === decile);
    const base = currentLaw?.get(decile);
    const effectWithheld = Boolean(row) && (Boolean(row.withheld) || !isNumber(row.value));
    const effect = row && !effectWithheld ? row.value : null;
    const baselineWithheld = Boolean(base?.withheld);
    const baseline = base && !base.withheld ? base.value : null;
    return {
      decile,
      missing: !row,
      effect,
      effectWithheld,
      baseline,
      baselineWithheld,
      reform: effect !== null && baseline !== null ? (1 + baseline) * (1 + effect) - 1 : null,
      reformWithheld: Boolean(row) && Boolean(base) && (effectWithheld || baselineWithheld),
    };
  });
}

// An effect this small rounds to 0.00 percentage points: "almost unchanged"
const MOVES = 0.00005;

/** "1, 3 and 5": deciles in words. */
export function decileWords(deciles) {
  const parts = deciles.map(String);
  return parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * The card's sentence: in how many deciles the policies raise and lower
 * real income growth, never one decile's figure. Withheld deciles are
 * counted, never put into words as figures. Null when the year has no row.
 *
 * @param {{yearLabel: string, basis: string, plural?: boolean}} options -
 *   `plural`: all the policies together (true) or one policy (false)
 */
export function growthSentence(points, { yearLabel, basis, plural = true }) {
  const shown = points.filter((p) => p.effect !== null);
  const held = points.filter((p) => p.effectWithheld).length;
  if (!shown.length) return held ? `In ${yearLabel}, every income decile's figure is withheld.` : null;
  const up = shown.filter((p) => p.effect >= MOVES).length;
  const down = shown.filter((p) => p.effect <= -MOVES).length;
  const who = plural ? "the policies" : "this policy";
  const verb = (base) => (plural ? base : `${base}s`);
  const growth = `real income growth ${basisWords(basis)}`;
  const tail = held ? ` ${held} of the ${points.length} ${held === 1 ? "is" : "are"} withheld.` : "";
  const deciles = `the ${shown.length} income deciles${held ? " shown" : ""}`;
  if (!up && !down) return `In ${yearLabel}, ${who} ${verb("leave")} ${growth} almost unchanged in each of ${deciles}.${tail}`;
  const count = (n) => (n === 0 ? "none" : String(n));
  const [first, second] = up >= down ? [["raise", up], ["lower", down]] : [["lower", down], ["raise", up]];
  return `In ${yearLabel}, ${who} ${verb(first[0])} ${growth} in ${first[1]} of ${deciles} and ${verb(second[0])} it in ${count(second[1])}.${tail}`;
}

/**
 * The CSV of what the card shows: per decile, growth under current law and
 * with the policies (when the outlook gives current law) and the policies'
 * effect, as fractions, with "withheld" written in a withheld cell.
 *
 * @param {{title: string, withBaseline: boolean, withLabel: string}} options
 */
export function growthCsv(points, { title, withBaseline, withLabel }) {
  const cell = (value, withheld) => (withheld ? WITHHELD : value);
  const anyWithheld = points.some((p) => p.effectWithheld || (withBaseline && (p.baselineWithheld || p.reformWithheld)));
  return buildChartCsv({
    title,
    units: withBaseline
      ? "fractions: 0.012 is real growth of 1.2% on the year before; an effect of 0.004 is 0.4 percentage points"
      : "the effect on real income growth on the year before, as a fraction: 0.004 is 0.4 percentage points",
    columns: [
      { key: "decile", label: "Income decile" },
      ...(withBaseline
        ? [
            { key: "baseline", label: "Current law", decimals: 5 },
            { key: "reform", label: withLabel, decimals: 5 },
          ]
        : []),
      { key: "effect", label: "Effect on growth", decimals: 5 },
    ],
    rows: points.map((p) => ({
      decile: String(p.decile),
      baseline: cell(p.baseline, p.baselineWithheld),
      reform: cell(p.reform, p.reformWithheld),
      effect: cell(p.effect, p.effectWithheld),
    })),
    notes: [
      anyWithheld && "withheld: the figure rests on too few survey households to publish",
      !withBaseline && "Growth under current law is not available here, so this file has the effect on growth alone",
      "These figures do not add up across policies",
    ].filter(Boolean),
  });
}
