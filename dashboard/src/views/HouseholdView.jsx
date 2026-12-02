import { useMemo, useState } from "react";
import HouseholdCards from "../components/household/HouseholdCards";
import HouseholdForm from "../components/household/HouseholdForm";
import HouseholdResult from "../components/household/HouseholdResult";
import HouseholdTable from "../components/household/HouseholdTable";
import YourHouseholdResult from "../components/household/YourHouseholdResult";
import { householdApiUrl } from "../components/household/householdApi";
import { DEFAULT_INPUTS, inputProblems } from "../components/household/householdInputs";
import useHouseholdImpact from "../components/household/useHouseholdImpact";
import { calculatorMeasures } from "../utils/calculatorOnlyMeasures";
import "../components/household/Household.css";

const FORM_PANEL_ID = "household-form-panel";

/**
 * Household calculator, in the Autumn Budget 2026 dashboard's design
 * (PersonalImpactTab.jsx, HouseholdCalculator.jsx and personal/ there):
 * "Choose a household" with the "Enter your own household" banner and a
 * card for each example, the form opening under them, your household's
 * result, a chosen example's result, then every example in one table.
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
  const measures = calculatorMeasures(data.measures ?? []);
  // The examples and the calculator are for the Budget year (the first in meta.years)
  const year = households[0]?.year ?? years[0].year;
  const yearLabel = years.find((y) => y.year === year)?.label ?? years[0].label;
  const live = householdApiUrl() !== null;
  const [chosen, setChosen] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [inputs, setInputs] = useState(DEFAULT_INPUTS);
  const problems = useMemo(() => inputProblems(inputs), [inputs]);
  const result = useHouseholdImpact({ year, meta: data.meta, measures: data.measures });
  const changed = result.submitted !== null && JSON.stringify(result.submitted.inputs) !== JSON.stringify(inputs);
  const household = households.find((h) => h.id === chosen) ?? null;
  return (
    <div className="results-container household-calculator" data-testid="household-view">
      <HouseholdCards
        households={households}
        placeholder={placeholder}
        value={chosen}
        onChoose={(id) => setChosen((was) => (was === id ? null : id))}
        formOpen={formOpen}
        formId={FORM_PANEL_ID}
        onYours={() => setFormOpen((open) => !open)}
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
        {live && formOpen && <YourHouseholdResult result={result} placeholder={placeholder} changed={changed} yearLabel={yearLabel} />}
        {household && (
          <HouseholdResult household={household} placeholder={placeholder} yearLabel={yearLabel} onOpenTab={onOpenTab} />
        )}
      </div>
      <section className="report-section charts-grid household-table-section">
        <HouseholdTable households={households} measures={measures} placeholder={placeholder} yearLabel={yearLabel} />
      </section>
    </div>
  );
}
