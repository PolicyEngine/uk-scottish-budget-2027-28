import SectionHeading from "../components/SectionHeading";
import TwinLink from "../components/TwinLink";
import ChildPovertyCard, { POVERTY_BASIS_PARAM } from "../components/poverty/ChildPovertyCard";
import PolicyPovertyCard from "../components/poverty/PolicyPovertyCard";
import { useBasisParam } from "../utils/basisParam";
import { PackageDownloads } from "../utils/downloadContext";

/**
 * Poverty with the measures, as on the Autumn Budget 2026 dashboard (its
 * Poverty sub-tab: the change by year beside which measures move it), on
 * the Scottish template's child poverty figures. The first card reads the
 * package's rows of results.json's poverty table (every measure together),
 * so its change follows the year, not the policy selection. The second
 * reads the table's rows for each policy on its own, for the selected
 * policies and the band's year; a file with the package's rows only says
 * it is not available for this analysis yet. The two cards share one
 * choice of before or after housing costs (?poverty=). The twin, poverty
 * without the measures, is on the Pre-measures forecast.
 */
export default function PovertyView({ data, year, years, selected = [], onOpenTab }) {
  const [basis, setBasis] = useBasisParam(POVERTY_BASIS_PARAM);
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
          <ChildPovertyCard rows={data.poverty ?? []} years={years} year={year} basis={basis} onBasisChange={setBasis} />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="poverty-policies"
        icon="hbars"
        title="Which policies move poverty"
        subtitle="The change in child poverty from each policy on its own."
      />
      <section className="report-section charts-grid">
        <PolicyPovertyCard rows={data.poverty} selected={selected} year={year} basis={basis} onBasisChange={setBasis} />
      </section>
    </div>
  );
}
