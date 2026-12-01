import SectionHeading from "../components/SectionHeading";
import { PlaceholderCard } from "../components/ChartCard";
import TwinLink from "../components/TwinLink";
import ChildPovertyCard from "../components/poverty/ChildPovertyCard";
import { PackageDownloads } from "../utils/downloadContext";

/**
 * Poverty with the measures, as on the Autumn Budget 2026 dashboard (its
 * Poverty sub-tab: the change by year beside which measures move it), on
 * the Scottish template's child poverty figures. results.json has the
 * package's child poverty rows only (every measure together), so the
 * change follows the year, not the policy selection, and the card of
 * which policies move poverty says it is not available for this analysis
 * yet. Its twin, poverty without the measures, is on the Pre-measures
 * forecast.
 */
export default function PovertyView({ data, year, years, onOpenTab }) {
  return (
    <div className="results-container" data-testid="poverty-view">
      <SectionHeading
        id="poverty-heading"
        icon="lifebuoy"
        title="How the policies change poverty"
        subtitle={
          <>
            Child poverty in Scotland, with every measure together. <TwinLink tab="outlook" sub="poverty" onShow={onOpenTab} />
          </>
        }
      />
      <section id="poverty" className="report-section charts-grid">
        <PackageDownloads>
          <ChildPovertyCard rows={data.poverty ?? []} years={years} year={year} />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="poverty-policies"
        icon="hbars"
        title="Which policies move poverty"
        subtitle="The change in child poverty from each policy on its own."
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title={`Which policies move child poverty, ${year.label}`}
          description="The change in the child poverty rate from each selected policy on its own, largest first."
          testId="poverty-policies-placeholder"
        />
      </section>
    </div>
  );
}
