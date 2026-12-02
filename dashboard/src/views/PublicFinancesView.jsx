import SectionHeading from "../components/SectionHeading";
import HeadlineTiles from "../components/finances/HeadlineTiles";
import OfficialCostingsCard from "../components/finances/OfficialCostingsCard";
import RevenueImpactCard from "../components/finances/RevenueImpactCard";

/**
 * Population impact > Public finances, as on the Autumn Budget 2026
 * dashboard (App.jsx's "finances" panel): the section heading, then the
 * Scottish template's headline figures in the Autumn Budget's StatTiles
 * design, Revenue impact, and the comparison with the Scottish Fiscal
 * Commission's costings (a card of its own that says when it fills in).
 */
export default function PublicFinancesView({ data, selected, year, years, placeholder }) {
  return (
    <div className="results-container" data-testid="public-finances-view">
      <SectionHeading
        icon="banknote"
        title="Public finances"
        subtitle="Net effect of the selected policies on the Scottish Government's revenue, by year."
      />
      <section id="headline-figures" className="report-section">
        <HeadlineTiles
          measures={selected}
          year={year}
          versus={data.scotland_vs_rest_of_uk ?? []}
          poverty={data.poverty ?? []}
          placeholder={placeholder}
        />
      </section>
      <section id="revenue" className="report-section hero-chart">
        <RevenueImpactCard measures={selected} years={years} selectedYear={year.year} meta={data.meta} />
      </section>
      <section id="official-costings" className="report-section hero-chart">
        <OfficialCostingsCard costings={data.official_costings ?? []} measures={selected} year={year} placeholder={placeholder} />
      </section>
    </div>
  );
}

PublicFinancesView.usesSelection = true;
