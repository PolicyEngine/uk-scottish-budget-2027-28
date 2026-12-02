// The Pre-measures forecast's current-law outlook: incomes and poverty in
// Scotland under current law, before any Budget measure, from
// public/data/outlook.json (written by `scottish-budget outlook`; its format
// is in docs/RESULTS_SCHEMA.md, The current-law outlook). Six tables, each cell {year, basis or
// measure, group or decile, value, survey_households}, a withheld cell's
// value null with a `withheld` reason. The file is made once on the final
// baseline (before the day on the OBR forecast, or on 3 December if the runs
// move to the Commission's) and may not exist yet: the page then keeps its
// placeholders.

import { useEffect, useState } from "react";
import { basePath } from "../../lib/basePath.json";
import { buildChartCsv, CSV_SOURCE } from "../../utils/chartCsv";
import { TENTHS, listOf, ordinal } from "../living/growthGroups";

export const OUTLOOK_URL = `${basePath}/data/outlook.json`;

// Once per page: every view that asks shares the one request
let loading = null;

function loadOutlook() {
  if (!loading) {
    loading = fetch(OUTLOOK_URL)
      .then((response) => (response.ok ? response.json() : null))
      .then((doc) => (doc && Array.isArray(doc.median_income) ? doc : null))
      .catch(() => null);
  }
  return loading;
}

// The test runner has no file to fetch: the views get the file as a prop there
const TESTING = typeof process !== "undefined" && Boolean(process.env?.VITEST);

/**
 * The outlook file, fetched once: {status: "loading" | "ready" | "missing",
 * doc}. A missing or unreadable file is "missing", never an error on the
 * page.
 */
export function useOutlook(enabled = true) {
  const [state, setState] = useState({ status: TESTING ? "missing" : "loading", doc: null });
  useEffect(() => {
    if (!enabled || TESTING) return undefined;
    let live = true;
    loadOutlook().then((doc) => {
      if (live) setState({ status: doc ? "ready" : "missing", doc });
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return state;
}

export const WITHHELD = "withheld";
const MINUS = "−";
const isValue = (value) => typeof value === "number" && Number.isFinite(value);

/** £38,369; "—" without one. */
export const formatGbp = (value) => (isValue(value) ? `£${Math.round(value).toLocaleString("en-GB")}` : "—");
/** A share as a percentage to one decimal place: 0.25 is "25.0%". */
export const formatShare = (value) => (isValue(value) ? `${(value * 100).toFixed(1)}%` : "—");
/** A change as a signed percentage: 0.012 is "+1.2%", and a rounded zero has no sign. */
export function formatChange(value) {
  if (!isValue(value)) return "—";
  const text = Math.abs(value * 100).toFixed(1);
  if (Number(text) === 0) return "0.0%";
  return `${value < 0 ? MINUS : "+"}${text}%`;
}
/** A Gini coefficient to three decimal places. */
export const formatGini = (value) => (isValue(value) ? value.toFixed(3) : "—");
/** People, in thousands: 1,020 thousand is "1,020,000". */
export const formatPeople = (value) => (isValue(value) ? `${(Math.round(value) * 1000).toLocaleString("en-GB")}` : "—");

/** The file's years: [{year, label}]. */
export const outlookYears = (doc) => doc?.meta?.years ?? [];

/**
 * One row per year for a set of lines, each line a cell picked by `match`
 * from `table`, or from its own (`line.table`: the UK's lines beside
 * Scotland's): {year, label, [key]: value or null, withheld: [keys]}.
 * A year no line covers is left out.
 */
export function lineRows(doc, table, lines) {
  return outlookYears(doc)
    .map(({ year, label }) => {
      const row = { year, label, withheld: [] };
      for (const line of lines) {
        const cell = (doc?.[line.table ?? table] ?? []).find((c) => c.year === year && Object.entries(line.match).every(([k, v]) => c[k] === v));
        // A withheld cell is never drawn or quoted, whatever value it carries
        const held = Boolean(cell && (cell.withheld || !isValue(cell.value)));
        row[line.key] = cell && !held ? cell.value : null;
        if (held) row.withheld.push(line.key);
        if (line.extra) {
          const other = (doc?.[line.extra.table] ?? []).find((c) => c.year === year && Object.entries(line.match).every(([k, v]) => c[k] === v));
          const otherHeld = Boolean(other && (other.withheld || !isValue(other.value)));
          row[`${line.key}__extra`] = other && !otherHeld ? other.value : null;
          if (otherHeld || held) row.withheld.push(`${line.key}__extra`);
        }
      }
      return row;
    })
    .filter((row) => lines.some((line) => row[line.key] !== null || row.withheld.includes(line.key)));
}

/** "Children, 2026-27" for each withheld point, in year order; a withheld count beside a shown rate is named apart. */
export function withheldPoints(rows, lines) {
  return rows.flatMap((row) =>
    lines.flatMap((line) => [
      row.withheld.includes(line.key) ? `${line.label}, ${row.label}` : null,
      line.extra && row.withheld.includes(`${line.key}__extra`) && !row.withheld.includes(line.key)
        ? `${line.label} (${line.extra.label}), ${row.label}`
        : null,
    ]).filter(Boolean),
  );
}

/**
 * The file's figures for one year's cluster of the growth chart: {group, value or null, withheld} for a
 * year and basis, one per income group. `groups` is the grouping (living/growthGroups.js): tenths read
 * income_growth_by_decile, fifths income_growth_by_quintile.
 */
export function decileRows(doc, year, basis, groups = TENTHS) {
  const cells = (doc?.[groups.outlookTable] ?? []).filter((c) => c.year === year && c.basis === basis);
  return groups.numbers.map((group) => {
    const cell = cells.find((c) => c[groups.key] === group);
    const withheld = Boolean(cell && (cell.withheld || !isValue(cell.value)));
    return { group, value: cell && !withheld ? cell.value : null, withheld };
  });
}

/** The years with any growth figure for the grouping (the first year has none: it has no year before). */
export const growthYears = (doc, groups = TENTHS) =>
  outlookYears(doc).filter(({ year }) => (doc?.[groups.outlookTable] ?? []).some((c) => c.year === year));

/**
 * The growth chart's rows, one per year with a growth figure, so the years
 * sit side by side: {year, label, g1 to g5 or g10 (the group's real change
 * on the year before, or null), points (decileRows), withheld: [groups]}.
 */
export function growthRows(doc, basis, groups = TENTHS) {
  return growthYears(doc, groups).map(({ year, label }) => {
    const points = decileRows(doc, year, basis, groups);
    return {
      year,
      label,
      points,
      ...Object.fromEntries(points.map((p) => [groups.dataKey(p.group), p.value])),
      withheld: points.filter((p) => p.withheld).map((p) => p.group),
    };
  });
}

/** "the 3rd tenth in 2025-26", "the 9th and 10th tenths in 2026-27": each year with a withheld group, in year order. */
export function withheldDeciles(rows, groups = TENTHS) {
  return rows
    .filter((row) => row.withheld.length)
    .map((row) => `the ${listOf(row.withheld.map(ordinal))} ${row.withheld.length > 1 ? groups.plural : groups.share} in ${row.label}`);
}

/** The first and last years a line has a figure: [row, row] or null. */
function ends(rows, key) {
  const shown = rows.filter((row) => row[key] !== null);
  return shown.length ? [shown[0], shown.at(-1)] : null;
}

/** " (UK: £38,100 and £37,900)": a comparison line's figures in the sentence's two years; empty where either is missing. */
export function comparisonClause(rows, line, beside, format, name) {
  const span = ends(rows, line.key);
  if (!span || span[0] === span[1]) return "";
  const figures = span.map((row) => row[beside.key]);
  return figures.every(isValue) ? ` (${name}: ${format(figures[0])} and ${format(figures[1])})` : "";
}

/** "Median income after housing costs: £30,000 in 2024-25 and £32,000 in 2030-31, in 2027-28 prices." */
export function trendSentence(rows, line, format, { lead, tail = "" } = {}) {
  const span = ends(rows, line.key);
  if (!span) return null;
  const [first, last] = span;
  if (first === last) return `${lead ?? line.label}: ${format(first[line.key])} in ${first.label}${tail}.`;
  return `${lead ?? line.label}: ${format(first[line.key])} in ${first.label} and ${format(last[line.key])} in ${last.label}${tail}.`;
}

/**
 * The growth card's sentence: for the first and the last year shown, in how
 * many of the income groups (fifths or tenths) real income rises and in how
 * many it falls. Counts only, never one group's figure; a group that reads
 * 0.0% is neither, and a withheld group is left out of the count ("of the 9
 * tenths shown"). A year with no cell for the basis is passed over.
 *
 * @param {{groups?: Object, lead?: string, format?: (value: number) => string}} [options] -
 *   `groups`: the grouping (living/growthGroups.js); `lead`: whose growth
 *   it is ("With the policies" on the card with the policies); `format`:
 *   how a figure reads on the card, which decides a rise from a fall
 */
export function growthSentence(rows, basisLabel, { groups = TENTHS, lead = "Under current law", format = formatChange } = {}) {
  const present = rows.filter((row) => row.points.some((p) => p.value !== null || p.withheld));
  if (!present.length) return null;
  const ends = present.length > 1 ? [present[0], present.at(-1)] : present;
  let named = false;
  const clauses = ends.map((row) => {
    const shown = row.points.filter((p) => p.value !== null);
    if (!shown.length) return `in ${row.label} every ${groups.share}'s figure is withheld`;
    // By the figure as it reads on the page, so the count agrees with the tooltip and the table
    const up = shown.filter((p) => format(p.value).startsWith("+")).length;
    const down = shown.filter((p) => format(p.value).startsWith(MINUS)).length;
    const subject = named ? "it" : `real income ${basisLabel}`;
    named = true;
    const of = `of the ${shown.length} ${shown.length === 1 ? groups.share : groups.plural}${shown.length < row.points.length ? " shown" : ""}`;
    return `in ${row.label} ${subject} rises in ${up} ${of} and falls in ${down}`;
  });
  return `${lead}, ${clauses.join("; ")}.`;
}

/** A line card's CSV: a row per year, a column per line ("withheld" where withheld). */
export function lineCsv(rows, lines, { title, units, decimals = 4, notes = [] }) {
  return buildChartCsv({
    title,
    units,
    source: `${CSV_SOURCE}; current law before the Budget's measures`,
    columns: [
      { key: "label", label: "Financial year" },
      ...lines.map((line) => ({ key: line.key, label: line.label, decimals })),
      ...lines.filter((line) => line.extra).map((line) => ({ key: `${line.key}__extra`, label: `${line.label}: ${line.extra.label}`, decimals: 0 })),
    ],
    rows: rows.map((row) => ({
      ...row,
      ...Object.fromEntries(lines.map((line) => [line.key, row.withheld.includes(line.key) ? WITHHELD : row[line.key]])),
      ...Object.fromEntries(
        lines
          .filter((line) => line.extra)
          .map((line) => [`${line.key}__extra`, row.withheld.includes(`${line.key}__extra`) ? WITHHELD : row[`${line.key}__extra`]]),
      ),
    })),
    notes: [
      rows.some((row) => row.withheld.length) && "withheld: the figure rests on too few survey households to publish",
      ...notes,
    ].filter(Boolean),
  });
}

/** The growth card's CSV: a row per year and income group ("withheld" where withheld); a cell the file does not have is left out. */
export function growthCsv(rows, { title, notes = [], groups = TENTHS }) {
  return buildChartCsv({
    title,
    units: "Real change in median income on the year before (fraction: 0.012 is 1.2%)",
    source: `${CSV_SOURCE}; current law before the Budget's measures`,
    columns: [
      { key: "label", label: "Financial year" },
      { key: "group", label: `Income ${groups.noun}` },
      { key: "value", label: "Real change", decimals: 4 },
    ],
    rows: rows.flatMap((row) =>
      row.points
        .filter((p) => p.value !== null || p.withheld)
        .map((p) => ({ label: row.label, group: p.group, value: p.withheld ? WITHHELD : p.value })),
    ),
    notes: [rows.some((row) => row.withheld.length) && "withheld: the figure rests on too few survey households to publish", ...notes].filter(Boolean),
  });
}
