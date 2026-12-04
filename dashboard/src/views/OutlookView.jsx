import { useState } from "react";
import SectionHeading from "../components/SectionHeading";
import SubTabs, { SubTabPanel, useSubTabParam } from "../components/SubTabs";
import { PlaceholderCard } from "../components/ChartCard";
import TwinLink from "../components/TwinLink";
import ForecastChangesPanel from "../components/forecast/ForecastChangesPanel";
import { LivingCards, PovertyCards } from "../components/outlook/OutlookCards";
import { useOutlook } from "../components/outlook/outlookData";
import { isPublished } from "../lib/publishedViews.mjs";

/**
 * The Pre-measures forecast: incomes and poverty under current law, and the
 * economic forecasts, as on the Autumn Budget 2026 dashboard
 * (livingStandards/LivingStandardsTab.jsx). Three sub-tabs: Living
 * standards, Poverty and Forecast changes. The first two read the
 * current-law outlook, public/data/outlook.json (docs/RESULTS_SCHEMA.md, The current-law outlook), made once
 * on the final baseline; until it exists they say they are not available for this
 * analysis yet. Forecast changes draws the
 * Scottish Fiscal Commission's headline economy forecasts, its new one
 * beside the one before (public/data/sfc_forecasts.json); every run of
 * ours uses the OBR forecast in results.json meta.forecast.
 *
 * Only the published sub-tabs are here (lib/publishedViews.json), and one
 * alone has no sub-tab row. The outlook file is fetched only for a sub-tab
 * that reads it.
 */
export const OUTLOOK_SUB_TABS = [
  { value: "living", label: "Living standards", icon: "coins" },
  { value: "poverty", label: "Poverty", icon: "percent" },
  { value: "forecast", label: "Forecast changes", icon: "trend" },
].filter(({ value }) => isPublished("outlook", value));

const SUB_TAB_VALUES = OUTLOOK_SUB_TABS.map((tab) => tab.value);
const READS_OUTLOOK = SUB_TAB_VALUES.some((value) => value !== "forecast");
const ID_PREFIX = "outlook";

function LivingPanel({ onOpenTab, outlook }) {
  return (
    <div className="results-container">
      <SectionHeading
        id="outlook-living"
        icon="trend"
        title="Living standards under current law"
        subtitle={
          <>
            Current law, before any Budget measure{outlook ? `, on the ${outlook.meta?.forecast?.vintage ?? "OBR"} forecast` : ""}.{" "}
            <TwinLink tab="dashboard" sub="living" onShow={onOpenTab} />
          </>
        }
      />
      {outlook ? (
        <LivingCards doc={outlook} />
      ) : (
        <LivingPlaceholders />
      )}
    </div>
  );
}

function LivingPlaceholders() {
  return (
    <>
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title="Growth across the distribution"
          description="Real change in household income on the year before across the income distribution, under current law."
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
    </>
  );
}

function PovertyPanel({ outlook }) {
  return (
    <div className="results-container">
      <SectionHeading
        id="outlook-poverty"
        icon="percent"
        title="Poverty under current law"
        subtitle={`Current law, before any Budget measure${outlook ? `, on the ${outlook.meta?.forecast?.vintage ?? "OBR"} forecast` : ""}.`}
      />
      {outlook ? <PovertyCards doc={outlook} /> : <PovertyPlaceholders />}
    </div>
  );
}

function PovertyPlaceholders() {
  return (
    <>
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="users"
          title="Poverty over time"
          description="The share of people in absolute poverty in Scotland, before housing costs."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard icon="users" title="Depth of poverty" description="How far below the poverty line incomes fall." />
        <PlaceholderCard
          icon="users"
          title="Change in poverty by group"
          description="The share of each group in poverty in two years, under current law."
        />
      </section>
    </>
  );
}

function ForecastPanel({ forecasts, data, year }) {
  return <ForecastChangesPanel forecasts={forecasts} meta={data?.meta} yearLabel={year?.label} />;
}

const PANELS = { living: LivingPanel, poverty: PovertyPanel, forecast: ForecastPanel };

export default function OutlookView({ active = true, onOpenTab, forecasts, data, year, outlook: given }) {
  // The current-law outlook: fetched once the view is opened, unless given
  const loaded = useOutlook(READS_OUTLOOK && active && given === undefined);
  const outlook = given !== undefined ? given : loaded.status === "ready" ? loaded.doc : null;
  const [sub, setSub] = useSubTabParam(SUB_TAB_VALUES, active);
  const [visited, setVisited] = useState([sub]);
  if (!visited.includes(sub)) setVisited([...visited, sub]);
  if (OUTLOOK_SUB_TABS.length === 1) {
    const Panel = PANELS[SUB_TAB_VALUES[0]];
    return (
      <div className="sub-panel">
        <Panel onOpenTab={onOpenTab} forecasts={forecasts} data={data} year={year} outlook={outlook} />
      </div>
    );
  }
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
            <Panel onOpenTab={onOpenTab} forecasts={forecasts} data={data} year={year} outlook={outlook} />
          </SubTabPanel>
        );
      })}
    </>
  );
}
