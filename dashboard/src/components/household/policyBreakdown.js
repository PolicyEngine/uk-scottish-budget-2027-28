/**
 * The household table's policy tabs (ProgrammeTable): for each policy that
 * changes this household, its own Before / After / Change table, and all
 * of them together on the By policy tab. Pure, so the page and its tests
 * read the same figures.
 *
 * A policy's tab has up to three parts:
 * - What changes: the measure's parameters for the year, current law beside
 *   the measure (results.json's what_changes, as the Policies cards chart
 *   them: policies/policyParameters.js);
 * - For your household: the table rows the measure moves on its own
 *   (byPolicy.measures[].programmes);
 * - Effect on your net income: the measure's own change, in the whole
 *   pounds the waterfall shows (policyRows), so the tabs and the waterfall
 *   never disagree.
 *
 * Ported from the Autumn Budget 2026 dashboard's utils/policyBreakdown.js.
 * That page works a measure's rows out from the Summary's, with steps
 * written for each kind of UK parameter; here the answer gives each
 * measure's rows, so nothing is inferred and no step rests on one tax.
 */
import { differs, formatChange, styleOf, whatChangesOf } from "../policies/policyParameters";
import { measureSummary, shortNameOf } from "../../utils/policyDetails";
import { INTERACTION_THRESHOLD, PROGRAMME_LABELS, consistentRound } from "./singleYear";

// Two changes are the same to within the answer's penny rounding
// (singleYear.js pinnedRound's tolerance)
const SAME_CHANGE = 0.025;

// A tab's parts must add up to its effect to within this, before rounding
const MATCH_POUNDS = 1;

/** The row for what the policies do together beyond the sum of each alone. */
export const INTERACTION_LABEL = "Interaction between policies";

/** Rows the policies move together and that cancel out, so no policy's own rows show them. */
export const CANCEL_OUT_LABEL = "Changes that cancel out";

/**
 * The measure's parameters that change in `year`: one row each, with its
 * value under current law and with the measure and how it is written.
 * Empty without the file's entry.
 */
export function parameterRowsFor(measure, year) {
  const entry = whatChangesOf(measure);
  if (!entry) return [];
  return entry.rows.flatMap((row) => {
    const point = row.points.find((p) => p.year === Number(year));
    return point && differs(point) ? [{ id: row.label, label: row.label, style: styleOf(row), before: point.before, after: point.after }] : [];
  });
}

/** A parameter's Change cell, as the Policies cards write it: "+£440", "21% → 22%". */
export const parameterChange = (row) => formatChange(row.before, row.after, row.style);

// Groups whose amounts the table shows as negative (singleYear.js programmeGroups)
const NEGATIVE_GROUPS = new Set(["tax", "pension"]);

/** The rows one measure moves, as effects on the household: in the Summary's order and names, with its before figures. */
function partsFor(programmes, groups) {
  const rows = groups.flatMap((group) => group.rows);
  const parts = (programmes ?? []).map((row) => {
    const index = rows.findIndex(({ id }) => id === row.id);
    const shown = rows[index];
    const raw = (NEGATIVE_GROUPS.has(row.group) ? -1 : 1) * row.change;
    return {
      id: row.id,
      label: shown?.label ?? PROGRAMME_LABELS[row.id] ?? row.label,
      before: shown ? shown.shown.before : null,
      raw,
      // Where this measure alone moves the row, the Summary's own whole
      // pounds: the same amount is never shown £1 apart in the two tabs
      pin: shown && Math.abs(shown.change - raw) < SAME_CHANGE ? shown.shown.change : null,
      // A row the Summary does not show goes last
      place: shown ? index : rows.length,
    };
  });
  return parts.sort((a, b) => a.place - b.place);
}

/**
 * A tab's parts in whole pounds that add up to its effect exactly (largest
 * remainder), each with its before and after, less those that round to £0;
 * none unless they add up to the effect before rounding, to within £1.
 */
export function reconcileParts(parts, effectRaw, effect) {
  if (!parts.length) return [];
  const sum = parts.reduce((acc, part) => acc + part.raw, 0);
  if (Math.abs(sum - effectRaw) >= MATCH_POUNDS) return [];
  const rounded = pinnedParts(parts, effect);
  return parts
    .map((part, index) => ({ ...part, change: rounded[index], after: part.before === null ? null : part.before + rounded[index] }))
    .filter((part) => part.change !== 0);
}

/**
 * Whole pounds for a tab's parts that add up to `effect`, with each part
 * the Summary shows too at the Summary's own figure (its `pin`) and the
 * others taking up the rounding. Plain largest remainder when no part is
 * free to take it, or the pins leave the free parts more than £1 from
 * their share.
 */
function pinnedParts(parts, effect) {
  const plain = () =>
    consistentRound(
      parts.map((part) => part.raw),
      effect,
    );
  const pinned = parts.map((part) => part.pin);
  const free = parts.map((_, index) => index).filter((index) => pinned[index] === null);
  const pinnedSum = pinned.reduce((acc, pin) => acc + (pin ?? 0), 0);
  if (free.length === 0) return pinnedSum === effect ? pinned : plain();
  const freeRaw = free.map((index) => parts[index].raw);
  if (Math.abs(freeRaw.reduce((acc, value) => acc + value, 0) - (effect - pinnedSum)) > MATCH_POUNDS) return plain();
  const rest = consistentRound(freeRaw, effect - pinnedSum);
  const out = pinned.slice();
  free.forEach((index, i) => {
    out[index] = rest[i];
  });
  return out;
}

/**
 * The policy tabs, one per measure that changes this household, in the
 * answer's order, and the measures folded into "+N with no effect". A
 * measure that moves rows which cancel out (a council tax freeze, for a
 * household whose Council Tax Reduction falls by as much) changes it too:
 * its tab says why its effect on net income is none.
 *
 * @param {Object} options
 * @param {ReturnType<import("./singleYear").policyRows>|null} options.split
 * @param {Object|null} options.byPolicy - The answer's byPolicy
 * @param {Array} options.groups - groupTotals(roundProgrammeGroups(...)), the Summary's rows
 * @param {Array} options.measures - The catalogue's measures
 * @param {number} options.year
 */
export function policyTabs({ split, byPolicy, groups, measures, year }) {
  if (!split) return { tabs: [], noEffect: [] };
  const rowOf = new Map((byPolicy?.measures ?? []).map((row) => [row.id, row]));
  const tabFor = ({ id, name, color }, change, effect) => {
    const measure = measures.find((m) => m.id === id) ?? { id, name, color };
    return {
      id,
      measure,
      label: shortNameOf(measure),
      name,
      // The tab's one line: what the measure does, as its Policies card says
      how: measureSummary(measure),
      parameters: parameterRowsFor(measure, year),
      household: reconcileParts(partsFor(rowOf.get(id)?.programmes, groups), change, effect),
      effect,
    };
  };
  // In the waterfall's whole pounds (policyRows), the Summary's split by policy
  const affected = split.all.filter((bar) => bar.id !== "interaction").map((bar) => tabFor(bar, bar.change, bar.rounded));
  const cancelling = split.noEffectItems.map((item) => tabFor(item, 0, 0)).filter((tab) => tab.household.length > 0);
  const order = [...rowOf.keys()];
  const tabs = [...affected, ...cancelling].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return { tabs, noEffect: split.noEffectItems.filter((item) => !cancelling.some((tab) => tab.id === item.id)) };
}

/**
 * The table's By policy tab: the waterfall's own steps (policyRows(...).rows,
 * in the same order, the interaction row included), each with the Summary
 * rows its tab says it moves; then the policies whose rows cancel out, at
 * £0; and the total, so the waterfall, this tab and the Summary show one
 * set of figures. What the policies' own rows leave of each Summary row is
 * shown too, when every policy's are known: under the interaction row when
 * there is one, else, where it is £1 or more, as changes that cancel out.
 * Less than that is the rows' own rounding to whole pounds, not a change.
 *
 * @param {Object} options
 * @param {ReturnType<import("./singleYear").policyRows>} options.split
 * @param {Array} options.tabs - policyTabs(...).tabs
 * @param {Array} options.groups - The Summary's groups (groupTotals(roundProgrammeGroups(...)))
 * @param {{change: number}} options.totals - headlineTotals
 * @returns {{rows: Array<{id, name, label, rounded, parts: Array<{id, label, change}>}>, total: number}}
 */
export function policyBridge({ split, tabs, groups, totals }) {
  const byTab = new Map(tabs.map((tab) => [tab.id, tab]));
  const assigned = new Map();
  let complete = true;
  const partsOf = (id) => {
    const parts = byTab.get(id)?.household ?? [];
    if (!parts.length) complete = false;
    for (const part of parts) assigned.set(part.id, (assigned.get(part.id) ?? 0) + part.raw);
    return parts.map((part) => ({ id: part.id, label: part.label, change: part.change }));
  };
  const steps = [
    ...split.rows.map((step) =>
      step.id === "interaction" ? { ...step, label: INTERACTION_LABEL, parts: [] } : { ...step, parts: partsOf(step.id) },
    ),
    ...tabs
      .filter((tab) => tab.effect === 0 && tab.household.length > 0)
      .map(({ id, name, label }) => ({ id, name, label, rounded: 0, parts: partsOf(id) })),
  ];
  if (complete) {
    const left = groups
      .flatMap((group) => group.rows)
      .map((row) => ({ id: row.id, label: row.label, raw: row.change - (assigned.get(row.id) ?? 0) }))
      .filter(({ raw }) => Math.abs(raw) >= SAME_CHANGE);
    const inPounds = (total) => {
      const rounded = consistentRound(
        left.map(({ raw }) => raw),
        total,
      );
      return left.map(({ id, label }, index) => ({ id, label, change: rounded[index] })).filter(({ change }) => change !== 0);
    };
    const interaction = steps.find((step) => step.id === "interaction");
    if (interaction) interaction.parts = inPounds(interaction.rounded);
    else if (left.some(({ raw }) => Math.abs(raw) >= INTERACTION_THRESHOLD)) {
      steps.push({ id: "cancel_out", name: CANCEL_OUT_LABEL, label: CANCEL_OUT_LABEL, rounded: 0, parts: inPounds(0) });
    }
  }
  return { rows: steps, total: totals.change };
}
