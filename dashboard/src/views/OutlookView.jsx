import { useState } from "react";
import SectionHeading from "../components/SectionHeading";
import SubTabs, { SubTabPanel, useSubTabParam } from "../components/SubTabs";
import { PlaceholderCard } from "../components/ChartCard";
import SourceLink from "../components/SourceLink";
import TwinLink from "../components/TwinLink";

/**
 * The Pre-measures forecast: incomes and poverty under current law, and the
 * OBR forecast behind them, as on the Autumn Budget 2026 dashboard
 * (livingStandards/LivingStandardsTab.jsx). Three sub-tabs: Living
 * standards, Poverty and Forecast changes (how the forecast the baseline
 * is projected on moved between vintages). results.json holds the Budget
 * year's results only, not the current-law outlook, so every card says it
 * is not available for this analysis yet.
 */
export const OUTLOOK_SUB_TABS = [
  { value: "living", label: "Living standards", icon: "coins" },
  { value: "poverty", label: "Poverty", icon: "percent" },
  { value: "forecast", label: "Forecast changes", icon: "trend" },
];

const SUB_TAB_VALUES = OUTLOOK_SUB_TABS.map((tab) => tab.value);
const ID_PREFIX = "outlook";

function LivingPanel({ onOpenTab }) {
  return (
    <div className="results-container">
      <SectionHeading
        id="outlook-living"
        icon="trend"
        title="Living standards under current law"
        subtitle={
          <>
            Current law, before any Budget measure. <TwinLink tab="dashboard" sub="living" onShow={onOpenTab} />
          </>
        }
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title="Growth across the distribution"
          description="Real change in household income on the year before, by income decile, under current law."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard icon="trend" title="Incomes over time" description="Median household income in Scotland, in real terms." />
        <PlaceholderCard
          icon="trend"
          title="Inequality over time (current law)"
          description="The Gini coefficient of household income in Scotland."
        />
      </section>
    </div>
  );
}

function PovertyPanel({ onOpenTab }) {
  return (
    <div className="results-container">
      <SectionHeading
        id="outlook-poverty"
        icon="percent"
        title="Poverty under current law"
        subtitle={
          <>
            Current law, before any Budget measure. <TwinLink tab="dashboard" sub="poverty" onShow={onOpenTab} />
          </>
        }
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="users"
          title="Poverty over time"
          description="The share of people in relative poverty in Scotland, before and after housing costs."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard icon="users" title="Depth of poverty (AHC)" description="How far below the poverty line incomes fall." />
        <PlaceholderCard icon="users" title="Who is in poverty" description="Poverty rates for children, working-age adults and pensioners." />
      </section>
    </div>
  );
}

function ForecastPanel() {
  return (
    <div className="results-container">
      <SectionHeading
        id="outlook-forecast"
        icon="trend"
        title="The economic forecast behind the figures"
        subtitle={
          <>
            Every simulation is projected on the <SourceLink source="obr_efo_current" />; this sub-tab would show how
            that forecast moved from the one before.
          </>
        }
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="tag"
          title="Prices: what your money buys"
          description="Consumer and retail price inflation in the two forecasts."
        />
        <PlaceholderCard
          icon="briefcase"
          title="Pay and other income"
          description="Average earnings and other income in the two forecasts."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="sliders"
          title="Frozen thresholds against pay"
          description="The value of frozen Scottish income tax thresholds relative to average earnings."
        />
        <PlaceholderCard icon="house" title="Housing costs" description="Rents, house prices and mortgage interest in the two forecasts." />
      </section>
    </div>
  );
}

const PANELS = { living: LivingPanel, poverty: PovertyPanel, forecast: ForecastPanel };

export default function OutlookView({ active = true, onOpenTab }) {
  const [sub, setSub] = useSubTabParam(SUB_TAB_VALUES, active);
  const [visited, setVisited] = useState([sub]);
  if (!visited.includes(sub)) setVisited([...visited, sub]);
  // A fragment: the sub-tab band is the panel's own child, as globals.css
  // expects (it sticks, and never fades in with the content)
  return (
    <>
      <SubTabs
        tabs={OUTLOOK_SUB_TABS}
        value={sub}
        onChange={setSub}
        ariaLabel="Pre-measures forecast sections"
        idPrefix={ID_PREFIX}
      />
      {SUB_TAB_VALUES.filter((value) => visited.includes(value)).map((value) => {
        const Panel = PANELS[value];
        return (
          <SubTabPanel key={value} idPrefix={ID_PREFIX} value={value} hidden={value !== sub}>
            <Panel onOpenTab={onOpenTab} />
          </SubTabPanel>
        );
      })}
    </>
  );
}
