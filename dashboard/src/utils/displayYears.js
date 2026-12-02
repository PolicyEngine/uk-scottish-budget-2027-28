// The policy years, as results.json lists them (meta.years): the Budget
// year first. The Autumn Budget dashboard reads its years from a config
// file and offers a year pill over them; here the pill offers meta.years.
import { createContext, useContext } from "react";

/** 2027 -> "2027-28" */
export const yearLabel = (year) => `${year}-${(Number(year) + 1).toString().slice(-2)}`;

/** The years shown, from results.json's meta.years. */
export const DisplayYearsContext = createContext([]);
export const useDisplayYears = () => useContext(DisplayYearsContext);

/** The year a link asks for (?year=), if it is one of `years`; else the first. */
export function yearFromAddress(search, years) {
  const asked = Number(new URLSearchParams(search).get("year"));
  return years.includes(asked) ? asked : years[0];
}
