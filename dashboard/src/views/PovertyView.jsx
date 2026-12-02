import SectionHeading from "../components/SectionHeading";
import TwinLink from "../components/TwinLink";
import PovertyRateCard, { POVERTY_BASIS_PARAM } from "../components/poverty/PovertyRateCard";
import PolicyPovertyCard from "../components/poverty/PolicyPovertyCard";
import { groupOf, resolveGroup, usePovertyGroupParam } from "../components/poverty/povertyGroup";
import { useBasisParam } from "../utils/basisParam";
import { PackageDownloads } from "../utils/downloadContext";

/**
 * Poverty with the measures, as on the Autumn Budget 2026 dashboard (its
 * Poverty sub-tab: the change by year beside which measures move it), on
 * results.json's poverty table: people in relative poverty, by group (all
 * people, children, working-age adults, pensioners). The first card reads
 * the package's rows (every measure together), so its change follows the
 * year, not the policy selection. The second reads the table's rows for
 * each policy on its own, for the selected policies and the band's year; a
 * file with the package's rows only says it is not available for this
 * analysis yet. The two cards share one choice of before or after housing
 * costs (?poverty=) and one of the people (?people=), offered for the
 * groups the file has rows for: a file with children's rows only shows
 * children and offers no choice. The twin, poverty without the measures,
 * is on the Pre-measures forecast.
 */
export default function PovertyView({ data, year, years, selected = [], onOpenTab }) {
  const [basis, setBasis] = useBasisParam(POVERTY_BASIS_PARAM);
  const [asked, setGroup] = usePovertyGroupParam();
  const group = resolveGroup(data.poverty, asked);
  const { among, poverty } = groupOf(group);
  return (
    <div className="results-container" data-testid="poverty-view">
      <SectionHeading
        id="poverty-heading"
        icon="lifebuoy"
        title="How the policies change poverty"
        subtitle={
          <>
            Poverty{among} in Scotland, with every measure together. <TwinLink tab="outlook" sub="poverty" onShow={onOpenTab} />
          </>
        }
      />
      <section id="poverty" className="report-section charts-grid">
        <PackageDownloads>
          <PovertyRateCard
            rows={data.poverty ?? []}
            years={years}
            year={year}
            basis={basis}
            onBasisChange={setBasis}
            group={group}
            onGroupChange={setGroup}
          />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="poverty-policies"
        icon="hbars"
        title="Which policies move poverty"
        subtitle={`The change in ${poverty} from each policy on its own.`}
      />
      <section className="report-section charts-grid">
        <PolicyPovertyCard
          rows={data.poverty}
          selected={selected}
          year={year}
          basis={basis}
          onBasisChange={setBasis}
          group={group}
          onGroupChange={setGroup}
        />
      </section>
    </div>
  );
}
