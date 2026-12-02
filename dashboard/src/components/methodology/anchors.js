/**
 * Anchors in the Methodology view, for other views' links to the detail
 * behind a chart (utils/methodLink MethodLink, a card's "About this
 * chart" `method`). A topic folded in a section opens when linked to
 * (MethodologyPage's useRevealLinkedAnchor). Keep each id: the template's
 * own (basis, engine, distribution, disclosure, limits) are among them.
 * As on the Autumn Budget 2026 dashboard (components/methodology/anchors.js
 * there), with this dashboard's sections.
 */
export const METHOD_ANCHORS = {
  overview: "method-overview",
  glossary: "method-terms",
  data: "method-data",
  engine: "engine",
  basis: "basis",
  model: "method-model",
  notModelled: "method-not-modelled",
  population: "method-population",
  publicFinances: "method-public-finances",
  officialCostings: "method-public-finances",
  byIncome: "distribution",
  poverty: "method-poverty",
  restOfUk: "method-rest-of-uk",
  area: "method-area",
  young: "method-area",
  scatter: "method-area",
  personal: "method-personal",
  householdCalc: "method-household-calc",
  yourHousehold: "method-your-household",
  living: "method-living",
  forecastFeed: "method-forecast-feed",
  disclosure: "disclosure",
  limitations: "method-limitations",
  limits: "limits",
};
