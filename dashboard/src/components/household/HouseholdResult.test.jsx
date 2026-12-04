// An example household's result: the Autumn Budget 2026 dashboard's layout
// (personal/SingleYear.test.jsx there), from the example's row of
// results.json. The table and the earnings charts are tested with their own
// components; here only what they are given.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { NOT_AVAILABLE, PENDING as PENDING_LINE } from "../NotAvailable";
import { DATA, DETAIL_KEYS, EXAMPLE, MEASURES, OLDER, reducedMotion, without } from "../../test/householdResultFixture";
import templateResults from "../../test/templateResults.json";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";
import HouseholdResult from "./HouseholdResult";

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
  given.table = null;
  given.earnings = null;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const catalogue = buildMeasureCatalogue(MEASURES);
function show(household = EXAMPLE, { data = DATA, placeholder = false, ...props } = {}) {
  const ui = (row) => (
    <MeasureCatalogueProvider catalogue={catalogue}>
      <HouseholdResult household={row} data={data} placeholder={placeholder} {...props} />
    </MeasureCatalogueProvider>
  );
  const { rerender } = render(ui(household));
  return { result: screen.getByTestId("household-result"), choose: (row) => rerender(ui(row)) };
}
const card = () => screen.getByTestId("result-card");
const tile = (id) => {
  const node = card().querySelector(`[data-tile="${id}"]`);
  const text = (part) => node.querySelector(`.forecast-tile-${part}`).textContent;
  return { name: text("name"), value: text("value"), caption: text("sub"), line: text("meaning"), node };
};
const steps = () =>
  [...card().querySelectorAll(".waterfall-row")].map((row) => [row.querySelector(".waterfall-name").textContent, row.querySelector(".waterfall-value").textContent]);
const openAbout = () => {
  fireEvent.click(within(card()).getByRole("button", { name: "About this result" }));
  return card().querySelector(".result-about");
};

describe("An example household's result", () => {
  it("has the sections in order: the result, where you sit, the table, across earnings", () => {
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { result } = show();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Your result, 2027-28", "Where you sit", "Across earnings"]);
    const order = ["result-card", "where-you-sit", "programme-table", "across-earnings"].map((id) => within(result).getByTestId(id));
    for (let i = 1; i < order.length; i += 1) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(result.textContent).toContain("Single adult, test: how the policies change your net income, policy by policy.");
    // Nothing is asked of the calculator's service
    expect(fetch).not.toHaveBeenCalled();
    expect(within(result).queryAllByTestId("not-available")).toHaveLength(0);
    expect(within(result).queryAllByTestId("pending-panel")).toHaveLength(0);
  });

  it("shows the change, its share, the percentile and the rest-of-UK gap in four tiles", () => {
    show();
    expect(card().className).toContain("is-gain");
    expect([...card().querySelectorAll(".forecast-tile-name")].slice(0, 4).map((n) => n.textContent)).toEqual([
      "Your change",
      "Share of your income",
      "Income percentile",
      "Against the rest of the UK",
    ]);
    expect(tile("change")).toMatchObject({ value: "+£108", caption: "a year, with the policies", line: "In 2027-28, with 4 policies" });
    // £108 of £20,455.60; the fifth tenth's average, from the measures' cells
    expect(tile("share")).toMatchObject({ value: "+0.53%", caption: "of your household's net income", line: "Average for your income tenth: +0.15%" });
    expect(tile("percentile")).toMatchObject({ value: "43rd", caption: "Among people in Scotland, with the policies", line: "No change from the policies" });
    expect(tile("rest-of-uk")).toMatchObject({
      value: "+£45",
      caption: "a year: more net income than the same household under the rest of the UK's rules",
      line: "Under England's rules, which most of the rest of the UK lives under: its income tax and benefits in place of Scotland's. Your council tax and Council Tax Reduction stay as they are.",
    });
    // The figure once, for copying and screen readers alike
    expect(card().querySelector(".result-tiles").textContent.match(/£108/g)).toHaveLength(1);
    // The figures in their colours: a gain teal
    expect(tile("rest-of-uk").node.querySelector(".result-gap-value").className).toContain("is-gain");
  });

  it.each([
    [-180.2, "−£180", "a year: less net income than the same household under the rest of the UK's rules", "is-loss"],
    [0.3, "£0", "a year: the same net income as the same household under the rest of the UK's rules", "is-none"],
  ])("words a rest-of-UK gap of %s", (gap, value, caption, tone) => {
    show({ ...EXAMPLE, scotland_minus_rest_of_uk: gap });
    expect(tile("rest-of-uk")).toMatchObject({ value, caption });
    expect(tile("rest-of-uk").node.querySelector(".result-gap-value").className).toContain(tone);
  });

  it("says a percentile that moves, up or down, also off the published range", () => {
    show({ ...EXAMPLE, reform_net_income: 21255.6, change: 800 });
    expect(tile("percentile")).toMatchObject({ value: "44th", line: "Up from 43rd under current law" });
    cleanup();
    show({ ...EXAMPLE, reform_net_income: 1000, change: -19455.6 });
    expect(card().className).toContain("is-loss");
    expect(tile("percentile")).toMatchObject({ value: "Bottom 1%", line: "Down from 43rd under current law" });
  });

  it("counts the change up from zero, unless the reader asks for less motion", async () => {
    vi.stubGlobal("matchMedia", (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} }));
    show();
    const value = card().querySelector(".result-change-value");
    expect(value.textContent).toBe("£0");
    expect(value.getAttribute("aria-busy")).toBe("true");
    await waitFor(() => expect(value.textContent).toBe("+£108"));
    expect(value.getAttribute("aria-busy")).toBeNull();
  });

  it("links the number of policies to the waterfall, which steps through them", () => {
    show();
    const link = within(card()).getByRole("link", { name: "4 policies" });
    expect(document.querySelector(link.getAttribute("href"))).toBe(screen.getByTestId("household-by-measure"));
    expect(steps()).toEqual([
      ["Current law", "£20,456"],
      ["Alpha rise", "+£62"],
      ["Beta freeze", "+£45"],
      ["Interaction between policies", "+£1"],
      ["With the policies", "£20,564"],
    ]);
  });

  it("says what it is based on, what has no effect, and its notes, under About this result", () => {
    show();
    expect(card().querySelector(".result-about")).toBeNull();
    const about = openAbout();
    expect([...about.querySelectorAll(".info-heading")].map((h) => h.textContent)).toEqual(["Based on", "No effect on you", "Notes"]);
    expect([...about.querySelectorAll(".result-foot-item")].map((row) => row.textContent)).toEqual(["Earnings in 2027-28£25,000", "Council tax in 2026-27£1,100 · band C"]);
    // The council tax facts, in the value's tip
    expect(within(about).getByRole("button", { name: /Estimated from Scotland's average Band D and band C, less the 25% single person discount, grown to 2027-28/ })).toBeTruthy();
    expect([...about.querySelectorAll(".result-no-effect-chip")].map((chip) => chip.textContent)).toEqual(["Gamma payment"]);
    expect([...about.querySelectorAll(".result-card-notes li")].map((li) => li.textContent)).toEqual([
      "The bars start at £20,200 so the changes are visible.",
      "Less than £1 a year: Delta allowance.",
    ]);
  });

  it("says what a policy with no effect does, where nothing says why", () => {
    show();
    const chip = within(openAbout()).getByText("Gamma payment");
    fireEvent.focus(within(chip).getByRole("button", { name: "What Gamma payment does" }));
    expect(screen.getByRole("tooltip").textContent).toBe("Gamma.");
  });

  it("says why a policy that moves amounts has no effect: they cancel out", () => {
    const by_measure = EXAMPLE.by_measure.map((row) =>
      row.id === "gamma"
        ? {
            ...row,
            programmes: [
              { id: "council_tax", label: "Council tax", group: "tax", change: -47.91 },
              { id: "council_tax_benefit", label: "Council Tax Benefit", group: "benefit", change: -47.91 },
            ],
          }
        : row,
    );
    show({ ...EXAMPLE, by_measure });
    const chip = within(openAbout()).getByText("Gamma payment");
    fireEvent.focus(within(chip).getByRole("button", { name: "Why Gamma payment has no effect" }));
    expect(screen.getByRole("tooltip").textContent).toBe(
      "Council tax falls by £48 and Council Tax Reduction falls by £48, so your net income does not change.",
    );
  });

  it("has a caveat when most of the change comes from an estimated council tax bill", () => {
    const by_measure = [{ ...EXAMPLE.by_measure[0], change: 20 }, { ...EXAMPLE.by_measure[1], change: 86.5 }, ...EXAMPLE.by_measure.slice(2)];
    show({ ...EXAMPLE, by_measure });
    expect(openAbout().textContent).toContain("CaveatsMost of the change comes from an estimated council tax bill.");
  });

  it("gives the table and the earnings charts what they draw", () => {
    show();
    expect(given.table).toMatchObject({
      totals: { before: 20456, after: 20564, change: 108 },
      splitStatus: "ready",
      yearLabel: "2027-28",
      example: { id: "single_test", label: "Single adult, test" },
    });
    expect(given.table.answer.programmes).toHaveLength(4);
    expect(given.table.rows.all.map((row) => row.id)).toEqual(["alpha", "beta", "delta", "interaction"]);
    // The catalogue's measures, with their colours
    expect(given.table.measures).toBe(catalogue.measures);
    expect(given.earnings).toMatchObject({ salary: 25000, yearLabel: "2027-28", name: "single_test" });
    expect(given.earnings.sweep.points).toHaveLength(31);
  });

  it("links Across earnings to the income tax curve on Scotland and rest of UK", () => {
    const onOpenTab = vi.fn();
    show(EXAMPLE, { onOpenTab });
    fireEvent.click(screen.getByRole("link", { name: /income tax at each level of earnings/ }));
    expect(onOpenTab).toHaveBeenCalledWith("dashboard", "ruk");
  });

  it("shows the chosen example's own result, and another's when another is chosen", () => {
    const { result, choose } = show();
    choose({ ...EXAMPLE, id: "couple_test", label: "Couple, test", reform_net_income: 20375.6, change: -80, people: { adults: 2, child_ages: [] } });
    expect(result.textContent).toContain("Couple, test: how the policies change");
    expect(tile("change").value).toBe("−£80");
    // Two adults: an adjusted income of £20,375.60, the 26th of the curve
    expect(tile("percentile").value).toBe("26th");
    expect(given.table.example).toEqual({ id: "couple_test", label: "Couple, test" });
  });

  it("with no measure in the calculator says so, and draws the rest under current law", () => {
    show({ ...EXAMPLE, reform_net_income: 20455.6, change: 0, measures: [], by_measure: [], interaction: 0 });
    expect(tile("change")).toMatchObject({ value: "No change", line: "No policy in this analysis applies in the household calculator" });
    expect(card().querySelector(".waterfall-no-change").textContent).toBe("No change to your net income in 2027-28.");
    expect(screen.getByTestId("programme-table")).toBeTruthy();
    expect(screen.getByTestId("across-earnings")).toBeTruthy();
  });
});

describe("A result on the pre-release file", () => {
  it("says each part is shown once the measures are run, and never 0 or a blank", () => {
    const [household] = templateResults.households;
    const { result } = show(household, { data: templateResults, placeholder: true });
    expect(result.textContent).toContain(household.label);
    expect(["change", "share", "percentile", "rest-of-uk"].map((id) => tile(id).value)).toEqual(["Placeholder", "—", "—", "Placeholder"]);
    for (const id of ["change", "share", "percentile"]) expect(tile(id).line).toBe("Shown once the measures are run");
    // The waterfall, both Where you sit cards, the table and both earnings cards
    const panels = within(result).getAllByTestId("pending-panel");
    expect(panels).toHaveLength(6);
    for (const panel of panels) expect(panel.textContent).toBe(PENDING_LINE);
    expect(within(result).queryAllByTestId("not-available")).toHaveLength(0);
    expect(given).toEqual({ table: null, earnings: null });
    expect(result.textContent).not.toMatch(/£0\b|No change/);
    // Nothing to say about it yet
    expect(within(result).queryByRole("button", { name: "About this result" })).toBeNull();
  });
});

describe("A result from an older file", () => {
  it("keeps the headline and each policy's part, and says the rest is not available", () => {
    const { result } = show(OLDER, { data: without(DATA, ["income_distribution"]) });
    expect(tile("change").value).toBe("+£108");
    expect(tile("share")).toMatchObject({ value: "+0.53%", line: "Average for your income tenth: not available yet" });
    expect(tile("percentile")).toMatchObject({ value: "—", caption: "Not available yet", line: "The income distribution in Scotland is not available yet." });
    expect(tile("rest-of-uk").value).toBe("+£45");
    expect(steps().map(([name]) => name)).toEqual(["Current law", "Alpha rise", "Beta freeze", "Interaction between policies", "With the policies"]);
    // Both Where you sit cards, the table and both earnings cards
    const panels = within(result).getAllByTestId("not-available");
    expect(panels).toHaveLength(5);
    for (const panel of panels) expect(panel.textContent).toBe(NOT_AVAILABLE);
    expect(given).toEqual({ table: null, earnings: null });
  });

  it("with the five figures alone shows one step for all the policies", () => {
    const { result } = show(without(EXAMPLE, DETAIL_KEYS));
    expect(steps()).toEqual([
      ["Current law", "£20,456"],
      ["All the policies", "+£108"],
      ["With the policies", "£20,564"],
    ]);
    expect(card().textContent).toContain("Each policy's part is not available for this analysis yet.");
    // How many policies is not in the file either
    expect(tile("change").line).toBe("In 2027-28");
    expect(within(result).getAllByTestId("not-available")).toHaveLength(5);
    // Who lives there is not in the file
    expect(tile("percentile").line).toBe("Who lives in this household is not known.");
  });

  it("without each measure's amounts still gives the table its split", () => {
    show({ ...EXAMPLE, by_measure: OLDER.by_measure });
    expect(given.table.splitStatus).toBe("ready");
    expect(given.table.answer.byPolicy.measures[0].programmes).toBeNull();
  });

  it("without the split tells the table so", () => {
    show(without(EXAMPLE, ["by_measure"]));
    expect(given.table).toMatchObject({ rows: null, splitStatus: "error" });
  });
});

describe("A result with parts missing", () => {
  it("shows a part held as null as waiting for the run", () => {
    const { result } = show({ ...EXAMPLE, programmes: null, by_measure: null, interaction: null, sweep: null });
    expect(within(result).getAllByTestId("pending-panel")).toHaveLength(3);
    expect(tile("change").value).toBe("+£108");
    expect(card().textContent).toContain("Each policy's part is shown once the measures are run.");
  });

  it("with a withheld figure says withheld, never 0 or a blank", () => {
    const { result } = show({ ...EXAMPLE, change: null });
    expect(tile("change").value).toBe("withheld");
    expect(tile("share").value).toBe("—");
    expect(tile("percentile").value).toBe("—");
    expect(tile("rest-of-uk").value).toBe("+£45");
    expect(card().querySelector(".waterfall-row")).toBeNull();
    expect(result.textContent).not.toMatch(/NaN|No change/);
    cleanup();
    show({ ...EXAMPLE, scotland_minus_rest_of_uk: null });
    expect(tile("rest-of-uk").value).toBe("withheld");
    expect(tile("change").value).toBe("+£108");
  });

  it("with no income under current law gives no share of it", () => {
    show({ ...EXAMPLE, baseline_net_income: -50, reform_net_income: 58, change: 108 });
    expect(tile("share").value).toBe("Not available");
  });
});
