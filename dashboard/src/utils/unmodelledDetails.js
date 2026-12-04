/**
 * What the card of a Budget measure we do not model, or of a decision made
 * before the Budget that is in our baseline, says beyond the registry's own
 * words (results.json): when it starts and ends, one small
 * picture of what changes (components/policies/UnmodelledVisual.jsx), what
 * it means for a household, who it reaches, and where the Budget says so,
 * as the Autumn Budget 2026 dashboard's cards have them
 * (utils/unmodelledMeasures.js and unmodelledVisuals.js there). Keyed by
 * measure id. Why we leave it out is the registry's (basis_note).
 *
 * Every figure is the Scottish Budget 2027-28's, or the 2026-27 Budget's for
 * the value before, as each entry's comment says. A picture's tone is the
 * direction of the policy for households, as on the Autumn Budget 2026
 * dashboard: grey for what stays as it was, teal ("gain") for more support
 * or less tax, amber ("loss") for paying more. It is never an estimate of
 * ours. Each picture has an icon (UnmodelledVisual.jsx, UNMODELLED_ICONS).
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
      icon: "store",
      tone: "loss",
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
      icon: "store",
      tone: "gain",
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
      icon: "beer",
      tone: "gain",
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
      kind: "tiles",
      icon: "sprout",
      caption: "Relief in each year",
      tiles: [
        { icon: "store", label: "First year", value: "100%, as now" },
        { icon: "store", label: "Second year", value: "65%, from none", tone: "gain" },
        { icon: "store", label: "Third year", value: "35%, from none", tone: "gain" },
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
      icon: "store",
      caption: "Relief, before and after",
      rows: [
        { icon: "flame", label: "Renewable district heating", before: "to Mar 2027", after: "to Mar 2035", tone: "gain" },
        { icon: "cigarette", label: "Tobacco and vape shops", before: "Eligible", after: "Not eligible", tone: "loss" },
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
      icon: "plane",
      tone: "loss",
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
      icon: "bin",
      tone: "loss",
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
      icon: "quarry",
      tone: "loss",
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
      icon: "hardhat",
      tone: "loss",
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
      kind: "chips",
      icon: "house",
      caption: "Council tax bands from April 2028",
      chips: [
        { text: "A" },
        { text: "B" },
        { text: "C" },
        { text: "D" },
        { text: "E" },
        { text: "F" },
        { text: "G" },
        { text: "H" },
        { text: "I", span: 3, tone: "loss" },
        { text: "J", span: 3, tone: "loss" },
      ],
      marks: [
        { from: 0, to: 7, text: "As now" },
        { from: 8, to: 8, text: "£1m to £2m", tone: "loss" },
        { from: 9, to: 9, text: "Over £2m", tone: "loss" },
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
      kind: "tiles",
      icon: "bus",
      caption: "Where the £2 bus fare cap applies",
      tiles: [
        { icon: "bus", label: "Highlands and Islands", value: "Now" },
        { icon: "bus", label: "Strathclyde", value: "Now" },
        { icon: "bus", label: "Aberdeen and Aberdeenshire", value: "From Apr 2027", tone: "gain" },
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
      kind: "tiles",
      icon: "school",
      caption: "Primary and special schools",
      tiles: [
        { icon: "bowl", label: "Free breakfast clubs", value: "From Aug 2027", tone: "gain" },
        { icon: "money", label: "Funding in 2027-28", value: "Over £38m" },
      ],
      alt: "Free breakfast clubs in primary and special schools from August 2027, with over £38 million in 2027-28.",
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
      kind: "tiles",
      icon: "backpack",
      caption: "For children starting school",
      tiles: [
        { icon: "backpack", label: "A Welcome to School bag", value: "New, Aug 2027", tone: "gain" },
        { icon: "money", label: "Funding in 2027-28", value: "£1.2m" },
      ],
      alt: "A Welcome to School bag for children starting school, new in August 2027, with £1.2 million in 2027-28.",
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
      kind: "tiles",
      icon: "shirt",
      caption: "A grant for school clothes, from the council",
      tiles: [
        { icon: "shirt", label: "The grant", value: "Up with inflation", tone: "gain" },
        { icon: "money", label: "Funding in 2027-28", value: "£15m" },
      ],
      alt: "The school clothing grant rises with inflation, with £15 million in 2027-28.",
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
      icon: "house",
      tone: "gain",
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
      icon: "hands",
      tone: "gain",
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

  // --- Decisions made before the Budget, in our baseline: what each sets ---
  // Chapter 2: band tops of £16,676 and £30,117; 2026-27's from the model's parameters
  starter_basic_uprating: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "pairs",
      icon: "percent",
      tone: "gain",
      caption: "Where each band ends, 2026-27 to 2027-28",
      rows: [
        { label: "Starter rate, 19%", before: "£16,537", after: "£16,676" },
        { label: "Basic rate, 20%", before: "£29,526", after: "£30,117" },
      ],
      alt: "Where each band ends, 2026-27 to 2027-28: the starter rate band from £16,537 to £16,676, and the basic rate band from £29,526 to £30,117.",
    },
    household: "A little more of a taxpayer's income is taxed at the starter and basic rates.",
    reaches: "Scottish taxpayers with income above the personal allowance.",
    source: budget(2),
  },
  // Scottish Budget 2026-27, restated in chapter 2
  upper_thresholds_frozen: {
    starts: "Already in force",
    ends: "Mar 2029",
    visual: {
      kind: "tiles",
      title: "What stays the same",
      icon: "snowflake",
      caption: "Where each rate starts, frozen in 2026-27 and 2027-28",
      tiles: [
        { icon: "snowflake", label: "Higher rate, 42%", value: "£43,662" },
        { icon: "snowflake", label: "Advanced rate, 45%", value: "£75,000" },
        { icon: "snowflake", label: "Top rate, 48%", value: "£125,140" },
      ],
      alt: "Where each rate starts, the same in 2026-27 and 2027-28: the higher rate at £43,662, the advanced rate at £75,000 and the top rate at £125,140.",
    },
    household: "As incomes rise and the thresholds stay put, more income is taxed at the higher rates.",
    reaches: "Scottish taxpayers with income above £43,662.",
    source: budget(2),
  },
  // Chapter 6; set out in the Scottish Budget 2026-27
  scp_under_one_premium: {
    starts: "Oct 2027",
    ends: "Continues",
    visual: {
      kind: "tiles",
      icon: "baby",
      caption: "Scottish Child Payment, a week, 2027-28",
      tiles: [
        { icon: "child", label: "Each child", value: "£29.20" },
        { icon: "baby", label: "A child under one, from Oct 2027", value: "£40.00", tone: "gain" },
      ],
      alt: "Scottish Child Payment in 2027-28: £29.20 a week for each child, and £40 a week in total for a child under one from October 2027.",
    },
    household: "£10.80 a week more for a baby under one.",
    reaches: "Families on Scottish Child Payment with a child under one.",
    source: budget(6),
  },
  // Chapter 6; the registry's basis note gives the 2025-26 spending
  benefit_cap_mitigation: {
    starts: "Already in force",
    ends: "Continues",
    visual: {
      kind: "tiles",
      icon: "shield",
      caption: "What a capped family can get",
      arrows: true,
      tiles: [
        { icon: "ban", label: "The benefit cap", value: "Cuts benefits", tone: "loss" },
        { icon: "shield", label: "A Discretionary Housing Payment", value: "Up to the full cut", tone: "gain" },
      ],
      alt: "The benefit cap cuts a family's benefits, and a Discretionary Housing Payment can make up the whole reduction.",
    },
    household: "A capped family on Housing Benefit, or on Universal Credit with an amount for rent, can get the reduction back from the council.",
    reaches: "Families in Scotland whose benefits are capped.",
    source: budget(6),
  },
  // Chapter 6; 2026-27's rate from the model's parameters
  scp_uprating: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "tiles",
      icon: "child",
      caption: "Scottish Child Payment for each child, a week",
      arrows: true,
      tiles: [
        { icon: "child", label: "2026-27", value: "£28.20" },
        { icon: "child", label: "2027-28", value: "£29.20", tone: "gain" },
      ],
      alt: "Scottish Child Payment rises from £28.20 a week for each child in 2026-27 to £29.20 in 2027-28.",
    },
    household: "£1 a week more for each child on the payment.",
    reaches: "Families on Scottish Child Payment.",
    source: budget(6),
  },
  // Chapter 6; 2026-27's rate from the model's parameters
  carer_supplement_uprating: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "tiles",
      icon: "heart",
      caption: "Scottish Carer Supplement, a week",
      arrows: true,
      tiles: [
        { icon: "heart", label: "2026-27", value: "£11.70" },
        { icon: "heart", label: "2027-28", value: "£12.10", tone: "gain" },
      ],
      alt: "The Scottish Carer Supplement rises from £11.70 a week in 2026-27 to £12.10 in 2027-28.",
    },
    household: "40p a week more for a carer.",
    reaches: "Carers on Carer Support Payment.",
    source: budget(6),
  },
  // Chapter 6
  other_benefits_uprating: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "figure",
      icon: "trend",
      tone: "gain",
      caption: "The rise in April 2027",
      value: "+3.5%",
      note: "September 2026's CPI inflation",
      alt: "Most other Scottish benefits rise by 3.5% in April 2027, with September 2026's CPI inflation.",
    },
    household: "Most Scottish benefits keep pace with prices.",
    reaches: "People on Scottish benefits, such as Carer Support Payment and Pension Age Winter Heating Payment.",
    source: budget(6),
  },
  // Chapter 2; the rates and bands from the model's parameters, the same in both years
  lbtt_unchanged: {
    starts: "Already in force",
    ends: "Continues",
    visual: {
      kind: "bands",
      title: "What stays the same",
      icon: "house",
      caption: "Tax on each slice of a home's price, 2026-27 and 2027-28",
      bands: [
        { text: "0%", note: "To £145,000", share: 20 },
        { text: "2%", note: "To £250,000", share: 16 },
        { text: "5%", note: "To £325,000", share: 14 },
        { text: "10%", note: "To £750,000", share: 28 },
        { text: "12%", note: "Above", share: 22 },
      ],
      alt: "Land and Buildings Transaction Tax on a home, the same in 2026-27 and 2027-28: 0% to £145,000, 2% to £250,000, 5% to £325,000, 10% to £750,000 and 12% above, with the 8% Additional Dwelling Supplement on top for second homes.",
    },
    household: "A home costs the same tax to buy as in 2026-27.",
    reaches: "Home buyers; second homes and buy-to-let pay the 8% Additional Dwelling Supplement on top.",
    source: budget(2),
  },
  // Chapter 2; the average Band D is the Scottish Government's for 2026-27, as in METHOD.md
  council_tax_by_councils: {
    starts: "Apr 2027",
    ends: "Mar 2028",
    visual: {
      kind: "figure",
      icon: "house",
      caption: "Average Band D in 2026-27",
      value: "£1,653",
      note: "Before water and sewerage; each council sets 2027-28's",
      alt: "The average Band D council tax in 2026-27 is £1,653 before water and sewerage, and each council sets its own for 2027-28.",
    },
    household: "Bills are what each council sets: the Budget sets no freeze and no cap.",
    reaches: "Every household that pays council tax.",
    source: budget(2),
  },
  // UK Autumn Budget 2026; the rates from the model's parameters
  uk_savings_rates: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "pairs",
      icon: "piggy",
      tone: "loss",
      caption: "Income tax on savings income, across the UK",
      rows: [
        { label: "Basic rate", before: "20%", after: "24%" },
        { label: "Higher rate", before: "40%", after: "44%" },
        { label: "Additional rate", before: "45%", after: "49%" },
      ],
      alt: "Income tax on savings income across the UK from April 2027: the basic rate from 20% to 24%, the higher rate from 40% to 44% and the additional rate from 45% to 49%.",
    },
    household: "4p more in each pound of savings income above the allowances.",
    reaches: "Taxpayers with savings income above their allowances, in Scotland as elsewhere.",
  },
  // UK Autumn Budget 2026; the registry's description gives the £94
  uk_pension_tax_allowance: {
    starts: "Apr 2027",
    ends: "Mar 2030",
    visual: {
      kind: "figure",
      icon: "wallet",
      tone: "gain",
      caption: "Income tax off, 2027-28",
      value: "Up to £94",
      note: "For people over State Pension age on low incomes",
      alt: "Up to £94 off income tax in 2027-28, its first year, for people over State Pension age on low incomes.",
    },
    household: "A pensioner on a low income pays up to £94 less income tax in 2027-28.",
    reaches: "People over State Pension age on low incomes, from 2027-28 to 2029-30.",
  },
  // UK Autumn Budget 2026; the rates from the model's parameters
  ruk_property_rates: {
    starts: "Apr 2027",
    ends: "Continues",
    visual: {
      kind: "pairs",
      icon: "house",
      tone: "loss",
      caption: "Income tax on property income outside Scotland",
      rows: [
        { label: "Basic rate", before: "20%", after: "24%" },
        { label: "Higher rate", before: "40%", after: "44%" },
        { label: "Additional rate", before: "45%", after: "49%" },
      ],
      alt: "Income tax on property income outside Scotland from April 2027: the basic rate from 20% to 24%, the higher rate from 40% to 44% and the additional rate from 45% to 49%.",
    },
    household: "Scottish landlords pay Scotland's own rates on property income; these are the rates they are compared with.",
    reaches: "Taxpayers with property income in England, Wales and Northern Ireland.",
  },
  // UK Budget 2025
  uk_two_child_limit_removed: {
    starts: "Apr 2026",
    ends: "Continues",
    visual: {
      kind: "people",
      icon: "child",
      caption: "Children who get Universal Credit's child element",
      rows: [
        { label: "To Mar 2026", icons: [{}, {}, { tone: "off", tag: "Not paid" }] },
        { label: "From Apr 2026", icons: [{}, {}, { tone: "gain", tag: "Paid, and every child after" }] },
      ],
      alt: "Until March 2026 Universal Credit paid a child element for the first two children only; from April 2026 it pays one for every child, the third and each one after.",
    },
    household: "A family on Universal Credit gets the child element for a third child and more.",
    reaches: "Families on Universal Credit with three or more children.",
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

/** A card's labelled lines, in order: what it means for a household, who it reaches, and why we leave it out (or how a baseline decision sits in the figures). */
export const unmodelledPoints = (detail, why, whyLabel = "Why we leave it out") =>
  [
    ["For a household", detail.household],
    ["Who it reaches", detail.reaches],
    [whyLabel, why],
  ].filter(([, text]) => text);
