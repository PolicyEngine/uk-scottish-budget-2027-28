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
 * One row per year for a set of lines, each line a cell picked from
 * `table` by `match`: {year, label, [key]: value or null, withheld: [keys]}.
 * A year no line covers is left out.
 */
export function lineRows(doc, table, lines) {
  const cells = doc?.[table] ?? [];
  return outlookYears(doc)
    .map(({ year, label }) => {
      const row = { year, label, withheld: [] };
      for (const line of lines) {
        const cell = cells.find((c) => c.year === year && Object.entries(line.match).every(([k, v]) => c[k] === v));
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

/** The file's figures for one decile chart: {decile, value or null, withheld} for a year and basis. */
export function decileRows(doc, year, basis) {
  const cells = (doc?.income_growth_by_decile ?? []).filter((c) => c.year === year && c.basis === basis);
  return Array.from({ length: 10 }, (_, i) => {
    const cell = cells.find((c) => c.decile === i + 1);
    const withheld = Boolean(cell && (cell.withheld || !isValue(cell.value)));
    return { decile: i + 1, value: cell && !withheld ? cell.value : null, withheld };
  });
}

/** The years with any decile growth figure (the first year has none: it has no year before). */
export const growthYears = (doc) =>
  outlookYears(doc).filter(({ year }) => (doc?.income_growth_by_decile ?? []).some((c) => c.year === year));

/** The year to show: the one chosen in the title band if the file has it, else the latest. */
export function pickYear(years, label) {
  return years.find((y) => y.label === label) ?? years.at(-1) ?? null;
}

/** The first and last years a line has a figure: [row, row] or null. */
function ends(rows, key) {
  const shown = rows.filter((row) => row[key] !== null);
  return shown.length ? [shown[0], shown.at(-1)] : null;
}

/** "Median income after housing costs: £30,000 in 2024-25 and £32,000 in 2030-31, in 2027-28 prices." */
export function trendSentence(rows, line, format, { lead, tail = "" } = {}) {
  const span = ends(rows, line.key);
  if (!span) return null;
  const [first, last] = span;
  if (first === last) return `${lead ?? line.label}: ${format(first[line.key])} in ${first.label}${tail}.`;
  return `${lead ?? line.label}: ${format(first[line.key])} in ${first.label} and ${format(last[line.key])} in ${last.label}${tail}.`;
}

/** The decile card's sentence: how many deciles gain and lose in the year, never a single decile's figure alone. */
export function decileSentence(points, yearLabel, basisLabel) {
  const shown = points.filter((p) => p.value !== null);
  const withheld = points.filter((p) => p.withheld).length;
  const held = withheld ? ` ${withheld} of the 10 ${withheld === 1 ? "is" : "are"} withheld.` : "";
  if (!shown.length) return withheld ? `In ${yearLabel}, every decile's figure is withheld.` : null;
  const up = shown.filter((p) => Math.abs(p.value) >= 0.0005 && p.value > 0).length;
  const down = shown.filter((p) => Math.abs(p.value) >= 0.0005 && p.value < 0).length;
  return `In ${yearLabel}, under current law, real income ${basisLabel} rises in ${up} of the ${shown.length} deciles shown and falls in ${down}.${held}`;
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

/** The decile card's CSV. */
export function decileCsv(points, { title, notes = [] }) {
  return buildChartCsv({
    title,
    units: "Real change in median income on the year before (fraction: 0.012 is 1.2%)",
    source: `${CSV_SOURCE}; current law before the Budget's measures`,
    columns: [
      { key: "decile", label: "Income decile" },
      { key: "value", label: "Real change", decimals: 4 },
    ],
    rows: points.map((p) => ({ decile: p.decile, value: p.withheld ? WITHHELD : p.value })),
    notes: [points.some((p) => p.withheld) && "withheld: the figure rests on too few survey households to publish", ...notes].filter(Boolean),
  });
}
