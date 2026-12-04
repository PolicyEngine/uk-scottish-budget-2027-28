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

/** The survey-household bands under 30: a council figure on one is shown, and said to be uncertain. */
export const THIN_BANDS = new Set(["<10", "10–29"]);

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
 * reason, parts, leftOut}. `parts` is each selected policy's own figure
 * there ({id, value, withheld}); `value` adds the figures shown. A policy
 * whose cell is withheld is left out of the council's figure and listed in
 * `leftOut`, as on the decile chart (María Juaristi, 2 December 2026):
 * before, one withheld cell withheld the whole council, and one thin
 * measure hatched 21 councils of 32 on the first real figures. Nothing new
 * is published: each figure added is a cell the file already gives.
 * status is "shown" (at least one figure), "withheld" (cells, but none
 * with a figure: the withheld policy alone) or "none" (a selected policy
 * with council figures has no cell for this council). A selected policy
 * with no council figures for the year (one that starts later, or is not
 * in the table) adds nothing.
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
  // The parts in the selection's order, as the key and the legends list the policies
  const ids = selectedIds.filter((id) => byMeasure.has(id));
  return shapes.councils.map(({ code, name }) => {
    let value = 0;
    let missing = false;
    let reason = null;
    let shownName = name;
    const parts = [];
    for (const id of ids) {
      const cell = byMeasure.get(id).get(code);
      if (cell?.council_name) shownName = cell.council_name;
      if (!cell) {
        missing = true;
      } else if (cell.withheld || !isValue(cell[metric])) {
        parts.push({ id, value: null, withheld: true });
        reason = reason ?? cell.withheld ?? null;
      } else {
        parts.push({ id, value: cell[metric], withheld: false, band: cell.survey_households ?? null });
        value += cell[metric];
      }
    }
    const any = parts.some((part) => !part.withheld);
    // A figure shown that is not 0 and rests on fewer than 30 survey households
    const thin = parts.some((part) => !part.withheld && part.value !== 0 && THIN_BANDS.has(part.band));
    const status = ids.length === 0 || missing ? "none" : any ? "shown" : "withheld";
    return {
      code,
      name: shownName,
      value: status === "shown" ? value : null,
      status,
      reason: status === "withheld" ? reason : null,
      parts,
      leftOut: status === "shown" ? parts.filter((part) => part.withheld).map((part) => part.id) : [],
      thin: status === "shown" && thin,
    };
  });
}

/** Whether a council shows a figure that leaves a withheld policy out. */
export const isPartialCouncil = (entry) => entry.status === "shown" && entry.leftOut.length > 0;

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
  const partial = values.filter(isPartialCouncil).length;
  const held =
    (withheld ? ` ${withheld} of the ${values.length} councils ${withheld === 1 ? "is" : "are"} withheld.` : "") +
    (partial ? ` In ${partial} of the ${values.length} councils a withheld figure is left out.` : "");
  if (shown.length === 0) {
    return withheld ? `Every council's figure for ${yearLabel} is withheld.` : `No council figures for this selection in ${yearLabel}.`;
  }
  // Councils whose figure rests on fewer than 30 survey households are not
  // named as the ends of the range (Vahid's review of #65): the sentence
  // says how many there are instead
  const firm = shown.filter((v) => !v.thin);
  const thin = shown.length - firm.length;
  const thinText = thin
    ? ` ${thin} of the ${values.length} councils' figures rest on fewer than 30 survey households, so they are uncertain.`
    : "";
  const what = metric === "pct_change" ? "The average change in household income" : "The average household's change";
  if (firm.length === 0) {
    return `Every council's figure shown rests on fewer than 30 survey households, so the figures are uncertain.${held}`;
  }
  const [top] = rankCouncils(firm);
  const bottom = rankCouncils(firm).at(-1);
  const among = thin ? " among the councils on 30 or more survey households" : "";
  if (firm.length === 1 || top.value === bottom.value) {
    const where = firm.length === 1 ? top.name : thin ? "each of them" : "every council shown";
    return `${what} is ${formatCouncilValue(top.value, metric)} in ${where}${firm.length === 1 ? "" : among}.${thinText}${held}`;
  }
  return `${what} ranges from ${formatCouncilValue(bottom.value, metric)} in ${bottom.name} to ${formatCouncilValue(top.value, metric)} in ${top.name}${among}.${thinText}${held}`;
}

/**
 * What a policy's council figures need said beside them, by measure id: the
 * property income rates' come from the local-area file, which does not have
 * the Scottish property income total the Scotland-wide data have.
 */
export const COUNCIL_NOTES = {
  scottish_property_income_rates:
    "The property income rates' council figures come from the local-area file, which holds less Scottish property income than the Scotland-wide data, so they are lower than the Scotland-wide figures imply.",
};

/** The notes of the selected policies (COUNCIL_NOTES), in their order. */
export const councilNotes = (selectedIds) => selectedIds.map((id) => COUNCIL_NOTES[id]).filter(Boolean);

/**
 * The CSV of the map and the table: "withheld" for a council with no
 * figure to show, never a number; where a figure leaves a withheld policy
 * out, a column names the policy (`nameOf`: a policy's name from its id).
 */
export function councilCsv(values, { metric, title, placeholder = false, leftOut = null, nameOf = (id) => id }) {
  const { unit, csvUnits, decimals } = COUNCIL_METRICS[metric];
  const partial = values.some(isPartialCouncil);
  return buildChartCsv({
    title,
    units: csvUnits,
    source: `${CSV_SOURCE}; council areas: ONS S12 codes`,
    columns: [
      { key: "name", label: "Council area" },
      { key: "code", label: "ONS code" },
      { key: "value", label: partial ? `${unit}, figures shown` : unit, decimals },
      ...(partial ? [{ key: "leftOut", label: "Left out, as withheld" }] : []),
    ],
    rows: rankCouncils(values).map((v) => ({
      name: v.name,
      code: v.code,
      value: v.status === "withheld" ? WITHHELD : v.status === "none" ? undefined : v.value,
      ...(partial ? { leftOut: v.leftOut.map(nameOf).join("; ") } : {}),
    })),
    notes: [
      values.some((v) => v.status === "withheld") &&
        "withheld: the figure rests on too few survey households to publish, or would give a withheld figure back",
      partial && "A policy whose figure for a council is withheld is left out of that council's figure and named beside it",
      leftOut,
      placeholder && "Placeholder figures: not results of the Scottish Budget 2027-28",
    ].filter(Boolean),
  });
}

/** The card's "About this chart". */
export const COUNCIL_INFO = {
  shows:
    "The average change in household net income in each of Scotland's 32 council areas from the selected policies in the year shown, as £ a year per household or as a share of income. Teal is a gain, amber a loss; a hatched area has no figure that can be shown.",
  how: [
    "We run PolicyEngine UK on its households with and without the policies and average the change over the households in each council area, weighted to the area's population.",
    "With several policies selected, each council's figure adds each policy's own effect. A policy whose figure for a council is withheld is left out of that council's figure; the council's card lists each policy and says which.",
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
