// The people a poverty figure is about (results.json poverty `group`), as
// on the Autumn Budget 2026 dashboard's poverty cards: all people, then
// children, working-age adults and pensioners (the groups of Households
// Below Average Income; each person is in one, so the three add up to all
// people). The two cards of the Poverty sub-tab share one choice, kept in
// the address when it is not all people (?people=children). A file offers
// only the groups it has rows for: one with children's rows only (every
// file before the four groups) offers no choice and shows children.
import { useCallback, useState } from "react";

export const POVERTY_GROUP_PARAM = "people";

/**
 * The groups in the order offered. `who` is the group in a sentence ("the
 * share of people in relative poverty"), `Who` at the start of a label
 * ("People in poverty, change"), `among` the end of a title ("Change in
 * the poverty rate among children": the Autumn Budget's GROUP_SUFFIX),
 * `poverty` the group's poverty as a noun ("child poverty") and `slug` its
 * part of a download's file name.
 */
export const POVERTY_GROUPS = [
  { value: "all", label: "All people", who: "people", Who: "People", among: "", poverty: "poverty", slug: "all-people" },
  { value: "children", label: "Children", who: "children", Who: "Children", among: " among children", poverty: "child poverty", slug: "children" },
  {
    value: "working_age",
    label: "Working-age adults",
    who: "working-age adults",
    Who: "Working-age adults",
    among: " among working-age adults",
    poverty: "working-age poverty",
    slug: "working-age-adults",
  },
  { value: "pensioners", label: "Pensioners", who: "pensioners", Who: "Pensioners", among: " among pensioners", poverty: "pensioner poverty", slug: "pensioners" },
];

const DEFAULT_GROUP = "all";

/** The groups, defined in both cards' "About this chart" when the file offers them: a term of these cards only. */
export const GROUPS_DEFINITION = {
  term: "Children, working-age adults and pensioners",
  meaning: "The groups of people as Households Below Average Income defines them. Each person is in one group, so the three add up to all people.",
};

/** A group's words; all people's for a group the page does not know. */
export const groupOf = (value) => POVERTY_GROUPS.find((group) => group.value === value) ?? POVERTY_GROUPS[0];

/** The groups the poverty table has rows for, in the order offered. */
export const offeredGroups = (rows) => POVERTY_GROUPS.filter((group) => (rows ?? []).some((row) => row.group === group.value));

/**
 * The group shown: the one asked for when the file has rows for it; else
 * all people when it has them; else the first group it has (children, in a
 * file from before the four groups). All people for a table with no rows,
 * so the cards waiting for the model are titled as they will be.
 */
export function resolveGroup(rows, asked) {
  const offered = offeredGroups(rows).map((group) => group.value);
  if (offered.includes(asked)) return asked;
  if (!offered.length || offered.includes(DEFAULT_GROUP)) return DEFAULT_GROUP;
  return offered[0];
}

/**
 * The People choice for a card's Options (ControlBar), under Housing
 * costs; null when the file has one group or none, so there is no choice
 * of one.
 */
export function groupOption(rows, group, onChange) {
  const offered = offeredGroups(rows);
  if (offered.length < 2) return null;
  return { label: "People", value: group, onChange, options: offered.map(({ value, label }) => ({ value, label })) };
}

/** The group the address asks for (?people=), null when it names none. */
export function readGroup() {
  if (typeof window === "undefined") return null;
  const asked = new URLSearchParams(window.location.search).get(POVERTY_GROUP_PARAM);
  return POVERTY_GROUPS.some((group) => group.value === asked) ? asked : null;
}

/** Keep the group in the address when it is not all people. */
export function writeGroup(value) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (value && value !== DEFAULT_GROUP) params.set(POVERTY_GROUP_PARAM, value);
  else params.delete(POVERTY_GROUP_PARAM);
  const search = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

/**
 * [asked, setGroup]: the group asked for, read from the address once and
 * written back on each change. The file decides whether it is shown
 * (resolveGroup).
 */
export function usePovertyGroupParam() {
  const [asked, setAsked] = useState(readGroup);
  const change = useCallback((value) => {
    setAsked(value);
    writeGroup(value);
  }, []);
  return [asked, change];
}
