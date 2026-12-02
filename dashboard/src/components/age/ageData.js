// By age's figures, from results.json's age_impact: one cell per measure,
// year and age band ({measure_id, year, age_band, avg_change_gbp,
// survey_households, withheld}), with no package rows. avg_change_gbp gives
// each person the change in the net income of the household they live in
// and averages it over the people in the band, so a selection adds the
// selected measures' own cells, as the decile chart and the council map do.
//
// A cell held back by the disclosure rules has its value null and
// `withheld` set. Only that measure's cell is left out of its band: the
// other selected measures' figures are shown, the net adds the figures
// shown and the page names what it leaves out (households/decileData.js
// decilePoints, the pattern followed here). A band is withheld as a whole
// only when no selected measure has a figure for it. Nothing new is
// published this way: each figure shown is a cell the file already gives,
// and the file never holds a withheld cell's value.
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";
import { tickDecimals } from "../../utils/chartTheme";
import { shortNameOf } from "../../utils/policyDetails";
import { WITHHELD } from "../finances/revenueData";

export { WITHHELD };

/**
 * The age bands, youngest first, as on the Autumn Budget 2026 dashboard
 * (utils/ageImpact.js there): the ONS Labour Force Survey's age groups,
 * with children under 16. `short` is the label where space is short.
 */
export const AGE_BANDS = [
  { key: "0-15", label: "Under 16", short: "<16" },
  { key: "16-24", label: "16 to 24", short: "16–24" },
  { key: "25-34", label: "25 to 34", short: "25–34" },
  { key: "35-49", label: "35 to 49", short: "35–49" },
  { key: "50-64", label: "50 to 64", short: "50–64" },
  { key: "65+", label: "65 and over", short: "65+" },
];
/** Everyone in Scotland: the table's row beside the bands. */
export const ALL_BAND = "all";
export const AGE_GROUPS = [...AGE_BANDS, { key: ALL_BAND, label: "All ages", short: "All ages" }];
/** The measure id of a run of every measure together: never added to a selection. */
export const PACKAGE_ID = "package";

/** The group for a key (a key the page does not know keeps its own text). */
export const groupOf = (key) => AGE_GROUPS.find((group) => group.key === key) ?? { key, label: String(key), short: String(key) };
export const groupLabel = (key) => groupOf(key).label;

/** A group as a tooltip's or a row's heading: "Aged 16 to 24", "Aged under 16", "All ages". */
export function agedLabel(key) {
  if (key === ALL_BAND) return groupLabel(key);
  const label = groupLabel(key);
  return `Aged ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

/** Who a group is, inside a sentence: "under-16s", "people aged 16 to 24", "people of all ages". */
export function groupSubject(key) {
  if (key === "0-15") return "under-16s";
  if (key === ALL_BAND) return "people of all ages";
  return `people aged ${groupLabel(key).toLowerCase()}`;
}

/** The units line of every By age CSV. */
export const CSV_UNITS = "£ per person per year (average change in the net income of the household each person lives in)";

const isValue = (value) => typeof value === "number" && Number.isFinite(value);
const own = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => row && row.measure_id !== PACKAGE_ID);

/**
 * What the view shows for results.json's age_impact: "absent" when the file
 * has no such table (an older file: not available), "pending" when it is an
 * empty list (the model has not run yet), else "ready".
 */
export function ageState(rows) {
  if (!Array.isArray(rows)) return "absent";
  return rows.length === 0 ? "pending" : "ready";
}

/** Whether the table has any figure by age for the year. */
export const hasAgeFigures = (rows, year) => own(rows).some((row) => row.year === year);

/** The selected measures with rows by age for the year, in the order given. */
export function withAgeFigures(rows, selected, year) {
  const have = new Set(own(rows).filter((row) => row.year === year).map((row) => row.measure_id));
  return (selected ?? []).filter((measure) => have.has(measure.id));
}

/**
 * The selected measures with no rows by age for the year: they add nothing
 * to a figure, so each card and its CSV name them (as area/councilData.js
 * withoutCouncilFigures).
 */
export function withoutAgeFigures(rows, selected, year) {
  const have = new Set(own(rows).filter((row) => row.year === year).map((row) => row.measure_id));
  return (selected ?? []).filter((measure) => !have.has(measure.id));
}

/** "A", "A and B", "A, B and C". */
export function listWords(items) {
  if (items.length < 2) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

/** The line naming them: "Leaves out A and B, which have no figures by age for 2027-28." */
export function noAgeFiguresNote(left, yearText) {
  if (!left.length) return null;
  return `Leaves out ${listWords(left.map((m) => shortNameOf(m)))}, which ${left.length === 1 ? "has" : "have"} no figures by age for ${yearText}.`;
}

/** A measure's cell for a year and group: its value, or that it is withheld, or that the table has none. */
export function cellFigure(rows, id, year, band) {
  const cell = own(rows).find((row) => row.measure_id === id && row.year === year && row.age_band === band);
  if (!cell) return { value: null, withheld: false, missing: true };
  if (cell.withheld || !isValue(cell.avg_change_gbp)) return { value: null, withheld: true, missing: false };
  return { value: cell.avg_change_gbp, withheld: false, missing: false };
}

/**
 * One group's figure for a selection and year: each measure's own value
 * under its series key (`parts`: null where it has no cell, or a withheld
 * one), the net change of the figures shown (null with none), and
 * `leftOut`: the series keys of the measures whose cell is withheld there.
 * `withheld` is true only when the group has a withheld cell and no figure
 * at all; `missing` when no selected measure has a cell for it.
 *
 * @param {Array<Object>} rows - results.json age_impact
 * @param {Array<{id: string, seriesKey: string}>} measures - The selected measures, in the catalogue's order
 */
export function groupFigure(rows, measures, year, band) {
  const parts = {};
  const leftOut = [];
  let net = 0;
  let any = false;
  let cells = 0;
  for (const measure of measures) {
    const figure = cellFigure(rows, measure.id, year, band);
    if (!figure.missing) cells += 1;
    if (figure.withheld) leftOut.push(measure.seriesKey);
    parts[measure.seriesKey] = figure.value;
    if (isValue(figure.value)) {
      net += figure.value;
      any = true;
    }
  }
  return { parts, netChange: any ? net : null, withheld: !any && leftOut.length > 0, leftOut, missing: cells === 0 };
}

/**
 * Average change by age's points, one per band (youngest first): each
 * selected measure's own value under its series key, `netChange`,
 * `withheld` and `leftOut`, as the decile chart's points (decilePoints), so
 * the same tooltip (ChartTooltip.jsx SegmentTooltip) reads them.
 */
export function agePoints(rows, measures, year) {
  return AGE_BANDS.map((band) => {
    const figure = groupFigure(rows, measures, year, band.key);
    return { ...figure.parts, band: band.key, label: band.label, short: band.short, withheld: figure.withheld, netChange: figure.netChange, leftOut: figure.leftOut };
  });
}

/** Whether a point shows figures but leaves a withheld one out. */
export const isPartial = (point) => !point.withheld && point.leftOut.length > 0;

/**
 * The withheld cells, by measure: [{measure, bands}] for the measures with
 * a withheld cell in a band that still shows other figures, in the
 * measures' order (`bands`: the bands' labels). The card's note names them.
 */
export function leftOutBands(points, measures) {
  return measures
    .map((measure) => ({
      measure,
      bands: points.filter((point) => isPartial(point) && point.leftOut.includes(measure.seriesKey)).map((point) => point.label),
    }))
    .filter((entry) => entry.bands.length > 0);
}

/** "Policy A for the age groups 16 to 24 and 65 and over; Policy B for the age group under 16". */
export function leftOutBandsText(blocks) {
  return blocks
    .map(({ measure, bands }) => `${shortNameOf(measure)} for the age group${bands.length > 1 ? "s" : ""} ${listWords(bands.map(lowerFirst))}`)
    .join("; ");
}

const lowerFirst = (text) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/** Whether a measure moves any age group in `year` (a non-zero or withheld cell). */
export function ageHasEffect(rows, id, year) {
  return own(rows).some(
    (row) => row.measure_id === id && row.year === year && (row.withheld || !isValue(row.avg_change_gbp) || Math.abs(row.avg_change_gbp) > 0),
  );
}

// Money in words and on the page ---------------------------------------

const MINUS = "−";

/**
 * A change's size as text, without its sign: pence under £10 ("£3.20": an
 * average over everyone in an age group is often small), whole pounds from
 * there ("£1,240"). Zero is "£0".
 */
export function poundsText(size) {
  const abs = Math.abs(size);
  if (abs === 0) return "£0";
  if (abs < 9.995) return `£${abs.toFixed(2)}`;
  return `£${Math.round(abs).toLocaleString("en-GB")}`;
}

/** A change with its sign, "+£3.20" or "−£14"; one that reads as zero has none ("£0"). */
export function signedPounds(value) {
  const body = poundsText(value);
  if (!/[1-9]/.test(body)) return "£0";
  return `${value < 0 ? MINUS : "+"}${body}`;
}

/** A figure's text on the page: its change, the word for a withheld one, or that there is none. */
export function figureText(figure) {
  if (figure.withheld) return WITHHELD;
  if (!isValue(figure.value)) return "no figure";
  return signedPounds(figure.value);
}

/** A y or x axis's tick text in pounds: whole pounds, or the decimals the ticks need. */
export function poundTickFormat(ticks) {
  const decimals = tickDecimals(ticks, 0, 2);
  return (value) => {
    const text = Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return value < 0 && Number(text.replace(/,/g, "")) !== 0 ? `${MINUS}£${text}` : `£${text}`;
  };
}

// A sentence's rounding: to the nearest £10 from £50, else to the pound
const aboutPounds = (value) => {
  const size = Math.abs(value);
  return size >= 50 ? Math.round(size / 10) * 10 : Math.round(size);
};
const aboutText = (value) => `about £${aboutPounds(value).toLocaleString("en-GB")}`;
/** "rises by about £120 a year", "falls by about £14 a year", "barely changes". */
const movement = (value) => (aboutPounds(value) === 0 ? "barely changes" : `${value > 0 ? "rises" : "falls"} by ${aboutText(value)} a year`);
const LEAVES_OUT = " This leaves out withheld figures.";

/**
 * Average change by age's one plain sentence: the youngest and the oldest
 * group, rounded. Null when either end has no net change, withheld
 * included, so a withheld figure is never put into words.
 */
export function ageSentence(points) {
  const ends = [points[0], points.at(-1)];
  if (ends.some((point) => !point || point.withheld || !isValue(point.netChange))) return null;
  const [young, old] = ends;
  const tail = points.some(isPartial) ? LEAVES_OUT : "";
  if (aboutPounds(young.netChange) === 0 && aboutPounds(old.netChange) === 0) {
    return `On average, household income barely changes for ${groupSubject(young.band)} or for ${groupSubject(old.band)}.${tail}`;
  }
  return `On average, household income ${movement(young.netChange)} for ${groupSubject(young.band)} and ${movement(old.netChange)} for ${groupSubject(old.band)}.${tail}`;
}

/**
 * The CSV of Average change by age: the band, each measure's own value and
 * the net change of the figures shown, with "withheld" written in a
 * withheld cell (never a blank or 0) and for the net of a band with no
 * figure at all. `measures`: those with rows for the year (withAgeFigures).
 */
export function ageCsv(points, measures, { year, notes = [] }) {
  const partial = points.some(isPartial);
  const rows = points.map((point) => {
    const row = { band: point.label, netChange: point.withheld ? WITHHELD : point.netChange };
    for (const measure of measures) {
      row[measure.seriesKey] = point.withheld || point.leftOut.includes(measure.seriesKey) ? WITHHELD : point[measure.seriesKey];
    }
    return row;
  });
  return buildChartCsv({
    title: `Average change by age, ${fiscalYear(year)}`,
    units: CSV_UNITS,
    columns: [
      { key: "band", label: "Age group" },
      ...measures.map((measure) => ({ key: measure.seriesKey, label: measure.label ?? measure.name, decimals: 2 })),
      { key: "netChange", label: partial ? "Net change, figures shown" : "Net change", decimals: 2 },
    ],
    rows,
    notes: [partial && "A withheld figure is left out of its age group's net change", ...notes].filter(Boolean),
  });
}

// Change by year ---------------------------------------------------------

/**
 * Change by year's points, one per policy year: the selected measures' net
 * change for the chosen band (`group`) and for everyone (`all`), each with
 * whether it is withheld (no figure at all) and the series keys it leaves
 * out. `missing`: the table has no row for the year, so the chart leaves
 * the year out.
 *
 * @param {Array<Object>} rows - results.json age_impact
 * @param {Array<{id: string, seriesKey: string}>} measures - The selected measures
 * @param {Array<{year: number, label: string}>} years - meta.years
 * @param {string} band - The chosen age band's key
 */
export function trendPoints(rows, measures, years, band) {
  return years.map(({ year, label }) => {
    const group = groupFigure(rows, measures, year, band);
    const all = groupFigure(rows, measures, year, ALL_BAND);
    return {
      year,
      label,
      missing: !hasAgeFigures(rows, year),
      group: group.netChange,
      all: all.netChange,
      groupWithheld: group.withheld,
      allWithheld: all.withheld,
      groupLeftOut: group.netChange === null ? [] : group.leftOut,
      allLeftOut: all.netChange === null ? [] : all.leftOut,
    };
  });
}

/** The two series of Change by year: the chosen band, then all ages. */
export const trendSeries = (band) => [
  { key: "group", label: groupLabel(band), short: groupOf(band).short, withheld: "groupWithheld", leftOut: "groupLeftOut" },
  { key: "all", label: groupLabel(ALL_BAND), short: groupOf(ALL_BAND).short, withheld: "allWithheld", leftOut: "allLeftOut" },
];

/** Whether a year's point leaves a withheld figure out of a net it shows. */
export const isPartialYear = (point) => point.groupLeftOut.length > 0 || point.allLeftOut.length > 0;

/**
 * The withheld cells behind Change by year's nets, in words: for each
 * series and measure, the years whose net leaves the measure out.
 * "Policy A for 16 to 24 in 2027-28 and 2028-29; Policy A for all ages in 2027-28".
 */
export function trendLeftOutText(points, measures, band) {
  const out = [];
  for (const series of trendSeries(band)) {
    for (const measure of measures) {
      const labels = points.filter((point) => point[series.leftOut].includes(measure.seriesKey)).map((point) => point.label);
      if (labels.length) out.push(`${shortNameOf(measure)} for ${lowerFirst(series.label)} in ${listWords(labels)}`);
    }
  }
  return out.join("; ");
}

/** The figures with nothing to show, in words: "16 to 24 in 2027-28; all ages in 2027-28 and 2028-29". */
export function trendWithheldText(points, band) {
  return trendSeries(band)
    .map((series) => {
      const labels = points.filter((point) => point[series.withheld]).map((point) => point.label);
      return labels.length ? `${lowerFirst(series.label)} in ${listWords(labels)}` : null;
    })
    .filter(Boolean)
    .join("; ");
}

/**
 * The selected measures with no rows by age in some year the table covers,
 * in words: "Leaves out A, which has no figures by age for 2027-28." One
 * sentence per measure; null when every measure has rows in every year.
 */
export function trendNoFiguresNote(rows, selected, years) {
  const covered = years.filter(({ year }) => hasAgeFigures(rows, year));
  const lines = (selected ?? [])
    .map((measure) => {
      const labels = covered.filter(({ year }) => withoutAgeFigures(rows, [measure], year).length > 0).map(({ label }) => label);
      return labels.length ? `Leaves out ${shortNameOf(measure)}, which has no figures by age for ${listWords(labels)}.` : null;
    })
    .filter(Boolean);
  return lines.length ? lines.join(" ") : null;
}

/**
 * Change by year's one plain sentence: the chosen band in the first and the
 * last year shown, rounded. Null when either end has no figure, withheld
 * included, so a withheld figure is never put into words.
 */
export function trendSentence(points, band) {
  const shown = points.filter((point) => !point.missing);
  if (!shown.length) return null;
  const ends = shown.length > 1 ? [shown[0], shown.at(-1)] : [shown[0]];
  if (ends.some((point) => point.groupWithheld || !isValue(point.group))) return null;
  const who = groupSubject(band);
  const tail = ends.some((point) => point.groupLeftOut.length > 0) ? LEAVES_OUT : "";
  const [first, last] = ends;
  if (!last) return `On average, household income ${movement(first.group)} for ${who} in ${first.label}.${tail}`;
  const sizes = [aboutPounds(first.group), aboutPounds(last.group)];
  const sameWay = sizes.every((size) => size > 0) && Math.sign(first.group) === Math.sign(last.group);
  if (sizes[0] === sizes[1] && (sameWay || sizes[0] === 0)) {
    return `On average, household income ${movement(first.group)} for ${who} in both ${first.label} and ${last.label}.${tail}`;
  }
  const then = sameWay ? `by ${aboutText(last.group)}` : movement(last.group);
  return `On average, household income ${movement(first.group)} for ${who} in ${first.label} and ${then} in ${last.label}.${tail}`;
}

/**
 * The CSV of Change by year: a row per year shown, the chosen band's net
 * change and everyone's, "withheld" where a figure has nothing to show, and,
 * where a net leaves a withheld policy out, a column naming the policy.
 */
export function trendCsv(points, measures, { band, notes = [] }) {
  const shown = points.filter((point) => !point.missing);
  const partial = shown.some(isPartialYear);
  const nameOf = (seriesKey) => shortNameOf(measures.find((measure) => measure.seriesKey === seriesKey)) || seriesKey;
  const series = trendSeries(band);
  return buildChartCsv({
    title: `Change by year, ${groupLabel(band)} and all ages`,
    units: `${CSV_UNITS}; the selected policies' own effects added`,
    columns: [
      { key: "year", label: "Year" },
      ...series.map((s) => ({ key: s.key, label: partial ? `${s.label}, figures shown` : s.label, decimals: 2 })),
      ...(partial ? series.map((s) => ({ key: s.leftOut, label: `Left out of ${lowerFirst(s.label)}, as withheld` })) : []),
    ],
    rows: shown.map((point) => ({
      year: point.label,
      ...Object.fromEntries(series.map((s) => [s.key, point[s.withheld] ? WITHHELD : point[s.key] ?? undefined])),
      ...Object.fromEntries(series.map((s) => [s.leftOut, point[s.leftOut].map(nameOf).join("; ")])),
    })),
    notes: [
      shown.some((point) => point.groupWithheld || point.allWithheld) && "withheld: the figure rests on too few survey households to publish",
      partial && "A policy whose figure is withheld is left out of that net change and named beside it",
      ...notes,
    ].filter(Boolean),
  });
}

// Effect of each policy ----------------------------------------------------

/**
 * Effect of each policy's rows: one per selected measure with rows by age
 * for the year, each with its own figure for the two groups (`a`, `b`:
 * cellFigure), largest effect first by the larger of the figures shown. A
 * row with no figure to show comes last, so a place never says how large a
 * withheld figure is; ties keep the measures' order.
 *
 * @param {Array<Object>} rows - results.json age_impact
 * @param {Array<{id: string}>} measures - The selected measures, in the catalogue's order
 */
export function policyRows(rows, measures, year, bandA, bandB) {
  return withAgeFigures(rows, measures, year)
    .map((measure, index) => {
      const a = cellFigure(rows, measure.id, year, bandA);
      const b = cellFigure(rows, measure.id, year, bandB);
      const shown = [a.value, b.value].filter(isValue).map(Math.abs);
      return { id: measure.id, measure, name: shortNameOf(measure), a, b, size: shown.length ? Math.max(...shown) : -1, index };
    })
    .sort((x, y) => y.size - x.size || x.index - y.index);
}

const effect = (value) => (aboutPounds(value) === 0 ? "almost no change" : `${value > 0 ? "a gain" : "a loss"} of ${aboutText(value)} a year`);

/**
 * Effect of each policy's one plain sentence: the policy with the largest
 * figure shown, for the two groups. A withheld figure is never put into
 * words: the sentence names only the groups with a figure, and says it is
 * the largest of the figures shown when any row has a withheld one. Null
 * when no row has a figure that rounds to £1 a year or more.
 */
export function policySentence(rows, bandA, bandB) {
  const [top] = rows;
  if (!top || !(top.size > 0)) return null;
  const figures = [
    [top.a, bandA],
    [top.b, bandB],
  ].filter(([figure]) => isValue(figure.value));
  if (!figures.some(([figure]) => aboutPounds(figure.value) > 0)) return null;
  const parts = figures.map(([figure, band]) => `${effect(figure.value)} for ${groupSubject(band)}`);
  const held = rows.some((row) => row.a.withheld || row.b.withheld);
  const lead = rows.length > 1 ? `${top.name} has the largest effect${held ? " of the figures shown" : ""}` : top.name;
  return `${lead}: ${listWords(parts)}.`;
}

/** The CSV of Effect of each policy: a row per policy, its figure for each group, "withheld" for a withheld one. */
export function policyCsv(rows, { year, bandA, bandB, notes = [] }) {
  const cell = (figure) => (figure.withheld ? WITHHELD : figure.value ?? undefined);
  return buildChartCsv({
    title: `Effect of each policy by age group, ${fiscalYear(year)}`,
    units: `${CSV_UNITS}; each policy's own effect`,
    columns: [
      { key: "name", label: "Policy" },
      { key: "a", label: groupLabel(bandA), decimals: 2 },
      { key: "b", label: groupLabel(bandB), decimals: 2 },
    ],
    rows: rows.map((row) => ({ name: row.measure.label ?? row.measure.name ?? row.name, a: cell(row.a), b: cell(row.b) })),
    notes: [
      rows.some((row) => row.a.withheld || row.b.withheld) && "withheld: the figure rests on too few survey households to publish",
      ...notes,
    ].filter(Boolean),
  });
}

// About this chart -------------------------------------------------------------

const HOW_PERSON =
  "Each person takes the change in the net income of the household they live in, with a policy and without it. The figure is the average over the people in the age group.";
const CAVEAT_WITHHELD = "A figure that rests on too few survey households is withheld. It is shown as withheld, never as zero.";
const CAVEAT_NOT_COST =
  "A household's change is counted once for each of its members, so the age groups do not add up to the cost of the policies.";
const DEFINITIONS = [{ ref: "netIncome" }, { ref: "ownRuns" }, { ref: "withheld" }];

export const AGE_CHANGE_INFO = {
  shows:
    "The average change in household net income per person in each age group in Scotland, in £ a year, with the selected policies in the year shown.",
  how: [HOW_PERSON, "Each bar stacks the selected policies' own effects, gains above zero and losses below; the line marks their total."],
  definitions: DEFINITIONS,
  caveats: [
    CAVEAT_WITHHELD,
    "A policy's withheld figure is left out of its age group's bar and net change, and the note under the chart names it. An age group where no selected policy has a figure has no bar at all.",
    CAVEAT_NOT_COST,
  ],
};

export const AGE_TREND_INFO = {
  shows:
    "The average change in household net income per person for one age group in each policy year, beside the same for people of all ages in Scotland, with the selected policies.",
  how: [HOW_PERSON, "Each bar adds the selected policies' own effects for that year. The shaded year is the one chosen at the top of the page."],
  definitions: DEFINITIONS,
  caveats: [
    CAVEAT_WITHHELD,
    "A policy's withheld figure is left out of that bar, and the note under the chart names it. A bar with no figure to show is not drawn.",
    CAVEAT_NOT_COST,
  ],
};

export const AGE_POLICIES_INFO = {
  shows:
    "The average change in household net income per person from each selected policy on its own, for two age groups side by side, in £ a year in the year shown. The policy with the largest effect is first.",
  how: [HOW_PERSON, "Each row is one policy's own effect. Nothing is added across policies."],
  definitions: DEFINITIONS,
  caveats: [CAVEAT_WITHHELD, "A policy with no figure to show for either group is listed last.", CAVEAT_NOT_COST],
};
