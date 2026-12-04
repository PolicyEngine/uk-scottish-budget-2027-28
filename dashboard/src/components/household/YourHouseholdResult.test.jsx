// Your own household's result: what is said while it is worked out, and the
// result from the service's answers, in the layout an example has
// (HouseholdResult.test.jsx). The answers come through the page's own hook
// (useHouseholdImpact); the form is tested with the view.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { ANSWER, DATA, INPUTS, MEASURES, OLDER, SPLIT, reducedMotion, without } from "../../test/householdResultFixture";
import templateResults from "../../test/templateResults.json";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";
import { HouseholdApiError } from "./householdApi";
import useHouseholdImpact, { clearHouseholdImpactCache, setHouseholdRetryPolicy } from "./useHouseholdImpact";
import { ProcessingPanel, STARTING_UP_TEXT, STARTING_UP_TITLE, SplitWaiting } from "./WaitingPanel";
import YourHouseholdResult, {
  HouseholdError,
  PENDING_MEASURES_TEXT,
  PREVIEW_TEXT,
  SPLIT_ERROR_TITLE,
  STALE_RUNNING_TEXT,
  STALE_TEXT,
  STILL_STARTING_TITLE,
} from "./YourHouseholdResult";

const given = vi.hoisted(() => ({ table: null, earnings: null }));
vi.mock("./ProgrammeTable", () => ({
  default: (props) => {
    given.table = props;
    return <div className="card" data-testid="programme-table" />;
  },
}));
vi.mock("./AcrossEarnings", () => ({
  default: (props) => {
    given.earnings = props;
    return <div data-testid="across-earnings" />;
  },
}));

beforeEach(() => {
  vi.stubGlobal("matchMedia", reducedMotion);
  vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", "http://api.test/api/household-impact");
  setHouseholdRetryPolicy({ delayMs: 1, minAttemptMs: 0 });
  given.table = null;
  given.earnings = null;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearHouseholdImpactCache();
});

const reply = (status, body) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => body });

/** fetch answering each request with `respond(body)`, recording the bodies. */
function stubService(respond) {
  const bodies = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url, init) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      return respond(body);
    }),
  );
  return bodies;
}
/** The service's answers: the headline, then with each measure's part. */
const answers = (changes = {}) => (body) => reply(200, { ...ANSWER, ...(body.include.length ? SPLIT : {}), ...changes });

/** The result on its page, with a Calculate for the same answers each time. */
function Page({ data, inputs }) {
  const result = useHouseholdImpact({ year: 2027, meta: data.meta, measures: data.measures });
  return (
    <>
      <button type="button" onClick={() => result.calculate(inputs)}>
        Calculate
      </button>
      <YourHouseholdResult result={result} data={data} placeholder={Boolean(data.meta.placeholder)} changed={false} />
    </>
  );
}
function calculate({ data = DATA, inputs = INPUTS } = {}) {
  render(
    <MeasureCatalogueProvider catalogue={buildMeasureCatalogue(MEASURES)}>
      <Page data={data} inputs={inputs} />
    </MeasureCatalogueProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Calculate" }));
}

const card = () => screen.getByTestId("result-card");
const tileValue = (id) => card().querySelector(`[data-tile="${id}"] .forecast-tile-value`).textContent;
const waterfall = () => screen.getByTestId("household-by-measure");
const stepNames = () => [...waterfall().querySelectorAll(".waterfall-row.is-step .waterfall-name")].map((n) => n.textContent);

describe("Your household's result", () => {
  it("shows the headline, then each policy's part as it arrives, with a wait in the waterfall meanwhile", async () => {
    let release;
    const bodies = stubService((body) => (body.include.length ? new Promise((resolve) => (release = () => resolve(answers()(body)))) : answers()(body)));
    calculate();
    await waitFor(() => expect(screen.getByTestId("result-card")).toBeTruthy());
    expect(screen.getByRole("heading", { level: 2, name: "Your result, 2027-28" })).toBeTruthy();
    expect(screen.getByTestId("your-result").textContent).toContain("How the policies change your net income, policy by policy.");
    expect(["change", "share", "percentile", "rest-of-uk"].map(tileValue)).toEqual(["+£108", "+0.53%", "43rd", "+£45"]);
    // One step for all of them until the split is in
    expect(stepNames()).toEqual(["All the policies"]);
    expect(waterfall().dataset.split).toBe("pending");
    const wait = within(waterfall()).getByRole("status");
    expect(wait.textContent).toContain("Working out each policy's share");
    expect(wait.textContent).toContain("This usually takes about a minute more.");
    expect(given.table).toMatchObject({ rows: null, splitStatus: "loading", example: null });
    expect(given.earnings).toMatchObject({ salary: 25000, name: "your-household" });
    release();
    await waitFor(() => expect(stepNames()).toEqual(["Alpha rise", "Beta freeze", "Interaction between policies"]));
    expect(within(waterfall()).queryByRole("status")).toBeNull();
    expect(given.table.splitStatus).toBe("ready");
    // The model file's measures are named, and the headline is asked for first
    expect(bodies.map((body) => [body.measures, body.include])).toEqual([
      [["alpha", "beta", "gamma", "delta"], []],
      [["alpha", "beta", "gamma", "delta"], ["by_measure"]],
    ]);
  });

  it("says what it is based on: the form's answers and the council tax they gave", async () => {
    stubService(answers());
    calculate({ inputs: { ...INPUTS, tenure: "RENT_PRIVATELY" } });
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    fireEvent.click(within(card()).getByRole("button", { name: "About this result" }));
    expect([...card().querySelectorAll(".result-foot-item")].map((row) => row.textContent)).toEqual([
      "Earnings in 2027-28£25,000",
      "Council tax in 2026-27£1,100 · band C",
      // None in the synthetic answer
      "Council Tax Reduction in 2027-28None",
      "Rent£650 a month",
      "Universal CreditClaimed if entitled",
    ]);
    expect(within(card()).getByRole("button", { name: /Enter your bill in the form if it differs/ })).toBeTruthy();
  });

  it("says beside the totals that an award with no amount is left out of the figures", async () => {
    stubService(answers());
    calculate({ inputs: { ...INPUTS, claims_council_tax_reduction: true, council_tax_reduction_award: "" } });
    const note = await screen.findByTestId("award-left-out");
    expect(note.textContent).toBe("Your council tax and net income figures exclude your Council Tax Reduction. Enter the annual award from your bill to include it.");
    expect(screen.queryByTestId("award-above-bill")).toBeNull();
    cleanup();
    // Not awarded, or awarded with the amount: nothing to say
    stubService(answers());
    calculate();
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    expect(screen.queryByTestId("award-left-out")).toBeNull();
  });

  it("says beside the totals how much too much reduction an award above the year's bill counts", async () => {
    const programmes = [
      ...ANSWER.programmes.filter(({ id }) => id !== "council_tax" && id !== "council_tax_benefit"),
      { id: "council_tax", label: "Council tax", group: "tax", kind: "tax", baseline: 1100, reform: 1100, change: 0, children: [] },
      { id: "council_tax_benefit", label: "Council Tax Reduction", group: "benefit", kind: "benefit", baseline: 1900, reform: 1900, change: 0, children: [] },
    ];
    stubService(answers({ programmes }));
    calculate({ inputs: { ...INPUTS, claims_council_tax_reduction: true, council_tax_reduction_award: "1900" } });
    const caveat = await screen.findByTestId("award-conflict");
    expect(caveat.textContent).toContain("Your Council Tax Reduction of £1,900 a year is more than");
    expect(caveat.textContent).toContain("£800 more reduction than you can get");
    expect(screen.queryByTestId("award-left-out")).toBeNull();
  });

  it("says so for a zero bill too, which the service leaves out of the rows", async () => {
    const programmes = [
      ...ANSWER.programmes.filter(({ id }) => id !== "council_tax" && id !== "council_tax_benefit"),
      { id: "council_tax_benefit", label: "Council Tax Reduction", group: "benefit", kind: "benefit", baseline: 900, reform: 900, change: 0, children: [] },
    ];
    stubService(answers({ programmes, council_tax: { year_label: "2026-27", bill: 0, basis: "entered", single_person_discount: 0, exempt: false } }));
    calculate({ inputs: { ...INPUTS, council_tax: "0", claims_council_tax_reduction: true, council_tax_reduction_award: "900" } });
    const caveat = await screen.findByTestId("award-conflict");
    expect(caveat.textContent).toBe(
      "Your Council Tax Reduction of £900 a year is more than your council tax bill for 2027-28, £0, so these figures count £900 more reduction than you can get. Check that the bill is before any reduction, and the award is the one for the year.",
    );
  });

  it("places the people the form describes", async () => {
    stubService(answers());
    calculate({ inputs: { ...INPUTS, has_partner: true, children: [{ age: "4", in_education: true }] } });
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    // £20,563.60 for a couple and a child under 14, whose scale is 1.2: £17,136, the 20th of the curve
    expect(tileValue("percentile")).toBe("20th");
  });

  it("asks no second question for one measure: its part is the change", async () => {
    const bodies = stubService(answers({ measures: ANSWER.measures.slice(0, 1) }));
    calculate({ data: { ...DATA, measures: MEASURES.slice(0, 1) } });
    await waitFor(() => expect(stepNames()).toEqual(["Alpha rise"]));
    expect(bodies).toHaveLength(1);
    expect(given.table.splitStatus).toBe("ready");
  });

  it("from an older service keeps the headline and says the rest is not available", async () => {
    stubService((body) =>
      reply(200, {
        ...without(ANSWER, ["sweep"]),
        programmes: OLDER.programmes,
        ...(body.include.length ? { by_measure: OLDER.by_measure, interaction: 1.2 } : {}),
      }),
    );
    calculate();
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    expect(tileValue("change")).toBe("+£108");
    // The table and both earnings cards
    expect(within(screen.getByTestId("your-result")).getAllByTestId("not-available")).toHaveLength(3);
    expect(given).toEqual({ table: null, earnings: null });
  });

  it("labels an answer made with placeholder measures (a local preview)", async () => {
    const measures = ANSWER.measures.map((m) => ({ ...m, placeholder: true }));
    stubService(answers({ placeholder: true, measures }));
    calculate({ data: { ...DATA, meta: { ...DATA.meta, placeholder: true } } });
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    expect(screen.getByTestId("your-result").textContent).toContain(PREVIEW_TEXT);
    expect(tileValue("change")).toBe("+£108");
  });

  it("on the pre-release page gives current law, and says the rest is shown once the measures are run", async () => {
    const current = { ...ANSWER, measures: [], figures: { ...ANSWER.figures, reform_net_income: 20455.6, change: 0 } };
    stubService(() => reply(200, current));
    calculate({ data: templateResults });
    await waitFor(() => expect(screen.getByTestId("result-card")).toBeTruthy());
    const result = screen.getByTestId("your-result");
    expect(result.textContent).toContain(PENDING_MEASURES_TEXT);
    expect(result.textContent).toContain("In 2027-28 it is £20,456 a year.");
    expect(["change", "share", "percentile", "rest-of-uk"].map(tileValue)).toEqual(["Placeholder", "—", "—", "Placeholder"]);
    expect(within(result).getAllByTestId("pending-panel")).toHaveLength(6);
    expect(given).toEqual({ table: null, earnings: null });
    // What it is based on is known already
    fireEvent.click(within(card()).getByRole("button", { name: "About this result" }));
    expect(card().textContent).toContain("Council tax in 2026-27£1,100 · band C");
  });
});

describe("When each policy's part fails", () => {
  it("keeps the headline, with one step for all of them, and offers to try again", async () => {
    let fail = true;
    stubService((body) => (body.include.length && fail ? reply(500, { detail: "boom" }) : answers()(body)));
    calculate();
    const alert = within(await screen.findByTestId("split-error")).getByRole("alert");
    expect(alert.textContent).toContain(SPLIT_ERROR_TITLE);
    expect(tileValue("change")).toBe("+£108");
    expect(stepNames()).toEqual(["All the policies"]);
    expect(waterfall().dataset.split).toBe("unavailable");
    expect(given.table.splitStatus).toBe("error");
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(stepNames()).toHaveLength(3));
    expect(screen.queryByTestId("split-error")).toBeNull();
  });

  it("refuses a part from another build than the headline's, then asks for both again", async () => {
    const bodies = stubService((body) => answers({ git_sha: (body.include.length ? "b" : "a").repeat(40) })(body));
    calculate();
    const alert = within(await screen.findByTestId("split-error")).getByRole("alert");
    expect(alert.textContent).toContain("updated while it answered");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(bodies.length).toBeGreaterThanOrEqual(3));
    // The headline is asked for again, not taken from the session cache
    expect(bodies[2].include).toEqual([]);
  });
});

describe("While it is worked out", () => {
  const result = (headline, changes = {}) => ({
    headline: { status: "idle", data: null, error: null, startingUp: false, at: null, ...headline },
    detail: { status: "idle", data: null, error: null, startingUp: false, at: null },
    submitted: { inputs: INPUTS, at: Date.now() },
    retry: () => {},
    ...changes,
  });
  const show = (value, changed = false) => render(<YourHouseholdResult result={value} data={DATA} placeholder={false} changed={changed} />);

  it("shows nothing before Calculate", () => {
    const { container } = show(result({}, { submitted: null }));
    expect(container.textContent).toBe("");
  });

  it("waits 300 ms, so a quick answer never flashes the panel", () => {
    vi.useFakeTimers();
    show(result({ status: "loading", at: Date.now() }));
    expect(screen.queryByText("Calculating your household")).toBeNull();
    act(() => vi.advanceTimersByTime(300));
    expect(screen.getByRole("status").textContent).toContain("Calculating your household");
    expect(screen.getByTestId("your-result").getAttribute("aria-busy")).toBe("true");
  });

  it("says about 35 seconds, counted from Calculate, then that it is still working, then that it is slow", () => {
    vi.useFakeTimers();
    render(<ProcessingPanel startedAt={Date.now() - 2000} />);
    const text = () => screen.getByRole("status").textContent;
    const filled = () => Number(document.querySelector(".processing-bar span").style.transform.match(/[\d.]+/)[0]);
    expect(text()).toContain("This usually takes about 35 seconds.");
    const early = filled();
    act(() => vi.advanceTimersByTime(20_000));
    expect(filled()).toBeGreaterThan(early);
    expect(text()).toContain("This usually takes about 35 seconds.");
    act(() => vi.advanceTimersByTime(24_000));
    expect(text()).toContain("Still working");
    expect(filled()).toBeCloseTo(0.9);
    act(() => vi.advanceTimersByTime(30_000));
    expect(text()).toContain("Taking longer than usual");
  });

  it("says about a minute more for each policy's part, then that it is still working, then that it is slow", () => {
    vi.useFakeTimers();
    render(<SplitWaiting startedAt={Date.now()} />);
    const text = () => screen.getByRole("status").textContent;
    expect(text()).toContain("This usually takes about a minute more.");
    act(() => vi.advanceTimersByTime(80_000));
    expect(text()).toContain("Still working: this is one more calculation for each policy.");
    act(() => vi.advanceTimersByTime(45_000));
    expect(text()).toContain("Taking longer than usual");
  });

  it("says the calculator is starting up, at once, while it asks again", () => {
    show(result({ status: "loading", startingUp: true }));
    const panel = screen.getByRole("status");
    expect(panel.textContent).toContain(STARTING_UP_TITLE);
    expect(panel.textContent).toContain(STARTING_UP_TEXT);
    expect(panel.dataset.startingUp).toBe("true");
  });

  it("says when the answers have changed, in place of the result", () => {
    show(result({ status: "done", data: ANSWER }), true);
    expect(screen.getByRole("status").textContent).toBe(STALE_TEXT);
    expect(screen.queryByTestId("your-result")).toBeNull();
    cleanup();
    show(result({ status: "loading" }), true);
    expect(screen.getByRole("status").textContent).toBe(STALE_RUNNING_TEXT);
  });

  it("ends calmly, with Try again, when the service never answered", () => {
    const retry = vi.fn();
    const error = new HouseholdApiError("server", "The calculation service answered with an error (503).", { status: 503, empty: true });
    show(result({ status: "error", error }, { retry }));
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(STILL_STARTING_TITLE);
    expect(alert.textContent).not.toContain("503");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("lists the answers the service refused, with nothing to try again", () => {
    const error = new HouseholdApiError("invalid", "Some answers are outside what the calculation accepts.", {
      status: 422,
      fields: [{ field: "household.monthly_rent", label: "Rent", message: "Input should be less than or equal to 100000" }],
    });
    render(<HouseholdError error={error} onRetry={() => {}} />);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Check these answers:Rent: Input should be");
    expect(within(alert).queryByRole("button")).toBeNull();
  });
});
