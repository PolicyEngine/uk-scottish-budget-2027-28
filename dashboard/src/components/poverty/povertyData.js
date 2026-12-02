// Child poverty in Scotland with every measure together (results.json
// poverty: group "children", basis "bhc" or "ahc"; the package's rows). A
// row held back by the disclosure rules has its values null and `withheld`
// set: it reads "withheld" everywhere, never a rate or 0. The table also
// holds one row per scored measure on its own (policyPovertyData.js reads
// those); everything here reads the package's rows only.
import { buildChartCsv } from "../../utils/chartCsv";

export const BASES = [
  { value: "ahc", label: "After housing costs", summary: "After housing costs" },
  { value: "bhc", label: "Before housing costs", summary: "Before housing costs" },
];

export const basisLabel = (basis) => BASES.find((b) => b.value === basis)?.label ?? basis;

const isWithheld = (row) =>
  Boolean(row.withheld) || row.baseline_rate == null || row.reform_rate == null || row.change_count == null;

/** One point per year shown: the change in the rate in points, or withheld; null where there is no row. */
export function povertyPoints(rows, years, basis) {
  return years.map((y) => {
    const row = rows.find(
      (r) => r.year === y.year && r.group === "children" && r.basis === basis && (r.measure_id === undefined || r.measure_id === "package"),
    );
    if (!row) return { year: y.year, label: y.label, missing: true, withheld: false, change: null };
    const withheld = isWithheld(row);
    return {
      year: y.year,
      label: y.label,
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

/**
 * The card's sentence for the band's year, rounded to a tenth of a point;
 * null when the year has no row or is withheld, so a withheld figure is
 * never put into words.
 */
export function povertySentence(point, basis) {
  if (!point || point.missing || point.withheld) return null;
  const line = `relative poverty ${basisLabel(basis).toLowerCase()}`;
  const size = Math.round(Math.abs(point.change) * 10) / 10;
  if (size === 0) return `In ${point.label}, the measures leave the share of children in ${line} almost unchanged.`;
  return `In ${point.label}, the measures ${point.change < 0 ? "lower" : "raise"} the share of children in ${line} by ${size.toFixed(1)} points.`;
}

export function povertyCsv(points, basis) {
  return buildChartCsv({
    title: `Child poverty in Scotland (relative poverty), ${basisLabel(basis).toLowerCase()}, all measures together`,
    units: "rates as shares of children (0 to 1); change in percentage points; children",
    columns: [
      { key: "label", label: "Year" },
      { key: "baseline", label: "Current law", decimals: 4 },
      { key: "reform", label: "With the measures", decimals: 4 },
      { key: "change", label: "Change (percentage points)", decimals: 3 },
      { key: "count", label: "Children in poverty, change", decimals: 0 },
    ],
    rows: points
      .filter((p) => !p.missing)
      .map((p) =>
        p.withheld
          ? { label: p.label, baseline: "withheld", reform: "withheld", change: "withheld", count: "withheld" }
          : p,
      ),
  });
}
