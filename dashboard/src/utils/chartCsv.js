/**
 * CSV downloads of what a chart plots, for the current selection and year.
 *
 * Every file has the same shape: a UTF-8 byte-order mark (so spreadsheets
 * read £ signs), a "# title" line, one "# Units: ... | Source: ..." line,
 * the header row and the data rows. The values are the chart's own data,
 * rounded only to remove floating-point noise.
 */
// A text cell a spreadsheet would run as a formula: its first character
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * A CSV field, quoted when it holds a comma, a quote or a line break. Text
 * starting as a formula would (=, +, -, @, a tab or a return) gets a
 * leading apostrophe, so a spreadsheet shows it rather than runs it; a
 * number such as "-0.3" is left as it is.
 */
export const csvField = (text) => {
  const safe = FORMULA_START.test(text) && Number.isNaN(Number(text)) ? `'${text}` : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const CSV_SOURCE = "PolicyEngine UK microsimulation, Scottish Budget 2027-28 dashboard";

/** A number as CSV text: rounded to `decimals`, no trailing noise. A word
 * in place of a number (a withheld figure is "withheld") is written as it
 * is, never as a blank or 0. */
export function formatCsvNumber(value, decimals = 4) {
  if (value === null || value === undefined || Number.isNaN(value) || (typeof value === "string" && value.trim() === "")) return "";
  if (typeof value === "string" && Number.isNaN(Number(value))) return csvField(value);
  const factor = 10 ** decimals;
  const rounded = Math.round(Number(value) * factor) / factor;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

/**
 * Build CSV text.
 *
 * @param {Object} spec
 * @param {string} spec.title - What the file holds, e.g. "Revenue impact"
 * @param {string} spec.units - The units of the value columns
 * @param {string} [spec.source] - Where the figures come from
 * @param {Array<{key: string, label: string, decimals?: number}>} spec.columns
 *   - Columns in order; a column with `decimals` is numeric
 * @param {Array<Object>} spec.rows - One object per row, keyed by column key
 * @returns {string}
 */
export function buildChartCsv({
  title,
  units,
  source = CSV_SOURCE,
  columns,
  rows,
  notes = [],
}) {
  const cell = (column, row) => {
    const value = row[column.key];
    if (column.decimals !== undefined) return formatCsvNumber(value, column.decimals);
    return csvField(value === null || value === undefined ? "" : String(value));
  };
  const lines = [
    csvField(`# ${title}`),
    csvField(`# Units: ${units} | Source: ${source}`),
    columns.map((column) => csvField(column.label)).join(","),
    ...rows.map((row) => columns.map((column) => cell(column, row)).join(",")),
    ...notes.map((note) => csvField(`# ${note}`)),
  ];
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** "2026" -> "2026-27" */
export const fiscalYear = (year) => {
  const y = Number(year);
  return `${y}-${String(y + 1).slice(-2)}`;
};

/**
 * Revenue impact: one row per fiscal year, a column per selected measure,
 * and the net impact. `data` uses namespaced measure keys; catalogue
 * entries supply the published column labels.
 */
const policyColumn = (policy, decimals) => ({
  key: typeof policy === "string" ? policy : policy.seriesKey,
  label: typeof policy === "string" ? policy : policy.label,
  decimals,
});

export function revenueCsv(data, policyNames) {
  return buildChartCsv({
    title: "Revenue impact of the selected policies",
    units:
      "£ billion per fiscal year; positive values are revenue for the Government, negative values are costs",
    columns: [
      { key: "fiscal_year", label: "Fiscal year" },
      ...policyNames.map((policy) => policyColumn(policy, 4)),
      { key: "netImpact", label: "Net change", decimals: 4 },
    ],
    // A year not yet published is a note, never a row of zeros
    rows: data
      .filter((point) => !point.unpublished)
      .map((point) => ({ ...point, fiscal_year: fiscalYear(point.year) })),
    notes: data
      .filter((point) => point.unpublished)
      .map((point) => `${fiscalYear(point.year)}: Not yet published`),
  });
}

/**
 * Impact by income decile: one row per decile, a column per selected
 * measure, and the net change.
 *
 * @param {"absolute"|"relative"} kind - Which decile chart
 */
export function decileCsv(data, policyNames, { kind, year }) {
  const absolute = kind === "absolute";
  return buildChartCsv({
    title: `${absolute ? "Absolute" : "Relative"} impact by income decile, ${fiscalYear(year)}`,
    units: absolute
      ? "£ per household per year (average change in household net income)"
      : "% change in household net income",
    columns: [
      { key: "decile", label: "Income decile" },
      ...policyNames.map((policy) => policyColumn(policy, absolute ? 2 : 4)),
      { key: "netChange", label: "Net change", decimals: absolute ? 2 : 4 },
    ],
    rows: data.map((point) => ({
      ...point,
      decile: String(point.decile).replace(/st|nd|rd|th/g, ""),
    })),
  });
}

/**
 * A year-specific chart's CSV for a year not yet published: the title,
 * units and header, then a "# Not yet published" line, and no rows.
 */
export function unpublishedCsv(csvText) {
  const lines = csvText.replace(/\r\n$/, "").split("\r\n");
  const header = lines.slice(0, 3);
  return `${[...header, "# Not yet published"].join("\r\n")}\r\n`;
}
