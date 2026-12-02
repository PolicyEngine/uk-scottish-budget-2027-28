import { useEffect, useRef, useState } from "react";
import ChartCard, { PlaceholderCard } from "../ChartCard";
import SectionHeading from "../SectionHeading";
import TitleIcon from "../TitleIcon";
import { buildChartCsv } from "../../utils/chartCsv";
import { formatChangeGbp, formatGbp } from "../../utils/format";
import { exampleCouncilTaxLine } from "./exampleDetail";
import { isBusy, isStartingUp } from "./householdApi";
import { HOUSEHOLD_COLUMNS, PLACEHOLDER, figureText, toneOf } from "./householdFigures";
import councils from "./scottishCouncils.json";

const COUNCIL_NAMES = new Map(councils.map(({ id, name }) => [id, name]));

// What the page says while the calculator is starting up (a cold service
// answered with nothing, a 5xx or not in time, and is being asked again),
// and once it has asked again and still had no answer: the Autumn Budget's
export const STARTING_UP_TITLE = "The calculator is starting up";
export const STARTING_UP_TEXT = "This can take a couple of minutes. Your result will appear here.";
export const STILL_STARTING_TITLE = "The calculator is still starting up.";
export const STILL_STARTING_TEXT = "This can take a couple of minutes after a quiet spell. Please try again shortly.";
// A 429 that asking again did not clear
export const BUSY_TITLE = "The calculator is busy.";
export const BUSY_TEXT = "Many people are using it right now. Please try again in a minute.";
export const ERROR_TITLE = "Results are not available here.";
export const STALE_TEXT = "Your answers have changed. Press Calculate to see the new result.";
// The answers changed while Calculate is busy with the earlier ones
export const STALE_RUNNING_TEXT = "Your answers have changed. Press Calculate again once this calculation finishes.";
export const PREVIEW_TEXT =
  "Placeholder measures: these figures use the measures' pre-release values, not the Budget's. Every measure is set from the statement on the day.";
export const PENDING_MEASURES_TEXT =
  "Until the measures are run through the model on the day, the calculator gives your household's net income under current law.";

/**
 * Whether the calculation started at `key` has run `delay` ms (the
 * processing panel waits 300 ms, so a quick answer never flashes it).
 */
function useDelayed(active, key, delay = 300) {
  const [shownFor, setShownFor] = useState(null);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setTimeout(() => setShownFor(key), delay);
    return () => clearTimeout(timer);
  }, [active, key, delay]);
  return active && shownFor === key;
}

/** The calculation in progress: a spinner, what is happening, and the starting-up words while asked again. */
function ProcessingPanel({ startingUp, title = "Calculating your household", text = "This usually takes a few seconds." }) {
  return (
    <div className="processing-panel" role="status" data-starting-up={startingUp || undefined}>
      <span className="processing-icon" aria-hidden="true">
        <TitleIcon name="calculator" bare size={22} />
        <span className="processing-spinner" />
      </span>
      <div className="processing-text">
        <p className="processing-title">{startingUp ? STARTING_UP_TITLE : title}</p>
        <p className="processing-time">{startingUp ? STARTING_UP_TEXT : text}</p>
      </div>
    </div>
  );
}

/** What went wrong, in words, with the answers to check when it names them, and Try again when asking again may help. */
export function HouseholdError({ error, onRetry, title = ERROR_TITLE }) {
  const fields = error?.fields ?? [];
  const canRetry = ["timeout", "network", "offline", "server", "measures", "engine"].includes(error?.kind);
  const starting = isStartingUp(error);
  const busy = isBusy(error);
  const ownTitle = title === ERROR_TITLE;
  return (
    <div className="household-error single-year-error" role="alert" data-kind={error?.kind}>
      <p className="household-error-title">{busy && ownTitle ? BUSY_TITLE : starting && ownTitle ? STILL_STARTING_TITLE : title}</p>
      <p>{busy ? BUSY_TEXT : starting ? STILL_STARTING_TEXT : (error?.message ?? "Something stopped the calculation.")}</p>
      {fields.length > 0 && (
        <>
          <p>Check these answers:</p>
          <ul>
            {fields.map((field) => (
              <li key={`${field.field}-${field.message}`}>
                <strong>{field.label}</strong>: {field.message}
              </li>
            ))}
          </ul>
        </>
      )}
      {canRetry && onRetry && (
        <button type="button" className="light-pill-button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}

/**
 * The figures that wait for the measures: on the pre-release page, while
 * the calculator applies none, everything but current law reads
 * "Placeholder" (as the example cards do).
 */
const waitsForMeasures = (answer, placeholder) => placeholder && answer.measures.length === 0;

/** The five tiles, as an example's (HouseholdResult), for this answer. */
function ResultTiles({ answer, pending }) {
  return (
    <section className={`card result-card household-result-card ${pending ? "" : toneOf(answer.figures.change)}`.trim()} aria-label="Your household's figures">
      <dl className="household-result-tiles">
        {HOUSEHOLD_COLUMNS.map((column) => {
          const word = pending && column.key !== "baseline_net_income";
          const value = answer.figures[column.key];
          return (
            <div key={column.key} className={`household-result-tile ${column.change && !word ? toneOf(value) : ""}`.trim()} data-figure={column.key}>
              <dt className="household-result-tile-name">{column.label}</dt>
              <dd className={`household-result-tile-value ${word ? "is-word" : ""}`.trim()}>{figureText(value, { placeholder: word, change: column.change })}</dd>
              <dd className="household-result-tile-caption">{word ? " " : "a year"}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

/** Each measure's own change, then what they do together beyond their sum, then the total. */
function measureRows(answer, detail) {
  if (answer.measures.length === 1) {
    const [only] = answer.measures;
    return { rows: [{ id: only.id, name: only.name, change: answer.figures.change }], interaction: 0 };
  }
  if (detail.status !== "done") return null;
  return { rows: detail.data.by_measure ?? [], interaction: detail.data.interaction ?? 0 };
}

/**
 * Each measure's own change to a household's net income, as a table: a
 * visitor's from the calculator's answer, or an example's from its row of
 * results.json (`example`, its `{id, label}`; exampleDetail.js
 * `exampleAnswer` gives the row in the answer's shape).
 */
export function MeasureByMeasure({ answer, detail, yearLabel, onRetry, example = null }) {
  const tableRef = useRef(null);
  const split = measureRows(answer, detail);
  const title = "How net income changes, measure by measure";
  const description = `Each measure's own change to ${example ? "the" : "your"} household's net income in ${yearLabel}, £ a year: that measure in force alone, against current law.`;
  if (!split) {
    return (
      <ChartCard icon="bars" title={title} description={description} downloadDisabledReason="Nothing to download until it has run" testId="household-by-measure">
        {detail.status === "error" ? (
          <HouseholdError error={detail.error} onRetry={onRetry} title="Each measure's part is not available." />
        ) : (
          <ProcessingPanel startingUp={detail.startingUp} title="Working out each measure's part" text="One more calculation for each measure." />
        )}
      </ChartCard>
    );
  }
  const rows = [
    ...split.rows.map((row) => ({ label: row.name, change: row.change })),
    ...(answer.measures.length > 1 ? [{ label: "Together, beyond their sum", change: split.interaction, note: true }] : []),
  ];
  const download = {
    chartRef: tableRef,
    name: example ? `${example.id}-by-measure` : "your-household-by-measure",
    csv: () =>
      buildChartCsv({
        title: example ? `${title}: ${example.label}, ${yearLabel}` : title,
        units: "£ a year",
        columns: [
          { key: "label", label: "Measure" },
          { key: "change", label: "Change", decimals: 0 },
        ],
        rows: [...rows, { label: "All the measures", change: answer.figures.change }].map((row) => ({ label: row.label, change: Math.round(row.change) })),
      }),
  };
  return (
    <ChartCard icon="bars" title={title} description={description} download={download} chartRef={tableRef} testId="household-by-measure">
      <p className="household-table-hint">Scroll sideways to see every column.</p>
      <div className="household-table-scroll" role="region" aria-label={title} tabIndex={0}>
        <table className="data-table compact household-table household-by-measure-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} className={row.note ? "is-interaction" : undefined}>
                <th scope="row">{row.label}</th>
                <td className={toneOf(row.change)}>{formatChangeGbp(row.change)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">All the measures</th>
              <td className={toneOf(answer.figures.change)}>{formatChangeGbp(answer.figures.change)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </ChartCard>
  );
}

/**
 * Which council tax bill the result started from: the household's own, or
 * the estimate from its council's Band D (or Scotland's average) and band,
 * for 2026-27, grown to the year by each side's council tax growth.
 */
export function councilTaxLine(answer, inputs, yearLabel) {
  const council = answer.council_tax;
  if (!council || council.bill === null || council.bill === undefined) return null;
  const bill = formatGbp(council.bill);
  const grown = `grown to ${yearLabel} under current law and with the measures`;
  if (council.basis === "entered") return `Council tax: your ${council.year_label} bill of ${bill}, ${grown}.`;
  // Nobody counts as a resident: everyone is under 18, or 18 or 19 and at
  // school or college (a student), and such a home is exempt
  // (calculator.council_tax_estimate)
  if (council.exempt) {
    return "Council tax: none, as a home where everyone is under 18, or 18 or 19 and at school or college, is exempt. Enter your bill in the form if you pay one.";
  }
  const from =
    council.basis === "council"
      ? `${COUNCIL_NAMES.get(inputs?.local_authority) ?? "your council"}'s Band D`
      : "Scotland's average Band D (choose your council for its own)";
  const discount = council.single_person_discount > 0 ? `, less the ${Math.round(council.single_person_discount * 100)}% single person discount` : "";
  return `Council tax: estimated at ${bill} for ${council.year_label} from ${from} and band ${inputs?.council_tax_band ?? ""}${discount}, ${grown}. Enter your bill in the form if it differs.`;
}

/**
 * Each tax and benefit of a household under current law and with the
 * measures, as a table: a visitor's from the calculator's answer, or an
 * example's from its row of results.json (`example`, its `{id, label}`).
 */
export function TaxesAndBenefits({ answer, pending, yearLabel, inputs, example = null }) {
  const tableRef = useRef(null);
  const title = `Taxes and benefits, ${yearLabel}`;
  const councilTax = example ? exampleCouncilTaxLine(answer.council_tax, yearLabel) : councilTaxLine(answer, inputs, yearLabel);
  const word = (value, change = false) => (pending ? PLACEHOLDER : change ? formatChangeGbp(value) : formatGbp(value));
  const download = {
    chartRef: tableRef,
    name: example ? `${example.id}-taxes-and-benefits` : "your-household-taxes-and-benefits",
    csv: () =>
      buildChartCsv({
        title: example ? `${title}: ${example.label}` : title,
        units: "£ a year",
        columns: [
          { key: "label", label: "Tax or benefit" },
          { key: "kind", label: "Kind" },
          { key: "baseline", label: "Current law", decimals: 0 },
          { key: "reform", label: "With the measures", decimals: 0 },
          { key: "change", label: "Change", decimals: 0 },
        ],
        rows: answer.programmes.map((row) => ({
          label: row.label,
          kind: row.kind,
          baseline: Math.round(row.baseline),
          reform: pending ? PLACEHOLDER : Math.round(row.reform),
          change: pending ? PLACEHOLDER : Math.round(row.change),
        })),
      }),
  };
  return (
    <ChartCard
      icon="list"
      title={title}
      description={`Each tax ${example ? "the" : "your"} household pays and each benefit it receives, £ a year, under current law and with the measures.`}
      download={download}
      chartRef={tableRef}
      testId="household-programmes"
    >
      <p className="household-table-hint">Scroll sideways to see every column.</p>
      <div className="household-table-scroll" role="region" aria-label={title} tabIndex={0}>
        <table className="data-table compact household-table household-programmes-table">
          <thead>
            <tr>
              <th scope="col">Tax or benefit</th>
              <th scope="col">Current law</th>
              <th scope="col">With the measures</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {answer.programmes.map((row) => (
              <tr key={row.id} data-kind={row.kind}>
                <th scope="row">
                  {row.label}
                  <span className="household-programme-kind">{row.kind === "tax" ? "Tax" : "Benefit"}</span>
                </th>
                <td>{formatGbp(row.baseline)}</td>
                <td className={pending ? "household-table-word" : undefined}>{word(row.reform)}</td>
                <td className={pending ? "household-table-word" : toneOf(row.kind === "tax" ? -row.change : row.change)}>{word(row.change, true)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {councilTax && (
        <p className="household-council-tax-note" data-basis={answer.council_tax.basis}>
          {councilTax}
        </p>
      )}
    </ChartCard>
  );
}

/**
 * Your household's result, as the Autumn Budget's SingleYearHeadline and
 * SingleYearDetails: one state at a time (nothing before Calculate; the
 * answers-changed line; the processing panel; the error; the result), the
 * five tiles the example households have, each measure's part, the taxes
 * and benefits, and the parts this analysis does not compute for a
 * household (where it sits among households in Scotland, which rests on
 * survey data, and across earnings) as not available.
 *
 * @param {Object} props
 * @param {Object} props.result - useHouseholdImpact's {headline, detail, submitted, retry}
 * @param {boolean} props.placeholder - meta.placeholder (the pre-release page)
 * @param {boolean} props.changed - The answers differ from the result's
 * @param {string} props.yearLabel
 */
export default function YourHouseholdResult({ result, placeholder, changed, yearLabel }) {
  const { headline, detail, submitted, retry } = result;
  const running = headline.status === "loading";
  const showProcessing = useDelayed(running, submitted?.at ?? null);
  if (!submitted) return null;
  if (changed) {
    return (
      <p className="household-results-stale" role="status">
        {running ? STALE_RUNNING_TEXT : STALE_TEXT}
      </p>
    );
  }
  if (running) {
    return (
      <div className="household-results" role="region" aria-label="Your household's result" aria-busy="true" data-testid="your-result">
        <div className="card processing-card">{(showProcessing || headline.startingUp) && <ProcessingPanel startingUp={headline.startingUp} />}</div>
      </div>
    );
  }
  if (headline.status === "error") {
    return (
      <div className="household-results" role="region" aria-label="Your household's result" data-testid="your-result">
        <HouseholdError error={headline.error} onRetry={retry} />
      </div>
    );
  }
  if (headline.status !== "done") return null;
  const answer = headline.data;
  const label = answer.year_label ?? yearLabel;
  const pending = waitsForMeasures(answer, placeholder);
  return (
    <div className="household-results" role="region" aria-label="Your household's result" data-testid="your-result">
      <div className="single-year-result">
        <SectionHeading
          icon="wallet"
          id="your-household-result"
          title={`Your household's result, ${label}`}
          subtitle="Net income under current law and with the measures, and the same household on the rest-of-UK income tax schedule."
        />
        {answer.placeholder && (
          <p className="household-preview-badge" role="note">
            {PREVIEW_TEXT}
          </p>
        )}
        {pending && (
          <p className="household-pending-note" role="note">
            {PENDING_MEASURES_TEXT}
          </p>
        )}
        <ResultTiles answer={answer} pending={pending} />
      </div>
      <section className="report-section charts-grid">
        {pending ? (
          <PlaceholderCard
            icon="bars"
            kind="pending"
            title="How net income changes, measure by measure"
            description="Each measure's own change to your household's net income."
          />
        ) : answer.measures.length === 0 ? (
          <PlaceholderCard
            icon="bars"
            title="How net income changes, measure by measure"
            description="Each measure's own change to your household's net income."
            line="No measure in this analysis applies in the household calculator"
          />
        ) : (
          <MeasureByMeasure answer={answer} detail={detail} yearLabel={label} onRetry={retry} />
        )}
      </section>
      <section className="report-section charts-grid">
        <TaxesAndBenefits answer={answer} pending={pending} yearLabel={label} inputs={submitted.inputs} />
        <PlaceholderCard
          icon="usersRound"
          title="Where the household sits"
          description="Its place among households in Scotland by income, before and after the measures."
        />
      </section>
      <section className="report-section charts-grid">
        <PlaceholderCard icon="trend" title="Net income across earnings" description="Net income under current law and with the measures, at each level of earnings." />
        <PlaceholderCard icon="percent" title="Marginal tax rate across earnings" description="The share of each extra pound of earnings lost to tax and withdrawn benefits." />
      </section>
    </div>
  );
}
