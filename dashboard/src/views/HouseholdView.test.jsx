import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import { FORM_GROUPS, NOT_AVAILABLE_NOTICE } from "../components/household/HouseholdForm";
import { clearHouseholdImpactCache, setHouseholdRetryPolicy } from "../components/household/useHouseholdImpact";
import { STALE_TEXT } from "../components/household/YourHouseholdResult";
import { REST_OF_UK_BASIS } from "../components/household/householdApi";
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

  it("has no table of every example, and no text that points to one", () => {
    render(<HouseholdView {...props(MODEL)} />);
    expect(document.querySelector("table")).toBeNull();
    expect(document.body.textContent).not.toMatch(/every example/i);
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

  it("writes a model file's figures with their signs, a null figure as withheld and none as No change", () => {
    const [first, second] = MODEL.households;
    const withheld = { ...second, id: "carer_test", label: "Carer, test", change: null };
    render(<HouseholdView {...props({ ...MODEL, households: [first, second, withheld] })} />);
    const figures = screen.getAllByTestId("household-card").map((card) => card.querySelector(".household-card-figure").textContent);
    expect(figures).toEqual(["+£120 a year", "No change", "withheld"]);
    // The line against the rest of the UK is the result's, not the card's
    expect(document.body.textContent).not.toContain("rest-of-UK");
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
  rest_of_uk_basis: REST_OF_UK_BASIS,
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
    expect(screen.getByTestId("household-yours").textContent).toContain("See how the policies change your income, in about a minute.");
    expect(form.textContent).not.toContain(NOT_AVAILABLE_NOTICE);
    expect(salaryBox(form).value).toBe("35000");
    for (const field of form.querySelectorAll(".household-field input, .household-field select")) expect(field.disabled).toBe(false);
    expect(within(form).getByRole("button", { name: /Calculate/ }).disabled).toBe(false);
  });

  it("sends the answers, and says it is calculating, then shows the result", async () => {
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
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("Your result, 2027-28"));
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

  it("asks again for the band's year only while the calculator is shown", async () => {
    const { bodies } = stubService(() => reply(200, answer()));
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", API);
    setHouseholdRetryPolicy({ delayMs: 1, minAttemptMs: 0 });
    const years = results.meta.years;
    const at = (year, active) => <HouseholdView {...props(results)} year={years.find((y) => y.year === year)} active={active} />;
    const { rerender } = render(at(2027, true));
    fireEvent.click(screen.getByTestId("household-yours"));
    calculate(screen.getByTestId("household-form"));
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("Your result, 2027-28"));
    expect(bodies).toHaveLength(1);
    // Play on another tab: the band moves through the years, the calculator hidden
    for (const year of [2028, 2027, 2028]) rerender(at(year, false));
    expect(bodies).toHaveLength(1);
    // Back on the calculator: one request, for the year shown
    rerender(at(2028, true));
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].year).toBe(2028);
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

  it("steps an age from its box", () => {
    stubService(() => reply(200, answer()));
    const form = openForm();
    const ageBox = within(form).getByLabelText("Age");
    const order = [...form.querySelector('[data-field="age"]').querySelectorAll("input, button")];
    expect(order.map((el) => el.getAttribute("aria-label") ?? "box")).toEqual(["box", "Age: less", "Age: more"]);
    expect(order[0]).toBe(ageBox);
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

  it("sends this year's council tax bill when entered, and the council chosen", async () => {
    const { bodies } = stubService(() => reply(200, answer()));
    const form = openForm();
    fireEvent.change(within(form).getByLabelText("Council"), { target: { value: "FIFE" } });
    fireEvent.click(form.querySelector('[data-step="home"] .household-step-toggle'));
    const bill = within(form.querySelector('[data-field="council_tax"]')).getByLabelText("Council tax this year");
    expect(bill.value).toBe("");
    calculate(form);
    expect(bodies[0].household).not.toHaveProperty("council_tax");
    expect(bodies[0].household.local_authority).toBe("FIFE");
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("Your result, 2027-28"));
    fireEvent.change(bill, { target: { value: "1,600" } });
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].household.council_tax).toBe(1600);
  });

  it("asks whether Council Tax Reduction is awarded, and on Yes for the annual award, which may be left blank", async () => {
    const { bodies } = stubService(() => reply(200, answer()));
    const form = openForm();
    fireEvent.click(form.querySelector('[data-step="home"] .household-step-toggle'));
    const field = form.querySelector('[data-field="claims_council_tax_reduction"]');
    expect(field.textContent).toContain("Has your council awarded your household Council Tax Reduction?");
    // Not awarded until the household says so, and no amount to give
    expect(within(field).getByLabelText("No").checked).toBe(true);
    expect(within(form).queryByLabelText("Your Council Tax Reduction")).toBeNull();
    calculate(form);
    expect(bodies[0].household.claims_council_tax_reduction).toBe(false);
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("Your result, 2027-28"));
    // Yes: an optional award field that starts blank; the award alone is sent
    fireEvent.click(within(field).getByLabelText("Yes"));
    expect(screen.getByText(STALE_TEXT)).toBeTruthy();
    const award = within(form).getByLabelText("Your Council Tax Reduction");
    expect(award.value).toBe("");
    expect(form.querySelector('[data-field="council_tax_reduction_award"]').textContent).toContain("Optional: the annual award on your council tax bill.");
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(bodies[1].household.council_tax_reduction_awarded).toBe(true);
    expect(bodies[1].household).not.toHaveProperty("council_tax_reduction_award");
    // The award from the bill, sent as given
    fireEvent.change(award, { target: { value: "1250" } });
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(3));
    expect(bodies[2].household).toMatchObject({ council_tax_reduction_awarded: true, council_tax_reduction_award: 1250 });
  });

  it("warns under the award, without stopping Calculate, when it is more than the bill entered", async () => {
    const { bodies } = stubService(() => reply(200, answer()));
    const form = openForm();
    fireEvent.click(form.querySelector('[data-step="home"] .household-step-toggle'));
    fireEvent.change(within(form).getByLabelText("Council tax this year"), { target: { value: "0" } });
    fireEvent.click(within(form.querySelector('[data-field="claims_council_tax_reduction"]')).getByLabelText("Yes"));
    const award = within(form).getByLabelText("Your Council Tax Reduction");
    fireEvent.change(award, { target: { value: "900" } });
    const field = form.querySelector('[data-field="council_tax_reduction_award"]');
    expect(field.querySelector(".field-warning").textContent).toContain("This is more than the council tax bill you entered (£0)");
    expect(award.getAttribute("aria-describedby")).toContain("-warning");
    calculate(form);
    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0].household).toMatchObject({ council_tax: 0, council_tax_reduction_award: 900 });
    // Within the bill: no warning
    fireEvent.change(within(form).getByLabelText("Council tax this year"), { target: { value: "1727.31" } });
    expect(field.querySelector(".field-warning")).toBeNull();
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
