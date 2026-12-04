import { useCallback, useEffect, useRef, useState } from "react";
import {
  DETAIL_TIMEOUT_MS,
  buildHouseholdRequest,
  HouseholdApiError,
  checkAnswer,
  expectedMeasureIds,
  postHouseholdImpactRetrying,
  requestKey,
} from "./householdApi";

// Answers already fetched this session, by request: asking for the same
// household again shows it at once
const cache = new Map();

// Overrides of RETRY_POLICY for this hook's requests: none outside tests
let retryPolicy = {};

/** Shorten the waits between retries (for tests). Reset by clearHouseholdImpactCache. */
export function setHouseholdRetryPolicy(overrides) {
  retryPolicy = { ...overrides };
}

/** Empty the session cache (for tests). */
export function clearHouseholdImpactCache() {
  cache.clear();
  retryPolicy = {};
}

// `at`: when the part was asked for, which its waiting panel counts from
const IDLE = { status: "idle", data: null, error: null, startingUp: false, at: null };

/** An answer to the by-measure request must carry each measure's part. */
function withMeasureSplit(answer) {
  if (!Array.isArray(answer.by_measure) || typeof answer.interaction !== "number") {
    throw new HouseholdApiError("server", "The calculation service sent an answer this page cannot read.", { empty: true });
  }
  return answer;
}

/**
 * The split must come from the build that gave the headline: across a
 * redeploy, the two could apply different values under the same ids and
 * not add up. On a mismatch the headline is forgotten too (`forget`), so
 * Try again asks for both from the new build.
 */
function sameBuild(headline, split, forget) {
  if (headline.git_sha && split.git_sha && headline.git_sha !== split.git_sha) {
    forget();
    throw new HouseholdApiError("measures", "The calculator was updated while it answered. Please try again to see your household on the new version.");
  }
  return split;
}

/**
 * One household's answer from the calculator, as the Autumn Budget 2026
 * dashboard's useHouseholdImpact: the headline first (the five figures, the
 * taxes and benefits, and the sweep across earnings), then each measure's
 * own effect, shown as it arrives. While the service starts up it says so
 * and asks again; a newer calculation, or leaving the view, abandons the
 * one in flight.
 *
 * Every answer is checked against the page (`checkAnswer`): on a model
 * file the calculator must apply exactly the measures the file gives
 * figures, and every answer must come from the published figures' engine.
 *
 * Each calculation is for a year: the page's when it is started, or the one
 * given (the reader has just chosen another). `submitted` says which. The
 * measures asked for are the same in every year: one not in force in it is
 * applied all the same, and changes nothing.
 *
 * @param {{ year: number, meta: Object, measures: Array<Object> }} page - results.json's, and the year chosen
 * @returns {{ headline, detail, submitted, calculate: (inputs, year?: number) => void, retry: () => void }}
 */
export default function useHouseholdImpact({ year, meta, measures }) {
  const [headline, setHeadline] = useState(IDLE);
  const [detail, setDetail] = useState(IDLE);
  const [submitted, setSubmitted] = useState(null);
  const controller = useRef(null);

  useEffect(() => () => controller.current?.abort(), []);

  const run = useCallback(
    async (inputs, forYear) => {
      controller.current?.abort();
      const own = new AbortController();
      controller.current = own;
      const { signal } = own;
      // The pre-release file gives no measure figures: the page then
      // takes the calculator's measures as they are, and labels them
      const expected = meta?.placeholder ? null : expectedMeasureIds(measures);
      const page = { meta, expected };
      const body = buildHouseholdRequest(inputs, { year: forYear, measures: expected });
      setSubmitted({ inputs, year: forYear, at: Date.now() });
      setDetail(IDLE);

      const ask = async (request, setState, { check = (answer) => answer, ...options } = {}) => {
        const key = requestKey(request);
        if (cache.has(key)) {
          setState({ ...IDLE, status: "done", data: cache.get(key) });
          return cache.get(key);
        }
        setState({ ...IDLE, status: "loading", at: Date.now() });
        try {
          const answer = check(
            checkAnswer(
              await postHouseholdImpactRetrying(request, {
                signal,
                retry: retryPolicy,
                onRetry: () => !signal.aborted && setState((was) => ({ ...was, startingUp: true })),
                ...options,
              }),
              page,
            ),
          );
          if (signal.aborted) return null;
          cache.set(key, answer);
          setState({ ...IDLE, status: "done", data: answer });
          return answer;
        } catch (error) {
          if (signal.aborted) return null;
          setState({ ...IDLE, status: "error", error });
          return null;
        }
      };

      const headlineKey = requestKey(body);
      const answer = await ask(body, setHeadline);
      // Each measure's own effect: one more run per measure, so only when
      // there is more than one (one measure's effect is the change itself)
      if (!answer || signal.aborted) return;
      if (answer.measures.length > 1) {
        await ask({ ...body, include: ["by_measure"] }, setDetail, {
          timeoutMs: DETAIL_TIMEOUT_MS,
          check: (split) => sameBuild(answer, withMeasureSplit(split), () => cache.delete(headlineKey)),
        });
      }
    },
    [meta, measures],
  );

  const calculate = useCallback((inputs, forYear = year) => run(inputs, forYear), [run, year]);
  const retry = useCallback(() => submitted && run(submitted.inputs, submitted.year), [run, submitted]);

  return { headline, detail, submitted, calculate, retry };
}
