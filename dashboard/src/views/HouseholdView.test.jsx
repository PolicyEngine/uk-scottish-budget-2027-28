import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import { calculatorMeasures } from "../utils/calculatorOnlyMeasures";
import { FORM_GROUPS, NOT_AVAILABLE_NOTICE } from "../components/household/HouseholdForm";
import { HOUSEHOLD_COLUMNS } from "../components/household/householdFigures";
import { clearHouseholdImpactCache, setHouseholdRetryPolicy } from "../components/household/useHouseholdImpact";
import { PENDING_MEASURES_TEXT, PREVIEW_TEXT, STALE_TEXT } from "../components/household/YourHouseholdResult";
import HouseholdView from "./HouseholdView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearHouseholdImpactCache();
});

const props = (data = results, overrides = {}) => ({
  data,
  years: data.meta.years,
  placeholder: Boolean(data.meta.placeholder),
  onOpenTab: () => {},
  ...overrides,
});

// A model file's households: synthetic figures (never model output), one
// of them with a null figure and one with no change
const MODEL = {
  ...results,
  meta: { ...results.meta, placeholder: false },
  households: [
    {
      id: "single_test",
      label: "Single adult, test",
      year: 2027,
      baseline_net_income: 20000,
      reform_net_income: 20120,
      change: 120,
      rest_of_uk_net_income: 20300,
      scotland_minus_rest_of_uk: -180,
    },
    {
      id: "pensioner_test",
      label: "Pensioner, test",
      year: 2027,
      baseline_net_income: 15000,
      reform_net_income: 15000,
      change: 0,
      rest_of_uk_net_income: null,
      scotland_minus_rest_of_uk: null,
    },
  ],
};

describe("Household calculator", () => {
  it("has the Choose a household heading and one card per example household", () => {
    render(<HouseholdView {...props()} />);
    expect(screen.getByRole("heading", { level: 2, name: "Choose a household" })).toBeTruthy();
    const cards = screen.getAllByTestId("household-card");
    expect(cards).toHaveLength(results.households.length);
    results.households.forEach((household, i) => expect(cards[i].textContent).toContain(household.label));
  });

  it("writes every placeholder figure as Placeholder, never 0 or a blank", () => {
    render(<HouseholdView {...props()} />);
    for (const card of screen.getAllByTestId("household-card")) {
      expect(card.querySelector(".household-card-figure").textContent).toBe("Placeholder");
      expect(card.textContent).not.toMatch(/£0\b|No change/);
    }
  });

  it("lists every example household in the table, with a change column and a placeholder stamp", () => {
    render(<HouseholdView {...props()} />);
    const table = screen.getByTestId("household-table");
    expect(table.querySelectorAll("tbody tr")).toHaveLength(results.households.length);
    for (const column of HOUSEHOLD_COLUMNS) expect(within(table).getByText(column.label)).toBeTruthy();
    expect(within(table).getAllByText("Placeholder")).toHaveLength(results.households.length * 5);
  });

  it("names the measures the examples include, from the catalogue", () => {
    render(<HouseholdView {...props()} />);
    const card = screen.getByTestId("household-table-card");
    const measures = calculatorMeasures(results.measures);
    expect(measures.length).toBeGreaterThan(0);
    for (const measure of measures) expect(card.textContent).toContain(measure.name);
  });

  it("opens the form as a preview: seven steps, every field disabled, and nothing sent", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    render(<HouseholdView {...props()} />);
    expect(screen.queryByTestId("household-form")).toBeNull();
    fireEvent.click(screen.getByTestId("household-yours"));
    const form = screen.getByTestId("household-form");
    expect(form.textContent).toContain(NOT_AVAILABLE_NOTICE);
    expect(form.textContent).toContain("The example households above are computed for this analysis");
    // The seven steps, in AB's order
    const titles = [...form.querySelectorAll(".household-step-title")].map((n) => n.textContent.replace(/^Step \d+:\s*/, "").trim());
    expect(titles).toEqual(FORM_GROUPS.map((group) => group.title));
    expect(titles).toHaveLength(7);
    // Open every step, then every box, tile and select is disabled
    for (const toggle of form.querySelectorAll(".household-step-toggle")) {
      if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle);
    }
    const fields = form.querySelectorAll(".household-field input, .household-field select, .household-field button");
    expect(fields.length).toBeGreaterThan(20);
    for (const field of fields) expect(field.disabled).toBe(true);
    const calculate = within(form).getByRole("button", { name: /Calculate/ });
    expect(calculate.disabled).toBe(true);
    fireEvent.submit(form);
    expect(fetch).not.toHaveBeenCalled();
    // The banner closes it again
    fireEvent.click(screen.getByTestId("household-yours"));
    expect(screen.getByTestId("household-yours").getAttribute("aria-pressed")).toBe("false");
  });

  it("shows a chosen example's result: its five figures, and the rest as not available", () => {
    render(<HouseholdView {...props()} />);
    expect(screen.queryByTestId("household-result")).toBeNull();
    const first = screen.getAllByTestId("household-card")[0];
    fireEvent.click(within(first).getByRole("button"));
    const result = screen.getByTestId("household-result");
    expect(result.textContent).toContain(results.households[0].label);
    const tiles = result.querySelectorAll(".household-result-tile-value");
    expect(tiles).toHaveLength(5);
    for (const tile of tiles) expect(tile.textContent).toBe("Placeholder");
    expect(within(result).getAllByTestId("not-available").length).toBeGreaterThanOrEqual(5);
    // Pressing it again puts the result away
    fireEvent.click(within(first).getByRole("button"));
    expect(screen.queryByTestId("household-result")).toBeNull();
  });

  it("links Across earnings to the income tax curve on Scotland and rest of UK", () => {
    const onOpenTab = vi.fn();
    render(<HouseholdView {...props(results, { onOpenTab })} />);
    fireEvent.click(within(screen.getAllByTestId("household-card")[0]).getByRole("button"));
    fireEvent.click(screen.getByRole("link", { name: /income tax at each level of earnings/ }));
    expect(onOpenTab).toHaveBeenCalledWith("dashboard", "ruk");
  });

  it("writes a model file's figures with their signs, a null figure as withheld and none as No change", () => {
    render(<HouseholdView {...props(MODEL)} />);
    const [single, pensioner] = screen.getAllByTestId("household-card");
    expect(single.querySelector(".household-card-figure").textContent).toBe("+£120 a year");
    expect(single.textContent).toContain("£180 a year worse off than on the rest-of-UK income tax schedule");
    expect(pensioner.querySelector(".household-card-figure").textContent).toBe("No change");
    expect(pensioner.textContent).toContain("Against the rest-of-UK income tax schedule: withheld");
    const table = screen.getByTestId("household-table");
    expect(within(table).queryAllByText("Placeholder")).toHaveLength(0);
    expect(within(table).getAllByText("withheld")).toHaveLength(2);
    expect(within(table).getByText("−£180")).toBeTruthy();
  });
});

// --- The live calculator (NEXT_PUBLIC_HOUSEHOLD_API_URL set) ---------------

const API = "http://api.test/api/household-impact";

// Synthetic answers, never model output
const ENGINE = { policyengine: results.meta.policyengine, policyengine_uk: results.meta.policyengine_uk, policyengine_core: "x" };
const answer = (overrides = {}) => ({
  year: 2027,
  year_label: "2027-28",
  mode: "published",
  placeholder: false,
  measures: [],
  figures: {
    baseline_net_income: 30000,
    reform_net_income: 30000,
    change: 0,
    rest_of_uk_net_income: 30100,
    scotland_minus_rest_of_uk: -100,
  },
  programmes: [
    { id: "income_tax", label: "Income tax", kind: "tax", baseline: 5000, reform: 5000, change: 0 },
    { id: "child_benefit", label: "Child benefit", kind: "benefit", baseline: 1300, reform: 1300, change: 0 },
  ],
  by_measure: null,
  interaction: null,
  engine: ENGINE,
  git_sha: null,
  ...overrides,
});
const reply = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: new Headers(),
  json: async () => body,
});

/** fetch answering each request with `respond(body)`, recording the bodies. */
function stubService(respond) {
  const bodies = [];
  const fetch = vi.fn(async (_url, init) => {
    const body = JSON.parse(init.body);
    bodies.push(body);
    return respond(body);
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, bodies };
}

function openForm(data = results) {
  vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", API);
  setHouseholdRetryPolicy({ delayMs: 1, minAttemptMs: 0 });
  render(<HouseholdView {...props(data)} />);
  fireEvent.click(screen.getByTestId("household-yours"));
  return screen.getByTestId("household-form");
}

const salaryBox = (form) => within(form).getByLabelText("Salary");
const calculate = (form) => fireEvent.click(within(form).getByRole("button", { name: /Calculate/ }));

// A model file with two published calculator measures
const MEASURES_FILE = {
  ...MODEL,
  measures: [
    { id: "alpha", name: "Alpha rise", calculator: true, status: "published", budgetary_impact: [], first_year: null },
    { id: "beta", name: "Beta payment", calculator: true, status: "published", budgetary_impact: [], first_year: null },
    { id: "gamma", name: "Gamma, not in the calculator", calculator: false, status: "published", budgetary_impact: [], first_year: null },
  ],
};
// Each measure's part, for the by-measure request
const SPLIT = {
  by_measure: [
    { id: "alpha", name: "Alpha rise", change: 100 },
    { id: "beta", name: "Beta payment", change: 45 },
  ],
  interaction: 5,
};
const MEASURED = {
  measures: [
    { id: "alpha", name: "Alpha rise", placeholder: false },
    { id: "beta", name: "Beta payment", placeholder: false },
  ],
  figures: {
    baseline_net_income: 30000,
    reform_net_income: 30150,
    change: 150,
    rest_of_uk_net_income: 30100,
    scotland_minus_rest_of_uk: 50,
  },
  programmes: [{ id: "income_tax", label: "Income tax", kind: "tax", baseline: 5000, reform: 4850, change: -150 }],
};

describe("Household calculator, with the calculator's service", () => {
  it("opens a live form: answers start at typical values and every field can be changed", () => {
    stubService(() => reply(200, answer()));
    const form = openForm();
    expect(screen.getByTestId("household-yours").textContent).toContain("Answer a few questions");
    expect(form.textContent).not.toContain(NOT_AVAILABLE_NOTICE);
    expect(salaryBox(form).value).toBe("35000");
    for (const field of form.querySelectorAll(".household-field input, .household-field select")) expect(field.disabled).toBe(false);
    expect(within(form).getByRole("button", { name: /Calculate/ }).disabled).toBe(false);
  });

  it("sends the answers, says it is calculating, then shows current law on the pre-release page", async () => {
    let finish;
    const { bodies } = stubService(() => new Promise((resolve) => (finish = () => resolve(reply(200, answer())))));
    const form = openForm();
    fireEvent.change(salaryBox(form), { target: { value: "42,000" } });
    calculate(form);
    expect(bodies).toHaveLength(1);
    expect(bodies[0].year).toBe(2027);
    expect(bodies[0].household.employment_income).toBe(42000);
    // The pre-release file names no measures: the page takes the calculator's
    expect(bodies[0]).not.toHaveProperty("measures");
    expect(within(form).getByRole("button", { name: /Calculating/ }).disabled).toBe(true);
    await screen.findByText("Calculating your household");
    finish();
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.textContent).toContain("Your household's result, 2027-28"));
    const tiles = [...result.querySelectorAll(".household-result-tile-value")].map((n) => n.textContent);
    // Current law is the calculator's; the rest waits for the measures
    expect(tiles).toEqual(["£30,000", "Placeholder", "Placeholder", "Placeholder", "Placeholder"]);
    expect(result.textContent).toContain(PENDING_MEASURES_TEXT);
    const programmes = within(result).getByTestId("household-programmes");
    expect(programmes.textContent).toContain("Income tax");
    expect(programmes.textContent).toContain("£5,000");
    expect(within(result).getAllByTestId("pending-panel").length).toBeGreaterThan(0);
  });

  it("names a model file's measures, and shows each one's part as it arrives", async () => {
    const { bodies } = stubService((body) =>
      reply(
        200,
        answer(
          body.include.includes("by_measure")
            ? {
                ...MEASURED,
                by_measure: [
                  { id: "alpha", name: "Alpha rise", change: 100 },
                  { id: "beta", name: "Beta payment", change: 45 },
                ],
                interaction: 5,
              }
            : MEASURED,
        ),
      ),
    );
    const form = openForm(MEASURES_FILE);
    calculate(form);
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.querySelector(".household-result-tile-value")?.textContent).toBe("£30,000"));
    expect(bodies[0].measures).toEqual(["alpha", "beta"]);
    const tiles = [...result.querySelectorAll(".household-result-tile-value")].map((n) => n.textContent);
    expect(tiles).toEqual(["£30,000", "£30,150", "+£150", "£30,100", "+£50"]);
    const split = within(result).getByTestId("household-by-measure");
    await waitFor(() => expect(split.textContent).toContain("Alpha rise"));
    expect(bodies[1].include).toEqual(["by_measure"]);
    for (const words of ["+£100", "Beta payment", "+£45", "Together, beyond their sum", "+£5", "All the measures", "+£150"]) {
      expect(split.textContent).toContain(words);
    }
    expect(within(result).getByTestId("household-programmes").textContent).toContain("−£150");
  });

  it("says when the calculator is being updated to the page's measures, and asks again on request", async () => {
    const replies = [reply(409, { detail: { message: "x", expected: [], applied: [] } })];
    const { fetch } = stubService((body) => replies.shift() ?? reply(200, answer(body.include.length ? { ...MEASURED, ...SPLIT } : MEASURED)));
    const form = openForm(MEASURES_FILE);
    calculate(form);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("being updated");
    fireEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("+£150"));
    expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("refuses an answer computed with other measures than the page's", async () => {
    stubService(() => reply(200, answer({ ...MEASURED, measures: [MEASURED.measures[0]] })));
    calculate(openForm(MEASURES_FILE));
    expect((await screen.findByRole("alert")).textContent).toContain("being updated");
  });

  it("sends the landlord chosen as the tenure", async () => {
    const { bodies } = stubService(() => reply(200, answer()));
    const form = openForm();
    const housing = () => form.querySelector('[data-field="housing"]');
    fireEvent.click(within(housing()).getByLabelText("Rent"));
    fireEvent.change(within(form).getByLabelText("Rent from"), { target: { value: "RENT_FROM_COUNCIL" } });
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].household.tenure).toBe("RENT_FROM_COUNCIL");
    // A mortgage, then renting again from a private landlord
    fireEvent.click(within(housing()).getByLabelText("Mortgage"));
    fireEvent.click(within(housing()).getByLabelText("Rent"));
    fireEvent.change(within(form).getByLabelText("Rent from"), { target: { value: "RENT_PRIVATELY" } });
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].household.tenure).toBe("RENT_PRIVATELY");
  });

  it("asks about school or college and about unpaid care as the service reads them", () => {
    stubService(() => reply(200, answer()));
    const form = openForm();
    fireEvent.click(within(form.querySelector('[data-field="children"]')).getByLabelText("2"));
    fireEvent.change(within(form).getByLabelText("Child 2's age"), { target: { value: "17" } });
    const school = within(form).getByRole("radiogroup", { name: "Child 2: at school or college full time" });
    expect(school.textContent).toContain("Not university or other higher education");
    fireEvent.click(form.querySelector('[data-step="benefits"] .household-step-toggle'));
    const carer = within(form).getByRole("radiogroup", { name: "You care for someone, unpaid" });
    expect(carer.textContent).toContain("Not paid care work");
  });

  it("refuses each measure's part from another build than the headline's, then asks for both again", async () => {
    const { fetch } = stubService((body) =>
      reply(200, answer(body.include.length ? { ...MEASURED, ...SPLIT, git_sha: "b".repeat(40) } : { ...MEASURED, git_sha: "a".repeat(40) })),
    );
    calculate(openForm(MEASURES_FILE));
    const split = await screen.findByTestId("household-by-measure");
    await waitFor(() => expect(within(split).getByRole("alert").textContent).toContain("updated while it answered"));
    fireEvent.click(within(split).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(fetch.mock.calls.length).toBeGreaterThanOrEqual(3));
    // The headline is asked for again, not taken from the session cache
    expect(JSON.parse(fetch.mock.calls[2][1].body).include).toEqual([]);
  });

  it("asks to calculate again once a running calculation ends, if the answers change meanwhile", async () => {
    let release;
    stubService(
      () =>
        new Promise((resolve) => {
          release = () => resolve(reply(200, answer()));
        }),
    );
    const form = openForm();
    calculate(form);
    fireEvent.change(salaryBox(form), { target: { value: "41000" } });
    expect(await screen.findByText(/Press Calculate again once this calculation finishes/)).toBeTruthy();
    release();
    expect(await screen.findByText(/Press Calculate to see the new result/)).toBeTruthy();
  });

  it("lets the keyboard reach each scrolling table, and steps an age from its box", async () => {
    stubService(() => reply(200, answer()));
    const form = openForm();
    const ageBox = within(form).getByLabelText("Age");
    const order = [...form.querySelector('[data-field="age"]').querySelectorAll("input, button")];
    expect(order.map((el) => el.getAttribute("aria-label") ?? "box")).toEqual(["box", "Age: less", "Age: more"]);
    expect(order[0]).toBe(ageBox);
    calculate(form);
    const programmes = await screen.findByTestId("household-programmes");
    const region = within(programmes).getByRole("region");
    expect(region.getAttribute("tabindex")).toBe("0");
  });

  it("lists the answers the service refuses", async () => {
    stubService(() => reply(422, { detail: [{ loc: ["body", "household", "monthly_rent"], msg: "Input should be less than or equal to 100000" }] }));
    calculate(openForm());
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Check these answers:");
    expect(alert.textContent).toContain("Rent");
    expect(within(alert).queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("says the calculator is starting up while it asks again, then still starting up", async () => {
    stubService(() => reply(503, null));
    calculate(openForm());
    const alert = await screen.findByRole("alert", {}, { timeout: 3000 });
    expect(alert.textContent).toContain("The calculator is still starting up.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("checks the answers before asking, and says when they change after a result", async () => {
    const { fetch } = stubService(() => reply(200, answer()));
    const form = openForm();
    fireEvent.change(salaryBox(form), { target: { value: "a lot" } });
    expect(form.textContent).toContain("Enter a number");
    expect(within(form).getByRole("button", { name: /Calculate/ }).disabled).toBe(true);
    fireEvent.change(salaryBox(form), { target: { value: "20000" } });
    calculate(form);
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("£30,000"));
    fireEvent.change(salaryBox(form), { target: { value: "21000" } });
    expect(screen.getByText(STALE_TEXT)).toBeTruthy();
    fireEvent.click(within(form).getByRole("button", { name: "Reset answers" }));
    expect(salaryBox(form).value).toBe("35000");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("labels an answer made with placeholder measures (a local preview)", async () => {
    const preview = { ...MEASURED, placeholder: true, measures: MEASURED.measures.map((m) => ({ ...m, placeholder: true })) };
    stubService((body) => reply(200, answer(body.include.length ? { ...preview, ...SPLIT } : preview)));
    calculate(openForm());
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.textContent).toContain(PREVIEW_TEXT));
    expect(result.textContent).toContain("+£150");
  });

  it("sends this year's council tax bill when entered, and says which bill the result started from", async () => {
    const { bodies } = stubService(() =>
      reply(200, answer({ council_tax: { year_label: "2026-27", bill: 1450, basis: "council" } })),
    );
    const form = openForm();
    fireEvent.change(within(form).getByLabelText("Council"), { target: { value: "FIFE" } });
    fireEvent.click(form.querySelector('[data-step="home"] .household-step-toggle'));
    const bill = within(form.querySelector('[data-field="council_tax"]')).getByLabelText("Council tax this year");
    expect(bill.value).toBe("");
    calculate(form);
    expect(bodies[0].household).not.toHaveProperty("council_tax");
    expect(bodies[0].household.local_authority).toBe("FIFE");
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.querySelector(".household-council-tax-note")).toBeTruthy());
    expect(result.querySelector(".household-council-tax-note").textContent).toBe(
      "Council tax: estimated at £1,450 for 2026-27 from Fife's Band D and band D, grown to 2027-28 under current law and with the measures. Enter your bill in the form if it differs.",
    );
    fireEvent.change(bill, { target: { value: "1,600" } });
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].household.council_tax).toBe(1600);
  });

  it("says when an estimated bill has the single person discount taken off", async () => {
    stubService(() =>
      reply(200, answer({ council_tax: { year_label: "2026-27", bill: 1240, basis: "scotland", single_person_discount: 0.25 } })),
    );
    calculate(openForm());
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.querySelector(".household-council-tax-note")).toBeTruthy());
    expect(result.querySelector(".household-council-tax-note").textContent).toContain(
      "from Scotland's average Band D (choose your council for its own) and band D, less the 25% single person discount, grown to 2027-28",
    );
  });

  it("says when an estimate finds the home exempt", async () => {
    stubService(() =>
      reply(
        200,
        answer({ council_tax: { year_label: "2026-27", bill: 0, basis: "scotland", single_person_discount: 0, exempt: true } }),
      ),
    );
    calculate(openForm());
    const result = await screen.findByTestId("your-result");
    await waitFor(() => expect(result.querySelector(".household-council-tax-note")).toBeTruthy());
    expect(result.querySelector(".household-council-tax-note").textContent).toBe(
      "Council tax: none, as a home where everyone is under 18, or 18 or 19 and at school or college, is exempt. Enter your bill in the form if you pay one.",
    );
  });

  it("asks about a partner, each child and rent only when the answers call for them", () => {
    stubService(() => reply(200, answer()));
    const form = openForm();
    expect(within(form).queryByLabelText("Partner's age")).toBeNull();
    fireEvent.click(within(form.querySelector('[data-field="has_partner"]')).getByLabelText("Yes"));
    expect(within(form).getByLabelText("Partner's age")).toBeTruthy();
    fireEvent.click(within(form.querySelector('[data-field="children"]')).getByLabelText("2"));
    expect(within(form).getByLabelText("Child 1's age")).toBeTruthy();
    expect(within(form).getByLabelText("Child 2's age")).toBeTruthy();
    fireEvent.change(within(form).getByLabelText("Child 2's age"), { target: { value: "17" } });
    expect(within(form).getByText("At school or college full time")).toBeTruthy();
    expect(form.querySelector('[data-field="monthly_rent"]')).toBeNull();
    fireEvent.click(within(form.querySelector('[data-field="housing"]')).getByLabelText("Rent"));
    expect(within(form.querySelector('[data-field="monthly_rent"]')).getByLabelText("Rent")).toBeTruthy();
    expect(within(form).getByLabelText("Rent from")).toBeTruthy();
  });
});
