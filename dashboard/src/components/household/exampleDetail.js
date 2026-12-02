// Which parts of an example household's result its row of results.json
// holds (src/scottish_budget/household_examples.py): beside the five
// figures, the measures applied, each tax and benefit, each measure's own
// change and what the measures do together beyond their sum, and net income
// and the marginal tax rate as the first adult's earnings vary. answer.js
// reads them into the page's own shape.
//
// Three states a part can be in:
//   ready   - the row holds it
//   pending - the model has not run yet: the pre-release file
//             (meta.placeholder), or a part held as null
//   absent  - an older file, whose rows do not have the part (or have it in
//             another form), or a part this page cannot read
import { exampleToAnswer } from "./answer";

export const READY = "ready";
export const PENDING = "pending";
export const ABSENT = "absent";

/** One part's state from the row's values it needs: any missing is an older file, any null is not run yet. */
function partState(values, placeholder, readable) {
  if (placeholder) return PENDING;
  if (values.some((value) => value === undefined)) return ABSENT;
  if (values.some((value) => value === null)) return PENDING;
  return readable ? READY : ABSENT;
}

/**
 * The state of each part of an example's result that the page draws.
 *
 * @param {Object} row - One of results.json's households[]
 * @param {boolean} placeholder - meta.placeholder (the pre-release file)
 * @param {Object} [answer] - The row as the page's answer
 * @returns {{byPolicy: string, programmes: string, sweep: string}}
 */
export function exampleStates(row, placeholder, answer = exampleToAnswer(row)) {
  return {
    // Each measure's part is read against the row's own change
    byPolicy: partState([row.measures, row.by_measure, row.interaction, row.change], placeholder, answer.byPolicy !== null),
    programmes: partState([row.programmes], placeholder, answer.programmes !== null),
    sweep: partState([row.sweep], placeholder, answer.sweep !== null),
  };
}
