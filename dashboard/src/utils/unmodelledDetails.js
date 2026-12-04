/**
 * What the card of a Budget measure we do not model says beyond the
 * registry's own words (results.json): when it starts and ends, one small
 * picture of what changes (components/policies/UnmodelledVisual.jsx), what
 * it means for a household, who it reaches, and where the Budget says so,
 * as the Autumn Budget 2026 dashboard's cards have them
 * (utils/unmodelledMeasures.js and unmodelledVisuals.js there). Keyed by
 * measure id. Why we leave it out is the registry's (basis_note).
 *
 * Every figure is the Scottish Budget 2027-28's, or the 2026-27 Budget's for
 * the value before, as each entry's comment says. The pictures are grey: no
 * measure here has a gain or a loss of ours to colour.
 */
const budget = (chapter) => ({
  label: `Scottish Budget 2027-28, chapter ${chapter}`,
  href: `https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/${chapter}/`,
});

// The Scottish Fiscal Commission's report, by paragraph
const commission = (paragraph) => ({
  label: `Scottish Fiscal Commission, December 2026, paragraph ${paragraph}`,
  href: "https://fiscalcommission.scot/publications/scotlands-economic-and-fiscal-forecasts-december-2026/",
});

const BUSINESS = "Paid by businesses, so no direct change to a household's income.";

export const UNMODELLED_DETAILS = {
  // Chapter 2, Table 2.12; 2026-27's rates: Scottish Budget 2026-27, chapter 2
  ndr_basic_property_rate: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "bars",
      caption: "Pence in the pound of rateable value",
      max: 72,
      rows: [
        { label: "Basic, to £51,000", value: 48.1, text: "48.1p, frozen" },
        { label: "Intermediate, to £100,000", base: 53.5, value: 55.4, text: "53.5p → 55.4p" },
        { label: "Higher, above that", base: 54.8, value: 56.7, text: "54.8p → 56.7p" },
      ],
      alt: "Pence in the pound of rateable value, 2026-27 to 2027-28: the Basic Property Rate, to £51,000, stays at 48.1p; the Intermediate, to £100,000, goes from 53.5p to 55.4p; the Higher, above that, from 54.8p to 56.7p.",
    },
    household: BUSINESS,
    reaches: "Properties with a rateable value up to £51,000 keep the same rate.",
    source: budget(2),
  },
  // Chapter 2: "£18,000 for 100 per cent relief (from £12,000) and £21,000 for tapered relief (from £20,000)"
  ndr_small_business_bonus: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "bars",
      caption: "Rateable value up to which relief is paid",
      max: 34000,
      rows: [
        { label: "Full relief", base: 12000, value: 18000, text: "£12,000 → £18,000" },
        { label: "Tapered relief", base: 20000, value: 21000, text: "£20,000 → £21,000" },
      ],
      alt: "Rateable value up to which relief is paid: full relief goes from £12,000 to £18,000, tapered relief from £20,000 to £21,000.",
    },
    household: BUSINESS,
    reaches: "Shops, hospitality and leisure: 8,500 more pay no rates (Budget estimate).",
    source: budget(2),
  },
  // Chapter 2: an extra 20% on the existing 40%, to 60%, up to a rateable value of £100,000
  ndr_hospitality_relief: {
    starts: "Apr 2027",
    ends: "Mar 2029",
    visual: {
      kind: "bars",
      caption: "Relief on the bill, rateable value up to £100,000",
      max: 100,
      rows: [
        { label: "To Mar 2027", value: 40, text: "40%" },
        { label: "From Apr 2027", base: 40, value: 60, text: "60%" },
      ],
      alt: "Relief on the bill of a pub, nightclub or live music venue with a rateable value up to £100,000: 40% to March 2027, 60% from April 2027.",
    },
    household: BUSINESS,
    reaches: "Pubs, nightclubs and live music venues, up to £110,000 a ratepayer a year.",
    source: budget(2),
  },
  // Chapter 2: "65 per cent relief in the second year and 35 per cent relief in the third year"
  ndr_growth_fresh_start: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "bars",
      caption: "Relief in each year",
      max: 130,
      rows: [
        { label: "First year", value: 100, text: "100%, as now" },
        { label: "Second year", base: 0, value: 65, text: "0% → 65%" },
        { label: "Third year", base: 0, value: 35, text: "0% → 35%" },
      ],
      alt: "Relief in each year: 100% in the first, as now; 65% in the second and 35% in the third, where there is none now.",
    },
    household: BUSINESS,
    reaches: "Businesses that improve a property, or reoccupy an empty one.",
    source: budget(2),
  },
  // Chapter 2: district heating "due to expire on 31 March 2027, to 31 March 2035"; tobacco and vaping from 1 April 2027
  ndr_other_reliefs: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "pairs",
      caption: "Relief, before and after",
      rows: [
        { label: "Renewable district heating", before: "to Mar 2027", after: "to Mar 2035" },
        { label: "Tobacco and vape shops", before: "Eligible", after: "Not eligible" },
      ],
      alt: "Relief for renewable district heating runs to March 2035 rather than March 2027; tobacco and vape shops go from eligible to not eligible.",
    },
    household: BUSINESS,
    reaches: "Heat network operators, and shops selling mainly tobacco or vapes.",
    source: budget(2),
  },
  // Chapter 2, Tables 2.07 and 2.08: the Special rate, domestic and Band A
  air_departure_tax: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "bars",
      caption: "Special rate a passenger, private jets, domestic and Band A",
      max: 960,
      rows: [
        { label: "2027-28", value: 146.63, text: "£146.63" },
        { label: "2028-29", base: 146.63, value: 737.7, text: "£737.70" },
      ],
      alt: "The special rate a passenger on a private jet, domestic and Band A flights: £146.63 in 2027-28 and £737.70 in 2028-29.",
    },
    household: "Airlines pay it; on commercial flights it is the same as elsewhere in the UK.",
    reaches: "Passengers flying from Scottish airports.",
    source: budget(2),
  },
  // Chapter 2; 2026-27's rates: Scottish Budget 2026-27, chapter 2
  landfill_tax: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "bars",
      caption: "£ a tonne",
      max: 182,
      rows: [
        { label: "Standard rate", base: 130.75, value: 136.7, text: "£130.75 → £136.70" },
        { label: "Lower rate", base: 8.65, value: 14.6, text: "£8.65 → £14.60" },
      ],
      alt: "Scottish Landfill Tax a tonne: the standard rate goes from £130.75 to £136.70, the lower rate from £8.65 to £14.60.",
    },
    household: "Landfill operators pay it, so no direct change to a household's income.",
    reaches: "Landfill operators, and those who send them waste.",
    source: budget(2),
  },
  // Chapter 2; 2026-27's rate: Scottish Budget 2026-27, chapter 2
  aggregates_tax: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "bars",
      caption: "£ a tonne of aggregate",
      max: 2.8,
      rows: [
        { label: "2026-27", value: 2.16, text: "£2.16" },
        { label: "2027-28", base: 2.16, value: 2.26, text: "£2.26" },
      ],
      alt: "Scottish Aggregates Tax a tonne: £2.16 in 2026-27 and £2.26 in 2027-28.",
    },
    household: BUSINESS,
    reaches: "Businesses that extract crushed rock, sand and gravel.",
    source: budget(2),
  },
  // Chapters 1 and 2: royal assent May 2026, indicative rates July 2026, response Spring 2027, in force 1 April 2028
  building_safety_levy: {
    starts: "Apr 2028",
    ends: "Continues",
    visual: {
      kind: "steps",
      caption: "When it comes in",
      steps: [
        { when: "May 2026", what: "Act passed" },
        { when: "Jul 2026", what: "Indicative rates" },
        { when: "Spring 2027", what: "Consultation response" },
        { when: "Apr 2028", what: "Levy starts", end: true },
      ],
      alt: "When the levy comes in: the Act passed in May 2026, indicative rates in July 2026, a response to the consultation in spring 2027, and the levy from April 2028.",
    },
    household: "Developers pay it, so no direct change to a household's income.",
    reaches: "Developers of new homes.",
    source: budget(2),
  },
  // Chapter 2, Council Tax
  council_tax_new_bands: {
    starts: "Apr 2028",
    ends: "Continues",
    visual: {
      kind: "bands",
      caption: "Open market value on 1 April 2026",
      bands: [
        { text: "Bands A to H", note: "As now", share: 46 },
        { text: "Band I", note: "£1m to £2m", share: 28, tone: "change" },
        { text: "Band J", note: "Above £2m", share: 26, tone: "deep" },
      ],
      alt: "Homes by open market value on 1 April 2026: Band I from £1 million to £2 million, Band J above £2 million, and Bands A to H as now for the rest.",
    },
    household: "Homes worth more than £1 million move to a higher band, with transitional relief.",
    reaches: "The top 1% of property values (Scottish Government).",
    source: budget(2),
  },
  // Chapters 1 and 8
  bus_fare_cap: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "steps",
      caption: "Where the cap applies",
      steps: [
        { when: "Now", what: "Highlands and Islands" },
        { when: "Now", what: "Strathclyde" },
        { when: "Apr 2027", what: "Aberdeen and Aberdeenshire", end: true },
      ],
      alt: "Where the £2 bus fare cap applies: the Highlands and Islands and Strathclyde now, and Aberdeen and Aberdeenshire from April 2027.",
    },
    household: "Lower bus fares, not a payment.",
    reaches: "Bus passengers in these areas.",
    source: budget(1),
  },
  // Chapters 1 and 7
  free_breakfast_clubs: {
    starts: "Aug 2027",
    ends: "Continues",
    visual: {
      kind: "figure",
      caption: "Funding in 2027-28",
      value: "Over £38 million",
      note: "Primary and special schools",
      alt: "Over £38 million in 2027-28, for primary and special schools.",
    },
    household: "A free breakfast at school, in kind.",
    reaches: "Children in primary and special schools.",
    source: budget(1),
  },
  // Chapter 1
  welcome_to_school_bag: {
    starts: "Aug 2027",
    ends: "Continues",
    visual: {
      kind: "figure",
      caption: "Funding in 2027-28",
      value: "£1.2 million",
      note: "New in August 2027",
      alt: "£1.2 million in 2027-28, new in August 2027.",
    },
    household: "A bag, in kind.",
    reaches: "Children starting school.",
    source: budget(1),
  },
  // Chapter 1
  school_clothing_grant: {
    starts: "2027-28",
    ends: "Continues",
    visual: {
      kind: "figure",
      caption: "Funding in 2027-28",
      value: "£15 million",
      note: "Up with inflation",
      alt: "£15 million in 2027-28, up with inflation.",
    },
    household: "A cash grant for school clothes, from the council.",
    reaches: "Families on low incomes with children at school.",
    source: budget(1),
  },
  // Chapter 6, Table 6.02
  discretionary_housing_payments: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "bars",
      caption: "Funding, £ million",
      max: 160,
      rows: [
        { label: "2026-27", value: 108.6, text: "£108.6m" },
        { label: "2027-28", base: 108.6, value: 127.2, text: "£127.2m" },
      ],
      alt: "Funding for Discretionary Housing Payments: £108.6 million in 2026-27 and £127.2 million in 2027-28.",
    },
    household: "Help with rent, where the council awards it.",
    reaches: "Tenants with rent to make up, such as from the bedroom tax.",
    // Table 6.02; the £5 million is the Commission's
    sources: [budget(6), commission("5.25")],
  },
  // Chapter 6, Table 6.07
  scottish_welfare_fund: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "bars",
      caption: "Funding, £ million",
      max: 46,
      rows: [
        { label: "2026-27", value: 35.5, text: "£35.5m" },
        { label: "2027-28", base: 35.5, value: 36.9, text: "£36.9m" },
      ],
      alt: "Funding for the Scottish Welfare Fund's grants: £35.5 million in 2026-27 and £36.9 million in 2027-28.",
    },
    household: "A grant in a crisis, or to help stay in a home.",
    reaches: "People on low incomes who apply to their council.",
    source: budget(6),
  },
};

/** Where the Budget sets out a measure we model. */
const MODELLED_SOURCES = {
  // Table 2.01
  scottish_property_income_rates: [budget(2)],
  // Its name and January 2027 are in Part Two of the distributional analysis;
  // the funding it draws on is in the Commission's paragraph 2.17
  council_tax_energy_credit: [
    budget(1),
    {
      label: "Scottish Government's distributional analysis, Part Two",
      href: "https://www.gov.scot/publications/scottish-budget-2027-2028-distributional-analysis/pages/4/",
    },
    commission("2.17"),
  ],
};

/** The detail of a measure's card, or null: one without, or a placeholder from before the Budget. */
export const unmodelledDetail = (measure) => (measure?.placeholder ? null : (UNMODELLED_DETAILS[measure?.id] ?? null));

/** Where a measure is set out, the Budget first: [{label, href}], none for one without. */
export const budgetSources = (measure) => {
  if (!measure || measure.placeholder) return [];
  const detail = UNMODELLED_DETAILS[measure.id];
  return detail?.sources ?? (detail?.source ? [detail.source] : (MODELLED_SOURCES[measure.id] ?? []));
};

/** A card's labelled lines, in order: what it means for a household, who it reaches, why we leave it out. */
export const unmodelledPoints = (detail, why) =>
  [
    ["For a household", detail.household],
    ["Who it reaches", detail.reaches],
    ["Why we leave it out", why],
  ].filter(([, text]) => text);
