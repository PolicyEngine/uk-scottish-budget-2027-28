import SectionHeading from "../components/SectionHeading";
import PolicyCards from "../components/policies/PolicyCards";
import UnmodelledMeasures, { BASELINE_TITLE, baselineSubtitle } from "../components/policies/UnmodelledMeasures";
import { isModelled } from "../components/policies/policyStatus";
import { budgetYearOf } from "../utils/displayYears";

/**
 * Policies, in the Autumn Budget 2026 dashboard's layout (App.jsx's
 * "policies" view there), in three groups, top to bottom (María, 1
 * December): the 3 December measures we model (the dropdown's); the
 * Budget's measures we cannot model, each saying why; then the decisions
 * made before the Budget that are in our baseline (results.json
 * in_baseline), each with its origin. Current law we do not model is on
 * the Methodology view only. Every measure has one card, in the
 * catalogue's order, whatever the band's selection; the selection drives
 * the results views only ("See its effect" picks one from here).
 */
export default function PoliciesView({ data, catalogue, years, onShowEffect, repoUrl }) {
  const measures = catalogue?.measures ?? data.measures;
  const budgetYear = (budgetYearOf(data.meta) ?? years[0]).year;
  const baseline = measures.filter((measure) => measure.in_baseline);
  const budget = measures.filter((measure) => !measure.in_baseline);
  const modelled = budget.filter(isModelled);
  const notModelled = budget.filter((measure) => !isModelled(measure));
  return (
    <div className="results-container">
      <SectionHeading
        icon="fileText"
        title="Policies we model"
        subtitle="What each policy changes, when, and how we model it."
      />
      <section id="policy-details" className="report-section policy-details-content">
        <PolicyCards
          measures={modelled}
          costings={data.official_costings ?? []}
          budgetYear={budgetYear}
          years={years.map((entry) => entry.year)}
          preRun={Boolean(data.meta?.placeholder)}
          repoUrl={repoUrl}
          onShowEffect={onShowEffect}
        />
      </section>
      <UnmodelledMeasures
        measures={notModelled}
        costings={data.official_costings ?? []}
        budgetYear={budgetYear}
        repoUrl={repoUrl}
        preRun={Boolean(data.meta?.placeholder)}
      />
      <UnmodelledMeasures
        measures={baseline}
        budgetYear={budgetYear}
        repoUrl={repoUrl}
        title={BASELINE_TITLE}
        subtitle={baselineSubtitle}
        sectionId="baseline-decisions"
        headingId="decided-before-the-budget"
        testId="baseline-decisions"
        showCosting={false}
      />
    </div>
  );
}
