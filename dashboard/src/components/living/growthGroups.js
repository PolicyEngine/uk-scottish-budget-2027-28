// The income groups of the two "Growth across the distribution" cards (the
// Pre-measures forecast's, and Living standards' with the policies): fifths
// or tenths of people in Scotland, ranked by household income. The choice is
// the Autumn Budget 2026 dashboard's (its DecileGrowthSection's GROUPINGS:
// "Fifths", "Tenths"), worded plainly on the page; the words quintile and
// decile are only in About this chart and in a download's column.
//
// Fifths are the default. A file with no fifth rows offers tenths only, and
// the choice is then not shown. The two cards share the one choice, kept in
// the address when it is not the default (?groups=tenths).
import { useSyncExternalStore } from "react";
import { barShape, incomeGroupColours } from "../../utils/chartTheme";

const ORDINAL_ENDS = ["th", "st", "nd", "rd"];
/** "1st", "2nd", "3rd", "4th" ... "10th". */
export const ordinal = (n) => `${n}${(n % 100 >= 11 && n % 100 <= 13) || n % 10 > 3 ? "th" : ORDINAL_ENDS[n % 10]}`;

/** "3", "3 and 4", "3, 4 and 5". */
export const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

function grouping({ id, label, key, outlookTable, count, countWord, share, noun, clusterMinWidth, maxBarSize, definition }) {
  const numbers = Array.from({ length: count }, (_, i) => i + 1);
  // The theme's income ramp: amber for the lowest group through grey to teal for the highest
  const colours = incomeGroupColours(count);
  const dataKey = (group) => `g${group}`;
  return Object.freeze({
    id,
    // The choice's label, as the Autumn Budget dashboard words it
    label,
    // The rows' key in results.json's growth_effect and in the outlook file's table
    key,
    outlookTable,
    count,
    countWord,
    // On the page: "fifth", "fifths"
    share,
    plural: `${share}s`,
    // In About this chart and a download's column: "quintile"
    noun,
    numbers,
    colours,
    dataKey,
    /** "1st fifth (lowest)", "2nd fifth", "5th fifth (highest)". */
    name: (group) => `${ordinal(group)} ${share}${group === 1 ? " (lowest)" : group === count ? " (highest)" : ""}`,
    // Each group's bar: the dashboard's bar shape, its end rounded a little, as the bars are thin
    shapes: numbers.map((group) => barShape([dataKey(group)], { radius: 2 })),
    // The image downloads' key: the swatches in order, the two ends named
    legend: numbers.map((group) => ({
      color: colours[group - 1],
      label: group === 1 ? `1 Lowest ${share}` : group === count ? `${group} Highest ${share}` : String(group),
      type: "rect",
    })),
    // The least width a year's cluster of bars keeps on a phone, where the chart scrolls sideways
    clusterMinWidth,
    maxBarSize,
    // What the groups are, for About this chart
    // The groups' entry in About this chart's definitions: the glossary's, or the card's own
    definition,
    about: `People in Scotland are ranked by household income and split into ${countWord} equal groups (income ${noun}s), from the lowest ${share} (1) to the highest (${count}). They are re-ranked each year, so a ${share} is a place in the distribution, not the same people.`,
  });
}

export const GROUPINGS = Object.freeze({
  fifths: grouping({
    id: "fifths",
    label: "Fifths",
    key: "quintile",
    outlookTable: "income_growth_by_quintile",
    count: 5,
    countWord: "five",
    share: "fifth",
    noun: "quintile",
    // Five policy years of 44px and the axis fit a 375px phone's card, with bars as wide as a tenth's there
    clusterMinWidth: 44,
    maxBarSize: 44,
    definition: {
      term: "Income quintiles",
      meaning: "Five groups of people in Scotland, ranked by equivalised household net income, each holding a fifth of the people.",
    },
  }),
  tenths: grouping({
    id: "tenths",
    label: "Tenths",
    key: "decile",
    outlookTable: "income_growth_by_decile",
    count: 10,
    countWord: "ten",
    share: "tenth",
    noun: "decile",
    clusterMinWidth: 80,
    maxBarSize: 30,
    definition: { ref: "incomeGroups" },
  }),
});
export const FIFTHS = GROUPINGS.fifths;
export const TENTHS = GROUPINGS.tenths;

// The order the choice lists them in; the first one a file has is its default
const ORDER = ["fifths", "tenths"];
export const DEFAULT_GROUPING = ORDER[0];
export const GROUPING_PARAM = "groups";

/** The groupings a set of growth_effect rows has, in the choice's order: a fifth row has `quintile`, a tenth row `decile`. */
export const groupingsIn = (rows) => ORDER.filter((id) => (Array.isArray(rows) ? rows : []).some((row) => row?.[GROUPINGS[id].key] != null));

/** The groupings the outlook file has growth for, in the choice's order: an absent or empty table is not offered. */
export const outlookGroupings = (doc) => ORDER.filter((id) => Array.isArray(doc?.[GROUPINGS[id].outlookTable]) && doc[GROUPINGS[id].outlookTable].length > 0);

/** The grouping the address asks for: "tenths" when ?groups=tenths, else the default. */
export function readGrouping() {
  if (typeof window === "undefined") return DEFAULT_GROUPING;
  const asked = new URLSearchParams(window.location.search).get(GROUPING_PARAM);
  return ORDER.includes(asked) ? asked : DEFAULT_GROUPING;
}

// Every card showing the choice, so one card's change redraws the other
const listeners = new Set();

/** Keep the grouping in the address when it is not the default, and tell every card. */
export function writeGrouping(value) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (value === DEFAULT_GROUPING || !ORDER.includes(value)) params.delete(GROUPING_PARAM);
  else params.set(GROUPING_PARAM, value);
  const search = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
  listeners.forEach((listener) => listener());
}

function subscribe(listener) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

/**
 * The grouping a growth card draws and the Options group that chooses it.
 * The choice is read from the address and shared by every card that calls
 * this, so the two growth cards never differ.
 *
 * @param {string[]} offered - The groupings the card's file has (groupingsIn, outlookGroupings)
 * @returns {[Object, Object|null]} The grouping drawn (one of GROUPINGS:
 *   the chosen one when the file has it, else the first it has, else
 *   tenths), and the ControlBar option group, null when the file offers
 *   fewer than two
 */
export function useGrowthGroups(offered) {
  const choice = useSyncExternalStore(subscribe, readGrouping, () => DEFAULT_GROUPING);
  const id = offered.includes(choice) ? choice : (offered[0] ?? "tenths");
  const option =
    offered.length > 1
      ? {
          label: "Income groups",
          value: id,
          onChange: writeGrouping,
          options: offered.map((value) => ({ value, label: GROUPINGS[value].label })),
        }
      : null;
  return [GROUPINGS[id], option];
}
