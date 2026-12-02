import { useMemo } from "react";
import HouseholdResults from "./HouseholdResults";
import { exampleToAnswer, hasNet } from "./answer";
import { exampleBasis } from "./basedOn";
import { exampleStates } from "./exampleDetail";
import { PLACEHOLDER, WITHHELD } from "./householdFigures";

/**
 * A chosen example's result, in the layout a visitor's own household gets
 * (HouseholdResults). It is computed with the example and kept in its row
 * of results.json (src/scottish_budget/household_examples.py), so nothing
 * is asked of the calculator's service. A part the row does not hold keeps
 * its place and says why (exampleDetail.js exampleStates).
 *
 * @param {Object} props
 * @param {Object} props.household - One of results.json's households[]
 * @param {Object} props.data - results.json
 * @param {boolean} props.placeholder - meta.placeholder
 * @param {(tab: string, sub?: string) => void} [props.onOpenTab] - Dashboard's view switch
 * @param {{current: HTMLElement|null}} [props.ref] - The results' region, to bring into view
 */
export default function HouseholdResult({ household, data, placeholder, onOpenTab, ref }) {
  const answer = useMemo(() => exampleToAnswer(household), [household]);
  return (
    <div className="household-results" role="region" aria-label="Results" data-testid="household-result" ref={ref} tabIndex={-1}>
      <HouseholdResults
        // Its own count-up and its charts' own toggles for each example
        key={household.id}
        answer={answer}
        states={exampleStates(household, placeholder, answer)}
        word={placeholder ? PLACEHOLDER : hasNet(answer) ? null : WITHHELD}
        data={data}
        basis={exampleBasis(answer)}
        example={{ id: household.id, label: household.label }}
        onOpenTab={onOpenTab}
      />
    </div>
  );
}
