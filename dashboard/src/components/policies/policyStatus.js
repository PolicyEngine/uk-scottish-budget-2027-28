// A measure's status in plain words, and whether the dashboard models it:
// one place for the Policies cards and the Methodology view. Statuses are
// results.json's (docs/RESULTS_SCHEMA.md, measures[].status).

import { POPULATION_PUBLISHED } from "../../lib/publishedViews.mjs";

/**
 * A measure modelled for the household calculator and the example
 * households, on a page published without the population results: what it
 * is in, in plain words.
 */
export const IN_CALCULATOR = "In the household calculator";

/** Each status as the page says it (the template's own labels). */
export const STATUS_LABEL = {
  placeholder: "Placeholder figures",
  provisional: "Provisional",
  published: "Costed",
  held: POPULATION_PUBLISHED ? "Results under review" : IN_CALCULATOR,
  "not-computable": "Not computable",
  ledger: "Recorded, not modelled",
  pending: "Needs a model change first",
};

/**
 * The statuses of a measure the model costs (with figures, or placeholders
 * for them; held: modelled and in the household calculator, with no
 * population results shown).
 */
export const MODELLED_STATUSES = new Set(["placeholder", "provisional", "published", "held"]);

/** The measures modelled with no population results shown (status "held"). */
export const heldMeasures = (measures) => measures.filter((measure) => measure.status === "held");

/** Whether the dashboard models a measure: it has figures to chart, or a status that will have them. */
export const isModelled = (measure) => Boolean(measure.displayable) || MODELLED_STATUSES.has(measure.status);

/** A status in plain words; an unknown one as "Status not stated", never its code. */
export function statusLabel(measure) {
  // Pending is a model change only on that route; on another it has not been run (no values yet)
  if (measure.status === "pending" && measure.route !== "needs-pe-uk-first") return "Not run yet";
  return STATUS_LABEL[measure.status] ?? "Status not stated";
}

/**
 * Why a measure is not modelled, in the registry's own public words: its
 * reason (required when not computable), else its basis note, else its
 * status in plain words.
 */
export const whyNotModelled = (measure) => measure.reason ?? measure.basis_note ?? statusLabel(measure);

/**
 * How a modelled measure enters the model, from its route (never shown as
 * a code): a parameter change, or rules written for it.
 */
export function routeSentence(measure) {
  if (measure.route === "dashboard-param") {
    return "A change to the model's parameters (a rate, threshold or amount), scored against current law.";
  }
  if (measure.route === "dashboard-structural") {
    return "A change to the model's rules, written for this measure, scored against current law.";
  }
  return null;
}
