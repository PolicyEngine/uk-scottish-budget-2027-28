import SectionHeading from "../SectionHeading";
import { PlaceholderCard } from "../ChartCard";
import { HOUSEHOLD_COLUMNS, figureText, isWord, toneOf } from "./householdFigures";

/**
 * A chosen example's result, as AB's personal/SingleYearResults.jsx lays
 * out a household's: the headline card (here the five figures results.json
 * carries for each example: net income under current law and with the
 * measures, the change, and the same household on the rest-of-UK income
 * tax schedule),
 * then the parts AB draws from its household API (how net income changes
 * measure by measure, where the household sits, its taxes and benefits,
 * and across earnings), each "Not available for this analysis yet":
 * results.json has the five net income figures only.
 *
 * @param {Object} props
 * @param {Object} props.household - One of results.json's households[]
 * @param {boolean} props.placeholder - meta.placeholder
 * @param {string} props.yearLabel
 * @param {(tab: string, sub?: string) => void} [props.onOpenTab] - Dashboard's view switch
 */
export default function HouseholdResult({ household, placeholder, yearLabel, onOpenTab }) {
  const change = household.change;
  const tone = isWord(change, placeholder) ? "" : toneOf(change);
  return (
    <div className="household-results" role="region" aria-label="Results" data-testid="household-result">
      <div className="single-year-result">
        <SectionHeading
          icon="wallet"
          id="household-result"
          title={`The household's result, ${yearLabel}`}
          subtitle={`${household.label}: net income under current law and with the measures, and the same household on the rest-of-UK income tax schedule.`}
        />
        <section className={`card result-card household-result-card ${tone}`.trim()} aria-label="The household's result">
          <dl className="household-result-tiles">
            {HOUSEHOLD_COLUMNS.map((column) => {
              const value = household[column.key];
              const word = isWord(value, placeholder);
              return (
                <div
                  key={column.key}
                  className={`household-result-tile ${column.change && !word ? toneOf(value) : ""}`.trim()}
                  data-figure={column.key}
                >
                  <dt className="household-result-tile-name">{column.label}</dt>
                  <dd className={`household-result-tile-value ${word ? "is-word" : ""}`.trim()}>
                    {figureText(value, { placeholder, change: column.change })}
                  </dd>
                  <dd className="household-result-tile-caption">{word ? " " : "a year"}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      </div>

      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="bars"
          title="How net income changes, measure by measure"
          description="Net income under current law, each measure's part, and net income with the measures."
        />
      </section>
      <section className="report-section charts-grid" id="household-breakdown">
        <PlaceholderCard
          icon="usersRound"
          title="Where the household sits"
          description="Its place among households in Scotland by income, before and after the measures."
        />
        <PlaceholderCard
          icon="list"
          title={`Taxes and benefits, ${yearLabel}`}
          description="Each tax and benefit, under current law and with the measures."
        />
      </section>

      <SectionHeading
        id="household-across-earnings"
        icon="briefcase"
        title="Across earnings"
        subtitle={
          <>
            How net income, its change and the marginal tax rate vary with earnings.{" "}
            {onOpenTab && (
              <a
                className="twin-link"
                href="?tab=dashboard&sub=ruk"
                onClick={(event) => {
                  event.preventDefault();
                  onOpenTab("dashboard", "ruk");
                }}
              >
                A single adult&apos;s income tax at each level of earnings →
              </a>
            )}
          </>
        }
      />
      <section className="report-section charts-grid">
        <PlaceholderCard
          icon="trend"
          title="Net income across earnings"
          description="Net income under current law and with the measures, at each level of earnings."
        />
        <PlaceholderCard
          icon="percent"
          title="Marginal tax rate across earnings"
          description="The share of each extra pound of earnings lost to tax and withdrawn benefits."
        />
      </section>
    </div>
  );
}
