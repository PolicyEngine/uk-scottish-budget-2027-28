// The measure catalogue: every measure in results.json, with what the
// page needs to draw it the same way on every view (its colour, direction,
// order, category and short name), as on the Autumn Budget dashboard
// (utils/measureCatalogue.jsx there, whose fields this keeps: seriesKey,
// order, size, bySeriesKey, policyColors, allPolicyNames,
// revenueRaisingNames). Built once from results.json's measures; nothing
// in it is a hand-written list.
import { createContext, useContext } from "react";
import { measureRamp } from "./chartTheme";
import { measureCategoryOf } from "./measureCategory";
import { chartedMeasures } from "./calculatorOnlyMeasures";

/** A measure's published figures (a withheld one has none). */
const shownFigures = (measure) =>
  Array.isArray(measure.budgetary_impact) ? measure.budgetary_impact.filter((f) => typeof f.value_bn === "number") : [];

/** A measure's published figures added over the years (a withheld figure counts as 0). */
export function publishedTotal(measure) {
  return shownFigures(measure).reduce((sum, figure) => sum + figure.value_bn, 0);
}

/** The size the catalogue ranks by: the published figures' absolute values, added. */
export function publishedSize(measure) {
  return shownFigures(measure).reduce((sum, figure) => sum + Math.abs(figure.value_bn), 0);
}

/** "revenue" if the measure raises revenue over the years, "cost" if it costs it, else "neutral". */
export function directionOf(measure) {
  const total = publishedTotal(measure);
  if (total > 0) return "revenue";
  if (total < 0) return "cost";
  return "neutral";
}

/**
 * The direction of a measure with household results and no figures for the
 * population (status "held"): the way it moves the example households, in
 * whichever years it does. What they gain is a cost.
 */
export function heldDirection(measure, households = []) {
  const total = households
    .flatMap((household) => household.by_year ?? [])
    .reduce((sum, point) => sum + (point.by_measure?.[measure.id] ?? 0), 0);
  if (total > 0) return "cost";
  return total < 0 ? "revenue" : "neutral";
}

/** The chart series key of a measure: `measure:<id>`, as on the Autumn Budget dashboard. */
export const seriesKeyOf = (id) => `measure:${id}`;

const RANK = { revenue: 0, cost: 1, neutral: 2 };

/**
 * The catalogue for results.json's measures: `measures` (every one),
 * `displayable` (those with figures to chart: the band's Policies pill),
 * `byId` and `bySeriesKey`. The order is the Autumn Budget dashboard's:
 * measures that raise revenue first, then those that cost it, then those
 * with no figures, each group largest first (by `size`), ties in the
 * registry's order; cards, keys, legends, tooltips and stacks all take it.
 * Within each direction the charted measures take that direction's ramp
 * steps in that order, largest darkest (chartTheme.js measureRamp,
 * docs/COLOURS.md). A withheld figure counts as 0 in the ranking, so a
 * colour or a place never says how large a withheld figure is. A measure
 * held from the population results takes its direction from the example
 * households (`households`, results.json's), and is ordered and coloured
 * with that direction's.
 */
export function buildMeasureCatalogue(rows = [], households = []) {
  const charted = new Set(chartedMeasures(rows).map((m) => m.id));
  const directionFor = (m) => (charted.has(m.id) ? directionOf(m) : m.status === "held" ? heldDirection(m, households) : "neutral");
  const measures = rows
    .map((m, registryIndex) => ({
      ...m,
      seriesKey: seriesKeyOf(m.id),
      label: m.name,
      category: measureCategoryOf(m).label,
      direction: directionFor(m),
      size: publishedSize(m),
      displayable: charted.has(m.id),
      registryIndex,
    }))
    .sort((a, b) => RANK[a.direction] - RANK[b.direction] || b.size - a.size || a.registryIndex - b.registryIndex);
  for (const direction of ["revenue", "cost", "neutral"]) {
    const group = measures.filter((m) => m.direction === direction);
    const ramp = measureRamp(direction, group.length);
    group.forEach((m, i) => {
      m.color = ramp[i];
    });
  }
  measures.forEach((m, order) => {
    m.order = order;
  });
  const displayable = measures.filter((m) => m.displayable);
  return {
    measures,
    displayable,
    byId: new Map(measures.map((m) => [m.id, m])),
    bySeriesKey: new Map(measures.map((m) => [m.seriesKey, m])),
    policyColors: Object.fromEntries(displayable.map((m) => [m.seriesKey, m.color])),
    allPolicyNames: displayable.map((m) => m.seriesKey),
    revenueRaisingNames: new Set(displayable.filter((m) => m.direction === "revenue").map((m) => m.seriesKey)),
  };
}

const EMPTY = buildMeasureCatalogue([]);
const MeasureCatalogueContext = createContext(EMPTY);

export function MeasureCatalogueProvider({ catalogue, children }) {
  return <MeasureCatalogueContext.Provider value={catalogue}>{children}</MeasureCatalogueContext.Provider>;
}

/** The catalogue of the page's results.json. */
export const useMeasureCatalogue = () => useContext(MeasureCatalogueContext);
