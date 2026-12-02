// Chart colours in one place (docs/COLOURS.md). Components never write a
// hex value: they take it from here. Teal and grey only, as on other
// PolicyEngine dashboards; gains in teal, losses in grey.
export const chartColours = {
  gain: "#2C7A7B", // primary-600
  loss: "#9CA3AF", // gray-400
  neutral: "#6B7280", // gray-500
  grid: "#E2E8F0", // border-light
  axis: "#4B5563", // gray-600
  // primary-700 to primary-300: the first year darkest, the last lightest
  years: ["#285E61", "#2C7A7B", "#319795", "#38B2AC", "#4FD1C5"],
};

export const axisStyle = { fontSize: 12, fill: chartColours.axis };

/** Colour for a year's series, by its position among `count` series (the
 * length of meta.years): steps spread evenly over the ramp, so two series
 * take its two ends and five take every step. */
export function yearColour(index, count = 2) {
  const { years } = chartColours;
  if (index < 0 || index >= count || count > years.length) {
    throw new Error(`No colour assigned for year index ${index} of ${count}`);
  }
  if (count === 1) return years[0];
  return years[Math.round((index * (years.length - 1)) / (count - 1))];
}
