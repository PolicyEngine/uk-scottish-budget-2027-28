import SectionHeading from "../components/SectionHeading";
import { PlaceholderCard } from "../components/ChartCard";
import TwinLink from "../components/TwinLink";

/**
 * Living standards with the selected policies, as on the Autumn Budget
 * 2026 dashboard (App.jsx's "living" panel): income growth across the
 * distribution with the policies, and inequality. Its twin, without the
 * policies, is on the Pre-measures forecast. results.json has neither, so
 * both cards say they are not available for this analysis yet.
 */
export default function LivingStandardsView({ year, onOpenTab }) {
  return (
    <div className="results-container" data-testid="living-standards-view">
      <SectionHeading
        icon="wallet"
        title="How the policies change incomes"
        subtitle="With the selected policies: how they change income growth across the income distribution. The change by income decile is on All households."
      />
      <section className="report-section ls-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title="Growth across the distribution, with the policies"
          description={
            <>
              Real change in household income on the year before, by income decile, with and without the selected
              policies. <TwinLink tab="outlook" sub="living" onShow={onOpenTab} label="Without the policies" />
            </>
          }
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
        <PlaceholderCard
          icon="scale"
          title={`Change in income inequality, ${year.label}`}
          description="The change in the Gini coefficient of household income in Scotland from the selected policies."
        />
      </section>
    </div>
  );
}

LivingStandardsView.usesSelection = true;
