/**
 * The household calculator's API, as the Autumn Budget 2026 dashboard's
 * utils/householdImpactApi.js: everything that knows the API's shape (the
 * URL, the request, the errors and the answer) is here, so a change to the
 * backend's contract is a change here only.
 *
 * The contract is the backend's: `HouseholdImpactRequest` in
 * src/scottish_budget/calculator.py (it refuses unknown fields with a 422)
 * and the answer `household_impact` builds (docs/HOUSEHOLD_API.md).
 *
 *   POST NEXT_PUBLIC_HOUSEHOLD_API_URL   (…/api/household-impact)
 *   { year, household: {…}, include: [...], measures: [...] }
 *
 * The page asks first for the headline (the five figures, the taxes and
 * benefits, and the sweep across earnings), then for
 * `include: ["by_measure"]` (one more run per measure). answer.js puts both
 * in the page's own shape; a service from before a part was added leaves it
 * out, and the page says it is not available. On a model file the request
 * names the measures its results.json gives figures (`expectedMeasureIds`):
 * a service built from another registry answers 409 rather than a mixed
 * answer.
 */

import { HOUSEHOLD_COLUMNS } from "./householdFigures";
import { awardGiven, isAwarded } from "./ctrAward";

export const HOUSEHOLD_API_VAR = "NEXT_PUBLIC_HOUSEHOLD_API_URL";

/**
 * How long each request may take before the page gives up: the headline
 * is three runs and the sweep, the split by measure one run per measure,
 * and several visitors share an instance's worker processes. Each is above
 * the time its waiting panel calls slow (householdTiming.js), and under
 * Cloud Run's 300 s limit and the service's own 240 s, which answers 504.
 */
export const REQUEST_TIMEOUT_MS = 90_000;
// What the calculator's rest-of-UK figures must be for this page to show
// them: the household under England's rules, given its own council tax and
// Council Tax Reduction (src/scottish_budget/household.py RUK_BASIS; review
// of #74). An answer naming another basis, or none, is from another service.
export const REST_OF_UK_BASIS = "england_rules_own_council_tax";
export const DETAIL_TIMEOUT_MS = 200_000;

/**
 * Asking again while the service starts up (a cold Cloud Run instance
 * loads the model in each worker): when an answer is a timeout, no
 * connection, an empty answer, a 502, 503 or 504 (`isStartingUp`), or a
 * 429 from a busy service (`isBusy`),
 * the request is sent again after `delayMs` (or the service's own
 * Retry-After, up to `maxRetryAfterMs`), at most `maxRetries` times, all
 * within `budgetMs`, and not with less than `minAttemptMs` left.
 */
export const RETRY_POLICY = Object.freeze({
  delayMs: 5_000,
  maxRetryAfterMs: 20_000,
  maxRetries: 3,
  budgetMs: 150_000,
  minAttemptMs: 10_000,
});

/** The API's field names, as the form labels them (for its refusals). */
export const FIELD_LABELS = {
  year: "Year",
  measures: "Measures",
  age: "Age",
  employment_income: "Salary",
  local_authority: "Council",
  has_partner: "Partner",
  partner_age: "Partner's age",
  partner_employment_income: "Partner's salary",
  children: "Children's ages",
  in_education: "At school or college full time",
  tenure: "Housing",
  monthly_rent: "Rent",
  council_tax_band: "Council tax band",
  council_tax: "Council tax this year",
  claims_council_tax_reduction: "Council Tax Reduction",
  council_tax_reduction_award: "Your Council Tax Reduction",
  claims_universal_credit: "Universal Credit",
  is_carer: "You care for someone, unpaid",
  care_hours_per_week: "Hours of care a week",
  savings_interest_income: "Savings interest",
  dividend_income: "Dividends",
  property_income: "Property income",
  self_employment_income: "Self-employment income",
  state_pension: "State Pension",
  private_pension_income: "Private pension",
  student_loan_plan: "Student loan plan",
  energy_spending: "Electricity and gas",
  fuel_spending: "Petrol and diesel",
};

/** The oldest age the form takes for a child (under 20 counts). */
export const OLDEST_CHILD_AGE = 19;
/** From this age, whether a child is in full-time education decides whether they count. */
export const YOUNG_PERSON_AGE = 16;
export const asksEducation = (age) => age >= YOUNG_PERSON_AGE && age <= OLDEST_CHILD_AGE;

const RENTING = new Set(["RENT_PRIVATELY", "RENT_FROM_COUNCIL", "RENT_FROM_HA"]);
export const isRenting = (tenure) => RENTING.has(tenure);

/** The API's URL, or null when the build has none (the form is then a preview). */
export function householdApiUrl() {
  // Written out in full so Next.js puts the value in the build. A blank
  // value is no address, as the build check reads it
  const url = (process.env.NEXT_PUBLIC_HOUSEHOLD_API_URL ?? "").trim();
  return url || null;
}

/** An error the calculator can explain: `kind` says which. */
export class HouseholdApiError extends Error {
  /**
   * @param {"config"|"timeout"|"network"|"invalid"|"server"|"measures"|"engine"|"basis"} kind
   * @param {string} message
   * @param {{ status?: number, fields?: Array<{field: string, label: string, message: string}>, empty?: boolean, retryAfterMs?: number|null }} [extra]
   */
  constructor(kind, message, { status, fields = [], empty = false, retryAfterMs = null } = {}) {
    super(message);
    this.name = "HouseholdApiError";
    this.kind = kind;
    this.status = status;
    this.fields = fields;
    this.empty = empty;
    this.retryAfterMs = retryAfterMs;
  }
}

const STARTING_STATUSES = new Set([502, 503, 504]);

/**
 * Whether an error looks like a service still starting up, so asking again
 * shortly may well succeed: a timeout, no connection (a cold service's
 * gateway may answer without CORS headers, which the browser reports as a
 * network failure), an error with no readable body, or a 502, 503 or
 * 504. Not a refusal (400, 409, 413, 422), a 429 (`isBusy`), a 500 the
 * service explained, an answer the page cannot read, being offline, a
 * missing URL, or an answer from another engine.
 */
export function isStartingUp(error) {
  if (!(error instanceof HouseholdApiError)) return false;
  if (error.kind === "timeout" || error.kind === "network") return true;
  if (error.kind !== "server") return false;
  return error.empty || error.status === undefined || STARTING_STATUSES.has(error.status);
}

/** A 429: the service is busy. Asked again as a service starting up is, but said in its own words. */
export function isBusy(error) {
  return error instanceof HouseholdApiError && error.status === 429;
}

function retryAfterOf(response) {
  const header = Number.parseFloat(response.headers?.get?.("retry-after") ?? "");
  return Number.isFinite(header) && header >= 0 ? header * 1000 : null;
}

/** Wait `ms`, or reject at once if `signal` aborts. */
function pause(ms, signal) {
  return new Promise((resolve, reject) => {
    const aborted = () => signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
    if (signal?.aborted) {
      reject(aborted());
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(aborted());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * The measures a model file's example households apply, which the
 * calculator must apply too: the registry's calculator measures that
 * results.json gives figures (provisional or published) or holds from the
 * population results only (held). The pre-release file has none.
 */
export function expectedMeasureIds(measures) {
  return (measures ?? [])
    .filter(
      (m) =>
        m.calculator &&
        (m.status === "held" || ((m.status === "published" || m.status === "provisional") && Array.isArray(m.budgetary_impact))),
    )
    .map((m) => m.id);
}

// A typed number: digits, with commas only between thousands, and a point
// before any decimals. Anything else ("1.200,50", "0x10", "1e3") is not
// read as some other number
const TYPED_NUMBER = /^-?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/;

/** A typed amount as a number ("35,000" and "£35000" read as 35000; a minus sign typed either way), or NaN. */
export function parseAmount(value) {
  if (typeof value === "number") return value;
  const text = String(value ?? "")
    .replace(/[\s£]/g, "")
    .replace(/\u2212/g, "-");
  return TYPED_NUMBER.test(text) ? Number(text.replace(/,/g, "")) : Number.NaN;
}

// A typed amount as the API takes it: a number, or the text as typed when
// it is not one, so the service refuses it naming the field
const amount = (value) => {
  const number = parseAmount(value);
  return Number.isFinite(number) ? number : value;
};

/**
 * The form's answers as the API takes them. Answers for questions the
 * form hides (a partner's pay without a partner, rent without renting,
 * care hours without caring) are left out, so the service's defaults
 * apply.
 *
 * @param {Object} inputs - The form's answers (householdInputs.js)
 * @param {{ year: number, include?: string[], measures?: string[]|null }} options
 */
export function buildHouseholdRequest(inputs, { year, include = [], measures = null }) {
  const household = {
    age: amount(inputs.age),
    employment_income: amount(inputs.employment_income),
    has_partner: Boolean(inputs.has_partner),
    children: (inputs.children ?? []).map((child) => {
      const age = amount(child.age);
      return asksEducation(age) ? { age, in_education: child.in_education !== false } : { age };
    }),
    tenure: inputs.tenure,
    council_tax_band: inputs.council_tax_band,
    claims_universal_credit: Boolean(inputs.claims_universal_credit),
    is_carer: Boolean(inputs.is_carer),
    savings_interest_income: amount(inputs.savings_interest_income),
    dividend_income: amount(inputs.dividend_income),
    property_income: amount(inputs.property_income),
    self_employment_income: amount(inputs.self_employment_income),
    state_pension: amount(inputs.state_pension),
    private_pension_income: amount(inputs.private_pension_income),
    student_loan_plan: inputs.student_loan_plan,
    energy_spending: amount(inputs.energy_spending),
    fuel_spending: amount(inputs.fuel_spending),
  };
  if (inputs.local_authority) household.local_authority = inputs.local_authority;
  // Council Tax Reduction: not awarded (No), none, nor the £100 that goes
  // with it in Bands E to H; awarded, that, and the annual award where the
  // household gives it (only an amount it gives is used: ctrAward.js)
  if (!isAwarded(inputs)) household.claims_council_tax_reduction = false;
  else {
    household.council_tax_reduction_awarded = true;
    if (awardGiven(inputs)) household.council_tax_reduction_award = amount(inputs.council_tax_reduction_award);
  }
  // This year's bill, when given; left out, the service estimates it
  if (String(inputs.council_tax ?? "").trim() !== "") household.council_tax = amount(inputs.council_tax);
  if (household.has_partner) {
    household.partner_age = amount(inputs.partner_age);
    household.partner_employment_income = amount(inputs.partner_employment_income);
  }
  if (isRenting(inputs.tenure)) household.monthly_rent = amount(inputs.monthly_rent);
  if (household.is_carer) household.care_hours_per_week = amount(inputs.care_hours_per_week);
  const body = { year, household, include };
  if (Array.isArray(measures)) body.measures = measures;
  return body;
}

/** One key per request, whatever the order of its fields. */
export function requestKey(body) {
  const sorted = (value) =>
    Array.isArray(value)
      ? value.map(sorted)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sorted(value[key])]))
        : value;
  return JSON.stringify(sorted(body));
}

/** "household.age" from FastAPI's ["body", "household", "age"], with the form's label. */
function fieldErrors(detail) {
  if (!Array.isArray(detail)) return [];
  return detail.map((item) => {
    const loc = (item?.loc ?? []).filter((part) => part !== "body");
    const name = loc.includes("children") ? "children" : ([...loc].reverse().find((part) => typeof part === "string") ?? "");
    return {
      field: loc.join("."),
      label: FIELD_LABELS[name] ?? (name ? name.replace(/_/g, " ") : "Answer"),
      message: String(item?.msg ?? "is not valid"),
    };
  });
}

/** The body as JSON, or null when it isn't JSON; rejects once the signal aborts. */
function readJson(response, signal) {
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new DOMException("The read was aborted.", "AbortError"));
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener("abort", onAbort, { once: true });
    Promise.resolve()
      .then(() => response.json())
      .then(resolve, () => resolve(null))
      .finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** Whether an answer has the shape the page reads: the figures, each measure by its id, and the taxes and benefits. */
function readable(payload) {
  if (!payload || typeof payload !== "object" || !payload.figures || !Array.isArray(payload.measures)) return false;
  if (!payload.measures.every((m) => m && typeof m === "object" && typeof m.id === "string")) return false;
  if (!Array.isArray(payload.programmes)) return false;
  return HOUSEHOLD_COLUMNS.every(({ key }) => typeof payload.figures[key] === "number");
}

/**
 * POST one request. Resolves with the parsed answer; rejects with a
 * HouseholdApiError (an abort by the caller rejects with the AbortError).
 *
 * @param {Object} body - From buildHouseholdRequest
 * @param {{ signal?: AbortSignal, timeoutMs?: number, fetchImpl?: typeof fetch }} [options]
 */
export async function postHouseholdImpact(body, { signal, timeoutMs = REQUEST_TIMEOUT_MS, fetchImpl } = {}) {
  const url = householdApiUrl();
  if (!url) {
    throw new HouseholdApiError("config", `This build has no ${HOUSEHOLD_API_VAR}, so it cannot calculate a household.`);
  }
  const doFetch = fetchImpl ?? globalThis.fetch;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort);
  if (signal?.aborted) controller.abort();
  let response;
  let payload;
  try {
    response = await doFetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    payload = await readJson(response, controller.signal);
  } catch (err) {
    if (timedOut) {
      throw new HouseholdApiError("timeout", `The calculation took longer than ${Math.round(timeoutMs / 1000)} seconds.`);
    }
    if (signal?.aborted) throw err;
    if (globalThis.navigator?.onLine === false) {
      throw new HouseholdApiError("offline", "You seem to be offline. Check your connection, then try again.");
    }
    throw new HouseholdApiError("network", "The calculation service could not be reached.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }

  if (response.ok) {
    // An answer the page cannot read is not a service starting up: asking
    // again would get the same answer
    if (!readable(payload)) {
      throw new HouseholdApiError("server", "The calculation service sent an answer this page cannot read.", {
        status: response.status,
      });
    }
    return payload;
  }
  const retryAfterMs = retryAfterOf(response);
  const detail = payload?.detail;
  if (response.status === 409) {
    throw new HouseholdApiError(
      "measures",
      "The calculator is being updated to the measures on this page. Please try again in a few minutes.",
      { status: 409 },
    );
  }
  if (response.status === 413) {
    throw new HouseholdApiError("invalid", "The answers sent were too large for the calculator to read.", { status: 413 });
  }
  if (response.status === 429) {
    throw new HouseholdApiError("server", "The calculator is busy.", { status: 429, retryAfterMs });
  }
  if (response.status === 422 && Array.isArray(detail)) {
    throw new HouseholdApiError("invalid", "Some answers are outside what the calculation accepts.", {
      status: 422,
      fields: fieldErrors(detail),
    });
  }
  if (response.status === 400 || response.status === 422) {
    throw new HouseholdApiError("invalid", typeof detail === "string" ? detail : "The calculation did not accept these answers.", {
      status: response.status,
    });
  }
  if (response.status === 504 || response.status === 408) {
    throw new HouseholdApiError("timeout", "The calculation took too long.", { status: response.status, retryAfterMs });
  }
  throw new HouseholdApiError("server", `The calculation service answered with an error (${response.status}).`, {
    status: response.status,
    empty: payload === null,
    retryAfterMs,
  });
}

/**
 * postHouseholdImpact, asked again while the service looks to be starting
 * up (`isStartingUp`, `RETRY_POLICY`). Rejects with the last error once
 * the retries or the time budget are used up, or at once for an error a
 * retry would not change.
 *
 * @param {Object} body
 * @param {Object} [options] - postHouseholdImpact's, plus `retry`
 *   (overrides of RETRY_POLICY) and `onRetry(error, attempt)`, called
 *   before each wait, so the page can say the service is starting up
 */
export async function postHouseholdImpactRetrying(body, { retry = {}, onRetry = null, ...options } = {}) {
  const policy = { ...RETRY_POLICY, ...retry };
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const started = Date.now();
  const left = () => policy.budgetMs - (Date.now() - started);
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await postHouseholdImpact(body, {
        ...options,
        timeoutMs: attempt === 0 ? timeoutMs : Math.max(1, Math.min(timeoutMs, left())),
      });
    } catch (error) {
      if (options.signal?.aborted || !(isStartingUp(error) || isBusy(error)) || attempt >= policy.maxRetries) throw error;
      const wait = Math.min(policy.maxRetryAfterMs, Math.max(policy.delayMs, error.retryAfterMs ?? 0));
      if (left() - wait < policy.minAttemptMs) throw error;
      onRetry?.(error, attempt + 1);
      await pause(wait, options.signal);
    }
  }
}

/**
 * The engine an answer was computed on, against the published figures':
 * policyengine-uk and policyengine-core, which compute a household, as
 * results.json's meta names them. Not policyengine.py: it certifies the
 * population data, and the calculator builds each household from the
 * answers alone (docs/HOUSEHOLD_API.md), so figures moved to a new data
 * bundle on the same engine take the service's answers before it moves.
 * Returns the differences, empty when they agree (or the file names none).
 */
export function engineDifferences(meta, engine) {
  const differences = [];
  for (const key of ["policyengine_uk", "policyengine_core"]) {
    if (meta?.[key] && engine?.[key] !== meta[key]) {
      differences.push(`${key.replace("_", "-")} ${engine?.[key] ?? "unknown"}, not ${meta[key]}`);
    }
  }
  return differences;
}

/**
 * Check an answer against the page: on a model file it must apply exactly
 * the measures the file gives figures and never placeholders; on the
 * pre-release file, no measure but a placeholder (a real one would show
 * the Budget's effect on a page that says every figure is a placeholder);
 * on any file, the published figures' engine; and the twin this page
 * describes (`REST_OF_UK_BASIS`). Throws a HouseholdApiError ("measures",
 * "engine" or "basis", all read as being updated) when it doesn't.
 *
 * @param {Object} answer
 * @param {{ meta: Object, expected: string[]|null }} page - `expected` null on the pre-release file
 */
export function checkAnswer(answer, { meta, expected }) {
  // The rest-of-UK figures must be what this page says they are: an older
  // service's (a deploy under way, a rollback) is never shown under its words
  if (answer.rest_of_uk_basis !== REST_OF_UK_BASIS) {
    throw new HouseholdApiError(
      "basis",
      "The calculator is being updated to this page's comparison with the rest of the UK. Please try again in a few minutes.",
    );
  }
  const applied = answer.measures.map((m) => m.id);
  if (expected !== null) {
    const same = applied.length === expected.length && [...applied].sort().join() === [...expected].sort().join();
    if (!same || answer.placeholder) {
      throw new HouseholdApiError(
        "measures",
        "The calculator is being updated to the measures on this page. Please try again in a few minutes.",
      );
    }
  } else if (answer.measures.some((m) => m.placeholder === false)) {
    throw new HouseholdApiError(
      "measures",
      "The calculator already applies the Budget's measures, which this page shows once it is published. Please try again in a few minutes.",
    );
  }
  const differences = engineDifferences(meta, answer.engine);
  if (differences.length) {
    const error = new HouseholdApiError(
      "engine",
      "The calculator is being updated to the model version of this page's figures. Please try again in a few minutes.",
    );
    error.differences = differences;
    throw error;
  }
  return answer;
}
