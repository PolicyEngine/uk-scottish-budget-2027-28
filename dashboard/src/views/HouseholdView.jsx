import { useEffect, useMemo, useRef, useState } from "react";
import HouseholdCards from "../components/household/HouseholdCards";
import HouseholdForm from "../components/household/HouseholdForm";
import HouseholdResult from "../components/household/HouseholdResult";
import YourHouseholdResult from "../components/household/YourHouseholdResult";
import { expectedMeasureIds, householdApiUrl } from "../components/household/householdApi";
import { DEFAULT_INPUTS, inputProblems, inputWarnings } from "../components/household/householdInputs";
import { land } from "../components/household/householdScroll";
import useHouseholdImpact from "../components/household/useHouseholdImpact";
import { cardRows, exampleYears } from "../components/household/YearChoice";
import { POPULATION_PUBLISHED } from "../lib/publishedViews.mjs";
import { budgetYearOf } from "../utils/displayYears";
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
 * every calculator measure, one row an example in each year the reader can
 * choose). Your household comes from the household calculator's service
 * (NEXT_PUBLIC_HOUSEHOLD_API_URL, src/scottish_budget/api.py), which
 * computes it with the same measures and the same code; the page checks
 * each answer against results.json's measures and engine
 * (householdApi.checkAnswer). A build without the service shows the form
 * as a preview.
 *
 * The year is the band's (Dashboard.jsx VIEWS), chosen once for every tab,
 * for the examples and for your household alike: a card shows its household
 * in that year (cardRows), its bars and chips the other years. The policies
 * pill does not change this view.
 */
export default function HouseholdView({
  data,
  catalogue,
  placeholder,
  years,
  year: bandYear = null,
  onYearChange = () => {},
  onOpenTab,
  active = true,
}) {
  const rows = data.households ?? [];
  const budgetYear = budgetYearOf(data.meta) ?? years[0];
  const choices = exampleYears(rows, years);
  const year = bandYear?.year ?? budgetYear.year;
  const yearLabel = years.find((y) => y.year === year)?.label ?? budgetYear.label;
  // What the calculator applies, in every year
  const applied = useMemo(() => {
    const ids = expectedMeasureIds(data.measures);
    return (catalogue?.measures ?? data.measures).filter((measure) => ids.includes(measure.id));
  }, [data.measures, catalogue]);
  const live = householdApiUrl() !== null;
  // The example chosen, if any: it and the form are never both open
  const [exampleId, setExampleId] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [inputs, setInputs] = useState(DEFAULT_INPUTS);
  const problems = useMemo(() => inputProblems(inputs), [inputs]);
  // Conflicting answers: warned of, not refused (householdInputs.inputWarnings)
  const warnings = useMemo(() => inputWarnings(inputs), [inputs]);
  const result = useHouseholdImpact({ year, meta: data.meta, measures: data.measures });
  const asked = result.submitted !== null;
  const sameAnswers = asked && JSON.stringify(result.submitted.inputs) === JSON.stringify(inputs);
  const changed = asked && !(sameAnswers && result.submitted.year === year);
  const example = rows.find((row) => row.id === exampleId && row.year === year) ?? null;
  const households = cardRows(rows, year);

  // What the last press opened, brought into view once it is laid out: a
  // new object each press, so the same household lands again
  const [landing, setLanding] = useState(null);
  const layoutRef = useRef(null);
  useEffect(() => {
    if (!landing) return undefined;
    let stop = () => {};
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        stop = land(layoutRef.current, landing);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      stop();
    };
  }, [landing]);

  // An example closes the form and shows its result at once, in the year its
  // card shows; chosen already, its result comes back into view
  const chooseExample = (id, inYear = year) => {
    setExampleId(id);
    if (inYear !== year) onYearChange(inYear);
    setFormOpen(false);
    setLanding({ on: "result", focus: true });
  };
  // Your household is chosen as the examples are, and opens the form on
  // your last answers, or the typical ones (AB's starts from the example's
  // answers; these examples are the pipeline's own households, with no
  // answers to start from). Chosen already, it opens or closes the form:
  // closing it moves nothing
  const chooseYours = () => {
    // Its result is for the year now chosen: asked again if that has moved
    if (sameAnswers && result.submitted.year !== year) result.calculate(result.submitted.inputs, year);
    setExampleId(null);
    setFormOpen(!formOpen);
    setLanding(formOpen ? null : { on: "form" });
  };
  // Another year in the band: the examples' rows are in the file, and your
  // household's result is asked for again, while its answers stand. Only
  // while this tab is shown: Play on another tab moves the year five times,
  // and the result is asked for once, in the year shown, on coming back
  // (review of #74)
  const standing = sameAnswers ? result.submitted : null;
  const recalculate = result.calculate;
  useEffect(() => {
    if (active && standing && standing.year !== year) recalculate(standing.inputs, year);
  }, [active, year, standing, recalculate]);
  // The form stays open, as AB's does: its result starts under it
  const calculate = () => {
    result.calculate(inputs);
    setLanding({ on: "result" });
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
        // Without the population results the page has the policies we model, not the Budget
        provisional={placeholder || data.meta.status !== "published" || !POPULATION_PUBLISHED}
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
        years={choices}
        year={year}
        applied={applied}
        budgetYear={budgetYear.year}
        live={live}
      />
      <div className="household-layout" ref={layoutRef}>
        <HouseholdForm
          id={FORM_PANEL_ID}
          open={formOpen}
          yearLabel={yearLabel}
          live={live}
          inputs={inputs}
          onChange={(changes) => setInputs((was) => ({ ...was, ...changes }))}
          onSubmit={calculate}
          onReset={() => setInputs(DEFAULT_INPUTS)}
          running={result.headline.status === "loading"}
          problems={problems}
          warnings={warnings}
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
