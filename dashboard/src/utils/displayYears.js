// The policy years, as results.json lists them (meta.years), from the first
// year a measure takes effect in: a payment made in the year before the
// Budget year puts that year first. The Autumn Budget dashboard reads its
// years from a config file and offers a year pill over them; here the pill
// offers meta.years.
import { createContext, useContext } from "react";

/** 2027 -> "2027-28" */
export const yearLabel = (year) => `${year}-${(Number(year) + 1).toString().slice(-2)}`;

/** The years shown, from results.json's meta.years. */
export const DisplayYearsContext = createContext([]);
export const useDisplayYears = () => useContext(DisplayYearsContext);

/**
 * The Budget year's entry of meta.years, {year, label}: results.json's
 * meta.budget_year. A file from before the field has its years start at it.
 */
export function budgetYearOf(meta) {
  const years = meta?.years ?? [];
  return years.find((entry) => entry.year === meta?.budget_year) ?? years[0] ?? null;
}

/** Whether a measure has an effect on revenue in `year`: a figure that is not zero, or a withheld one. */
function hasEffectIn(measure, year) {
  const figure = (Array.isArray(measure.budgetary_impact) ? measure.budgetary_impact : []).find((f) => f.year === year);
  if (!figure) return false;
  return Boolean(figure.withheld) || (typeof figure.value_bn === "number" && figure.value_bn !== 0);
}

/** The years a measure has an effect on revenue in, of those its figures cover. */
export const effectYears = (measure) =>
  (Array.isArray(measure?.budgetary_impact) ? measure.budgetary_impact : [])
    .map((figure) => figure.year)
    .filter((year) => hasEffectIn(measure, year));

/**
 * The one year a measure has an effect in, where its figures cover more
 * years than that, or where its first year is its last (results.json
 * first_year, last_year: a payment made once); else null.
 */
export function onlyYear(measure) {
  if (measure?.last_year && measure.last_year === measure.first_year) return measure.first_year;
  const years = effectYears(measure);
  return years.length === 1 && measure.budgetary_impact.length > 1 ? years[0] : null;
}

/**
 * The year the page opens on: the Budget year where a measure with figures
 * has an effect in it, else the first year one has an effect in, else the
 * Budget year.
 */
export function openingYear(meta, measures) {
  const budget = budgetYearOf(meta)?.year;
  if (measures.some((measure) => hasEffectIn(measure, budget))) return budget;
  const first = (meta?.years ?? []).find(({ year }) => measures.some((measure) => hasEffectIn(measure, year)));
  return first?.year ?? budget;
}
