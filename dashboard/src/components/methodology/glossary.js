/**
 * The terms the charts share, each defined once: in the Methodology
 * view's terms list, where each has its own anchor. A card's "About this
 * chart" names a shared term and links here rather than restating it
 * (InfoSections' definitions, `{ ref }`). A term only one card uses is
 * defined in that card instead. `sources` links a phrase of the meaning to
 * its source (src/utils/sources.js). Ported from the Autumn Budget 2026
 * dashboard's glossary, with the terms this dashboard uses.
 */
export const GLOSSARY = {
  netIncome: {
    term: "Household net income",
    meaning:
      "Earnings, pensions, other income and benefits, less direct taxes, council tax, student loan repayments and pension contributions.",
  },
  housingCosts: {
    term: "Before and after housing costs (BHC, AHC)",
    meaning:
      "Net income before or after rent, mortgage interest and other housing costs, as in Households Below Average Income.",
    sources: { "Households Below Average Income": "dwp_hbai" },
  },
  equivalised: {
    term: "Equivalised income",
    meaning:
      "Net income adjusted for household size and make-up (the modified OECD scale), in terms of a couple with no children.",
    sources: { "modified OECD scale": "dwp_hbai_methodology" },
  },
  median: {
    term: "Median",
    meaning: "The middle income in a ranking of people by income; the mean is the average.",
  },
  incomeGroups: {
    term: "Income deciles",
    meaning: "Ten groups of households in Scotland, ranked by equivalised household net income, each holding a tenth of the people.",
  },
  absolutePoverty: {
    term: "Absolute poverty",
    meaning: "Income below 60% of the 2024-25 median household income, held constant in real terms, as in Households Below Average Income.",
    sources: { "Households Below Average Income": "dwp_hbai" },
  },
  relativePoverty: {
    term: "Relative poverty",
    meaning: "Income below 60% of the year's median household income, one of the four measures in Scotland's child poverty targets.",
  },
  points: {
    term: "Percentage points",
    meaning: "The gap between two percentages: 12% to 11% is a fall of 1 point, or about 8%.",
  },
  real: {
    term: "Real terms and cash terms",
    meaning: "Real figures take out price rises; cash figures do not. Costs on this page are in cash.",
  },
  ownRuns: {
    term: "Measures we run on their own",
    meaning:
      "A simulation of each measure alone against current law; adding these up leaves out how measures interact.",
  },
  static: {
    term: "Static estimates",
    meaning:
      "People do not change their behaviour in response to a measure: work, spending and wages stay as they were.",
  },
  benefitUnit: {
    term: "Benefit unit",
    meaning: "A single adult or a couple, with any dependent children: the family that claims benefits together.",
  },
  surveyHouseholds: {
    term: "Survey households",
    meaning:
      "The households interviewed in the survey behind the data. The model's data hold several records for each, so a figure's support is counted in survey households.",
  },
  withheld: {
    term: "Withheld",
    meaning:
      "A figure that rests on too few survey households to publish under the data's licence. It is shown as withheld, never as zero.",
  },
};

/** A term's anchor in the Methodology view. */
export const glossaryAnchor = (key) => `term-${key}`;
