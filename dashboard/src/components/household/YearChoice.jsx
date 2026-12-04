import { Fragment } from "react";
import { onlyYear, yearLabel } from "../../utils/displayYears";
import { PolicyLink } from "../../utils/methodLink";
import { shortNameOf } from "../../utils/policyDetails";
import { outOfForceReason } from "./singleYear";

/**
 * The years the example households are worked out in, from results.json's
 * households[]: one row an example in each. The reader's choice, in order;
 * one alone is no choice.
 *
 * @param {Array<{year: number}>} rows - results.json households[]
 * @param {Array<{year: number, label: string}>} years - meta.years
 */
export function exampleYears(rows, years) {
  const held = new Set(rows.map((row) => row.year));
  return years.filter(({ year }) => held.has(year));
}

const changes = (row) => typeof row?.change === "number" && Math.round(row.change) !== 0;

/**
 * Each example's row to show on its card: the year chosen, where it changes
 * in it; else the nearest other year it changes in, so a payment made once
 * shows on the card of a household that gets it, whichever year is chosen.
 * A household that changes in neither shows the year chosen. The example
 * whose result is open (`open`) shows the year of that result.
 *
 * @param {Array<{id: string, year: number, change: number|null}>} rows - results.json households[]
 * @param {number} year - The year chosen
 * @param {string|null} [open] - The id of the example whose result is open
 */
export function cardRows(rows, year, open = null) {
  const ids = [...new Set(rows.map((row) => row.id))];
  return ids.flatMap((id) => {
    const own = rows.filter((row) => row.id === id).sort((a, b) => Math.abs(a.year - year) - Math.abs(b.year - year));
    const chosen = own.find((row) => row.year === year);
    if (id === open && chosen) return [chosen];
    const shown = (changes(chosen) ? chosen : own.find(changes)) ?? chosen ?? own[0];
    return shown ? [shown] : [];
  });
}

/**
 * The measures the calculator applies that are in force in a year: the
 * others are applied too, and change nothing in it.
 *
 * @param {Array<Object>} measures - The measures applied (catalogue)
 * @param {number} year
 * @param {number|null} budgetYear - The year a measure with no first year starts in
 */
export const measuresInForce = (measures, year, budgetYear) =>
  measures.filter((measure) => outOfForceReason(measure, year, budgetYear) === null);

/** How a change in net income is said, unless it is paid once (changePeriod). */
export const A_YEAR = "a year";

/**
 * How a change in net income in a year is said: "a year", or "in 2026-27"
 * where every policy in force in it is in force in that year alone (a
 * payment made once).
 */
export function changePeriod(measures, year, budgetYear) {
  const inForce = measuresInForce(measures, year, budgetYear);
  return inForce.length > 0 && inForce.every((measure) => onlyYear(measure) === year) ? `in ${yearLabel(year)}` : A_YEAR;
}

/** "A", "A and B", "A, B and C", each a link to its card on the Policies tab. */
function PolicyNames({ measures }) {
  return measures.map((measure, index) => (
    <Fragment key={measure.id}>
      {index > 0 && (index === measures.length - 1 ? " and " : ", ")}
      <PolicyLink id={measure.id}>{shortNameOf(measure)}</PolicyLink>
    </Fragment>
  ));
}

/**
 * The policies in force in the year the band shows, for the examples and
 * for the reader's own household alike: the calculator's year is the
 * band's (Dashboard.jsx VIEWS), chosen once for every tab. Nothing in a
 * year with none in force.
 *
 * @param {Object} props
 * @param {Array<{year: number, label: string}>} props.years - meta.years
 * @param {number} props.value - The band's year
 * @param {Array<Object>} props.measures - The measures the calculator applies
 * @param {number|null} props.budgetYear
 */
export default function YearInForce({ years, value, measures, budgetYear }) {
  const label = years.find(({ year }) => year === value)?.label;
  const inForce = measuresInForce(measures, value, budgetYear);
  if (!label || inForce.length === 0) return null;
  return (
    <div className="household-year" data-testid="household-year">
      <p className="household-year-note" aria-live="polite">
        In force in {label}: <PolicyNames measures={inForce} />.
      </p>
    </div>
  );
}
