/**
 * Where a household sits among people in Scotland by income, before and
 * after the measures (results.json income_distribution), ported from the
 * Autumn Budget 2026 dashboard's utils/incomePosition.js.
 *
 * The table holds percentiles (1st to 99th) of equivalised household net
 * income: household net income divided by the modified OECD scale,
 * counting people, not households. It has two curves a year: "baseline",
 * everyone's income under current law, and "reform", everyone's income
 * with every measure together. A household's position before is read off
 * the baseline curve and its position after off the reform curve, since
 * everyone else's income changes too. The Autumn Budget dashboard has a
 * curve for each measure and package a reader can select; here there is
 * one set of measures, so a curve is found by year and side alone.
 */

export const LOWEST_PERCENTILE = 1;
export const HIGHEST_PERCENTILE = 99;

// The HBAI modified OECD scale (BHC), as policyengine-uk's
// household_equivalisation_bhc: 0.67 for the first adult, 0.33 for each
// other adult and each child aged 14 or over, 0.2 for each child under 14.
// A child of 14 or over weighs the same whether HBAI counts them as a
// dependent child or an adult, so the scale needs only ages.
export const EQUIVALENCE = { firstAdult: 0.67, otherAdult: 0.33, olderChild: 0.33, youngChild: 0.2, childAge: 14 };

/**
 * The equivalence factor of a household's people: how many adults, and
 * the children by age ({ adults, childAges }). Null when the people are
 * not known (a file or service from before they were published).
 */
export function equivalenceFactor(people) {
  if (!(people?.adults >= 1)) return null;
  return (
    EQUIVALENCE.firstAdult +
    (people.adults - 1) * EQUIVALENCE.otherAdult +
    (people.childAges ?? []).reduce(
      (sum, age) => sum + (Number(age) < EQUIVALENCE.childAge ? EQUIVALENCE.youngChild : EQUIVALENCE.olderChild),
      0,
    )
  );
}

/**
 * One curve from results.json's income_distribution, sorted by
 * percentile: [{ percentile, income }], the income from the row's `value`.
 * Empty when the file has none (the table may be missing). A percentile
 * resting on too few survey households is left out of the table, so some
 * may be missing.
 */
export function curveOf(rows, { year, side }) {
  return (rows ?? [])
    .filter((row) => row.year === year && row.side === side && Number.isFinite(row.value))
    .map(({ percentile, value }) => ({ percentile, income: value }))
    .sort((a, b) => a.percentile - b.percentile);
}

/**
 * Where an income sits on a curve: { percentile, below, above }. Linear
 * between published points; below the lowest point `below` is true (and
 * percentile is null), above the highest `above` is.
 */
export function percentileOn(curve, income) {
  if (!curve.length || !Number.isFinite(income)) return { percentile: null, below: false, above: false };
  const first = curve[0];
  const last = curve[curve.length - 1];
  if (income < first.income) return { percentile: null, below: true, above: false, edge: first.percentile };
  if (income > last.income) return { percentile: null, below: false, above: true, edge: last.percentile };
  for (let i = 0; i < curve.length - 1; i += 1) {
    const a = curve[i];
    const b = curve[i + 1];
    if (income <= b.income) {
      const span = b.income - a.income;
      const t = span > 0 ? (income - a.income) / span : 0;
      return { percentile: a.percentile + t * (b.percentile - a.percentile), below: false, above: false };
    }
  }
  return { percentile: last.percentile, below: false, above: false };
}

/** The income at a percentile on a curve, linear between points. */
export function incomeAt(curve, percentile) {
  if (!curve.length) return null;
  if (percentile <= curve[0].percentile) return curve[0].income;
  for (let i = 0; i < curve.length - 1; i += 1) {
    const a = curve[i];
    const b = curve[i + 1];
    if (percentile <= b.percentile) {
      const t = (percentile - a.percentile) / (b.percentile - a.percentile || 1);
      return a.income + t * (b.income - a.income);
    }
  }
  return curve[curve.length - 1].income;
}

/** "47th", "1st", "22nd", "13th" */
export function ordinal(n) {
  const v = Math.round(n);
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  return `${v}${{ 1: "st", 2: "nd", 3: "rd" }[v % 10] ?? "th"}`;
}

/** How a position reads: "the 47th percentile", "the bottom 5%", "the top 5%". */
export function describePosition(position) {
  if (position.below) return `the bottom ${position.edge ?? LOWEST_PERCENTILE}%`;
  if (position.above) return `the top ${100 - (position.edge ?? HIGHEST_PERCENTILE)}%`;
  if (position.percentile === null) return null;
  return `the ${ordinal(position.percentile)} percentile`;
}

/**
 * The household's position before and after: its equivalised net income
 * each side, where that sits on each side's own curve, and the change in
 * whole percentiles (null when either side is off the published range).
 * Null when the household's people are not known.
 *
 * @param {Object} params
 * @param {{before: number, after: number}} params.net - Household net income, £ a year
 * @param {{adults: number, childAges: number[]}|null} params.people
 * @param {Array} params.before - The baseline curve (curveOf)
 * @param {Array} params.after - The reform curve
 */
export function householdPosition({ net, people, before, after }) {
  const factor = equivalenceFactor(people);
  if (factor === null) return null;
  const incomeBefore = Number(net?.before) / factor;
  const incomeAfter = Number(net?.after) / factor;
  const posBefore = percentileOn(before, incomeBefore);
  const posAfter = percentileOn(after, incomeAfter);
  const inRange = posBefore.percentile !== null && posAfter.percentile !== null;
  const pointChange = inRange ? Math.round(posAfter.percentile) - Math.round(posBefore.percentile) : null;
  const sameLabel = describePosition(posBefore) === describePosition(posAfter);
  return {
    factor,
    incomeBefore,
    incomeAfter,
    change: incomeAfter - incomeBefore,
    before: posBefore,
    after: posAfter,
    pointChange,
    // Exact change in percentiles, unrounded, for the close-up
    exactChange: inRange ? posAfter.percentile - posBefore.percentile : null,
    unchanged: sameLabel,
  };
}

/**
 * The share of people (0 to 1) with an income in each band [edges[i],
 * edges[i+1]), from a curve: the difference of the percentiles at the two
 * edges, linear between published points. Edges must lie within the
 * curve's range.
 */
export function bandShares(curve, edges) {
  const at = (income) => percentileOn(curve, income).percentile;
  const shares = [];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const lo = at(edges[i]);
    const hi = at(edges[i + 1]);
    shares.push(lo === null || hi === null ? 0 : Math.max(0, hi - lo) / 100);
  }
  return shares;
}

/** Band edges of a round width inside a curve's published range. */
export function bandEdges(curve, width) {
  const first = Math.ceil(curve[0].income / width) * width;
  const last = Math.floor(curve[curve.length - 1].income / width) * width;
  const edges = [];
  for (let edge = first; edge <= last; edge += width) edges.push(edge);
  return edges;
}

/** Decile (1 to 10) of a position: from its percentile, or the end it is off. */
export function decileOf(position) {
  if (position.below) return 1;
  if (position.above) return 10;
  if (position.percentile === null) return null;
  return Math.min(10, Math.floor(position.percentile / 10) + 1);
}
