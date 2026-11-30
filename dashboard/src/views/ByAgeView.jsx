import SectionHeading from "../components/SectionHeading";
import { PlaceholderCard } from "../components/ChartCard";

/**
 * By age, as on the Autumn Budget 2026 dashboard (AgeSection.jsx): the
 * average change for each age group in the year, over the years, and the
 * policies behind it. results.json has no results by age, so each card
 * says it is not available for this analysis yet (the decisions memo names
 * the table that would feed it).
 */
export default function ByAgeView({ year, years }) {
  const span = `${years[0].label} to ${years[years.length - 1].label}`;
  return (
    <div className="results-container" data-testid="by-age-view">
      <SectionHeading
        icon="usersRound"
        title="How each age group's income changes"
        subtitle="The average change for each age group, this year and over time."
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title={`Average change by age, ${year.label}`}
          description="Average change in household income per person, £ a year, by age group; bars add each policy's own effect."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="trend"
          title={`Change by year, ${span}`}
          description="The average change for one age group in each year, beside all ages."
        />
      </section>
      <SectionHeading
        id="age-policies"
        icon="userPlus"
        title="Which policies drive the change"
        subtitle="The average change from each policy for the age group chosen."
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="hbars"
          title={`Effect of each policy, ${year.label}`}
          description="Average change in household income from each policy, for two age groups side by side."
        />
      </section>
    </div>
  );
}

ByAgeView.usesSelection = true;
