// The household scatter's data, from results.json's household_scatter and
// meta.scatter_bins. Households are never shown one by one: each row is one
// cell, a band of household net income under current law by a band of
// change in net income, with the weighted households in it to the nearest
// 100. A cell resting on too few survey households is not in the table at
// all (there is no withheld row), so the cells need not cover every
// household: nothing here draws, counts or implies a figure for a cell the
// table does not hold.
//
// The chart is drawn as the Autumn Budget 2026 dashboard draws its own
// (PolicyEngine/uk-autumn-budget-dashboard-2026, src/utils/
// householdScatter.js): the cells as a cloud of about 500 equal dots, each
// standing for about the same number of households, with the change in net
// income across and household income up (panelDots, fitChangeAxis,
// clampToAxis). That file bands every year's households by their income in
// one basis year, so its dots follow a group from year to year; this table
// bands each year on that year's own income, so each year's cells share
// out that year's dots and a dot is not followed across years. When the
// year changes, the dots move from their places in one year to their places
// in the next (identifyDots): a rule of the drawing's own, by colour and
// income band, never one household followed over time.
//
// The cells do not add up across policies. One selected policy reads its own
// rows; every scored policy selected reads the "package" rows (one run of
// them all together); any other selection has no chart.
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";

/** The measure_id of the rows for every scored measure run together. */
export const PACKAGE = "package";

// A cell under the disclosure floor is not in the table: said wherever the
// cells are shown, in the words that fit (dots, table rows, file rows)
const LEFT_OUT = "Groups resting on too few survey households are left out";

/** The card's visible note under the chart, also in its caveats and its image. */
export const LEFT_OUT_NOTE = `${LEFT_OUT}, so the dots do not show every household`;

/** The same note under the table view. */
export const LEFT_OUT_TABLE_NOTE = `${LEFT_OUT}, so the table does not list every household`;

const MINUS = "−";
const amount = (value) =>
  Math.abs(value).toLocaleString("en-GB", {
    minimumFractionDigits: Number.isInteger(value) ? 0 : 2,
    maximumFractionDigits: 2,
  });

/** An amount without its sign: "£1,000". */
export const pounds = (value) => `£${amount(value)}`;

/** An amount with a true minus: "−£1,000". */
export const signedPounds = (value) => `${value < 0 ? MINUS : ""}£${amount(value)}`;

/** A count of households: "12,300". */
export const householdsText = (value) => value.toLocaleString("en-GB");

/**
 * meta.scatter_bins as the card reads it, or null when it is missing or not
 * what the contract gives (a positive band width, a positive start of the
 * open income band, and two or more ascending change edges).
 *
 * @returns {{incomeWidth: number, incomeMax: number, changeEdges: number[]}|null}
 */
export function readBins(bins) {
  if (!bins || typeof bins !== "object") return null;
  const incomeWidth = Number(bins.income_width);
  const incomeMax = Number(bins.income_max);
  const raw = Array.isArray(bins.change_edges) ? bins.change_edges : [];
  const changeEdges = raw.map((edge) => (typeof edge === "number" ? edge : NaN));
  const ascending = changeEdges.every((edge, i) => Number.isFinite(edge) && (i === 0 || edge > changeEdges[i - 1]));
  if (!(incomeWidth > 0) || !(incomeMax > 0) || changeEdges.length < 2 || !ascending) return null;
  return { incomeWidth, incomeMax, changeEdges };
}

/**
 * What a change band is: a "gain" (from £0 up), a "loss" (up to £0) or
 * "none", the band that holds zero.
 */
export function changeKind(lower, upper) {
  if (lower !== null && lower >= 0) return "gain";
  if (upper !== null && upper <= 0) return "loss";
  return "none";
}

/**
 * Every change band, the largest loss first: one open-ended band below the
 * lowest edge, one between each pair of edges, one open-ended band above
 * the highest. `lower` or `upper` is null at an open end, as in the rows.
 *
 * @returns {Array<{index: number, lower: number|null, upper: number|null,
 *   kind: "gain"|"loss"|"none", open: "lower"|"upper"|null}>}
 */
export function changeBands(bins) {
  const edges = bins.changeEdges;
  return [
    { lower: null, upper: edges[0] },
    ...edges.slice(0, -1).map((lower, i) => ({ lower, upper: edges[i + 1] })),
    { lower: edges[edges.length - 1], upper: null },
  ].map((band, index) => ({
    ...band,
    index,
    kind: changeKind(band.lower, band.upper),
    open: band.lower === null ? "lower" : band.upper === null ? "upper" : null,
  }));
}

/** Whether a band is the no-change band: closed, and holding zero. */
export const isNoChange = (band) => band.kind === "none" && band.open === null;

/**
 * A change band in a table or a file: "No change", "−£100 to −£50",
 * "£1,000 or more", "−£1,000 or less".
 */
export function changeBandLabel({ lower, upper }) {
  if (lower === null) return `${signedPounds(upper)} or less`;
  if (upper === null) return `${signedPounds(lower)} or more`;
  if (changeKind(lower, upper) === "none") return "No change";
  return `${signedPounds(lower)} to ${signedPounds(upper)}`;
}

/**
 * A change band as what its households do, for a sentence: "lose £50 to
 * £100 a year", "gain £1,000 or more a year", "see no change".
 */
export function changePhrase({ lower, upper }) {
  const kind = changeKind(lower, upper);
  if (kind === "gain") {
    return upper === null ? `gain ${pounds(lower)} or more a year` : `gain ${pounds(lower)} to ${pounds(upper)} a year`;
  }
  if (kind === "loss") {
    return lower === null ? `lose ${pounds(upper)} or more a year` : `lose ${pounds(upper)} to ${pounds(lower)} a year`;
  }
  if (lower === null || upper === null) return `see a change of ${changeBandLabel({ lower, upper })} a year`;
  return "see no change";
}

/** Whether an income band is the open-ended last one. */
export const isOpenIncome = (lower, bins) => lower >= bins.incomeMax;

/** An income band in words: "£20,000 to £30,000", "£100,000 or more". */
export function incomeBandLabel(lower, bins) {
  if (isOpenIncome(lower, bins)) return `${signedPounds(lower)} or more`;
  return `${signedPounds(lower)} to ${signedPounds(Math.min(lower + bins.incomeWidth, bins.incomeMax))}`;
}

/**
 * Which rows a selection reads. Exactly one policy: its own rows. Every
 * scored policy (each measure with rows in the table) among two or more
 * selected: the package rows. Anything else: none, as the cells do not add
 * up across policies. A table with package rows alone names no scored
 * policy, so `allIds` (every policy the page offers) stands in.
 *
 * @param {Array<Object>} rows - results.json household_scatter
 * @param {string[]} selectedIds
 * @param {string[]} [allIds]
 * @returns {{kind: "measure"|"package", measureId: string} | {kind: "none"}}
 */
export function scatterSelection(rows, selectedIds, allIds = []) {
  const ids = [...new Set(selectedIds ?? [])];
  if (ids.length === 1) return { kind: "measure", measureId: ids[0] };
  const scored = [...new Set((rows ?? []).map((row) => row.measure_id).filter((id) => id && id !== PACKAGE))];
  const every = scored.length > 0 ? scored : allIds;
  if (ids.length > 1 && every.length > 0 && every.every((id) => ids.includes(id))) {
    return { kind: "package", measureId: PACKAGE };
  }
  return { kind: "none" };
}

const edgeOf = (value) => (value === null || value === undefined ? null : typeof value === "number" && Number.isFinite(value) ? value : NaN);

/**
 * One run's rows as cells, every year, each placed in its bands. A row with
 * no count (not a number, or marked withheld: the contract has none) or a
 * count that rounds to nothing is left out, as a cell the table does not
 * hold is: never drawn as zero. Null when a row's bands are not among the
 * bins', since a file that breaks the contract cannot be placed.
 *
 * @returns {Array<{key: string, year: number, income: number, incomeOpen: boolean,
 *   band: number, lower: number|null, upper: number|null,
 *   kind: "gain"|"loss"|"none", open: "lower"|"upper"|null, households: number}>|null}
 */
export function placeCells(rows, bins) {
  const bands = changeBands(bins);
  const cells = [];
  for (const row of rows) {
    const lower = edgeOf(row.change_band);
    const upper = edgeOf(row.change_band_upper);
    const band = bands.find((b) => b.lower === lower && b.upper === upper);
    const income = row.income_band;
    if (!band || typeof income !== "number" || !Number.isFinite(income) || income > bins.incomeMax) return null;
    if (row.withheld || typeof row.households !== "number" || !(row.households > 0)) continue;
    cells.push({
      key: `${row.year}:${income}:${band.index}`,
      year: row.year,
      income,
      incomeOpen: isOpenIncome(income, bins),
      band: band.index,
      lower: band.lower,
      upper: band.upper,
      kind: band.kind,
      open: band.open,
      households: row.households,
    });
  }
  return cells;
}

const INCOME_STEPS = [1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000];

/**
 * The income axis, linear in £: from £0 (or the lowest band, if below it)
 * to one band's width past the start of the open-ended band (the room its
 * dots take), with ticks at a round step up to that start.
 *
 * @returns {{domain: [number, number], ticks: number[]}}
 */
export function incomeAxis(bins, cells) {
  const low = Math.min(0, ...cells.map((cell) => cell.income));
  const span = bins.incomeMax - low;
  const step = INCOME_STEPS.find((candidate) => span / candidate <= 6) ?? INCOME_STEPS[INCOME_STEPS.length - 1];
  const ticks = [];
  for (let k = Math.ceil(low / step - 1e-9); k * step <= bins.incomeMax + 1e-9; k += 1) ticks.push(k * step || 0);
  return { domain: [low, bins.incomeMax + bins.incomeWidth], ticks };
}

/** An income tick, in £ thousands: "20", "0", and "100+" at the start of the open-ended band. */
export function incomeTick(value, bins) {
  return `${value < 0 ? MINUS : ""}${amount(Math.abs(value) / 1000)}${bins && value === bins.incomeMax ? "+" : ""}`;
}

/** A change tick: "−£500", "£0", "£2.5k". */
export function changeTick(value) {
  const size = Math.abs(value);
  return `${value < 0 ? MINUS : ""}${size >= 1000 ? `£${size / 1000}k` : `£${size}`}`;
}

/**
 * Dots in the cloud. The Autumn Budget dashboard's first scatter drew 500
 * households, sampled in proportion to their weight, so each dot stood for
 * about the same number of households; its cloud of groups keeps that
 * density, and so does this one.
 */
export const SCATTER_DOTS = 500;

/** Households each dot stands for: every cell's households over the dots. */
export function householdsPerDot(cells, total = SCATTER_DOTS) {
  return cells.reduce((sum, cell) => sum + cell.households, 0) / total;
}

/**
 * Households a dot stands for, as the card says them: to the nearest 1,000
 * from 1,000 up (as on the Autumn Budget dashboard), and to the nearest
 * 100, 10 or 1 below, never 0.
 */
export function aboutHouseholds(perDot) {
  const step = perDot >= 1000 ? 1000 : perDot >= 100 ? 100 : perDot >= 10 ? 10 : 1;
  return Math.max(step, Math.round(perDot / step) * step);
}

/** The card's one line on how to read the dots, the Autumn Budget card's own. */
export const dotsSentence = (perDot) =>
  `Each dot is about ${householdsText(aboutHouseholds(perDot))} households: right of the line they gain, left they lose.`;

// A small seeded generator (mulberry32), so the dots sit in the same places
// on every render and in every download
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const householdsIn = (cells) => cells.reduce((sum, cell) => sum + cell.households, 0);

/**
 * How many of `total` dots each group gets: in proportion to its households
 * (largest remainder), as a weighted sample of `total` households would
 * give on average. The dots add up to `total` exactly; a group too small
 * for half a dot may get none, as such a sample would mostly miss it.
 *
 * @param {Array<{key: string, households: number}>} groups
 * @returns {number[]} one count per group, in the order given
 */
export function allocateDots(groups, total = SCATTER_DOTS) {
  const households = householdsIn(groups);
  if (!(households > 0)) return groups.map(() => 0);
  const quotas = groups.map((group) => (group.households / households) * total);
  const counts = quotas.map(Math.floor);
  let left = total - counts.reduce((sum, n) => sum + n, 0);
  const order = groups
    .map((group, i) => ({ i, rest: quotas[i] - counts[i], key: group.key }))
    .sort((a, b) => b.rest - a.rest || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const { i } of order) {
    if (left <= 0) break;
    counts[i] += 1;
    left -= 1;
  }
  return counts;
}

/** The cells of each income band, lowest band first, each band's cells from the largest loss to the largest gain. */
function byIncomeBand(cells) {
  const rows = new Map();
  for (const cell of cells) {
    if (!rows.has(cell.income)) rows.set(cell.income, []);
    rows.get(cell.income).push(cell);
  }
  for (const row of rows.values()) row.sort((a, b) => a.band - b.band);
  return [...rows.entries()].sort(([a], [b]) => a - b);
}

/**
 * One year's cells as a cloud of `total` equal dots (the Autumn Budget
 * dashboard's panelDots, with the year's own cells as its basis). Each
 * income band gets its share of the dots by its households (allocateDots).
 * The band's k-th of n dots stands at the (k + ½)/n weighted quantile of
 * the band's changes: it finds the cell holding that quantile, and its
 * place across that cell's change band is set by how far into the cell's
 * households the quantile falls, blended with a fixed jitter of its own.
 * Its income is a fixed place in its band (the open-ended band: within one
 * band's width past its edge). So a dot is never a household: it carries
 * its cell, and its place within the cell is arbitrary.
 *
 * A dot only ever stands in a cell the table holds, on that cell's side of
 * zero: a no-change cell's dots sit on £0. A dot in an open-ended change
 * band has no place in £; it is marked `edge` and drawn at the end of the
 * axis (clampToAxis). A cell much smaller than a dot may get no dot at all:
 * the table view lists every cell.
 *
 * @param {Array<Object>} cells - One year's cells (placeCells)
 * @param {{incomeWidth: number, incomeMax: number}} bins
 * @returns {Array<{key: string, income: number, change: number,
 *   edge: "lower"|"upper"|null, cell: Object}>} in a fixed order
 */
export function panelDots(cells, bins, { total = SCATTER_DOTS } = {}) {
  const rows = byIncomeBand(cells);
  const counts = allocateDots(
    rows.map(([income, row]) => ({ key: String(income), households: householdsIn(row) })),
    total,
  );
  const dots = [];
  rows.forEach(([income, row], index) => {
    const n = counts[index];
    const weight = householdsIn(row);
    const height = isOpenIncome(income, bins) ? bins.incomeWidth : Math.min(bins.incomeWidth, bins.incomeMax - income);
    for (let k = 0; k < n; k += 1) {
      const key = `${income}:${k}`;
      const random = seeded(hash(key));
      const place = income + random() * height;
      const jitter = random();
      const target = ((k + 0.5) / n) * weight;
      let before = 0;
      let cell = row[row.length - 1];
      for (const candidate of row) {
        if (target < before + candidate.households) {
          cell = candidate;
          break;
        }
        before += candidate.households;
      }
      const into = Math.min(1, Math.max(0, (target - before) / cell.households));
      let change = 0;
      if (cell.open) change = cell.open === "upper" ? cell.lower : cell.upper;
      else if (cell.kind !== "none") change = cell.lower + ((into + jitter) / 2) * (cell.upper - cell.lower);
      dots.push({ key, income: place, change, edge: cell.open, cell });
    }
  });
  return dots;
}

// Tick steps the fitted change axis may use, in £
const CHANGE_STEPS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
// Room past the farthest dot on each side, as a share of its reach, so no
// dot is drawn on the axis edge
const CHANGE_PAD = 0.05;
// A side is cut short only when a few far changes would squash the rest:
// its farthest dot is more than CHANGE_CAP_RATIO times the side's
// CHANGE_CAP_QUANTILE percentile. It then stops at that percentile, and the
// dots beyond are drawn as arrows at the edge (clampToAxis).
export const CHANGE_CAP_QUANTILE = 0.98;
const CHANGE_CAP_RATIO = 2;
// Fewer dots than this on a side: always show them all
const CHANGE_CAP_MIN_DOTS = 20;

/**
 * The widest change axis, in £: the lowest and the highest change edge of
 * the bins, past which the bands are open-ended.
 */
export const changeLimits = (bins) => [Math.min(0, bins.changeEdges[0]), Math.max(0, bins.changeEdges[bins.changeEdges.length - 1])];

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
}

/** How far one side of the axis reaches: from its dots' sizes, ascending, and never past `limit`. */
function sideReach(sizes, limit) {
  if (sizes.length === 0) return { reach: 0, capped: false };
  const farthest = sizes[sizes.length - 1];
  const percentile = quantile(sizes, CHANGE_CAP_QUANTILE);
  const squashed = sizes.length >= CHANGE_CAP_MIN_DOTS && percentile > 0 && farthest > CHANGE_CAP_RATIO * percentile;
  const reach = Math.min(squashed ? percentile : farthest, limit);
  return { reach, capped: farthest > reach };
}

/**
 * The change axis fitted to the dots (the Autumn Budget dashboard's
 * fitChangeAxis): each side reaches past its farthest dot by a little room
 * (CHANGE_PAD), always including £0, rounded out to a tick step chosen for
 * about four to six ticks, and never wider than the bins' outer edges. Only
 * when a few far changes would squash the rest does a side stop short, at
 * the 98th percentile of that side's dots; clampToAxis then draws the dots
 * beyond (and those in the open-ended bands) as arrows at the edge. A side
 * with no dots gets half a step of room, so dots at zero are not cut.
 *
 * @param {Array<{change: number, edge: "lower"|"upper"|null}>} dots
 * @param {{changeEdges: number[]}} bins
 * @returns {{domain: [number, number], ticks: number[], capped: {low: boolean, high: boolean}}}
 */
export function fitChangeAxis(dots, bins) {
  const [lowLimit, highLimit] = changeLimits(bins);
  const finite = dots.filter((dot) => !dot.edge).map((dot) => dot.change);
  const ascending = (a, b) => a - b;
  const low = sideReach(finite.filter((change) => change < 0).map((change) => -change).sort(ascending), -lowLimit);
  const high = sideReach(finite.filter((change) => change > 0).sort(ascending), highLimit);
  const lowEdge = dots.some((dot) => dot.edge === "lower");
  const highEdge = dots.some((dot) => dot.edge === "upper");
  // An open-ended band's dots lie past the last edge: with no other dots on
  // that side, the side reaches its limit
  const lowReach = lowEdge && low.reach === 0 ? -lowLimit : low.reach;
  const highReach = highEdge && high.reach === 0 ? highLimit : high.reach;
  const lowData = -Math.min(lowReach * (1 + CHANGE_PAD), -lowLimit);
  const highData = Math.min(highReach * (1 + CHANGE_PAD), highLimit);
  const range = Math.max(highData - lowData, CHANGE_STEPS[0]);
  const step = CHANGE_STEPS.find((candidate) => range / candidate <= 5) ?? CHANGE_STEPS[CHANGE_STEPS.length - 1];
  const lowEnd = Math.max(lowLimit, Math.floor(lowData / step) * step);
  const highEnd = Math.min(highLimit, Math.ceil(highData / step) * step);
  const ticks = [];
  for (let k = Math.ceil(lowEnd / step - 1e-9); k * step <= highEnd + 1e-9; k += 1) ticks.push(k * step || 0);
  return {
    domain: [lowEnd === 0 ? -step / 2 : lowEnd, highEnd === 0 ? step / 2 : highEnd],
    ticks,
    capped: { low: low.capped || lowEdge, high: high.capped || highEdge },
  };
}

/**
 * The change axis for one run, fitted once across all its years: the dots
 * of every year (each placed as panelDots places them) pooled, then
 * fitChangeAxis. Kept while the year changes, so the years read on one scale.
 *
 * @param {Array<Array<Object>>} yearCells - Each year's cells
 */
export function fitChangeAxisAcrossYears(yearCells, bins) {
  return fitChangeAxis(
    yearCells.flatMap((cells) => panelDots(cells, bins)),
    bins,
  );
}

/**
 * Dots beyond the fitted axis, and dots in the open-ended change bands,
 * placed at the axis edge and marked `clamped` ("low" or "high": drawn as
 * an arrow pointing out, and said so in the tooltip), so every dot stays
 * on the plot without one far change setting the scale for all. Every
 * other dot sits inside the axis.
 */
export function clampToAxis(dots, [low, high]) {
  return dots.map((dot) => {
    if (dot.edge === "lower" || (!dot.edge && dot.change < low)) return { ...dot, clamped: "low", change: low };
    if (dot.edge === "upper" || (!dot.edge && dot.change > high)) return { ...dot, clamped: "high", change: high };
    return dot;
  });
}

// A band's dots are drawn loss first, then no change, then gain, as
// panelDots draws them (the change bands in order)
const KIND_ORDER = { loss: 0, none: 1, gain: 2 };

/**
 * Each dot's identity across the years of one run, so that when the year
 * changes a dot can move from its place in one year to its place in the
 * next instead of jumping. Within each colour (gain, loss, no change) and
 * income band, the dots are put in order out from the £0 line (by how far
 * from £0 each is drawn, then up the band), and the k-th dot of that colour
 * in that band is the k-th in every year: its `id` is "gain:20000:3". So a
 * dot keeps its colour and its income band: it moves up or down only within
 * the band, and sideways as far as that colour's changes there move. Where
 * a band has more dots of a colour in one year than in the other, the dots
 * past the last one they share fade in or out. The identity belongs to the
 * drawing: a dot stands for a group's place, never for one household
 * followed from year to year.
 *
 * The dots come back in drawing order (drawingOrder), each with its `id`
 * and `rank`. The groups are drawn in panelDots' order, and dots of one
 * colour in one band look alike whichever is drawn on top, so the picture
 * is panelDots' own.
 *
 * @param {Array<{change: number, income: number, cell: {kind: string, income: number}}>} dots -
 *   One year's dots, placed on the change axis (clampToAxis)
 * @returns {Array<Object>}
 */
export function identifyDots(dots) {
  const groups = new Map();
  for (const dot of dots) {
    const { kind, income } = dot.cell;
    const group = `${kind}:${income}`;
    if (!groups.has(group)) groups.set(group, { kind, income, dots: [] });
    groups.get(group).dots.push(dot);
  }
  return [...groups.values()]
    .sort((a, b) => a.income - b.income || KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    .flatMap(({ kind, income, dots: members }) =>
      [...members]
        .sort((a, b) => Math.abs(a.change) - Math.abs(b.change) || a.income - b.income)
        .map((dot, rank) => ({ ...dot, id: `${kind}:${income}:${rank}`, rank })),
    );
}

/**
 * The order dots are drawn in (identifyDots): by income band, then loss, no
 * change and gain, then rank. One order for every year, so the dots two
 * years share keep their order and are never moved in the page.
 */
export const drawingOrder = (a, b) =>
  a.cell.income - b.cell.income || KIND_ORDER[a.cell.kind] - KIND_ORDER[b.cell.kind] || a.rank - b.rank;

/**
 * What the card shows for the band's selection and year.
 *
 * - "not-available": the file has no household_scatter key, or it cannot be
 *   read against meta.scatter_bins (an older file, or one off the contract);
 * - "pending": the table is an empty list (the model has not run);
 * - "notice": rows, but none for this selection or year. `reason` is
 *   "empty" (no policy selected), "selection" (some but not all policies)
 *   or "no-rows";
 * - "cells": the year's cells (the table view and the file list every one),
 *   the dots drawn for them (each with its identity across the run's
 *   years, identifyDots) and the households each dot stands for, with
 *   what stays the same across the run's years: the income axis and the
 *   change axis.
 *
 * @param {Object} options
 * @param {Array<Object>|undefined} options.rows - results.json household_scatter
 * @param {Object|undefined} options.bins - results.json meta.scatter_bins
 * @param {string[]} options.selectedIds
 * @param {string[]} [options.allIds] - Every policy the page offers
 * @param {number} options.year
 */
export function scatterView({ rows, bins, selectedIds, allIds = [], year }) {
  if (!Array.isArray(rows)) return { kind: "not-available" };
  if (rows.length === 0) return { kind: "pending" };
  const read = readBins(bins);
  if (!read) return { kind: "not-available" };
  const choice = scatterSelection(rows, selectedIds, allIds);
  if (choice.kind === "none") return { kind: "notice", reason: (selectedIds ?? []).length === 0 ? "empty" : "selection" };
  const all = placeCells(
    rows.filter((row) => row.measure_id === choice.measureId),
    read,
  );
  if (!all) return { kind: "not-available" };
  const cells = all.filter((cell) => cell.year === year);
  if (cells.length === 0) return { kind: "notice", reason: "no-rows", run: choice.kind };
  const years = [...new Set(all.map((cell) => cell.year))];
  const changeAxis = fitChangeAxisAcrossYears(
    years.map((each) => all.filter((cell) => cell.year === each)),
    read,
  );
  return {
    kind: "cells",
    run: choice.kind,
    measureId: choice.measureId,
    cells,
    bins: read,
    axis: incomeAxis(read, all),
    changeAxis,
    dots: identifyDots(clampToAxis(panelDots(cells, read), changeAxis.domain)),
    perDot: householdsPerDot(cells),
  };
}

/**
 * The shares of the households shown that gain, lose and see no change
 * (each 0 to 1), with their number. Null with nothing shown. Only the
 * table's own cells are counted, so these are shares of the households
 * shown, never of every household.
 */
export function scatterShares(cells) {
  const sum = (kind) => cells.filter((cell) => cell.kind === kind).reduce((total, cell) => total + cell.households, 0);
  const [gain, lose, none] = [sum("gain"), sum("loss"), sum("none")];
  const total = gain + lose + none;
  if (!(total > 0)) return null;
  return { total, gain: gain / total, lose: lose / total, none: none / total };
}

const shareText = (share) => (share < 0.005 ? "under 1%" : share > 0.995 && share < 1 ? "over 99%" : `${Math.round(share * 100)}%`);

/**
 * The card's one plain sentence: "Of the households shown, 12% gain, 5%
 * lose and 83% see no change." Null with nothing shown.
 */
export function scatterSentence(cells) {
  const shares = scatterShares(cells);
  if (!shares) return null;
  const parts = [
    ["gain", shares.gain],
    ["lose", shares.lose],
    ["see no change", shares.none],
  ].filter(([, share]) => share > 0);
  if (parts.length === 1) return `All the households shown ${parts[0][0]}.`;
  const texts = parts.map(([verb, share]) => `${shareText(share)} ${verb}`);
  return `Of the households shown, ${texts.slice(0, -1).join(", ")} and ${texts[texts.length - 1]}.`;
}

/**
 * A dot's tooltip, its group in one sentence: "About 12,300 households
 * with income of £20,000 to £30,000 lose £50 to £100 a year."
 */
export function cellSentence(cell, bins) {
  return `About ${householdsText(cell.households)} households with income of ${incomeBandLabel(cell.income, bins)} ${changePhrase(cell)}.`;
}

/** The cells in reading order: by income band, then from the largest loss to the largest gain. */
export const sortedCells = (cells) => [...cells].sort((a, b) => a.income - b.income || a.band - b.band);

const OPEN_END = "open-ended";

/**
 * The CSV of what the chart plots: one row per group shown, its two bands
 * in words and as edges, and its households. A group the table leaves out
 * has no row (never a 0 or a blank count); an open-ended band's missing
 * edge reads "open-ended".
 *
 * @param {Array<Object>} cells - The year's cells (scatterView)
 * @param {{year: number, bins: ReturnType<typeof readBins>, run: "measure"|"package"}} options
 */
export function scatterCsv(cells, { year, bins, run }) {
  return buildChartCsv({
    title: `Household income impacts, ${fiscalYear(year)}`,
    units:
      "£ a year (bands of household net income under current law, and of the change in it); households (weighted, to the nearest 100)",
    columns: [
      { key: "incomeLabel", label: "Income band, current law" },
      { key: "changeLabel", label: "Change band" },
      { key: "incomeFrom", label: "Income from (£)", decimals: 2 },
      { key: "incomeTo", label: "Income to (£)", decimals: 2 },
      { key: "changeFrom", label: "Change from (£)", decimals: 2 },
      { key: "changeTo", label: "Change to (£)", decimals: 2 },
      { key: "households", label: "Households", decimals: 0 },
    ],
    rows: sortedCells(cells).map((cell) => ({
      incomeLabel: incomeBandLabel(cell.income, bins),
      changeLabel: changeBandLabel(cell),
      incomeFrom: cell.income,
      incomeTo: cell.incomeOpen ? OPEN_END : Math.min(cell.income + bins.incomeWidth, bins.incomeMax),
      changeFrom: cell.lower === null ? OPEN_END : cell.lower,
      changeTo: cell.upper === null ? OPEN_END : cell.upper,
      households: cell.households,
    })),
    notes: [
      run === "package" ? "Every policy together, in one run" : "One policy on its own",
      `${LEFT_OUT}, so these rows do not list every household`,
      "The groups do not add up across policies",
    ],
  });
}
