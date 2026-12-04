// Scotland's average Council Tax Reduction award, the household form's
// starting value where a household says it has been awarded the reduction:
// lib/councilTaxReductionAward.json, written by the calculator
// (scottish_budget.calculator.average_award_document) from the Scottish
// Government's March 2026 average, grown to each year as a bill grows.
import AWARDS from "../../lib/councilTaxReductionAward.json";

/** Scotland's average award in a year (a number or "2026-27"), £ a year, or null for a year the file has none for. */
export function averageAward(year) {
  const key = String(Number.parseInt(String(year ?? ""), 10));
  return AWARDS.by_year[key] ?? null;
}

/** Where the average comes from: {label, href}. */
export const AWARD_SOURCE = Object.freeze({ ...AWARDS.source });

/** Whether the form's award is left to the estimate (empty). */
export const awardIsEstimate = (inputs) => String(inputs?.council_tax_reduction_award ?? "").trim() === "";
