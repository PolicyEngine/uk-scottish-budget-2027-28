import { PlaceholderCard } from "../ChartCard";
import SectionHeading from "../SectionHeading";
import IncomePositionChart, { compareTitle, whereTitle } from "./IncomePositionChart";

/**
 * "Where you sit": the section's heading and its two cards, on people in
 * Scotland, as the Autumn Budget 2026 dashboard's. Until the file holds the
 * income distribution (or with no people known for the household) each
 * card keeps its place and says so, as every card here does (the Autumn
 * Budget's section is then left out).
 *
 * @param {Object} props
 * @param {Object} props.answer - answer.js's shape
 * @param {Object} props.place - incomePlace.js positionFor
 * @param {Object} props.data - results.json
 * @param {string} props.id - The section's id
 * @param {Array<Object>|null} [props.policySteps] - policyRows(...).rows
 * @param {string} props.name - The downloads' file name stem
 */
export default function WhereYouSit({ answer, place, data, id, policySteps = null, name }) {
  const { yearLabel } = answer;
  const kind = place.status === "pending" ? "pending" : "not-available";
  return (
    <section className="report-section position-block" data-testid="where-you-sit">
      <SectionHeading
        icon="pin"
        id={id}
        title="Where you sit"
        subtitle="How your income and your change compare with other people in Scotland."
      />
      {place.status === "ready" ? (
        <IncomePositionChart
          answer={answer}
          place={place}
          cells={data.decile_impact}
          yearLabel={yearLabel}
          policySteps={policySteps}
          name={name}
        />
      ) : (
        <div className="charts-grid">
          <PlaceholderCard
            kind={kind}
            icon="users"
            title={whereTitle(yearLabel)}
            description="How many people in Scotland live at each household income, and where yours falls."
          />
          <PlaceholderCard
            kind={kind}
            icon="bars"
            title={compareTitle(yearLabel)}
            description="The average change in net income for each tenth of people in Scotland by income, with yours beside it."
          />
        </div>
      )}
    </section>
  );
}
