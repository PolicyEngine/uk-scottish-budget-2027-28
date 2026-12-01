import SectionHeading from "../components/SectionHeading";
import { PlaceholderCard } from "../components/ChartCard";
import DecileImpactCard from "../components/households/DecileImpactCard";
import WinnersLosersCard from "../components/households/WinnersLosersCard";
import CouncilTaxBandsCard from "../components/households/CouncilTaxBandsCard";
import { PackageDownloads } from "../utils/downloadContext";
import CouncilMapCard from "../components/area/CouncilMapCard";

/**
 * All households, as on the Autumn Budget 2026 dashboard (App.jsx's "all"
 * panel): By area (the map) and By income (the decile card beside the
 * household scatter), then who gains and loses and, from the Scottish
 * template, the change by council tax band. The decile card follows the
 * band's policies and year; the people who gain and lose and the council
 * tax bands come from one run of every measure together, so they follow
 * the year only. By area is the council map (components/area), drawn once
 * results.json carries council_impact; until then, and for the household
 * scatter, the card says it is not available for this analysis yet.
 */
export default function AllHouseholdsView({ data, selected, year, years, onOpenTab }) {
  return (
    <div className="results-container" data-testid="all-households-view">
      <SectionHeading
        id="by-area"
        icon="compass"
        title="By area"
        subtitle="Average change in household income in each council area of Scotland."
      />
      <section id="areas" className="report-section charts-stack">
        {Array.isArray(data.council_impact) ? (
          <CouncilMapCard rows={data.council_impact} selected={selected} year={year} placeholder={Boolean(data.meta?.placeholder)} />
        ) : (
          <PlaceholderCard
            icon="map"
            title={`Impact by council area, ${year.label}`}
            description="A map of Scotland's council areas, each shaded by the average change in household income, with a search and a table of every area."
            height={360}
            testId="area-map-placeholder"
          />
        )}
      </section>
      <SectionHeading
        id="by-income"
        icon="wallet"
        title="By income"
        subtitle="How the change differs between lower- and higher-income households: on average in each income decile, and across households with similar incomes and changes."
      />
      <section id="deciles" className="report-section distributional-section">
        <div className="charts-grid">
          <DecileImpactCard cells={data.decile_impact ?? []} selected={selected} year={year} />
          <PlaceholderCard
            icon="dots"
            title={`Household income impacts, ${year.label}`}
            description={
              <>
                Each dot is a group of households with similar incomes and changes.{" "}
                <a
                  className="twin-link"
                  href="?tab=household"
                  onClick={(event) => {
                    event.preventDefault();
                    onOpenTab?.("household");
                  }}
                >
                  See example households →
                </a>
              </>
            }
            height={400}
            testId="scatter-placeholder"
          />
        </div>
      </section>
      <SectionHeading
        id="who-gains"
        icon="usersRound"
        title="Who gains and who loses"
        subtitle="People better or worse off, with every measure together."
      />
      <section className="report-section charts-grid">
        <PackageDownloads>
          <WinnersLosersCard rows={data.winners_losers ?? []} years={years} year={year} />
        </PackageDownloads>
      </section>
      <SectionHeading
        id="by-council-tax-band"
        icon="landmark"
        title="By council tax band"
        subtitle="The average change in each council tax band, with every measure together."
      />
      <section className="report-section charts-grid">
        <PackageDownloads>
          <CouncilTaxBandsCard cells={data.council_tax_bands ?? []} year={year} />
        </PackageDownloads>
      </section>
    </div>
  );
}

AllHouseholdsView.usesSelection = true;
