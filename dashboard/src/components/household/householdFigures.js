// How the Household calculator writes an example household's figures
// (results.json households[], £ a year). The pre-release file has every
// figure null and meta.placeholder true: each figure then reads
// "Placeholder", never 0 or a blank. On a model file a null figure reads
// "withheld", as the template's table had it (utils/format.js).
import { formatChangeGbp, formatGbp } from "../../utils/format";

export const PLACEHOLDER = "Placeholder";
export const WITHHELD = "withheld";

/** The figures each example household carries, in the order the table shows them. */
export const HOUSEHOLD_COLUMNS = [
  { key: "baseline_net_income", label: "Current law", change: false },
  { key: "reform_net_income", label: "With the measures", change: false },
  { key: "change", label: "Change", change: true },
  // The twin changes only the income tax schedule: it keeps every Scottish
  // payment and runs with the measures (household.rest_of_uk_twin), so the
  // labels say so until a fuller comparison exists (plan part C)
  { key: "rest_of_uk_net_income", label: "Same household on the rest-of-UK income tax schedule", change: false },
  // A difference in net income, not in tax: a household that pays £500 more income tax in Scotland reads −£500
  { key: "scotland_minus_rest_of_uk", label: "Net income: Scotland minus the rest-of-UK schedule", change: true },
];

/** "is-gain", "is-loss" or "is-none" for a change in £ (rounded to the pound). */
export function toneOf(value) {
  if (typeof value !== "number") return "is-muted";
  const pounds = Math.round(value);
  return pounds > 0 ? "is-gain" : pounds < 0 ? "is-loss" : "is-none";
}

/**
 * One figure as text: "Placeholder" while the figures are placeholders,
 * "withheld" for a null figure, otherwise £ (a change with its sign).
 */
export function figureText(value, { placeholder = false, change = false } = {}) {
  if (placeholder) return PLACEHOLDER;
  if (value === null || value === undefined) return WITHHELD;
  return change ? formatChangeGbp(value) : formatGbp(value);
}

/** Whether a figure shows as a word (Placeholder, withheld) rather than an amount. */
export const isWord = (value, placeholder) => placeholder || value === null || value === undefined;

/**
 * The card's one line against the rest of the UK, from
 * scotland_minus_rest_of_uk: net income in Scotland less the same
 * household's on the rest-of-UK income tax schedule (income tax only).
 */
export function restOfUkLine(household, placeholder) {
  const gap = household.scotland_minus_rest_of_uk;
  if (isWord(gap, placeholder)) return `Against the rest-of-UK income tax schedule: ${figureText(gap, { placeholder })}`;
  const pounds = Math.round(gap);
  if (pounds === 0) return "The same net income as on the rest-of-UK income tax schedule";
  return `${formatGbp(Math.abs(gap))} a year ${pounds > 0 ? "better" : "worse"} off than on the rest-of-UK income tax schedule`;
}

/** The CSV rows of the table: words stay words ("Placeholder", "withheld"). */
export function householdCsvRows(households, placeholder) {
  return households.map((household) => {
    const row = { household: household.label };
    for (const column of HOUSEHOLD_COLUMNS) {
      const value = household[column.key];
      row[column.key] = isWord(value, placeholder) ? figureText(value, { placeholder }) : Math.round(value);
    }
    return row;
  });
}
