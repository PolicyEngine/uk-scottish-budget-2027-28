// Card text and short name for each measure, keyed by id. They are used
// only if the registry description still matches the one they were written
// for, so a changed measure never shows stale text (Autumn Budget repo, #144).
export const POLICY_DETAILS = {
  council_tax_energy_credit: {
    writtenFor:
      "A one-off £100 credit, paid from January 2027, on the council tax accounts of homes in Bands E to H that get Council Tax Reduction. Homes in Bands A to D get the same £100, announced before the Budget.",
    shortName: "Energy payment, Bands E to H",
  },
};

/** The card's extra text, or null if none or if it is stale. */
export function policyDetail(measure, details = POLICY_DETAILS) {
  const entry = details[measure.id];
  if (!entry || entry.writtenFor !== measure.description) return null;
  return entry.summary ?? null;
}

/** A measure's name where space is short (chart rows, the Policies pill). */
export function shortNameOf(measure, details = POLICY_DETAILS) {
  const entry = details[measure?.id];
  if (entry?.shortName && entry.writtenFor === measure.description) return entry.shortName;
  return measure?.shortName ?? measure?.name ?? measure?.label ?? measure?.id ?? "";
}

/** One line on what a measure does (the Policies pill's info tip). */
export function measureSummary(measure) {
  return policyDetail(measure) ?? measure?.description ?? null;
}
