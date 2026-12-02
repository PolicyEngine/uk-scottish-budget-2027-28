/**
 * Which selected measures a chart's legend lists, and which of them it
 * greys out (no effect in the year shown), as on the Autumn Budget 2026
 * dashboard (utils/legendMembership.js there), less its employer-cost and
 * in-force-months rules: here a measure with no figure in a year (one that
 * starts later, or whose figure is withheld) is greyed out with the reason.
 */
import { CHART_COLOURS } from "./chartTheme";
import { yearLabel } from "./displayYears";

// The swatch of a greyed-out measure, in the export too
export const MUTED_SWATCH = CHART_COLOURS.noChange;

/**
 * The legend's entries: every selected measure, each with whether it has an
 * effect in the year shown, and why not (`reason`) when it has none.
 *
 * @param {Object} catalogue - utils/measureCatalogue.jsx
 * @param {string[]} selectedPolicies - Selected measure ids
 * @param {(id: string) => boolean} hasEffect - Whether the measure moves any
 *   household (or revenue) in the year shown
 * @param {(id: string) => string|null} [reasonOf] - Why it has none
 */
export function legendMembership(catalogue, selectedPolicies, hasEffect, reasonOf = () => null) {
  return catalogue.displayable
    .filter((measure) => selectedPolicies.includes(measure.id))
    .map((measure) => {
      const muted = !hasEffect(measure.id);
      return {
        id: measure.id,
        key: measure.seriesKey,
        name: measure.label ?? measure.name,
        description: measure.description,
        muted,
        reason: muted ? reasonOf(measure.id) : null,
      };
    });
}

/** Why a measure has no figure in `year`: it starts later, or its figure is withheld. */
export function noFigureReason(measure, year) {
  if (measure?.first_year && measure.first_year > year) return `from ${yearLabel(measure.first_year)}`;
  const figure = measure?.budgetary_impact?.find((f) => f.year === year);
  if (figure?.withheld) return "withheld";
  return null;
}

/** The legend's items for the PNG/SVG download, greyed out where muted. */
export function exportLegendItems(members, catalogue) {
  return members.map(({ key, name, muted }) => {
    const direction = catalogue.bySeriesKey.get(key)?.direction;
    return {
      color: muted ? MUTED_SWATCH : catalogue.policyColors[key],
      label: name,
      type: "rect",
      group: direction === "revenue" ? "raise" : direction === "cost" ? "cost" : "other",
    };
  });
}

/** The series keys drawn with a value this year (for the net line). */
export const drawnNames = (members) => members.filter((member) => !member.muted).map((member) => member.key);
