/**
 * The Policies cards' "What changes" charts: the values each measure
 * changes, current law beside the measure, as results.json gives them in
 * `measures[].what_changes` (src/scottish_budget/policy_table.py writes
 * it). Ported from the Autumn Budget 2026 dashboard's
 * utils/policyParameters.js, whose file this entry has the shape of:
 *
 *   { display, rows: [{ label, unit, primary, points: [{ key, label, year,
 *     before, after }], source }] }
 *
 * with one point for each policy year. The page keeps no figures or
 * measure list of its own here. What differs from the Autumn Budget's:
 * the units are the model's own ("/1" a rate, "currency-GBP" an amount,
 * "bool" a switch, "text" anything else), and the plot's years are the
 * file's (two today, five after the next run), never a fixed span.
 */

export const RATE = "/1";
export const POUNDS = "currency-GBP";
export const SWITCH = "bool";
export const TEXT = "text";

/** The displays the file may name; the page draws each the same way. */
export const DISPLAYS = ["before-after", "path", "switch", "schedule"];

const MINUS = "−";

const trimmed = (value, digits) =>
  value.toLocaleString("en-GB", { minimumFractionDigits: 0, maximumFractionDigits: digits });

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** Whether a row's unit is one a plot can draw: a rate or an amount. */
export const isPlottable = (row) => row?.unit === RATE || row?.unit === POUNDS;

/**
 * Whether a row of amounts is written with its pence ("£29.20 → £30.00"):
 * where a value under £1,000 has pence, as a weekly payment does. A
 * threshold is written to the pound.
 */
export function hasPence(row) {
  if (row?.unit !== POUNDS) return false;
  return (row.points ?? [])
    .flatMap((point) => [point.before, point.after])
    .some((value) => isNumber(value) && Math.abs(value) < 1000 && Math.abs(value - Math.round(value)) > 1e-9);
}

/**
 * How a row's values are written: "percent" for a rate, "pounds" or
 * "pence" (pounds with their pence) for an amount, "switch" or "text".
 */
export function styleOf(row) {
  if (row?.unit === RATE) return "percent";
  if (row?.unit === POUNDS) return hasPence(row) ? "pence" : "pounds";
  return row?.unit === SWITCH ? "switch" : "text";
}

/** A value in its row's style: "21%", "£17,116", "£29.20", "Yes"; none is "none". */
export function formatValue(value, style) {
  if (value === null || value === undefined) return "none";
  if (style === "switch") return value ? "Yes" : "No";
  if (style === "text" || !isNumber(value)) return String(value);
  if (style === "percent") return `${trimmed(value * 100, 2)}%`;
  const sign = value < 0 ? MINUS : "";
  if (style === "pence") return `${sign}£${Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return `${sign}£${Math.abs(Math.round(value)).toLocaleString("en-GB")}`;
}

const same = (a, b) => (a ?? null) === (b ?? null) || (isNumber(a) && isNumber(b) && Math.abs(a - b) < 1e-9);

/** Whether a point (or a step) differs from current law. */
export const differs = (item) => !same(item.before, item.after);

/**
 * The change from current law: signed for an amount ("+£440", "−£0.80");
 * for a rate, a switch or text, the two values ("21% → 22%"), never
 * percentage points.
 */
export function formatChange(before, after, style) {
  if (same(before, after)) return "no change";
  if ((style !== "pounds" && style !== "pence") || !isNumber(before) || !isNumber(after)) {
    return `${formatValue(before, style)} → ${formatValue(after, style)}`;
  }
  return `${after > before ? "+" : MINUS}${formatValue(Math.abs(after - before), style)}`;
}

/**
 * A measure's entry ({ display, rows }), or null: null when the file has
 * nothing to chart for it, and when the entry is not one the page draws (a
 * display it does not know, no rows).
 */
export function whatChangesOf(measure) {
  const entry = measure?.what_changes;
  if (!entry || !DISPLAYS.includes(entry.display) || !Array.isArray(entry.rows) || !entry.rows.length) return null;
  return { display: entry.display, rows: entry.rows.filter((row) => Array.isArray(row?.points)) };
}

/** The main row: the first the file marks primary. */
export const mainRow = (entry) => entry?.rows?.find((row) => row.primary) ?? null;

/** Whether a row's change differs in size from one year to another. */
export function variesByPeriod(row) {
  const pairs = new Set((row?.points ?? []).filter(differs).map((point) => `${point.before}|${point.after}`));
  return pairs.size > 1;
}

// --- Time ------------------------------------------------------------------

/**
 * The plot's years: `years` (results.json's meta.years, as start years)
 * where given, else the row's own, from the first to the last.
 *
 * @returns {{ first: number, count: number } | null}
 */
export function timelineFor(row, years) {
  const given = (years ?? []).map(Number).filter(Number.isFinite);
  const own = (row?.points ?? []).map((point) => point.year).filter(Number.isFinite);
  const all = given.length ? given : own;
  if (!all.length) return null;
  const first = Math.min(...all);
  return { first, count: Math.max(...all) - first + 1 };
}

/** 2027 as "2027-28", or "27-28" where the plot is narrow. */
export const fiscalLabel = (year, short = false) =>
  `${short ? String(year % 100).padStart(2, "0") : year}-${String((year + 1) % 100).padStart(2, "0")}`;

/**
 * A row as steps on the timeline, one for each of its years: where it
 * starts and ends (in years from the timeline's first), the two values and
 * the year's label. A point outside the timeline is left out.
 */
export function segmentsFor(row, timeline) {
  if (!timeline) return [];
  return (row?.points ?? [])
    .filter((point) => Number.isFinite(point.year) && point.year >= timeline.first && point.year < timeline.first + timeline.count)
    .sort((a, b) => a.year - b.year)
    .map((point) => ({
      start: point.year - timeline.first,
      end: point.year - timeline.first + 1,
      before: point.before,
      after: point.after,
      label: point.label ?? fiscalLabel(point.year),
    }));
}

/**
 * The lines of a measure's changes, one for each value where its change is
 * the same in every year it applies (a rate the same from 2027-28 to
 * 2028-29 is said once), else one for each year.
 */
export function changeLines(rows) {
  return rows.flatMap((row) => {
    const points = row.points ?? [];
    const moved = points.filter(differs);
    if (!moved.length) return [];
    const style = styleOf(row);
    const unbroken = points.indexOf(moved[moved.length - 1]) - points.indexOf(moved[0]) === moved.length - 1;
    const once = unbroken && moved.every((point) => same(point.before, moved[0].before) && same(point.after, moved[0].after));
    if (once && moved.length > 1) {
      const span = `${moved[0].label} to ${moved[moved.length - 1].label}`;
      return [{ ...moved[0], key: `${row.label}|${moved[0].key}`, label: row.label, style, period: span }];
    }
    return moved.map((point) => ({ ...point, key: `${row.label}|${point.key}`, label: row.label, style, period: point.label }));
  });
}

// --- Words -----------------------------------------------------------------

/** A step in words, for the plot's tooltip and its text alternative. */
export function describeSegment(segment, style) {
  if (!differs(segment)) return `${segment.label}: ${formatValue(segment.before, style)}, as under current law`;
  if (style === "percent") return `${segment.label}: ${formatChange(segment.before, segment.after, style)}`;
  return `${segment.label}: ${formatValue(segment.before, style)} → ${formatValue(segment.after, style)} (${formatChange(segment.before, segment.after, style)})`;
}

/**
 * What a card's "What changes" block shows, or null when it shows nothing:
 * a plot of the main row where it is a rate or an amount, its years behind
 * a button where the change differs from year to year, and every changing
 * value behind a button where the measure moves more than one. A main row
 * that cannot be plotted (a switch, text) has its values in a table in the
 * plot's place.
 */
export function changeView(entry, years) {
  const main = mainRow(entry);
  if (!main || !main.points.some(differs)) return null;
  const style = styleOf(main);
  const timeline = timelineFor(main, years);
  const segments = isPlottable(main) ? segmentsFor(main, timeline) : [];
  const plotted = segments.some(differs) && segments.every((s) => isNumber(s.before) && isNumber(s.after));
  const varies = variesByPeriod(main);
  const others = entry.rows.filter((row) => row !== main && row.points.some(differs));
  const lines = changeLines(entry.rows);
  const periods = [...new Set(lines.map((line) => line.period))];
  return { main, style, timeline, segments, plotted, varies, lines, periods, everyChange: others.length > 0 };
}

/**
 * What a modelled card puts under "What changes":
 * - "chart": the file gives the measure's values;
 * - "pending": it gives none yet, and the measures have not been run (a
 *   pre-run file, or a measure still on placeholder figures): the values
 *   are read from the model in that run;
 * - "not-available": an older file, with no `what_changes` at all;
 * - "none": the run found nothing to chart (a measure that changes a rule,
 *   not a value): the block is left out, as a line saying it is on its way
 *   would never come true.
 */
export function whatChangesState(measure, { preRun = false, years } = {}) {
  if (measure?.what_changes === undefined) return "not-available";
  const entry = whatChangesOf(measure);
  if (entry && changeView(entry, years)) return "chart";
  if (measure.what_changes === null && (preRun || measure.status === "placeholder")) return "pending";
  return "none";
}
