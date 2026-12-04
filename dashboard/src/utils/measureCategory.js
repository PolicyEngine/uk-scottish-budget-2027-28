// A measure's category: its caption (the tax or benefit it changes) and
// its icon (TitleIcon), as on the Autumn Budget dashboard
// (utils/measureCategory.js there). Scottish measures carry a registry
// `topic`, so the category comes from it; a topic not listed here falls
// back to the words of the measure's name.

export const TOPIC_CATEGORIES = {
  income_tax: { label: "Income tax", icon: "wallet" },
  social_security: { label: "Social security", icon: "piggy" },
  council_tax: { label: "Council tax", icon: "landmark" },
  property_tax: { label: "Property tax", icon: "house" },
};

const TEXT_CATEGORIES = [
  { label: "Air travel", icon: "compass", pattern: /air departure|\bflight|airport/ },
  { label: "Business rates", icon: "building", pattern: /non.domestic|business rates|poundage/ },
  { label: "Environmental taxes", icon: "layers", pattern: /landfill|aggregates/ },
  { label: "Income tax", icon: "wallet", pattern: /income tax|starter|basic rate|higher rate|intermediate/ },
  { label: "Social security", icon: "piggy", pattern: /payment|supplement|benefit|carer|disability|universal credit/ },
  { label: "Council tax", icon: "landmark", pattern: /council tax/ },
  { label: "Property tax", icon: "house", pattern: /dwelling|lbtt|land and buildings|property/ },
];

export const OTHER_CATEGORY = { label: "Other", icon: "tag" };

/** {label, icon} for a measure (a catalogue measure or a registry row). */
export function measureCategoryOf(measure) {
  const byTopic = TOPIC_CATEGORIES[measure?.topic];
  if (byTopic) return byTopic;
  const words = String(measure?.name ?? measure?.label ?? "").toLowerCase();
  return TEXT_CATEGORIES.find(({ pattern }) => pattern.test(words)) ?? OTHER_CATEGORY;
}

/** The icon name alone. */
export const categoryIcon = (measure) => measureCategoryOf(measure).icon;
