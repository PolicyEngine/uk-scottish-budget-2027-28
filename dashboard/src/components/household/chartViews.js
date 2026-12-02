/**
 * The household charts' four views: current law, with the policies, both
 * together (two total lines, no parts) and the change. The tooltip gives
 * only what the view draws. The Autumn Budget 2026 dashboard's
 * (components/personal/chartViews.js there), less its "selected": every
 * policy in the calculator applies here, and the band selects none.
 */
export const CHART_VIEWS = [
  { value: "before", label: "Current law", title: "Under current law" },
  { value: "after", label: "With the policies", title: "With the policies" },
  { value: "both", label: "Both", title: "Under current law and with the policies" },
  { value: "change", label: "Change", title: "The change the policies make" },
];

/** Where the household cards' CSVs come from. */
export const HOUSEHOLD_SOURCE = "PolicyEngine UK household calculation, Scottish Budget 2027-28 dashboard";
