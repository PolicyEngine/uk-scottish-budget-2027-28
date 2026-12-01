import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HouseholdApiError,
  buildHouseholdRequest,
  checkAnswer,
  expectedMeasureIds,
  isStartingUp,
  postHouseholdImpact,
  postHouseholdImpactRetrying,
  requestKey,
} from "./householdApi";
import { DEFAULT_INPUTS, inputProblems, parseAmount, withChildren } from "./householdInputs";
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

  it("takes an answer with the page's measures and engine", () => {
    expect(checkAnswer(ANSWER, { meta, expected: ["alpha"] })).toBe(ANSWER);
    expect(checkAnswer(ANSWER, { meta, expected: null })).toBe(ANSWER);
  });

  it("refuses other measures, placeholders on a model file, and another engine", () => {
    expect(() => checkAnswer(ANSWER, { meta, expected: ["beta"] })).toThrow(/being updated/);
    expect(() => checkAnswer({ ...ANSWER, placeholder: true }, { meta, expected: ["alpha"] })).toThrow(/being updated/);
    const engine = { ...ANSWER.engine, policyengine_uk: "9.9.9" };
    const error = (() => {
      try {
        checkAnswer({ ...ANSWER, engine }, { meta, expected: null });
      } catch (e) {
        return e;
      }
      return null;
    })();
    expect(error.kind).toBe("engine");
    expect(error.message).toContain("policyengine-uk 9.9.9, not 2.0.0");
  });
});
