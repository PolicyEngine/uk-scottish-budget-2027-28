// Which policies move poverty: results.json's poverty table holds, beside
// the package's rows, one row per scored policy on its own for each year,
// basis and group of people (`measure_id` its id), with the same fields; a
// policy's row has no count of people (`change_count` is null on it). The
// card reads one group's rows (povertyGroup.js). Each row is one run of
// the model, so nothing here is added up: the policies' own changes do not
// sum to the package's. A row held back by the disclosure rules has its
// rates null and `withheld` set, and where one policy's row for a year and
// basis is withheld every policy's is; it reads "withheld", never a rate
// or 0.
import { buildChartCsv } from "../../utils/chartCsv";
import { shortNameOf } from "../../utils/policyDetails";
import { basisLabel, isPackageRow, povertyPoints, shareInPoverty } from "./povertyData";
import { groupOf, resolveGroup } from "./povertyGroup";

export const WITHHELD = "withheld";
export const PACKAGE_ID = "package";

/** The last row's name: every scored policy at once, from one run. */
export const TOGETHER = "All the policies together";

/** Whether the poverty table has rows for single policies, beside the package's, for the group (the file's default when none is given). */
export const hasPolicyRows = (rows, group = resolveGroup(rows)) => (rows ?? []).some((row) => row.group === group && !isPackageRow(row));

// A policy's row never has a count of people, so only its rates say whether it is withheld
const isWithheld = (row) => Boolean(row.withheld) || row.baseline_rate == null || row.reform_rate == null;

/**
 * The card's rows for a year, basis and group of people (the file's
 * default when none is given): {policies, together, absent, group}.
 *
 * - `policies`: one per selected policy with a row, the largest change
 *   first (by size, ties in the order given), then the withheld ones:
 *   {id, kind: "policy", measure, name, fullName, withheld, change,
 *   baseline, reform}, `change` in percentage points.
 * - `together`: the package's row in the same shape (kind "package"), read
 *   as the card above reads it (povertyPoints); null when it has none.
 * - `absent`: the selected policies with no row for the year and basis.
 *
 * @param {Array<Object>} rows - results.json poverty
 * @param {Array<Object>} selected - The selected measures (catalogue order)
 */
export function policyPovertyRows(rows, selected, year, basis, group = resolveGroup(rows)) {
  const table = (rows ?? []).filter((row) => row.year === year && row.basis === basis && row.group === group && !isPackageRow(row));
  const policies = [];
  const absent = [];
  for (const measure of selected ?? []) {
    const row = table.find((r) => r.measure_id === measure.id);
    if (!row) {
      absent.push(measure);
      continue;
    }
    const withheld = isWithheld(row);
    policies.push({
      id: measure.id,
      kind: "policy",
      measure,
      name: shortNameOf(measure),
      fullName: measure.label ?? measure.name ?? measure.id,
      withheld,
      change: withheld ? null : Math.round((row.reform_rate - row.baseline_rate) * 100000) / 1000,
      baseline: withheld ? null : row.baseline_rate,
      reform: withheld ? null : row.reform_rate,
    });
  }
  const shown = policies.filter((p) => !p.withheld).sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
  const held = policies.filter((p) => p.withheld);
  const [point] = povertyPoints(rows ?? [], [{ year, label: String(year) }], basis, group);
  const together = point.missing
    ? null
    : {
        id: PACKAGE_ID,
        kind: "package",
        measure: null,
        name: TOGETHER,
        fullName: TOGETHER,
        withheld: point.withheld,
        change: point.change,
        baseline: point.withheld ? null : point.baseline,
        reform: point.withheld ? null : point.reform,
      };
  return { policies: [...shown, ...held], together, absent, group };
}

/**
 * The decimal places at which the smallest change shown does not read as
 * zero: 1 (the page's usual), 2 or 3. One for every row of the card, so
 * the rows compare.
 */
export function pointDecimals(changes) {
  const sizes = changes.filter((c) => typeof c === "number" && c !== 0).map(Math.abs);
  if (!sizes.length) return 1;
  const smallest = Math.min(...sizes);
  return smallest >= 0.05 ? 1 : smallest >= 0.005 ? 2 : 3;
}

/**
 * The card's sentence: the selected policy whose own change is the
 * largest, in the share of the rows' group. Null when no selected policy
 * has a figure, or any is withheld (the largest cannot then be named), so
 * a withheld figure is never put into words.
 */
export function policyPovertySentence({ policies, group }, { yearLabel, basis, decimals = 1 }) {
  if (!policies.length || policies.some((p) => p.withheld)) return null;
  const [top] = policies;
  const share = shareInPoverty(group, basis);
  const size = Math.abs(top.change).toFixed(decimals);
  const one = policies.length === 1;
  if (Number(size) === 0) {
    return one
      ? `In ${yearLabel}, ${top.name} on its own leaves ${share} almost unchanged.`
      : `In ${yearLabel}, each selected policy on its own leaves ${share} almost unchanged.`;
  }
  const move = `a ${top.change < 0 ? "fall" : "rise"} of ${size} points in ${share}`;
  if (one) return `In ${yearLabel}, ${top.name} on its own brings ${move}.`;
  return `Of the selected policies on their own, the largest change in ${yearLabel} comes from ${top.name}: ${move}.`;
}

/** "Change in the poverty rate among children by policy, 2027-28": the card's table, in words. */
export const policyPovertyName = (group, yearLabel) => `Change in the poverty rate${groupOf(group).among} by policy, ${yearLabel}`;

/**
 * The CSV of what the card shows: a row per policy, then the package, the
 * rows' group named in its own column, "withheld" written in a withheld
 * row.
 */
export function policyPovertyCsv({ policies, together, group }, { yearLabel, basis }) {
  const steps = [...policies, ...(together ? [together] : [])];
  const { label: groupLabel, who } = groupOf(group);
  return buildChartCsv({
    title: `${policyPovertyName(group, yearLabel)} (relative poverty, ${basisLabel(basis).toLowerCase()})`,
    units: `rates as shares of ${who} (0 to 1); change in percentage points`,
    columns: [
      { key: "name", label: "Policy" },
      { key: "groupLabel", label: "Group" },
      { key: "baseline", label: "Current law", decimals: 4 },
      { key: "reform", label: "With the policy", decimals: 4 },
      { key: "change", label: "Change (percentage points)", decimals: 3 },
    ],
    rows: steps.map((step) =>
      step.withheld
        ? { name: step.fullName, groupLabel, baseline: WITHHELD, reform: WITHHELD, change: WITHHELD }
        : { name: step.fullName, groupLabel, baseline: step.baseline, reform: step.reform, change: step.change },
    ),
    notes: [
      "Each policy is on its own against current law; the policies' own changes do not add up to the change from all of them together",
      steps.some((step) => step.withheld) && "withheld: the figure rests on too few survey households to publish",
    ].filter(Boolean),
  });
}
