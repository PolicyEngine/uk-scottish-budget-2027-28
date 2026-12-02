import SectionHeading from "../components/SectionHeading";
import { PlaceholderCard } from "../components/ChartCard";
import AgeChangeCard from "../components/age/AgeChangeCard";
import AgeTrendCard from "../components/age/AgeTrendCard";
import AgePoliciesCard from "../components/age/AgePoliciesCard";
import { ageState } from "../components/age/ageData";

/**
 * By age, as on the Autumn Budget 2026 dashboard (AgeSection.jsx): the
 * average change for each age group in the year, over the years, and the
 * policies behind it, from results.json's age_impact for the band's
 * policies and year (components/age). A file without the table (an older
 * one) says each card is not available for this analysis yet; an empty
 * table says the cards are shown once the model has run.
 */
export default function ByAgeView({ data, selected = [], year, years }) {
  const rows = data?.age_impact;
  const state = ageState(rows);
  const span = `${years[0].label} to ${years[years.length - 1].label}`;
  const kind = state === "pending" ? "pending" : "not-available";
  return (
    <div className="results-container" data-testid="by-age-view">
      <SectionHeading
        icon="usersRound"
        title="How each age group's income changes"
        subtitle="The average change for each age group, this year and over time."
      />
      <section className="report-section charts-grid">
        {state === "ready" ? (
          <AgeChangeCard rows={rows} selected={selected} year={year} />
        ) : (
          <PlaceholderCard
            icon="bars"
            kind={kind}
            title={`Average change by age, ${year.label}`}
            description="Average change in household income per person, £ a year, by age group; bars add each policy's own effect."
          />
        )}
      </section>
      <section className="report-section charts-grid">
        {state === "ready" ? (
          <AgeTrendCard rows={rows} selected={selected} year={year} years={years} />
        ) : (
          <PlaceholderCard
            icon="trend"
            kind={kind}
            title={`Change by year, ${span}`}
            description="The average change for one age group in each year, beside all ages."
          />
        )}
      </section>
      <SectionHeading
        id="age-policies"
        icon="userPlus"
        title="Which policies drive the change"
        subtitle="The average change from each policy, for two age groups side by side."
      />
      <section className="report-section charts-grid">
        {state === "ready" ? (
          <AgePoliciesCard rows={rows} selected={selected} year={year} />
        ) : (
          <PlaceholderCard
            icon="hbars"
            kind={kind}
            title={`Effect of each policy, ${year.label}`}
            description="Average change in household income from each policy, for two age groups side by side."
          />
        )}
      </section>
    </div>
  );
}

ByAgeView.usesSelection = true;
