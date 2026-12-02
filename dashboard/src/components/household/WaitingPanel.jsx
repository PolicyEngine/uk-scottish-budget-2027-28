import { useEffect, useState } from "react";
import TitleIcon from "../TitleIcon";
import { STAGE_TIMES, progressShare, timeText } from "./householdTiming";

// What the page says while the calculator is starting up (a cold service
// answered with nothing, a 5xx or not in time, and is being asked again):
// the Autumn Budget's
export const STARTING_UP_TITLE = "The calculator is starting up";
export const STARTING_UP_TEXT = "This can take a couple of minutes. Your result will appear here.";

/** Whole seconds since `startedAt`, counted while the panel is shown. */
function useElapsedSeconds(startedAt) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
}

/** A slim bar that fills over the stage's usual time. */
function ProgressBar({ seconds, stage, className = "" }) {
  return (
    <div className={`processing-bar ${className}`.trim()} aria-hidden="true">
      <span style={{ transform: `scaleX(${progressShare(seconds, STAGE_TIMES[stage].typical)})` }} />
    </div>
  );
}

/**
 * The calculation in progress, as the Autumn Budget 2026 dashboard's
 * ProcessingPanel (personal/SingleYearResults.jsx): a spinner, what is
 * happening, the usual time (then that it is still working, then that it
 * is slow), and a bar that fills over the usual time, counted from when
 * Calculate was pressed.
 */
export function ProcessingPanel({ startedAt, startingUp = false }) {
  const seconds = useElapsedSeconds(startedAt);
  return (
    <div className="processing-panel" role="status" data-starting-up={startingUp || undefined}>
      <span className="processing-icon" aria-hidden="true">
        <TitleIcon name="calculator" bare size={22} />
        <span className="processing-spinner" />
      </span>
      <div className="processing-text">
        <p className="processing-title">{startingUp ? STARTING_UP_TITLE : "Calculating your household"}</p>
        <p className="processing-time">{startingUp ? STARTING_UP_TEXT : timeText(seconds)}</p>
        <ProgressBar seconds={seconds} stage="headline" />
      </div>
    </div>
  );
}

/**
 * Each policy's part still being calculated, under the waterfall's bars: a
 * small spinner, what is happening, the usual time and a short bar, counted
 * from when that part was asked for.
 */
export function SplitWaiting({ startedAt, startingUp = false }) {
  const seconds = useElapsedSeconds(startedAt);
  return (
    <div className="waiting waterfall-waiting" role="status" data-starting-up={startingUp || undefined}>
      <span className="processing-spinner is-small" aria-hidden="true" />
      <p className="waiting-title">{startingUp ? STARTING_UP_TITLE : "Working out each policy's share"}</p>
      <p className="waiting-time">{startingUp ? STARTING_UP_TEXT : timeText(seconds, "split")}</p>
      <ProgressBar seconds={seconds} stage="split" className="waiting-bar" />
    </div>
  );
}
