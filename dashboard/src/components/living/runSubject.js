// How a card names the set of rows it reads (utils/selectionRun.js): all
// the policies together, or one policy on its own.
import { shortNameOf } from "../../utils/policyDetails";

/**
 * @param {{kind: string, measureId: string|null}} run - selectionRun's result
 * @param {{byId: Map<string, Object>}} catalogue - utils/measureCatalogue.jsx
 * @returns {{plural: boolean, name: string, withLabel: string, effectLabel: string, owner: string}}
 *   `plural`: the sentence's subject is "the policies"; `name`: for a
 *   download's title; `withLabel`: the series with the policies in force;
 *   `effectLabel`: the series of their effect; `owner`: "the policies'" or
 *   "this policy's".
 */
export function runSubject(run, catalogue) {
  if (run.kind === "package") {
    return {
      plural: true,
      name: "all the policies together",
      withLabel: "With the policies",
      effectLabel: "Effect of the policies",
      owner: "the policies'",
    };
  }
  const measure = catalogue?.byId?.get(run.measureId);
  return {
    plural: false,
    name: shortNameOf(measure) || "one policy",
    withLabel: "With this policy",
    effectLabel: "Effect of this policy",
    owner: "this policy's",
  };
}
