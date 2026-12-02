// The poverty measure the Pre-measures forecast's Poverty sub-tab shows: one
// choice for its three cards, so a change in any card's Options moves all of
// them, kept in the address (?ls_poverty=relative_ahc). Ported from the
// Autumn Budget 2026 dashboard (utils/livingStandards/povertyMeasure.js and
// livingStandards/PovertyMeasurePills.jsx). It opens on absolute poverty
// before housing costs, as that dashboard does (María Juaristi, 2 December
// 2026). A measure is "<line>_<housing>" ("absolute_bhc").
import { useCallback, useEffect, useState } from "react";

const EVENT = "ls-poverty-measure";
export const POVERTY_PARAM = "ls_poverty";
export const POVERTY_MEASURES = ["absolute_bhc", "absolute_ahc", "relative_bhc", "relative_ahc"];
export const DEFAULT_POVERTY_MEASURE = "absolute_bhc";

function readMeasure() {
  if (typeof window === "undefined") return DEFAULT_POVERTY_MEASURE;
  const value = new URLSearchParams(window.location.search).get(POVERTY_PARAM);
  return POVERTY_MEASURES.includes(value) ? value : DEFAULT_POVERTY_MEASURE;
}

/** The shared measure ("absolute_bhc") and a setter that moves every user of it. */
export function usePovertyMeasure() {
  const [measure, setMeasure] = useState(readMeasure);
  useEffect(() => {
    const onChange = (event) => setMeasure(event.detail);
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  const choose = useCallback((value) => {
    if (!POVERTY_MEASURES.includes(value)) return;
    const params = new URLSearchParams(window.location.search);
    if (value === DEFAULT_POVERTY_MEASURE) params.delete(POVERTY_PARAM);
    else params.set(POVERTY_PARAM, value);
    const search = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
    window.dispatchEvent(new CustomEvent(EVENT, { detail: value }));
  }, []);
  return [measure, choose];
}

/** The measures a file's rows have, in the order offered. */
export const measuresIn = (rows) => POVERTY_MEASURES.filter((measure) => (rows ?? []).some((row) => row.measure === measure));

/**
 * The measure drawn: the one chosen when the rows have it, else the same
 * housing costs on the other line (a file with relative poverty only), else
 * the first they have; null for none.
 */
export function measureShown(chosen, available) {
  if (available.includes(chosen)) return chosen;
  const housing = chosen.split("_")[1];
  return available.find((measure) => measure.endsWith(housing)) ?? available[0] ?? null;
}

const lineOf = (measure) => (measure.startsWith("absolute") ? "absolute" : "relative");

/** "absolute poverty before housing costs": the measure inside a sentence. */
export const povertyWords = (measure) => `${lineOf(measure)} poverty ${housingWords(measure)}`;
/** "after housing costs" */
export const housingWords = (measure) => (measure.endsWith("ahc") ? "after housing costs" : "before housing costs");
/** The median the measure is drawn from, in words. */
export const medianWords = (measure) => (lineOf(measure) === "absolute" ? "the 2024-25 UK median income, held constant in real terms" : "the UK median income for the same year");
/** What the line is, for "About this chart". */
export const lineDefinition = (measure) =>
  lineOf(measure) === "absolute"
    ? "Absolute poverty: equivalised household income below 60% of the 2024-25 UK median, held constant in real terms."
    : "Relative poverty as the Scottish Government measures it: equivalised household income below 60% of the UK median for the same year.";
/** What to keep in mind on the absolute line, whose median is the official one; null on the relative line. */
export const lineCaveat = (measure) =>
  lineOf(measure) === "absolute"
    ? "The absolute line is drawn from the official 2024-25 median. The model's own 2024-25 median is higher, so absolute poverty in that year is below relative poverty: read the change over the years, not the gap between the two measures."
    : null;
/** The measure's term in the shared glossary. */
export const lineTerm = (measure) => (lineOf(measure) === "absolute" ? "absolutePoverty" : "relativePoverty");

const LINES = [
  { value: "absolute", label: "Absolute" },
  { value: "relative", label: "Relative" },
];
const HOUSING = [
  { value: "bhc", label: "Before housing costs" },
  { value: "ahc", label: "After housing costs" },
];

/** The measure as two option groups for a card's Options (ControlBar): the poverty line, then housing costs. */
export function povertyMeasureOptions(measure, available, onChange) {
  const [line, housing] = measure.split("_");
  const has = (l, h) => available.includes(`${l}_${h}`);
  return [
    {
      label: "Poverty line",
      value: line,
      onChange: (l) => onChange(`${l}_${has(l, housing) ? housing : HOUSING.find((h) => has(l, h.value)).value}`),
      options: LINES.map((l) => {
        const offered = HOUSING.some((h) => has(l.value, h.value));
        return { ...l, disabled: !offered, title: offered ? undefined : "Not available for this breakdown" };
      }),
    },
    {
      label: "Housing costs",
      value: housing,
      onChange: (h) => onChange(`${has(line, h) ? line : LINES.find((l) => has(l.value, h)).value}_${h}`),
      options: HOUSING.map((h) => {
        const offered = LINES.some((l) => has(l.value, h.value));
        return { ...h, disabled: !offered, title: offered ? undefined : "Not available for this breakdown" };
      }),
    },
  ];
}
