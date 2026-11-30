import SectionHeading from "../components/SectionHeading";
import PolicyCards from "../components/policies/PolicyCards";
import UnmodelledMeasures from "../components/policies/UnmodelledMeasures";
import { isModelled } from "../components/policies/policyStatus";

/**
 * Policies, in the Autumn Budget 2026 dashboard's layout (App.jsx's
 * "policies" view there): "Policies we model", one card per measure the
 * dashboard costs, then the Budget policies it does not model, each saying
 * why. Every measure in results.json has one card, in the catalogue's
 * order, whatever the band's selection; the selection drives the results
 * views only ("See its effect" picks one from here).
 */
export default function PoliciesView({ data, catalogue, years, onShowEffect, repoUrl }) {
  const measures = catalogue?.measures ?? data.measures;
  const budgetYear = years[0].year;
  const modelled = measures.filter(isModelled);
  const notModelled = measures.filter((measure) => !isModelled(measure));
  return (
    <div className="results-container">
      <SectionHeading
        icon="fileText"
        title="Policies we model"
        subtitle="What each policy changes, when, and how we model it."
      />
      <section id="policy-details" className="report-section policy-details-content">
        <PolicyCards measures={modelled} budgetYear={budgetYear} repoUrl={repoUrl} onShowEffect={onShowEffect} />
      </section>
      <UnmodelledMeasures
        measures={notModelled}
        costings={data.official_costings ?? []}
        budgetYear={budgetYear}
        repoUrl={repoUrl}
      />
    </div>
  );
}
