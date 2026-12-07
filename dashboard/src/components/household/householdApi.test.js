import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HouseholdApiError,
  buildHouseholdRequest,
  checkAnswer,
  expectedMeasureIds,
  householdApiUrl,
  isBusy,
  isStartingUp,
  postHouseholdImpact,
  postHouseholdImpactRetrying,
  requestKey,
  REST_OF_UK_BASIS,
} from "./householdApi";
import { COUNCIL_OPTIONS, DEFAULT_INPUTS, inputProblems, inputWarnings, parseAmount, withChildren } from "./householdInputs";
import councils from "./scottishCouncils.json";

const URL = "http://api.test/api/household-impact";

// Synthetic figures, never model output
const ANSWER = {
  year: 2027,
  year_label: "2027-28",
  mode: "published",
  placeholder: false,
  measures: [{ id: "alpha", name: "Alpha", placeholder: false }],
  figures: {
    baseline_net_income: 1000,
    reform_net_income: 1010,
    change: 10,
    rest_of_uk_net_income: 1005,
    scotland_minus_rest_of_uk: 5,
  },
  programmes: [],
  by_measure: null,
  interaction: null,
  rest_of_uk_basis: REST_OF_UK_BASIS,
  engine: { policyengine: "1.0.0", policyengine_uk: "2.0.0", policyengine_core: "3.0.0" },
};

const reply = (status, body, headers = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(headers),
  json: async () => {
    if (body === undefined) throw new Error("no body");
    return body;
  },
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("the request", () => {
  it("sends the answers the form shows, and leaves hidden ones out", () => {
    const body = buildHouseholdRequest(DEFAULT_INPUTS, { year: 2027 });
    expect(body.year).toBe(2027);
    expect(body.include).toEqual([]);
    expect(body).not.toHaveProperty("measures");
    expect(body.household.employment_income).toBe(35000);
    expect(body.household).not.toHaveProperty("partner_age");
    expect(body.household).not.toHaveProperty("monthly_rent");
    expect(body.household).not.toHaveProperty("care_hours_per_week");
    expect(body.household).not.toHaveProperty("local_authority");
    expect(body.household.claims_universal_credit).toBe(true);
  });

  it("sends a partner, children, rent and care when the answers have them", () => {
    const inputs = {
      ...DEFAULT_INPUTS,
      has_partner: true,
      partner_age: "33",
      partner_employment_income: "12,000",
      children: [...withChildren([], 1), { age: "17", in_education: false }],
      tenure: "RENT_FROM_COUNCIL",
      monthly_rent: "£500",
      is_carer: true,
      care_hours_per_week: "40",
      local_authority: "FIFE",
    };
    const { household } = buildHouseholdRequest(inputs, { year: 2027, measures: ["alpha"] });
    expect(household.partner_age).toBe(33);
    expect(household.partner_employment_income).toBe(12000);
    expect(household.children).toEqual([{ age: 4 }, { age: 17, in_education: false }]);
    expect(household.tenure).toBe("RENT_FROM_COUNCIL");
    expect(household.monthly_rent).toBe(500);
    expect(household.care_hours_per_week).toBe(40);
    expect(household.local_authority).toBe("FIFE");
    expect(buildHouseholdRequest(inputs, { year: 2027, measures: ["alpha"] }).measures).toEqual(["alpha"]);
  });

  it("sends no Council Tax Reduction where none is awarded, and an award, with its amount only where one is given", () => {
    // Not awarded until the household says so
    expect(DEFAULT_INPUTS.claims_council_tax_reduction).toBe(false);
    const none = buildHouseholdRequest(DEFAULT_INPUTS, { year: 2027 }).household;
    expect(none.claims_council_tax_reduction).toBe(false);
    expect(none).not.toHaveProperty("council_tax_reduction_awarded");
    expect(none).not.toHaveProperty("council_tax_reduction_award");
    // Awarded, the amount left blank: the award alone, never an average
    const awarded = { ...DEFAULT_INPUTS, claims_council_tax_reduction: true };
    const blank = buildHouseholdRequest(awarded, { year: 2026 }).household;
    expect(blank.council_tax_reduction_awarded).toBe(true);
    expect(blank).not.toHaveProperty("council_tax_reduction_award");
    expect(blank).not.toHaveProperty("claims_council_tax_reduction");
    // Awarded, with the amount from the bill
    const own = buildHouseholdRequest({ ...awarded, council_tax_reduction_award: "£1,250.50" }, { year: 2027 }).household;
    expect(own).toMatchObject({ council_tax_reduction_awarded: true, council_tax_reduction_award: 1250.5 });
    // An amount left from a Yes is not sent after a No
    expect(buildHouseholdRequest({ ...DEFAULT_INPUTS, council_tax_reduction_award: "700" }, { year: 2027 }).household).not.toHaveProperty("council_tax_reduction_award");
  });

  it("warns, without refusing, of an award above the bill entered, a zero bill included", () => {
    const awarded = { ...DEFAULT_INPUTS, claims_council_tax_reduction: true, council_tax_reduction_award: "900" };
    const warning = "This is more than the council tax bill you entered (£0), and an award cannot be more than the bill. Enter your bill before any reduction, and the award for the year.";
    expect(inputWarnings({ ...awarded, council_tax: "0" })).toEqual({ council_tax_reduction_award: warning });
    expect(inputWarnings({ ...awarded, council_tax: "£400" }).council_tax_reduction_award).toContain("the council tax bill you entered (£400)");
    // Not refused: Calculate still goes
    expect(inputProblems({ ...awarded, council_tax: "0" })).toEqual({});
    // Within the bill, no bill entered (the service estimates it), no amount, or no award: nothing to say
    expect(inputWarnings({ ...awarded, council_tax: "1727.31" })).toEqual({});
    expect(inputWarnings({ ...awarded, council_tax: "" })).toEqual({});
    expect(inputWarnings({ ...awarded, council_tax_reduction_award: "", council_tax: "0" })).toEqual({});
    expect(inputWarnings({ ...DEFAULT_INPUTS, council_tax_reduction_award: "900", council_tax: "0" })).toEqual({});
  });

  it("sends this year's council tax bill only when it is entered", () => {
    expect(buildHouseholdRequest(DEFAULT_INPUTS, { year: 2027 }).household).not.toHaveProperty("council_tax");
    const { household } = buildHouseholdRequest({ ...DEFAULT_INPUTS, council_tax: "£1,450" }, { year: 2027 });
    expect(household.council_tax).toBe(1450);
    expect(buildHouseholdRequest({ ...DEFAULT_INPUTS, council_tax: "0" }, { year: 2027 }).household.council_tax).toBe(0);
  });

  it("lets the council tax bill be left empty, but not be words", () => {
    expect(inputProblems({ ...DEFAULT_INPUTS, council_tax: "" })).toEqual({});
    expect(Object.keys(inputProblems({ ...DEFAULT_INPUTS, council_tax: "about a grand" }))).toEqual(["council_tax"]);
  });

  it("keys the same request the same way whatever the order", () => {
    expect(requestKey({ a: 1, b: { c: 2, d: 3 } })).toBe(requestKey({ b: { d: 3, c: 2 }, a: 1 }));
  });

  it("refuses amounts that are not numbers or out of range before asking", () => {
    expect(inputProblems(DEFAULT_INPUTS)).toEqual({});
    const problems = inputProblems({ ...DEFAULT_INPUTS, employment_income: "lots", age: "12", children: [{ age: "25" }] });
    expect(Object.keys(problems).sort()).toEqual(["age", "children.0", "employment_income"]);
    // A hidden answer is not checked
    expect(inputProblems({ ...DEFAULT_INPUTS, partner_age: "x" })).toEqual({});
    expect(parseAmount("£35,000")).toBe(35000);
    expect(parseAmount(" 35000.50 ")).toBe(35000.5);
    expect(parseAmount("\u2212500")).toBe(-500);
    // Not read as some other number
    for (const typed of ["1.200,50", "12,34", "0x10", "1e3", "Infinity", "", "abc"]) {
      expect(parseAmount(typed), typed).toBeNaN();
    }
  });

  it("lists the councils in order, Edinburgh under E", () => {
    const labels = COUNCIL_OPTIONS.map((option) => option.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, "en-GB")));
    expect(labels).toContain("Edinburgh, City of");
    expect(COUNCIL_OPTIONS.find((option) => option.label === "Edinburgh, City of").value).toBe("CITY_OF_EDINBURGH");
  });

  it("offers the 32 Scottish councils", () => {
    expect(councils).toHaveLength(32);
    expect(new Set(councils.map((c) => c.id)).size).toBe(32);
  });
});

describe("the answer", () => {
  it("is refused without an address in the build", async () => {
    await expect(postHouseholdImpact({}, { fetchImpl: vi.fn() })).rejects.toMatchObject({ kind: "config" });
  });

  it("is the service's answer when it is readable", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const fetchImpl = vi.fn(async () => reply(200, ANSWER));
    expect(await postHouseholdImpact({ year: 2027 }, { fetchImpl })).toEqual(ANSWER);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(URL);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ year: 2027 });
  });

  it.each([
    [422, { detail: [{ loc: ["body", "household", "employment_income"], msg: "too big" }] }, "invalid"],
    [409, { detail: { message: "x" } }, "measures"],
    [504, { detail: "slow" }, "timeout"],
    [500, { detail: "Calculation error" }, "server"],
    [200, { nothing: true }, "server"],
  ])("explains a %s", async (status, body, kind) => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const error = await postHouseholdImpact({}, { fetchImpl: async () => reply(status, body) }).catch((e) => e);
    expect(error).toBeInstanceOf(HouseholdApiError);
    expect(error.kind).toBe(kind);
    if (status === 422) expect(error.fields).toEqual([{ field: "household.employment_income", label: "Salary", message: "too big" }]);
  });

  it("says when the service cannot be reached", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const error = await postHouseholdImpact(
      {},
      {
        fetchImpl: async () => {
          throw new TypeError("Failed to fetch");
        },
      },
    ).catch((e) => e);
    expect(error.kind).toBe("network");
    expect(isStartingUp(error)).toBe(true);
  });

  it("asks again while the service starts up, then gives its answer", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const answers = [reply(503, undefined), reply(200, ANSWER)];
    const fetchImpl = vi.fn(async () => answers.shift());
    const onRetry = vi.fn();
    const answer = await postHouseholdImpactRetrying({}, { fetchImpl, onRetry, retry: { delayMs: 1, minAttemptMs: 0 } });
    expect(answer).toEqual(ANSWER);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("reads an answer it cannot use as unreadable, not as a service starting up", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    for (const body of [
      { nothing: true },
      { ...ANSWER, measures: [null] },
      { ...ANSWER, programmes: undefined },
    ]) {
      const error = await postHouseholdImpact({}, { fetchImpl: async () => reply(200, body) }).catch((e) => e);
      expect(error.kind).toBe("server");
      expect(error.message).toContain("cannot read");
      expect(isStartingUp(error)).toBe(false);
    }
  });

  it("says a busy service in its own words, after asking again", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const fetchImpl = vi.fn(async () => reply(429, { detail: "busy" }));
    const error = await postHouseholdImpactRetrying({}, { fetchImpl, retry: { delayMs: 1, minAttemptMs: 0, maxRetries: 2 } }).catch((e) => e);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(isBusy(error)).toBe(true);
    expect(isStartingUp(error)).toBe(false);
  });

  it("says when the browser is offline, and when the answers are too large", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    vi.stubGlobal("navigator", { onLine: false });
    const offline = await postHouseholdImpact(
      {},
      {
        fetchImpl: async () => {
          throw new TypeError("Failed to fetch");
        },
      },
    ).catch((e) => e);
    vi.unstubAllGlobals();
    expect(offline.kind).toBe("offline");
    expect(isStartingUp(offline)).toBe(false);
    const large = await postHouseholdImpact({}, { fetchImpl: async () => reply(413, null) }).catch((e) => e);
    expect(large.kind).toBe("invalid");
    expect(isStartingUp(large)).toBe(false);
  });

  it("reads a blank address as no address", () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", "   ");
    expect(householdApiUrl()).toBeNull();
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", ` ${URL} `);
    expect(householdApiUrl()).toBe(URL);
  });

  it("does not ask again after a refusal", async () => {
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", URL);
    const fetchImpl = vi.fn(async () => reply(422, { detail: [] }));
    await expect(postHouseholdImpactRetrying({}, { fetchImpl, retry: { delayMs: 1, minAttemptMs: 0 } })).rejects.toMatchObject({
      kind: "invalid",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});

describe("checking an answer against the page", () => {
  const meta = { policyengine: "1.0.0", policyengine_uk: "2.0.0" };

  it("expects the measures a model file gives figures, in the calculator", () => {
    const measures = [
      { id: "alpha", calculator: true, status: "published", budgetary_impact: [] },
      { id: "beta", calculator: true, status: "provisional", budgetary_impact: null },
      { id: "gamma", calculator: false, status: "published", budgetary_impact: [] },
      { id: "delta", calculator: true, status: "placeholder", budgetary_impact: [] },
    ];
    expect(expectedMeasureIds(measures)).toEqual(["alpha"]);
  });

  it("expects a measure held from the population results only, as the service applies it", () => {
    const measures = [
      { id: "alpha", calculator: true, status: "published", budgetary_impact: [] },
      { id: "held", calculator: true, status: "held", budgetary_impact: null },
      { id: "elsewhere", calculator: false, status: "held", budgetary_impact: null },
    ];
    expect(expectedMeasureIds(measures)).toEqual(["alpha", "held"]);
  });

  it("takes an answer with the page's measures and engine", () => {
    expect(checkAnswer(ANSWER, { meta, expected: ["alpha"] })).toBe(ANSWER);
    // The pre-release page: current law, or placeholder measures (a local preview)
    const none = { ...ANSWER, measures: [] };
    expect(checkAnswer(none, { meta, expected: null })).toBe(none);
    const preview = { ...ANSWER, placeholder: true, measures: [{ id: "alpha", name: "Alpha", placeholder: true }] };
    expect(checkAnswer(preview, { meta, expected: null })).toBe(preview);
  });

  it("refuses an answer whose rest-of-UK figures are another basis, or none (an older service)", () => {
    expect(() => checkAnswer({ ...ANSWER, rest_of_uk_basis: undefined }, { meta, expected: ["alpha"] })).toThrow(/comparison with England/);
    expect(() => checkAnswer({ ...ANSWER, rest_of_uk_basis: "schedule_only" }, { meta, expected: ["alpha"] })).toThrow(/being updated/);
    const error = (() => {
      try {
        checkAnswer({ ...ANSWER, rest_of_uk_basis: undefined }, { meta, expected: ["alpha"] });
      } catch (e) {
        return e;
      }
      return null;
    })();
    expect(error.kind).toBe("basis");
  });

  it("refuses other measures, placeholders on a model file, and another engine", () => {
    expect(() => checkAnswer(ANSWER, { meta, expected: ["beta"] })).toThrow(/being updated/);
    expect(() => checkAnswer({ ...ANSWER, placeholder: true }, { meta, expected: ["alpha"] })).toThrow(/being updated/);
    // A real measure on the pre-release page, which shows no measure's figures
    expect(() => checkAnswer(ANSWER, { meta, expected: null })).toThrow(/once it is published/);
    const engine = { ...ANSWER.engine, policyengine_uk: "9.9.9" };
    const error = (() => {
      try {
        checkAnswer({ ...ANSWER, engine }, { meta, expected: ["alpha"] });
      } catch (e) {
        return e;
      }
      return null;
    })();
    expect(error.kind).toBe("engine");
    expect(error.message).toMatch(/being updated/);
    expect(error.differences).toEqual(["policyengine-uk 9.9.9, not 2.0.0"]);
    // policyengine-core computes a household too
    const core = { meta: { ...meta, policyengine_core: "3.0.0" }, expected: ["alpha"] };
    expect(() => checkAnswer({ ...ANSWER, engine: { ...ANSWER.engine, policyengine_core: "9.9.9" } }, core)).toThrow(/being updated/);
  });

  it("takes an answer from another policyengine.py on the same engine: the data bundle is not the calculator's", () => {
    const engine = { ...ANSWER.engine, policyengine: "9.9.9" };
    const page = { meta: { ...meta, policyengine_core: "3.0.0" }, expected: ["alpha"] };
    expect(checkAnswer({ ...ANSWER, engine }, page).engine).toBe(engine);
  });
});
