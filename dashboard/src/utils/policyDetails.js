// Card text and short name for each measure, keyed by id. They are used
// only if the registry description still matches the one they were written
// for, so a changed measure never shows stale text (Autumn Budget repo, #144).
// None is written: each card shows the registry's own description.
export const POLICY_DETAILS = {
  // starter_basic_thresholds: {
  //   writtenFor: "<registry description>",
  //   summary: "...",
  //   shortName: "...",
  // },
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
