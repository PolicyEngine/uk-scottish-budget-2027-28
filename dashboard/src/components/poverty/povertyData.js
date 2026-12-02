// Poverty in Scotland with every measure together (results.json poverty:
// group "all", "children", "working_age" or "pensioners", basis "bhc" or
// "ahc"; the package's rows), for one group of people (povertyGroup.js). A
// row held back by the disclosure rules has its values null and `withheld`
// set: it reads "withheld" everywhere, never a rate or 0. The table also
// holds one row per scored measure on its own (policyPovertyData.js reads
// those); everything here reads the package's rows only.
import { buildChartCsv } from "../../utils/chartCsv";
import { groupOf, resolveGroup } from "./povertyGroup";

export const BASES = [
  { value: "ahc", label: "After housing costs", summary: "After housing costs" },
  { value: "bhc", label: "Before housing costs", summary: "Before housing costs" },
];

export const basisLabel = (basis) => BASES.find((b) => b.value === basis)?.label ?? basis;

/** A row of every scored measure together (a file from before each policy's own rows has no `measure_id`). */
export const isPackageRow = (row) => row.measure_id === undefined || row.measure_id === "package";

const isWithheld = (row) =>
  Boolean(row.withheld) || row.baseline_rate == null || row.reform_rate == null || row.change_count == null;

/**
 * One point per year shown, for one group of people (the file's default
 * when none is given): the change in the rate in points, or withheld; null
 * where there is no row. `count` is people of that group.
 */
export function povertyPoints(rows, years, basis, group = resolveGroup(rows)) {
  return years.map((y) => {
    const row = rows.find((r) => r.year === y.year && r.group === group && r.basis === basis && isPackageRow(r));
    if (!row) return { year: y.year, label: y.label, group, missing: true, withheld: false, change: null };
    const withheld = isWithheld(row);
    return {
      year: y.year,
      label: y.label,
      group,
      missing: false,
      withheld,
      change: withheld ? null : Math.round((row.reform_rate - row.baseline_rate) * 100000) / 1000,
      baseline: withheld ? null : row.baseline_rate,
      reform: withheld ? null : row.reform_rate,
      count: withheld ? null : row.change_count,
    };
  });
}

/**
 * "−0.4 points" style text for a change in percentage points, to one
 * decimal place unless `decimals` asks for more (a single policy's change
 * can be under a twentieth of a point).
 */
export const formatPoints = (value, decimals = 1) => {
  if (value == null) return "withheld";
  // The sign of what is shown: a change of −0.04 reads "0.0 points", never "−0.0 points"
  const text = Math.abs(value).toFixed(decimals);
  const sign = Number(text) === 0 ? "" : value < 0 ? "−" : "+";
  return `${sign}${text} points`;
};

/** "the share of children in relative poverty after housing costs": what both cards' sentences measure. */
export const shareInPoverty = (group, basis) => `the share of ${groupOf(group).who} in relative poverty ${basisLabel(basis).toLowerCase()}`;

/**
 * The card's sentence for the band's year, about the point's group and
 * rounded to a tenth of a point; null when the year has no row or is
 * withheld, so a withheld figure is never put into words.
 */
export function povertySentence(point, basis) {
  if (!point || point.missing || point.withheld) return null;
  const share = shareInPoverty(point.group, basis);
  const size = Math.round(Math.abs(point.change) * 10) / 10;
  if (size === 0) return `In ${point.label}, the measures leave ${share} almost unchanged.`;
  return `In ${point.label}, the measures ${point.change < 0 ? "lower" : "raise"} ${share} by ${size.toFixed(1)} points.`;
}

/** The CSV of the card's years for the points' group, named in its own column; "withheld" written in a withheld year. */
export function povertyCsv(points, basis) {
  const { label: groupLabel, who, Who, among } = groupOf(points[0]?.group);
  return buildChartCsv({
    title: `Poverty${among} in Scotland (relative poverty), ${basisLabel(basis).toLowerCase()}, all measures together`,
    units: `rates as shares of ${who} (0 to 1); change in percentage points; ${who}`,
    columns: [
      { key: "label", label: "Year" },
      { key: "groupLabel", label: "Group" },
      { key: "baseline", label: "Current law", decimals: 4 },
      { key: "reform", label: "With the measures", decimals: 4 },
      { key: "change", label: "Change (percentage points)", decimals: 3 },
      { key: "count", label: `${Who} in poverty, change`, decimals: 0 },
    ],
    rows: points
      .filter((p) => !p.missing)
      .map((p) =>
        p.withheld
          ? { label: p.label, groupLabel, baseline: "withheld", reform: "withheld", change: "withheld", count: "withheld" }
          : { ...p, groupLabel },
      ),
  });
}
