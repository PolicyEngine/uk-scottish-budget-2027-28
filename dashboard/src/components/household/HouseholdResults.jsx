// Before the parts' own, so a part's rule wins over the page's
import "./HouseholdResult.css";
import { useMemo } from "react";
import { PlaceholderCard } from "../ChartCard";
import SectionHeading from "../SectionHeading";
import { POPULATION_PUBLISHED, isPublished } from "../../lib/publishedViews.mjs";
import { budgetYearOf } from "../../utils/displayYears";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import AcrossEarnings from "./AcrossEarnings";
import ProgrammeTable from "./ProgrammeTable";
import ResultCard from "./ResultCard";
import WhereYouSit from "./WhereYouSit";
import { changePeriod, measuresInForce } from "./YearChoice";
import { mostlyFromEstimatedCouncilTax } from "./basedOn";
import { ABSENT, PENDING, READY } from "./exampleDetail";
import { PLACEHOLDER } from "./householdFigures";
import { positionFor } from "./incomePlace";
import { headlineTotals, policyRows } from "./singleYear";

// No place among people in Scotland: the population results are not published
const NO_PLACE = Object.freeze({ status: "absent", reason: null });

// The waterfall's split by policy, and the table's, from the split's state
const WATERFALL_SPLIT = { [READY]: "ready", loading: "pending" };
const TABLE_SPLIT = { [READY]: "ready", loading: "loading" };

/**
 * A household's results, an example's and a visitor's alike, in the order
 * of the Autumn Budget 2026 dashboard's (personal/SingleYearResults.jsx):
 * "Your result" (the card of tiles, the waterfall and About this result),
 * "Where you sit", "Your income, taxes and benefits", then "Across
 * earnings". The heading says "Your result" for an example too, as there;
 * its name leads the subtitle.
 *
 * A part the answer does not hold keeps its place and says so: "Shown once
 * the measures are run" (PENDING: the pre-release file, or a calculator
 * that applies no measure yet) or "Not available" (ABSENT: an older file or
 * service). What compares the household with other people in Scotland
 * ("Where you sit", the percentile tile, the tenth's average) rests on the
 * population results, and is here while they are published
 * (lib/publishedViews.json).
 *
 * @param {Object} props
 * @param {Object} props.answer - answer.js's shape
 * @param {{byPolicy: string, programmes: string, sweep: string}} props.states -
 *   READY, PENDING or ABSENT (exampleDetail.js); byPolicy also "loading" or "error"
 * @param {string|null} [props.word] - What stands for the figures when there
 *   are none: "Placeholder" while they wait for the measures, or "withheld"
 * @param {Object} [props.data] - results.json (income_distribution, decile_impact)
 * @param {Array<Object>} props.basis - basedOn.js, for About this result
 * @param {{id: string, label: string}|null} [props.example] - null for your own household
 * @param {React.ReactNode} [props.note] - A line above the result card
 * @param {React.ReactNode} [props.waiting] - Under the waterfall while its split is calculated
 * @param {React.ReactNode} [props.splitError] - Under the table when the split failed
 * @param {(tab: string, sub?: string) => void} [props.onOpenTab] - Dashboard's view switch
 */
export default function HouseholdResults({
  answer,
  states,
  word = null,
  data,
  basis,
  example = null,
  note = null,
  waiting = null,
  splitError = null,
  onOpenTab,
}) {
  const { measures } = useMeasureCatalogue();
  const { yearLabel } = answer;
  const totals = useMemo(() => (word ? null : headlineTotals(answer.net)), [answer, word]);
  const place = useMemo(() => {
    if (word === PLACEHOLDER) return positionFor(answer, data, true);
    if (!POPULATION_PUBLISHED) return NO_PLACE;
    // No figures of its own: no place either
    return word ? { status: "absent", reason: "Not available for this household." } : positionFor(answer, data);
  }, [answer, data, word]);
  const budgetYear = budgetYearOf(data?.meta)?.year ?? null;
  const bars = useMemo(
    () => (totals && answer.byPolicy ? policyRows(answer.byPolicy, totals.change, measures, answer.year, budgetYear) : null),
    [answer, totals, measures, budgetYear],
  );
  // The measures applied that are in force in the answer's year, and how
  // their change is said ("a year", or "in 2026-27" for a payment made once)
  const { inForce, period } = useMemo(() => {
    const applied = answer.included.map((id) => measures.find((measure) => measure.id === id) ?? { id });
    return {
      inForce: measuresInForce(applied, answer.year, budgetYear).length,
      period: changePeriod(applied, answer.year, budgetYear),
    };
  }, [answer, measures, budgetYear]);
  const split = bars ? READY : states.byPolicy === "loading" ? "loading" : states.byPolicy;
  // An example and a visitor's household each keep their own ids
  const prefix = example ? "household" : "your-household";
  const name = example ? example.id : "your-household";
  const ready = (state) => totals !== null && state === READY;
  const kindOf = (state) => (state === PENDING || word === PLACEHOLDER ? "pending" : "not-available");

  return (
    <>
      <div className="single-year-result">
        <SectionHeading
          icon="wallet"
          id={`${prefix}-result`}
          title={`Your result, ${yearLabel}`}
          subtitle={`${example ? `${example.label}: how` : "How"} the policies change your net income, policy by policy.`}
        />
        {note}
        <ResultCard
          answer={answer}
          totals={totals}
          word={word}
          place={place}
          data={data}
          inForce={inForce}
          period={period}
          bars={bars}
          split={WATERFALL_SPLIT[split] ?? "unavailable"}
          foot={
            split === "loading" ? (
              waiting
            ) : split === ABSENT || split === PENDING ? (
              <p className="single-year-quiet waterfall-pending">
                Each policy&apos;s part is {split === PENDING ? "shown once the measures are run." : "not available for this analysis yet."}
              </p>
            ) : null
          }
          items={basis}
          caution={mostlyFromEstimatedCouncilTax(answer, measures)}
          waterfallId={`${prefix}-change-by-policy`}
        />
      </div>

      <div className="single-year-details">
        {POPULATION_PUBLISHED && (
          <WhereYouSit answer={answer} place={place} data={data} id={`${prefix}-where-you-sit`} policySteps={bars?.rows ?? null} name={name} />
        )}

        {/* No section heading: the card's own title names the table and its
            year (one home for it) */}
        <section className="report-section" id={`${prefix}-breakdown`}>
          {ready(states.programmes) ? (
            <ProgrammeTable
              answer={answer}
              measures={measures}
              totals={totals}
              rows={bars}
              splitStatus={TABLE_SPLIT[split] ?? "error"}
              yearLabel={yearLabel}
              period={period}
              example={example}
            />
          ) : (
            <div className="charts-grid">
              <PlaceholderCard
                kind={kindOf(states.programmes)}
                icon="layers"
                title={`Your income, taxes and benefits, ${yearLabel}`}
                description="Your market income, taxes and benefits under current law and with the policies, then what each policy changes of them."
              />
            </div>
          )}
          {splitError}
        </section>

        <SectionHeading
          icon="briefcase"
          id={`${prefix}-across-earnings`}
          title="Across earnings"
          subtitle={
            <>
              How your net income, its change and your marginal tax rate vary with earnings.
              {onOpenTab && isPublished("dashboard", "ruk") && (
                <>
                  {" "}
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
                </>
              )}
            </>
          }
        />
        <section className="report-section">
          {ready(states.sweep) ? (
            <AcrossEarnings sweep={answer.sweep} salary={answer.salaryUsed} yearLabel={yearLabel} period={period} name={name} example={example} />
          ) : (
            <div className="charts-grid">
              <PlaceholderCard
                kind={kindOf(states.sweep)}
                icon="trend"
                title={`Household net income, ${yearLabel}`}
                description="Your net income under current law and with the policies, as the first adult's earnings vary."
              />
              <PlaceholderCard
                kind={kindOf(states.sweep)}
                icon="percent"
                title={`Marginal tax rate across earnings, ${yearLabel}`}
                description="The share of each extra pound of earnings lost to tax and withdrawn benefits."
              />
            </div>
          )}
        </section>
      </div>
    </>
  );
}
