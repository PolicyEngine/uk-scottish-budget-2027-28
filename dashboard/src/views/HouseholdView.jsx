import { useState } from "react";
import HouseholdCards from "../components/household/HouseholdCards";
import HouseholdForm from "../components/household/HouseholdForm";
import HouseholdResult from "../components/household/HouseholdResult";
import HouseholdTable from "../components/household/HouseholdTable";
import { calculatorMeasures } from "../utils/calculatorOnlyMeasures";
import "../components/household/Household.css";

const FORM_PANEL_ID = "household-form-panel";

/**
 * Household calculator, in the Autumn Budget 2026 dashboard's design
 * (PersonalImpactTab.jsx, HouseholdCalculator.jsx and personal/ there):
 * "Choose a household" with the "Enter your own household" banner and a
 * card for each example, the form opening under them, a chosen example's
 * result, then every example in one table.
 *
 * What results.json feeds: the example households (households[]: net
 * income under current law and with the measures, the change, and the
 * same household in the rest of the UK, in the Budget year), computed by
 * the pipeline (src/scottish_budget/household.py) with every calculator
 * measure in force that year (calculatorMeasures). What it does not: a
 * household's own answers (this analysis has no household API, so the
 * form is a preview) and the parts AB draws from that API (measure by
 * measure, taxes and benefits, place in the distribution, across
 * earnings), which say they are not available for this analysis yet.
 * Neither band pill changes this view (Dashboard.jsx VIEWS).
 */
export default function HouseholdView({ data, placeholder, years, onOpenTab }) {
  const households = data.households ?? [];
  const measures = calculatorMeasures(data.measures ?? []);
  // The examples are computed for the Budget year (the first in meta.years)
  const year = households[0]?.year ?? years[0].year;
  const yearLabel = years.find((y) => y.year === year)?.label ?? years[0].label;
  const [chosen, setChosen] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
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
      />
      <div className="household-layout">
        <HouseholdForm id={FORM_PANEL_ID} open={formOpen} yearLabel={yearLabel} />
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
