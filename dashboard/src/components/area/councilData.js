// The council map's figures, from results.json's council_impact ({measure_id,
// year, council_code, council_name, avg_change_gbp, pct_change,
// survey_households, withheld}): one value per council for the selected
// policies and year, the map's colour scale, its sentence and its CSV. The
// shapes (lib/geo/councilShapes.json) are keyed on the same ONS S12 codes.
//
// As the decile card does, a selection of several policies adds each
// policy's own figure (the package's rows are not used), and one withheld
// cell withholds the council's whole figure: a sum shown beside a withheld
// part would give the part back.
import { buildChartCsv, CSV_SOURCE } from "../../utils/chartCsv";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { shortNameOf } from "../../utils/policyDetails";
import shapes from "../../lib/geo/councilShapes.json";

export const COUNCIL_SHAPES = shapes;
export const WITHHELD = "withheld";
export const PACKAGE_ID = "package";

/**
 * The two ways to show the change. The colour scale's extent is fixed in
 * advance, never taken from the figures, as on the Autumn Budget 2026 map
 * (utils/geography/scale.js there): ±£50 a year, or ±0.05% of income.
 * pct_change is in per cent, so 0.05 is 0.05%.
 */
export const COUNCIL_METRICS = {
  avg_change_gbp: {
    option: "absolute",
    label: "£ per household",
    unit: "Average change per household (£ a year)",
    csvUnits: "£ per household per year (average change in household net income)",
    extent: 50,
    decimals: 2,
  },
  pct_change: {
    option: "relative",
    label: "% of income",
    unit: "Average change in household net income (%)",
    csvUnits: "per cent of household net income (average change)",
    extent: 0.05,
    decimals: 3,
  },
};
export const metricFor = (option) => (option === "relative" ? "pct_change" : "avg_change_gbp");

const isValue = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * One entry per council in the shapes' order: {code, name, value, status,
 * reason}. status is "shown", "withheld" (a withheld cell in the
 * selection), or "none" (a selected policy with council figures has none
 * for this council). A selected policy with no council figures for the
 * year (one that starts later, or is not in the table) adds nothing.
 *
 * @param {Array<Object>} rows - results.json council_impact
 * @param {Array<string>} selectedIds - The selected measures' ids
 * @param {number} year
 * @param {string} metric - "avg_change_gbp" or "pct_change"
 */
export function councilValues(rows, selectedIds, year, metric) {
  const chosen = new Set(selectedIds);
  const byMeasure = new Map();
  for (const row of rows ?? []) {
    if (row.year !== year || row.measure_id === PACKAGE_ID || !chosen.has(row.measure_id)) continue;
    if (!byMeasure.has(row.measure_id)) byMeasure.set(row.measure_id, new Map());
    byMeasure.get(row.measure_id).set(row.council_code, row);
  }
  return shapes.councils.map(({ code, name }) => {
    let value = 0;
    let status = byMeasure.size ? "shown" : "none";
    let reason = null;
    let shownName = name;
    for (const cells of byMeasure.values()) {
      const cell = cells.get(code);
      if (cell?.council_name) shownName = cell.council_name;
      if (!cell) {
        if (status === "shown") status = "none";
      } else if (cell.withheld || !isValue(cell[metric])) {
        status = "withheld";
        reason = reason ?? cell.withheld ?? null;
      } else {
        value += cell[metric];
      }
    }
    return { code, name: shownName, value: status === "shown" ? value : null, status, reason };
  });
}

/** Whether the table has any council figure for the year. */
export const hasCouncilFigures = (rows, year) => (rows ?? []).some((row) => row.year === year);

/**
 * The selected policies with no council figures for the year (scored
 * nationally but not run by council, or starting later): councilValues
 * adds nothing for them, so the card and the CSV name them.
 */
export function withoutCouncilFigures(rows, selected, year) {
  const have = new Set((rows ?? []).filter((row) => row.year === year).map((row) => row.measure_id));
  return (selected ?? []).filter((measure) => !have.has(measure.id));
}

/** The line naming them: "Leaves out A and B, which have no council figures for 2027-28." */
export function leftOutNote(left, yearLabel) {
  if (!left.length) return null;
  const names = left.map((m) => shortNameOf(m));
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  return `Leaves out ${list}, which ${left.length === 1 ? "has" : "have"} no council figures for ${yearLabel}.`;
}

// The scale: amber at a loss, light grey at no change, teal at a gain, each
// half in RGB, symmetric round 0 and clamped at its ends, drawn in a
// hundred steps (as the Autumn Budget 2026 map's scaleColour)
export const SCALE_COLOURS = Object.freeze({ loss: CHART_COLOURS.loss, neutral: CHART_COLOURS.grid, gain: CHART_COLOURS.mapGain });
const STEPS = 100;
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (parts) => `#${parts.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const mix = (from, to, t) => hexOf(rgb(from).map((a, i) => a + (rgb(to)[i] - a) * t));

/** A value's colour, as #rrggbb, on a scale from −extent to +extent. */
export function scaleColour(value, extent) {
  if (!isValue(value) || !(extent > 0)) return SCALE_COLOURS.neutral;
  const t = Math.max(-1, Math.min(1, value / extent));
  const step = Math.round(Math.abs(t) * STEPS) / STEPS;
  if (step === 0) return SCALE_COLOURS.neutral;
  return t < 0 ? mix(SCALE_COLOURS.neutral, SCALE_COLOURS.loss, step) : mix(SCALE_COLOURS.neutral, SCALE_COLOURS.gain, step);
}

/** The scale as a CSS gradient, left (loss) to right (gain). */
export const SCALE_GRADIENT = `linear-gradient(to right, ${SCALE_COLOURS.loss}, ${SCALE_COLOURS.neutral}, ${SCALE_COLOURS.gain})`;

const MINUS = "−";

/** £12.34 or 0.012%, signed: "+£12.34", "−0.012%", "£0" / "0%". */
export function formatCouncilValue(value, metric) {
  if (!isValue(value)) return "";
  const { decimals } = COUNCIL_METRICS[metric];
  const shown = Math.abs(value).toFixed(metric === "pct_change" ? decimals : value % 1 === 0 ? 0 : 2);
  if (Number(shown) === 0) return metric === "pct_change" ? "0%" : "£0";
  const sign = value < 0 ? MINUS : "+";
  return metric === "pct_change" ? `${sign}${shown}%` : `${sign}£${shown}`;
}

/** The scale's three labels: "−£50 or less", "£0", "+£50 or more" (or %): its colours stop at the ends. */
export function scaleLabels(metric) {
  const { extent } = COUNCIL_METRICS[metric];
  return [`${formatCouncilValue(-extent, metric)} or less`, formatCouncilValue(0, metric), `${formatCouncilValue(extent, metric)} or more`];
}

/** Councils by their figure, largest gain first; the withheld and those with no figure last, by name. */
export function rankCouncils(values) {
  const shown = values.filter((v) => v.status === "shown").sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
  const rest = values.filter((v) => v.status !== "shown").sort((a, b) => a.name.localeCompare(b.name));
  return [...shown, ...rest];
}

/**
 * The card's one sentence: where the average household's change is largest
 * and smallest, and how many councils are withheld. Descriptive only.
 */
export function councilSentence(values, metric, yearLabel) {
  const shown = values.filter((v) => v.status === "shown");
  const withheld = values.filter((v) => v.status === "withheld").length;
  const held = withheld ? ` ${withheld} of the ${values.length} councils are withheld.` : "";
  if (shown.length === 0) {
    return withheld ? `Every council's figure for ${yearLabel} is withheld.` : `No council figures for this selection in ${yearLabel}.`;
  }
  const [top] = rankCouncils(shown);
  const bottom = rankCouncils(shown).at(-1);
  const what = metric === "pct_change" ? "The average change in household income" : "The average household's change";
  if (shown.length === 1 || top.value === bottom.value) {
    return `${what} is ${formatCouncilValue(top.value, metric)} in ${shown.length === 1 ? top.name : "every council shown"}.${held}`;
  }
  return `${what} ranges from ${formatCouncilValue(bottom.value, metric)} in ${bottom.name} to ${formatCouncilValue(top.value, metric)} in ${top.name}.${held}`;
}

/** The CSV of the map and the table: "withheld" for a withheld council, never a number. */
export function councilCsv(values, { metric, title, placeholder = false, leftOut = null }) {
  const { unit, csvUnits, decimals } = COUNCIL_METRICS[metric];
  return buildChartCsv({
    title,
    units: csvUnits,
    source: `${CSV_SOURCE}; council areas: ONS S12 codes`,
    columns: [
      { key: "name", label: "Council area" },
      { key: "code", label: "ONS code" },
      { key: "value", label: unit, decimals },
    ],
    rows: rankCouncils(values).map((v) => ({
      name: v.name,
      code: v.code,
      value: v.status === "withheld" ? WITHHELD : v.status === "none" ? undefined : v.value,
    })),
    notes: [
      values.some((v) => v.status === "withheld") &&
        "withheld: the figure rests on too few survey households to publish, or would give a withheld figure back",
      leftOut,
      placeholder && "Placeholder figures: not results of the Scottish Budget 2027-28",
    ].filter(Boolean),
  });
}

/** The card's "About this chart". */
export const COUNCIL_INFO = {
  shows:
    "The average change in household net income in each of Scotland's 32 council areas from the selected policies in the year shown, as £ a year per household or as a share of income. Teal is a gain, amber a loss; a hatched area is withheld.",
  how: [
    "We run PolicyEngine UK on its households with and without the policies and average the change over the households in each council area, weighted to the area's population.",
    "With several policies selected, each council's figure adds each policy's own effect.",
    "The colour scale is fixed in advance (±£50 a year, or ±0.05% of income) and the same for every selection and year; a larger change takes the darkest colour.",
  ],
  definitions: [{ term: "Council area", meaning: "One of Scotland's 32 local authorities, by its ONS code." }, { ref: "withheld" }],
  caveats: [
    "A council's figure rests on far fewer survey households than a figure for Scotland, so it is less certain; a figure resting on too few is withheld, as is one that would give a withheld figure back.",
  ],
  sources: [
    { label: "PolicyEngine UK microsimulation" },
    {
      label: "Boundaries: Office for National Statistics (Open Government Licence v3.0); contains OS data © Crown copyright and database right 2021",
      href: "https://geoportal.statistics.gov.uk/",
    },
  ],
  method: { anchor: "population", label: "How the population results are made" },
};
