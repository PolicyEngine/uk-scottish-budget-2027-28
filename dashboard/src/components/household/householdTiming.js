// How long the household calculation usually takes, said in every waiting
// panel (the headline's and the slower part's), whose bars fill over it, as
// the Autumn Budget 2026 dashboard's utils/householdTiming.js. Measured on
// the live service on 2 December 2026: 35 to 37 seconds for the headline.
// The headline shows as soon as it is back; each measure's part is a second
// question, asked then.
//
// The Autumn Budget's two stages share one set of times. Here they differ:
// the second is one more run for each measure, and its seconds are counted
// from when it is asked ("a minute more"), not from Calculate.
export const STAGE_TIMES = {
  headline: {
    // The bar fills over this many seconds
    typical: 35,
    // Past this, the panel says it is still working and why it can be slow
    // (a cold start), so a first run never looks stuck
    stillWorking: 45,
    // Past this, that it is taking longer than usual
    slow: 75,
    text: "This usually takes about 35 seconds.",
    stillWorkingText: "Still working: this can take over a minute the first time.",
  },
  split: {
    typical: 60,
    stillWorking: 75,
    slow: 120,
    text: "This usually takes about a minute more.",
    stillWorkingText: "Still working: this is one more calculation for each policy.",
  },
};

export const SLOW_TEXT = "Taking longer than usual; still working.";

/** The panels' time line: the usual time, or that it is running late. */
export function timeText(seconds, stage = "headline") {
  const times = STAGE_TIMES[stage];
  if (seconds > times.slow) return SLOW_TEXT;
  if (seconds > times.stillWorking) return times.stillWorkingText;
  return times.text;
}

/**
 * How far the progress bar is after `seconds`: eased towards 90% over the
 * usual time, then holding there until the answer arrives.
 */
export function progressShare(seconds, typical = STAGE_TIMES.headline.typical) {
  const t = Math.min(1, seconds / typical);
  return 0.9 * (1 - (1 - t) ** 2);
}
