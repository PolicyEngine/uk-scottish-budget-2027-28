import { useMemo, useState } from "react";
import HouseholdCards from "../components/household/HouseholdCards";
import HouseholdForm from "../components/household/HouseholdForm";
import HouseholdResult from "../components/household/HouseholdResult";
import YourHouseholdResult from "../components/household/YourHouseholdResult";
import { householdApiUrl } from "../components/household/householdApi";
import { DEFAULT_INPUTS, inputProblems } from "../components/household/householdInputs";
import useHouseholdImpact from "../components/household/useHouseholdImpact";
import "../components/household/Household.css";

const FORM_PANEL_ID = "household-form-panel";

/**
 * Household calculator, in the Autumn Budget 2026 dashboard's design
 * (PersonalImpactTab.jsx, HouseholdCalculator.jsx and personal/ there):
 * "Choose a household" with the "Enter your own household" banner and a
 * card for each example, which fold into a strip of chips once one is
 * chosen; the form opening under them; then the chosen household's result,
 * an example's or your own. One household at a time, as there: choosing an
 * example closes the form, and Your household puts the example's result
 * away.
 *
 * Two sources. The example households come from results.json
 * (households[]: the pipeline's src/scottish_budget/household.py, with
 * every calculator measure in force in the Budget year). Your household
 * comes from the household calculator's service
 * (NEXT_PUBLIC_HOUSEHOLD_API_URL, src/scottish_budget/api.py), which
 * computes it with the same measures and the same code; the page checks
 * each answer against results.json's measures and engine
 * (householdApi.checkAnswer). A build without the service shows the form
 * as a preview. Neither band pill changes this view (Dashboard.jsx VIEWS).
 */
export default function HouseholdView({ data, placeholder, years, onOpenTab }) {
  const households = data.households ?? [];
  // The examples and the calculator are for the Budget year (the first in meta.years)
  const year = households[0]?.year ?? years[0].year;
  const yearLabel = years.find((y) => y.year === year)?.label ?? years[0].label;
  const live = householdApiUrl() !== null;
  // The example chosen, if any: it and the form are never both open
  const [exampleId, setExampleId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [inputs, setInputs] = useState(DEFAULT_INPUTS);
  const problems = useMemo(() => inputProblems(inputs), [inputs]);
  const result = useHouseholdImpact({ year, meta: data.meta, measures: data.measures });
  const asked = result.submitted !== null;
  const changed = asked && JSON.stringify(result.submitted.inputs) !== JSON.stringify(inputs);
  const example = households.find((h) => h.id === exampleId) ?? null;

  // An example closes the form and shows its result at once
  const chooseExample = (id) => {
    setExampleId(id);
    setFormOpen(false);
  };
  // Your household is chosen as the examples are, and opens the form on
  // your last answers, or the typical ones (AB's starts from the example's
  // answers; these examples are the pipeline's own households, with no
  // answers to start from). Chosen already, it opens or closes the form
  const chooseYours = () => {
    setExampleId(null);
    setFormOpen(!formOpen);
  };
  // Your own household's change, on its banner and chip, once calculated
  // and while its answers stand. On the pre-release page the calculator
  // gives current law only, and so no change to show
  const answer = asked && !changed && result.headline.status === "done" ? result.headline.data : null;
  const currentLawOnly = placeholder && answer?.measures?.length === 0;
  const yoursChange = currentLawOnly ? null : (answer?.figures?.change ?? null);

  return (
    <div className="results-container household-calculator" data-testid="household-view">
      <HouseholdCards
        households={households}
        distribution={data.income_distribution}
        placeholder={placeholder}
        provisional={placeholder || data.meta.status !== "published"}
        value={exampleId}
        onChoose={chooseExample}
        formOpen={formOpen}
        // aria-controls names the panel only while it is in the page
        formId={formOpen ? FORM_PANEL_ID : undefined}
        onYours={chooseYours}
        yoursChange={yoursChange}
        yoursSelected={example === null && (formOpen || asked)}
        chosen={example !== null || formOpen || asked}
        yearLabel={yearLabel}
        live={live}
      />
      <div className="household-layout">
        <HouseholdForm
          id={FORM_PANEL_ID}
          open={formOpen}
          yearLabel={yearLabel}
          live={live}
          inputs={inputs}
          onChange={(changes) => setInputs((was) => ({ ...was, ...changes }))}
          onSubmit={() => result.calculate(inputs)}
          onReset={() => setInputs(DEFAULT_INPUTS)}
          running={result.headline.status === "loading"}
          problems={problems}
        />
        {live && !example && (
          <YourHouseholdResult result={result} placeholder={placeholder} changed={changed} yearLabel={yearLabel} data={data} />
        )}
        {example && (
          <HouseholdResult household={example} placeholder={placeholder} yearLabel={yearLabel} onOpenTab={onOpenTab} data={data} />
        )}
      </div>
    </div>
  );
}
