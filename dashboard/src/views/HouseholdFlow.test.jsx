import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import { clearHouseholdImpactCache, setHouseholdRetryPolicy } from "../components/household/useHouseholdImpact";
import { REST_OF_UK_BASIS } from "../components/household/householdApi";
import { resetPageScroll } from "../utils/pageScroll";
import HouseholdView from "./HouseholdView";

// The Household calculator's flow, as the Autumn Budget 2026 dashboard's
// (its personal/SingleYear.test.jsx): what each press opens, closes, folds
// and brings into view. Synthetic figures only, never model output.
const API = "http://api.test/api/household-impact";
const household = (id, label, change) => ({
  id,
  label,
  short: label.split(",")[0],
  year: 2027,
  baseline_net_income: 20000,
  reform_net_income: 20000 + change,
  change,
  rest_of_uk_net_income: 20300,
  scotland_minus_rest_of_uk: change - 300,
});
const MODEL = {
  ...results,
  meta: { ...results.meta, placeholder: false, status: "published" },
  measures: [{ id: "alpha", name: "Alpha rise", calculator: true, status: "published", budgetary_impact: [], first_year: null }],
  households: [household("single_test", "Single, earning £25,000", 120), household("pensioner_test", "Pensioner, on the State Pension", 0)],
};
const ANSWER = {
  year: 2027,
  year_label: "2027-28",
  placeholder: false,
  measures: [{ id: "alpha", name: "Alpha rise", placeholder: false }],
  figures: { baseline_net_income: 30000, reform_net_income: 30088, change: 88, rest_of_uk_net_income: 30100, scotland_minus_rest_of_uk: -12 },
  programmes: [],
  rest_of_uk_basis: REST_OF_UK_BASIS,
  engine: { policyengine: results.meta.policyengine, policyengine_uk: results.meta.policyengine_uk },
};

// Every element's place on the screen, but the title band's
let place;
let scrollTo;

beforeEach(() => {
  resetPageScroll();
  place = { top: 1500, bottom: 1900, height: 400 };
  scrollTo = vi.fn();
  window.scrollTo = scrollTo;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function rect() {
    return this.classList.contains("title-row") ? { top: 0, bottom: 64, height: 64 } : place;
  });
  motion(false);
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  clearHouseholdImpactCache();
});

const motion = (reduce) =>
  vi.stubGlobal("matchMedia", (query) => ({ matches: reduce && query.includes("reduce"), addEventListener() {}, removeEventListener() {} }));

/** Draw the view under the title band, with the calculator's service unless `live` is false. */
function open(data = MODEL, { live = true } = {}) {
  if (live) vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", API);
  setHouseholdRetryPolicy({ delayMs: 1, minAttemptMs: 0 });
  render(
    <>
      <div className="title-row" />
      <HouseholdView data={data} years={data.meta.years} placeholder={Boolean(data.meta.placeholder)} onOpenTab={() => {}} />
    </>,
  );
}

/** fetch answering with `respond()`. */
const serve = (respond = () => ANSWER) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, headers: new Headers(), json: async () => respond() })));

const card = (name) => screen.getByRole("button", { name });
const chip = (name) => screen.getByRole("option", { name });
const banner = () => screen.getByTestId("household-yours");
const form = () => screen.getByTestId("household-form");
const formOpen = () => document.querySelector(".household-form-panel")?.dataset.open === "true";
const calculate = () => fireEvent.click(within(form()).getByRole("button", { name: /Calculate/ }));
const example = () => screen.queryByTestId("household-result");
// A scroll's own settling re-check is instant, so the smooth ones are those asked
const smooth = () => scrollTo.mock.calls.map(([options]) => options).filter((options) => options.behavior === "smooth");
// Below the band (64) with the page's gap (16)
const BELOW = 1500 - 64 - 16;
const settled = (ms = 120) => act(() => new Promise((resolve) => setTimeout(resolve, ms)));

describe("choosing an example", () => {
  it("folds the cards into chips and shows its result, and another's when another chip is chosen", () => {
    open();
    expect(screen.queryByRole("listbox")).toBeNull();
    fireEvent.click(card("Single, earning £25,000"));
    expect(screen.getByRole("listbox", { name: "Households" })).toBeTruthy();
    expect(chip(/^Single/).getAttribute("aria-selected")).toBe("true");
    expect(example().textContent).toContain("Single, earning £25,000");
    fireEvent.click(chip(/^Pensioner/));
    expect(chip(/^Pensioner/).getAttribute("aria-selected")).toBe("true");
    expect(example().textContent).toContain("Pensioner, on the State Pension");
    // Chosen again, its result stays
    fireEvent.click(chip(/^Pensioner/));
    expect(example().textContent).toContain("Pensioner, on the State Pension");
  });

  it("closes the form, scrolls its result into view below the bars and moves focus to it, each time", async () => {
    open();
    fireEvent.click(banner());
    expect(formOpen()).toBe(true);
    await waitFor(() => expect(smooth().length).toBeGreaterThan(0));
    scrollTo.mockClear();
    fireEvent.click(chip(/^Single/));
    expect(formOpen()).toBe(false);
    await waitFor(() => expect(smooth()).toHaveLength(1));
    expect(smooth()[0]).toEqual({ top: BELOW, behavior: "smooth" });
    expect(document.activeElement).toBe(example());
    // Every example, and the chosen one again
    for (const name of [/^Pensioner/, /^Pensioner/]) {
      scrollTo.mockClear();
      fireEvent.click(chip(name));
      await waitFor(() => expect(smooth()).toHaveLength(1));
      expect(smooth()[0]).toEqual({ top: BELOW, behavior: "smooth" });
    }
  });

  it("asks the scroll again while the page changes height, so it is not cut short", async () => {
    let height = 2000;
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockImplementation(() => height);
    open();
    fireEvent.click(card("Single, earning £25,000"));
    await waitFor(() => expect(smooth()).toHaveLength(1));
    height = 3200;
    await waitFor(() => expect(smooth()).toHaveLength(2));
    expect(smooth()[1]).toEqual({ top: BELOW, behavior: "smooth" });
  });

  it("does not scroll when its result already starts in the top third of the screen, and is instant with reduced motion", async () => {
    place = { top: 140, bottom: 540, height: 400 };
    open();
    fireEvent.click(card("Single, earning £25,000"));
    await waitFor(() => expect(document.activeElement).toBe(example()));
    expect(scrollTo).not.toHaveBeenCalled();
    // Lower down, with reduced motion: an instant scroll
    place = { top: 1500, bottom: 1900, height: 400 };
    motion(true);
    fireEvent.click(chip(/^Pensioner/));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(scrollTo.mock.calls[0][0]).toEqual({ top: BELOW, behavior: "auto" });
  });
});

describe("Enter your own household", () => {
  it("opens the form, scrolls the page to its top below the bars and puts the focus in its first box", async () => {
    open();
    fireEvent.click(banner());
    expect(formOpen()).toBe(true);
    expect(banner().getAttribute("aria-controls")).toBe("household-form-panel");
    // The cards have folded, Your household the chosen chip
    expect(chip(/^Your household/).getAttribute("aria-selected")).toBe("true");
    await waitFor(() => expect(smooth()).toHaveLength(1));
    expect(smooth()[0]).toEqual({ top: BELOW, behavior: "smooth" });
    expect(document.activeElement).toBe(within(form()).getByLabelText("Age"));
  });

  it("scrolls at once with reduced motion", async () => {
    motion(true);
    open();
    fireEvent.click(banner());
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(scrollTo.mock.calls[0][0]).toEqual({ top: BELOW, behavior: "auto" });
  });

  it("closes the form when pressed again, without scrolling, and the cards unfold", async () => {
    open();
    fireEvent.click(banner());
    await waitFor(() => expect(smooth()).toHaveLength(1));
    fireEvent.click(chip(/^Your household/));
    expect(formOpen()).toBe(false);
    scrollTo.mockClear();
    await settled();
    expect(smooth()).toHaveLength(0);
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(banner().getAttribute("aria-pressed")).toBe("false");
    expect(banner().hasAttribute("aria-controls")).toBe(false);
    // The focus, on the chip that folded away, is back on the banner
    act(() => banner().focus());
    fireEvent.click(banner());
    act(() => chip(/^Your household/).focus());
    fireEvent.click(chip(/^Your household/));
    expect(document.activeElement).toBe(banner());
  });

  it("opens the questions as a preview with no calculator, the focus on the first control it has", async () => {
    open(MODEL, { live: false });
    expect(banner().textContent).toContain("See the questions");
    fireEvent.click(banner());
    await waitFor(() => expect(smooth()).toHaveLength(1));
    expect(document.activeElement).toBe(form().querySelector(".household-step-toggle"));
    expect(banner().textContent).toContain("Hide the questions");
  });

  it("puts an example's result away, and the form away when an example is chosen", () => {
    open();
    fireEvent.click(card("Single, earning £25,000"));
    expect(example()).toBeTruthy();
    fireEvent.click(chip(/^Your household/));
    expect(example()).toBeNull();
    expect(formOpen()).toBe(true);
    expect(chip(/^Single/).getAttribute("aria-selected")).toBe("false");
  });
});

describe("Calculate", () => {
  it("scrolls to the result as an example does, with the form still open, and moves a lost focus to it", async () => {
    let finish;
    vi.stubGlobal("fetch", vi.fn(() => new Promise((resolve) => (finish = () => resolve({ ok: true, status: 200, headers: new Headers(), json: async () => ANSWER })))));
    open();
    fireEvent.click(banner());
    await waitFor(() => expect(smooth()).toHaveLength(1));
    scrollTo.mockClear();
    act(() => document.activeElement.blur());
    calculate();
    const result = screen.getByTestId("your-result");
    await waitFor(() => expect(smooth()).toHaveLength(1));
    expect(smooth()[0]).toEqual({ top: BELOW, behavior: "smooth" });
    expect(document.activeElement).toBe(result);
    expect(formOpen()).toBe(true);
    finish();
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("+£88"));
  });

  it("leaves the focus where it is when it is not lost (Enter in a box)", async () => {
    serve();
    open();
    fireEvent.click(banner());
    await waitFor(() => expect(document.activeElement).toBe(within(form()).getByLabelText("Age")));
    scrollTo.mockClear();
    fireEvent.submit(form());
    await waitFor(() => expect(smooth().length).toBeGreaterThan(0));
    expect(document.activeElement).toBe(within(form()).getByLabelText("Age"));
  });

  it("puts your result on the banner and the chip, keeps it while an example is shown, and drops it once the answers change", async () => {
    serve();
    open();
    fireEvent.click(banner());
    calculate();
    await waitFor(() => expect(chip(/^Your household/).textContent).toBe("Your household+£88"));
    expect(banner().querySelector(".household-yours-result").textContent).toBe("Your result+£88 a year");
    // Closing the form keeps the result, and offers to change the answers
    fireEvent.click(chip(/^Your household/));
    expect(formOpen()).toBe(false);
    expect(screen.getByTestId("your-result")).toBeTruthy();
    expect(banner().textContent).toContain("Change your answers");
    expect(chip(/^Your household/).getAttribute("aria-selected")).toBe("true");
    // One household at a time: an example's result takes its place
    fireEvent.click(chip(/^Single/));
    expect(screen.queryByTestId("your-result")).toBeNull();
    expect(chip(/^Your household/).textContent).toBe("Your household+£88");
    // Back to it: the form, and the result still there
    fireEvent.click(chip(/^Your household/));
    expect(example()).toBeNull();
    expect(screen.getByTestId("your-result").textContent).toContain("+£88");
    // A changed answer drops the figure
    fireEvent.change(within(form()).getByLabelText("Salary"), { target: { value: "41000" } });
    expect(chip(/^Your household/).textContent).toBe("Your household · enter your own");
    expect(banner().querySelector(".household-yours-result")).toBeNull();
  });

  it("shows no change on the pre-release page, where the calculator gives current law only", async () => {
    serve(() => ({ ...ANSWER, measures: [], figures: { ...ANSWER.figures, reform_net_income: 30000, change: 0 } }));
    open(results);
    fireEvent.click(banner());
    calculate();
    await waitFor(() => expect(screen.getByTestId("your-result").textContent).toContain("£30,000"));
    expect(chip(/^Your household/).textContent).toBe("Your household · enter your own");
  });
});
