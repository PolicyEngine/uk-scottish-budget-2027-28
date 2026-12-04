import { useEffect, useMemo, useState } from "react";
import HouseholdResults from "./HouseholdResults";
import { ProcessingPanel, SplitWaiting } from "./WaitingPanel";
import { serviceToAnswer } from "./answer";
import { AWARD_LEFT_OUT, awardConflict, awardConflictText, yourBasis } from "./basedOn";
import { isAwarded, awardGiven } from "./ctrAward";
import Note from "../Note";
import { ABSENT, PENDING, READY } from "./exampleDetail";
import { isBusy, isStartingUp } from "./householdApi";
import { PLACEHOLDER } from "./householdFigures";
import { money } from "./singleYear";

export { STARTING_UP_TEXT, STARTING_UP_TITLE } from "./WaitingPanel";

// What the page says once it has asked a starting-up calculator again and
// still had no answer: the Autumn Budget's
export const STILL_STARTING_TITLE = "The calculator is still starting up.";
export const STILL_STARTING_TEXT = "This can take a couple of minutes after a quiet spell. Please try again shortly.";
// A 429 that asking again did not clear
export const BUSY_TITLE = "The calculator is busy.";
export const BUSY_TEXT = "Many people are using it right now. Please try again in a minute.";
export const ERROR_TITLE = "Results are not available here.";
export const SPLIT_ERROR_TITLE = "The split by policy is not available.";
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

/** What went wrong, in words, with the answers to check when it names them, and Try again when asking again may help. */
export function HouseholdError({ error, onRetry, title = ERROR_TITLE }) {
  const fields = error?.fields ?? [];
  const canRetry = ["timeout", "network", "offline", "server", "measures", "engine", "basis"].includes(error?.kind);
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

/** Your household's results, once its headline is in. */
function Results({ headline, detail, inputs, data, placeholder, retry, onOpenTab }) {
  const split = detail.status === "done" ? detail.data : null;
  const answer = useMemo(
    () => serviceToAnswer(split ? { ...headline, by_measure: split.by_measure, interaction: split.interaction } : headline, inputs),
    [headline, split, inputs],
  );
  // On the pre-release page, while the calculator applies no measure, it
  // gives current law alone: every figure that needs the measures waits for
  // them, as the example cards' do
  const waiting = placeholder && headline.measures.length === 0;
  // Council Tax Reduction awarded: with no amount, the figures leave it out
  // and say so; with one above the year's bill (a zero bill included), the
  // result says how much too much it counts, beside the totals
  const leftOut = !waiting && isAwarded(inputs) && !awardGiven(inputs);
  const conflict = waiting ? null : awardConflict(answer, inputs);
  const part = (value) => (waiting ? PENDING : value ? READY : ABSENT);
  const byPolicy = waiting ? PENDING : answer.byPolicy ? READY : { error: "error", done: ABSENT }[detail.status] ?? "loading";
  return (
    <HouseholdResults
      answer={answer}
      states={{ byPolicy, programmes: part(answer.programmes), sweep: part(answer.sweep) }}
      word={waiting ? PLACEHOLDER : null}
      data={data}
      basis={yourBasis(answer, inputs)}
      note={
        <>
          {headline.placeholder && (
            <p className="household-preview-badge" role="note">
              {PREVIEW_TEXT}
            </p>
          )}
          {waiting && (
            <p className="household-pending-note" role="note">
              {PENDING_MEASURES_TEXT} In {answer.yearLabel} it is <strong>{money(answer.net.before)}</strong> a year.
            </p>
          )}
          {leftOut && (
            <div data-testid="award-left-out" role="note">
              <Note>{AWARD_LEFT_OUT}</Note>
            </div>
          )}
          {conflict && (
            <div data-testid="award-conflict" className="household-caveat" role="note">
              <Note>{awardConflictText(conflict, answer.yearLabel)}</Note>
            </div>
          )}
        </>
      }
      waiting={<SplitWaiting startedAt={detail.at} startingUp={detail.startingUp} />}
      splitError={
        byPolicy === "error" && (
          <div className="card single-year-card" data-testid="split-error">
            <HouseholdError error={detail.error} onRetry={retry} title={SPLIT_ERROR_TITLE} />
          </div>
        )
      }
      onOpenTab={onOpenTab}
    />
  );
}

/**
 * Your household's result, as the Autumn Budget's SingleYearHeadline and
 * SingleYearDetails: one state at a time (nothing before Calculate; the
 * answers-changed line; the processing panel; the error; the result, in
 * the layout an example's has), each policy's part shown as it arrives.
 *
 * @param {Object} props
 * @param {Object} props.result - useHouseholdImpact's {headline, detail, submitted, retry}
 * @param {Object} props.data - results.json
 * @param {boolean} props.placeholder - meta.placeholder (the pre-release page)
 * @param {boolean} props.changed - The answers differ from the result's
 * @param {(tab: string, sub?: string) => void} [props.onOpenTab] - Dashboard's view switch
 * @param {{current: HTMLElement|null}} [props.ref] - The results' region, to bring into view
 */
export default function YourHouseholdResult({ result, data, placeholder, changed, onOpenTab, ref }) {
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
  if (!["loading", "error", "done"].includes(headline.status)) return null;
  return (
    <div
      className="household-results"
      role="region"
      aria-label="Your household's result"
      aria-busy={running || undefined}
      data-testid="your-result"
      ref={ref}
      tabIndex={-1}
    >
      {running && (
        <div className="card processing-card">
          {(showProcessing || headline.startingUp) && (
            <ProcessingPanel key={submitted.at} startedAt={submitted.at} startingUp={headline.startingUp} />
          )}
        </div>
      )}
      {headline.status === "error" && <HouseholdError error={headline.error} onRetry={retry} />}
      {headline.status === "done" && (
        <Results
          headline={headline.data}
          detail={detail}
          inputs={submitted.inputs}
          data={data}
          placeholder={placeholder}
          retry={retry}
          onOpenTab={onOpenTab}
        />
      )}
    </div>
  );
}
