// Change in poverty by group, on the Pre-measures forecast's Poverty sub-tab: what the card's
// dumbbells read from public/data/outlook.json (docs/RESULTS_SCHEMA.md, The current-law outlook).
//
// The first breakdown is always there: children, working-age adults and pensioners (the person
// types of Households Below Average Income) from `poverty[]`, beside all people. The detailed
// ones (tenure, family type, children by their parents and by the number of children) are in
// `poverty_by_group[]` {year, measure, split, group, value, survey_households, withheld?}, and
// `meta.poverty_splits` names them in display order:
//   [{id, label, of: "all" | "children", groups: [{id, label}]}]
// `of` is the group of `poverty[]` a split divides, drawn as its dashed reference line. The file
// publishes a split only when every one of its groups rests on 30 or more survey households in
// every year, so any of them can be absent, and a file made before the splits has none: the card
// then shows the first breakdown alone. Nothing here is a fixed list of splits.

import { buildChartCsv, CSV_SOURCE } from "../../utils/chartCsv";
import { WITHHELD, formatShare, outlookYears } from "./outlookData";

const isValue = (value) => typeof value === "number" && Number.isFinite(value);

/** Relative poverty only, after housing costs first, worded as the tab's other cards. */
export const POVERTY_MEASURES = [
  { value: "relative_ahc", label: "After housing costs", words: "after housing costs" },
  { value: "relative_bhc", label: "Before housing costs", words: "before housing costs" },
];

/** The group a breakdown divides: its dashed line's name, and who its rates are a share of. */
export const REFERENCE_GROUPS = {
  all: { label: "All people", members: "people" },
  children: { label: "All children", members: "children" },
};

// The breakdown every file has, from `poverty[]`; the only one with a count of people beside each rate
const PERSON_TYPES = {
  id: "person_type",
  label: "Age group",
  of: "all",
  people: true,
  groups: [
    { id: "children", label: "Children" },
    { id: "working_age", label: "Working-age adults" },
    { id: "pensioners", label: "Pensioners" },
  ],
};

// A split or group the file leaves unnamed: its id in words, never the id itself
const plain = (id) => {
  const words = String(id).replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/**
 * The breakdowns the file has, in order: the person types, then each split of `meta.poverty_splits`
 * with rows in `poverty_by_group[]`: [{id, label, of, groups: [{id, label}], split?, people?}].
 * Empty where the file has no poverty rate for any person type and no split.
 */
export function povertyBreakdowns(doc) {
  const out = [];
  const base = Array.isArray(doc?.poverty) ? doc.poverty : [];
  if (PERSON_TYPES.groups.some((group) => base.some((cell) => cell.group === group.id))) out.push(PERSON_TYPES);
  const cells = Array.isArray(doc?.poverty_by_group) ? doc.poverty_by_group : [];
  const splits = Array.isArray(doc?.meta?.poverty_splits) ? doc.meta.poverty_splits : [];
  for (const split of splits) {
    if (!split?.id || out.some((breakdown) => breakdown.id === split.id)) continue;
    const groups = (Array.isArray(split.groups) ? split.groups : []).filter(
      (group) => group?.id && cells.some((cell) => cell.split === split.id && cell.group === group.id),
    );
    if (!groups.length) continue;
    out.push({
      id: split.id,
      split: split.id,
      label: split.label || plain(split.id),
      of: split.of === "children" ? "children" : "all",
      groups: groups.map((group) => ({ id: group.id, label: group.label || plain(group.id) })),
    });
  }
  return out;
}

/** The file's years with a poverty rate: [{year, label}], the years the card can compare. */
export const povertyYears = (doc) => {
  const tables = [doc?.poverty, doc?.poverty_by_group].filter(Array.isArray);
  return outlookYears(doc).filter(({ year }) => tables.some((table) => table.some((cell) => cell.year === year)));
};

/** The measures a breakdown has a rate for, in the card's order. */
export function breakdownMeasures(doc, breakdown) {
  const cells = breakdown.split ? (doc?.poverty_by_group ?? []).filter((cell) => cell.split === breakdown.split) : (doc?.poverty ?? []);
  const groups = new Set(breakdown.groups.map((group) => group.id));
  return POVERTY_MEASURES.filter((measure) => cells.some((cell) => cell.measure === measure.value && groups.has(cell.group))).map((measure) => measure.value);
}

const NO_CELL = { value: null, withheld: false };

/** One cell: its value, or withheld. A withheld cell is never drawn or quoted, whatever value it carries. */
function read(cells, match) {
  const cell = cells.find((candidate) => Object.entries(match).every(([key, value]) => candidate[key] === value));
  if (!cell) return NO_CELL;
  const withheld = Boolean(cell.withheld) || !isValue(cell.value);
  return { value: withheld ? null : cell.value, withheld };
}

// A rate as the page shows it, in per cent to one decimal place (formatShare)
const shown = (rate) => Number((rate * 100).toFixed(1));

/**
 * The change between two rates in percentage points, from the one-decimal figures shown, so that
 * 12.2% beside 11.9% reads −0.3 points. Null unless both are there.
 */
export const pointChange = (from, to) => (from === null || to === null ? null : Number((shown(to) - shown(from)).toFixed(1)));

/**
 * A breakdown's rows for one measure and two years, and its reference group:
 *   {rows: [row], reference: row}
 *   row = {id, label, a, z, aHeld, zHeld, d, people?: {a, z, aHeld, zHeld}}
 * `a` is the rate in the start year and `z` in the end year (fractions; null where withheld or
 * absent), `aHeld` and `zHeld` say which are withheld, `d` is the change in points. With `from`
 * null (a file of one year) there is no start year. The rows run from the highest rate in the end
 * year to the lowest (the start year's where the end year's is not there); a group with no figure
 * in either year comes last, and one the file has no cell for is left out.
 *
 * @param {Object} doc - outlook.json
 * @param {Object} breakdown - One of povertyBreakdowns(doc)
 * @param {string} measure - "relative_ahc" or "relative_bhc"
 * @param {number|null} from - The start year
 * @param {number} to - The end year
 */
export function povertyGroupRows(doc, breakdown, measure, from, to) {
  const base = Array.isArray(doc?.poverty) ? doc.poverty : [];
  const cells = breakdown.split ? (doc?.poverty_by_group ?? []).filter((cell) => cell.split === breakdown.split) : base;
  const counts = Array.isArray(doc?.people_in_poverty) ? doc.people_in_poverty : [];
  const pair = (table, group) => {
    const a = from === null ? NO_CELL : read(table, { year: from, measure, group });
    const z = read(table, { year: to, measure, group });
    return { a: a.value, z: z.value, aHeld: a.withheld, zHeld: z.withheld };
  };
  const row = (group, table) => {
    const rate = pair(table, group.id);
    const out = { id: group.id, label: group.label, ...rate, d: pointChange(rate.a, rate.z) };
    if (breakdown.people) {
      // A count beside a withheld rate is withheld with it
      const people = pair(counts, group.id);
      out.people = { a: rate.aHeld ? null : people.a, z: rate.zHeld ? null : people.z, aHeld: people.aHeld || rate.aHeld, zHeld: people.zHeld || rate.zHeld };
    }
    return out;
  };
  const size = (r) => r.z ?? r.a;
  const rows = breakdown.groups
    .map((group) => row(group, cells))
    .filter((r) => r.a !== null || r.z !== null || r.aHeld || r.zHeld)
    .sort((x, y) => (size(x) === null) - (size(y) === null) || (size(y) ?? 0) - (size(x) ?? 0));
  const reference = row({ id: breakdown.of, label: REFERENCE_GROUPS[breakdown.of].label }, base);
  return { rows, reference };
}

/** "Children, 2025-26" for each withheld rate among the rows and the reference group, in the rows' order. */
export function withheldGroupPoints(rows, reference, fromLabel, toLabel) {
  return [...rows, reference].flatMap((r) => [r.aHeld ? `${r.label}, ${fromLabel}` : null, r.zHeld ? `${r.label}, ${toLabel}` : null].filter(Boolean));
}

/** "+1.2 points", "−0.3 points", "no change". */
export function formatPointChange(change) {
  if (change === null) return "—";
  if (change === 0) return "no change";
  return `${change < 0 ? "−" : "+"}${Math.abs(change).toFixed(1)} points`;
}

/**
 * The card's sentence: the highest rate in the end year, the group it belongs to (as its row
 * names it) and how it has moved since the start year. Null where no group has a figure in the
 * end year, so a withheld figure is never put into words.
 */
export function povertyGroupSentence(rows, { of, words, fromLabel, toLabel }) {
  const top = rows.find((r) => r.z !== null);
  if (!top) return null;
  const change =
    top.d === null
      ? ""
      : top.d === 0
        ? `, the same as in ${fromLabel}`
        : `, ${top.d > 0 ? "up" : "down"} ${Math.abs(top.d).toFixed(1)} points since ${fromLabel}`;
  const poverty = of === "children" ? "relative child poverty" : "relative poverty";
  return `Under current law, the highest rate of ${poverty} ${words} in ${toLabel} is ${formatShare(top.z)} (${top.label})${change}.`;
}

/**
 * The card's CSV: a row per group in the chart's order, then the reference group; a column per
 * year, the change, and for the person types the people in poverty. "withheld" where withheld
 * (the change too, where either year is), never a blank or 0.
 */
export function povertyGroupCsv({ title, breakdown, rows, reference, words, fromLabel, toLabel }) {
  const members = REFERENCE_GROUPS[breakdown.of].members;
  const compared = fromLabel !== null;
  const cell = (value, held) => (held ? WITHHELD : value);
  const all = [...rows, reference];
  return buildChartCsv({
    title,
    units: [
      `Share of the group's ${members} in relative poverty ${words} (fraction: 0.2 is 20%)`,
      compared && "change in percentage points, from the rates as shown to one decimal place",
      breakdown.people && "people in thousands",
    ]
      .filter(Boolean)
      .join("; "),
    source: `${CSV_SOURCE}; current law before the Budget's measures`,
    columns: [
      { key: "label", label: breakdown.label },
      compared && { key: "a", label: fromLabel, decimals: 4 },
      { key: "z", label: toLabel, decimals: 4 },
      compared && { key: "d", label: "Change (points)", decimals: 1 },
      compared && breakdown.people && { key: "peopleA", label: `People in poverty, ${fromLabel}`, decimals: 0 },
      breakdown.people && { key: "peopleZ", label: `People in poverty, ${toLabel}`, decimals: 0 },
    ].filter(Boolean),
    rows: all.map((r) => ({
      label: r.label,
      a: cell(r.a, r.aHeld),
      z: cell(r.z, r.zHeld),
      d: cell(r.d, r.aHeld || r.zHeld),
      peopleA: cell(r.people?.a, r.people?.aHeld),
      peopleZ: cell(r.people?.z, r.people?.zHeld),
    })),
    notes: [
      `${reference.label}: the group the others are part of (the chart's dashed line)`,
      all.some((r) => r.aHeld || r.zHeld || r.people?.aHeld || r.people?.zHeld) && "withheld: the figure rests on too few survey households to publish",
    ].filter(Boolean),
  });
}
