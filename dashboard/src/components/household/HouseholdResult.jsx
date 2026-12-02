import SectionHeading from "../SectionHeading";
import { PlaceholderCard } from "../ChartCard";
import ExampleEarningsCards, { CHANGE_DESCRIPTION, CHANGE_TITLE, NET_DESCRIPTION, NET_TITLE } from "./ExampleEarningsCards";
import { MeasureByMeasure, TaxesAndBenefits } from "./YourHouseholdResult";
import { PENDING, READY, exampleAnswer, exampleStates } from "./exampleDetail";
import { HOUSEHOLD_COLUMNS, figureText, isWord, toneOf } from "./householdFigures";

const BY_MEASURE_TITLE = "How net income changes, measure by measure";
const BY_MEASURE_DESCRIPTION = "Each measure's own change to the household's net income.";

/** A part the row does not hold: shown on the day (pending), or not in this file (an older one). */
function Waiting({ state, ...card }) {
  return <PlaceholderCard kind={state === PENDING ? "pending" : "not-available"} {...card} />;
}

/**
 * A chosen example's result, as AB's personal/SingleYearResults.jsx lays
 * out a household's: the headline card (the five figures results.json
 * carries for each example: net income under current law and with the
 * measures, the change, and the same household on the rest-of-UK income
 * tax schedule), then the example's full result, computed with it and
 * kept in its row (src/scottish_budget/household_examples.py), so nothing
 * is asked of the calculator's service: each measure's part and the taxes
 * and benefits, in the cards a visitor's own household gets
 * (YourHouseholdResult.jsx), and net income across earnings.
 *
 * A part the row does not hold keeps its card: "Shown once the measures
 * are run" on the pre-release file, "Not available" on an older file
 * (exampleDetail.js exampleStates). Where the household sits among
 * households in Scotland rests on survey data and is not computed.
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
  const states = exampleStates(household, placeholder);
  const { answer, detail } = exampleAnswer(household);
  const example = { id: household.id, label: household.label };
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
                  <dd className="household-result-tile-caption">{word ? " " : "a year"}</dd>
                </div>
              );
            })}
          </dl>
        </section>
      </div>

      <section className="report-section charts-grid">
        {states.byMeasure !== READY ? (
          <Waiting state={states.byMeasure} icon="bars" title={BY_MEASURE_TITLE} description={BY_MEASURE_DESCRIPTION} />
        ) : answer.measures.length === 0 ? (
          <PlaceholderCard
            icon="bars"
            title={BY_MEASURE_TITLE}
            description={BY_MEASURE_DESCRIPTION}
            line="No measure in this analysis applies in the household calculator"
          />
        ) : (
          <MeasureByMeasure answer={answer} detail={detail} yearLabel={yearLabel} example={example} />
        )}
      </section>
      <section className="report-section charts-grid" id="household-breakdown">
        {states.programmes === READY ? (
          <TaxesAndBenefits answer={answer} pending={false} yearLabel={yearLabel} example={example} />
        ) : (
          <Waiting
            state={states.programmes}
            icon="list"
            title={`Taxes and benefits, ${yearLabel}`}
            description="Each tax the household pays and each benefit it receives, under current law and with the measures."
          />
        )}
        <PlaceholderCard
          icon="usersRound"
          title="Where the household sits"
          description="Its place among households in Scotland by income, before and after the measures."
        />
      </section>

      <SectionHeading
        id="household-across-earnings"
        icon="briefcase"
        title="Across earnings"
        subtitle={
          <>
            How the household&apos;s net income, and what the measures change of it, vary with the first adult&apos;s earnings.{" "}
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
        {states.curve === READY ? (
          // Its own lines' toggles for each example
          <ExampleEarningsCards key={household.id} household={household} yearLabel={yearLabel} />
        ) : (
          <>
            <Waiting state={states.curve} icon="trend" title={NET_TITLE} description={NET_DESCRIPTION} />
            <Waiting state={states.curve} icon="coins" title={CHANGE_TITLE} description={CHANGE_DESCRIPTION} />
          </>
        )}
      </section>
    </div>
  );
}
