import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../../public/data/results.json";
import { calculatorMeasures } from "../utils/calculatorOnlyMeasures";
import { FORM_GROUPS, NOT_AVAILABLE_NOTICE } from "../components/household/HouseholdForm";
import { HOUSEHOLD_COLUMNS } from "../components/household/householdFigures";
import HouseholdView from "./HouseholdView";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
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
    expect(single.textContent).toContain("£180 a year less than the same household in the rest of the UK");
    expect(pensioner.querySelector(".household-card-figure").textContent).toBe("No change");
    expect(pensioner.textContent).toContain("Against the same household in the rest of the UK: withheld");
    const table = screen.getByTestId("household-table");
    expect(within(table).queryAllByText("Placeholder")).toHaveLength(0);
    expect(within(table).getAllByText("withheld")).toHaveLength(2);
    expect(within(table).getByText("−£180")).toBeTruthy();
  });
});
