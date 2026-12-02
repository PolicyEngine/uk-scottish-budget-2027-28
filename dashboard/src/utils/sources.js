/**
 * The sources the page names, each once: its label and the page it links
 * to (SourceLink.jsx), as on the Autumn Budget 2026 dashboard
 * (utils/sources.js there). A source whose page does not exist yet has
 * `url: null` and is written as plain text until it does. Each link to be
 * checked before the go-ahead (docs/event-day-checklist.md).
 */
export const SOURCES = {
  // The model, named in the intro
  policyengine_uk_model: {
    label: "PolicyEngine UK",
    url: "https://policyengine.org/uk/model",
  },
  // The forecast every simulation is projected on (results.json
  // meta.forecast; written there as its vintage and address)
  obr_efo_current: {
    label: "OBR, Economic and fiscal outlook – October 2026",
    url: "https://obr.uk/efo/economic-and-fiscal-outlook-october-2026/",
  },
  // The statement the measures are read from: no address until it is
  // published on the day
  scottish_budget: {
    label: "Scottish Government, Scottish Budget 2027-28",
    url: null,
  },
  // The official costings the comparison on Public finances reads
  // (data_inputs/official/, once the Commission publishes them)
  sfc_costings: {
    label: "Scottish Fiscal Commission",
    url: "https://fiscalcommission.scot/",
  },
  frs: {
    label: "Family Resources Survey",
    url: "https://www.gov.uk/government/collections/family-resources-survey--2",
  },
  microcosm: {
    label: "Microcosm",
    url: "https://github.com/PolicyEngine/microcosm",
  },
  dwp_hbai: {
    label: "DWP, Households Below Average Income: FYE 1995 to FYE 2025",
    url: "https://www.gov.uk/government/statistics/households-below-average-income-for-financial-years-ending-1995-to-2025",
  },
  dwp_hbai_methodology: {
    label: "DWP, Households Below Average Income: background information and methodology",
    url: "https://www.gov.uk/government/statistics/households-below-average-income-for-financial-years-ending-1995-to-2025/households-below-average-income-background-information-and-methodology-report-fye-2025",
  },
  repository: {
    label: "PolicyEngine/uk-scottish-budget-2027-28",
    url: "https://github.com/PolicyEngine/uk-scottish-budget-2027-28",
  },
};

/** Attributes for a link to an external source. */
export const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" };
