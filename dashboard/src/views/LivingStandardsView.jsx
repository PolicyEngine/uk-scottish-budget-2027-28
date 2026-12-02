import SectionHeading from "../components/SectionHeading";
import TwinLink from "../components/TwinLink";
import GiniChangeCard from "../components/living/GiniChangeCard";
import GrowthWithPoliciesCard from "../components/living/GrowthWithPoliciesCard";
import { useOutlook } from "../components/outlook/outlookData";
import { useBasisParam } from "../utils/basisParam";

// The address keeps the choice when it is not the default (?living=bhc)
export const LIVING_BASIS_PARAM = "living";

/**
 * Living standards with the selected policies, as on the Autumn Budget
 * 2026 dashboard (App.jsx's "living" panel): income growth across the
 * distribution with the policies (results.json's growth_effect, on the
 * outlook file's growth under current law), and the change in inequality
 * (gini_change). Its twin, without the policies, is on the Pre-measures
 * forecast. Neither table adds up across policies, so each card shows one
 * policy or all of them (utils/selectionRun.js). The two cards share one
 * choice of before or after housing costs. The growth card draws every
 * policy year, by fifths or tenths of incomes (a choice it shares with its
 * twin, components/living/growthGroups.js), so it does not follow the Year
 * pill; the inequality card words the pill's year. A file without a table
 * says it is not available for this analysis yet; an empty table is pending.
 *
 * @param {Object} props
 * @param {Object} props.data - results.json
 * @param {Object|null} [props.outlook] - outlook.json, given by a test; the view fetches it otherwise
 */
export default function LivingStandardsView({ data, year, years = [], selected = [], onOpenTab, outlook: given }) {
  // The current-law outlook, for growth under current law: fetched once the view is opened, unless given
  const loaded = useOutlook(given === undefined);
  const outlook = given !== undefined ? given : loaded.status === "ready" ? loaded.doc : null;
  const [basis, setBasis] = useBasisParam(LIVING_BASIS_PARAM);
  return (
    <div className="results-container" data-testid="living-standards-view">
      <SectionHeading
        icon="wallet"
        title="How the policies change incomes"
        subtitle="With the selected policies: how they change income growth across the income distribution. The change by income decile is on All households."
      />
      <section className="report-section ls-section charts-grid">
        <GrowthWithPoliciesCard
          rows={data?.growth_effect}
          selected={selected}
          years={years}
          outlook={outlook}
          outlookPending={given === undefined && loaded.status === "loading"}
          basis={basis}
          onBasisChange={setBasis}
          twin={<TwinLink tab="outlook" sub="living" onShow={onOpenTab} label="Without the policies" />}
        />
      </section>
      <SectionHeading
        id="inequality-heading"
        icon="scale"
        title="Inequality"
        subtitle={
          <>
            With the selected policies. <TwinLink tab="outlook" sub="living" onShow={onOpenTab} />
          </>
        }
      />
      <section id="inequality" className="report-section charts-grid">
        <GiniChangeCard rows={data?.gini_change} selected={selected} years={years} year={year} basis={basis} onBasisChange={setBasis} />
      </section>
    </div>
  );
}

LivingStandardsView.usesSelection = true;
