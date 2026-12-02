// The household scatter's data, from results.json's household_scatter and
// meta.scatter_bins. Households are never shown one by one: each row is one
// cell, a band of household net income under current law by a band of
// change in net income, with the weighted households in it to the nearest
// 100. A cell resting on too few survey households is not in the table at
// all (there is no withheld row), so the cells need not cover every
// household: nothing here draws, counts or implies a figure for a cell the
// table does not hold.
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
 * Where a cell sits on the income axis, in £: the middle of its band; the
 * open-ended band half a band's width past its edge.
 */
export const incomeMiddle = (lower, bins) => Math.min(lower, bins.incomeMax) + bins.incomeWidth / 2;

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
 *   x: number, band: number, lower: number|null, upper: number|null,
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
      x: incomeMiddle(income, bins),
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

/**
 * The change bands the plot gives a row to: from the lowest to the highest
 * band that holds a cell (in any year of the run, so the rows stay put as
 * the year changes), and always the no-change band with one band either
 * side of it.
 */
export function shownBands(bands, cells) {
  if (cells.length === 0) return bands;
  const used = cells.map((cell) => cell.band);
  let low = Math.min(...used);
  let high = Math.max(...used);
  const zero = bands.findIndex(isNoChange);
  if (zero >= 0) {
    low = Math.min(low, zero - 1);
    high = Math.max(high, zero + 1);
  }
  return bands.slice(Math.max(0, low), Math.min(bands.length - 1, high) + 1);
}

const INCOME_STEPS = [1000, 2000, 5000, 10000, 20000, 25000, 50000, 100000, 200000, 250000, 500000];

/**
 * The income axis, linear in £: from £0 (or the lowest band, if below it)
 * to one band's width past the start of the open-ended band, with ticks at
 * a round step up to that start.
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

/** An income tick: "£20k", "£0", and "£100k+" at the start of the open-ended band. */
export function incomeTick(value, bins) {
  const size = Math.abs(value);
  const text = size >= 1000 && size % 1000 === 0 ? `£${amount(size / 1000)}k` : `£${amount(size)}`;
  return `${value < 0 ? MINUS : ""}${text}${bins && value === bins.incomeMax ? "+" : ""}`;
}

// Below this row height (px) a label at every edge would touch its neighbour
const EDGE_LABEL_HEIGHT = 14;
// Room a row needs for a label at its middle between the labels at its edges
const MIDDLE_LABEL_HEIGHT = 26;

/**
 * The change axis's labels, for rows of `rowHeight` px. The plot gives each
 * band one row of the same height, so the axis is not linear in £: the
 * label between two rows is the edge they share. The no-change row reads
 * "£0" at its middle, in place of its own edges when they are within £1 of
 * zero; an open-ended row reads "or more" or "or less". `at` counts rows
 * from the foot of the plot (1.5 is the middle of the second row).
 *
 * @param {ReturnType<typeof changeBands>} bands - The rows, lowest first
 * @returns {Array<{at: number, text: string, type: "edge"|"zero"|"open"}>}
 */
export function changeAxisLabels(bands, rowHeight) {
  const labels = [];
  const count = bands.length;
  const zero = bands.findIndex(isNoChange);
  const zeroBand = zero >= 0 ? bands[zero] : null;
  const hidden = (edge) => Boolean(zeroBand) && (edge === zeroBand.lower || edge === zeroBand.upper) && Math.abs(edge) <= 1;
  const every = Math.max(1, Math.ceil(EDGE_LABEL_HEIGHT / rowHeight));
  // Counted out from the no-change row, so the edges nearest it keep their labels
  const kept = (i) => (zero < 0 ? i % every === 0 : i <= zero ? (zero - i) % every === 0 : (i - zero - 1) % every === 0);
  for (let i = 0; i <= count; i += 1) {
    const edge = i < count ? bands[i].lower : bands[count - 1].upper;
    if (edge === null || hidden(edge) || !kept(i)) continue;
    labels.push({ at: i, text: signedPounds(edge), type: "edge" });
  }
  bands.forEach((band, i) => {
    if (isNoChange(band)) {
      const edgesHidden = hidden(band.lower) && hidden(band.upper);
      if (edgesHidden || rowHeight >= MIDDLE_LABEL_HEIGHT) labels.push({ at: i + 0.5, text: "£0", type: "zero" });
    } else if (band.open && rowHeight >= MIDDLE_LABEL_HEIGHT) {
      labels.push({ at: i + 0.5, text: band.open === "upper" ? "or more" : "or less", type: "open" });
    }
  });
  return labels;
}

/**
 * A dot's radius in px: its area in proportion to its households, the
 * largest group of the run at `maxRadius`, and never under `minRadius`, so
 * a small group can still be seen and pointed at.
 */
export function dotRadius(households, maxHouseholds, maxRadius, minRadius = 2) {
  if (!(households > 0) || !(maxHouseholds > 0)) return 0;
  return Math.max(Math.min(minRadius, maxRadius), maxRadius * Math.sqrt(Math.min(1, households / maxHouseholds)));
}

/**
 * What the card shows for the band's selection and year.
 *
 * - "not-available": the file has no household_scatter key, or it cannot be
 *   read against meta.scatter_bins (an older file, or one off the contract);
 * - "pending": the table is an empty list (the model has not run);
 * - "notice": rows, but none for this selection or year. `reason` is
 *   "empty" (no policy selected), "selection" (some but not all policies)
 *   or "no-rows";
 * - "cells": the year's cells, with what stays the same across the run's
 *   years: the rows of the change axis, the income axis and the largest
 *   group (so a dot's size compares between years).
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
  return {
    kind: "cells",
    run: choice.kind,
    measureId: choice.measureId,
    cells,
    bins: read,
    bands: shownBands(changeBands(read), all),
    axis: incomeAxis(read, all),
    maxHouseholds: Math.max(...all.map((cell) => cell.households)),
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
 * A dot's tooltip: "About 12,300 households with income of £20,000 to
 * £30,000 lose £50 to £100 a year."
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
