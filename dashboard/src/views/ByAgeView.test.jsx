import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ByAgeView from "./ByAgeView";
import Dashboard from "../components/Dashboard";
import { NOT_AVAILABLE, PENDING } from "../components/NotAvailable";
import { SegmentTooltip } from "../components/ChartTooltip";
import { TrendTooltip } from "../components/age/AgeTrendCard";
import { AGE_BANDS, ALL_BAND, agedLabel, agePoints, poundsText, trendPoints, trendSeries } from "../components/age/ageData";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";
import results from "../test/templateResults.json";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

// Synthetic measures and rows in the contract's shape ({measure_id, year,
// age_band, avg_change_gbp, survey_households, withheld?}): illustrative
// values, not model figures.
const REASON = "fewer than 3 survey households";
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const costs = (...values) => values.map((value_bn, i) => ({ year: YEARS[i].year, value_bn, survey_households: "30+" }));
const catalogue = buildMeasureCatalogue([
  { id: "tax", name: "Tax change", description: "Tax change", topic: "income_tax", budgetary_impact: costs(0.3, 0.35) },
  { id: "payment", name: "Payment raised", description: "Payment raised", topic: "social_security", budgetary_impact: costs(-0.2, -0.2) },
  { id: "narrow", name: "Narrow relief", description: "Narrow relief", topic: "social_security", budgetary_impact: costs(-0.01, -0.01) },
  // Starts in 2028-29: no rows by age before then
  { id: "late", name: "Later measure", description: "Later measure", topic: "other", first_year: 2028, budgetary_impact: [{ year: 2028, value_bn: -0.02, survey_households: "30+" }] },
]);
const BAND_KEYS = [...AGE_BANDS.map((band) => band.key), ALL_BAND];
/** A measure's rows for a year: `values` in the bands' order, then all ages; null is a withheld cell. */
const measureRows = (id, year, values) =>
  BAND_KEYS.map((age_band, i) =>
    values[i] === null
      ? { measure_id: id, year, age_band, avg_change_gbp: null, survey_households: null, withheld: REASON }
      : { measure_id: id, year, age_band, avg_change_gbp: values[i], survey_households: "30+" },
  );
const AGE_IMPACT = [
  ...measureRows("tax", 2027, [-20, -10, -60, -80, -70, -30, -50]),
  ...measureRows("tax", 2028, [-30, -15, -90, -120, -105, -45, -75]),
  ...measureRows("payment", 2027, [120, 40, 90, 60, 5, 2, 50]),
  ...measureRows("payment", 2028, [130, 45, 95, 65, 6, 2, 55]),
  // Withheld for 16 to 24 and 65 and over in 2027-28
  ...measureRows("narrow", 2027, [3, null, 3, 3, 3, null, 1.5]),
  ...measureRows("narrow", 2028, [4, 4, 4, 4, 4, 4, 2]),
  ...measureRows("late", 2028, [6, 6, 6, 6, 6, 6, 6]),
];

function renderView({ data = { age_impact: AGE_IMPACT }, selected = catalogue.displayable, year = YEARS[0], years = YEARS } = {}) {
  return render(
    <MeasureCatalogueProvider catalogue={catalogue}>
      <ByAgeView data={data} selected={selected} selectedIds={selected.map((m) => m.id)} year={year} years={years} />
    </MeasureCatalogueProvider>,
  );
}
const only = (...ids) => catalogue.displayable.filter((m) => ids.includes(m.id));
const card = (id) => screen.getByTestId(id);
const tickTexts = (root, selector) => [...root.querySelectorAll(selector)].map((tick) => tick.querySelector("text").textContent);
/** A group's options in a card's Options, opening the pill if it is shut (a pick shuts it a moment later). */
function optionsOf(root, group) {
  const pill = within(root).getByRole("button", { name: /^Options:/ });
  if (pill.getAttribute("aria-expanded") !== "true") fireEvent.click(pill);
  return within(within(root).getByRole("radiogroup", { name: group })).getAllByRole("radio");
}
/** Choose an option in a card's Options. */
const choose = (root, group, option) => fireEvent.click(optionsOf(root, group).find((radio) => radio.textContent === option));

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=age"));
afterEach(cleanup);

describe("By age: the table's states", () => {
  it("says each card is not available when the file has no results by age", () => {
    renderView({ data: {} });
    expect(screen.getAllByTestId("placeholder-card")).toHaveLength(3);
    expect(screen.getAllByText(NOT_AVAILABLE)).toHaveLength(3);
    expect(screen.queryByText(PENDING)).toBeNull();
    expect(document.querySelector(".recharts-surface")).toBeNull();
  });

  it("says each card is shown once the model has run when the table is empty", () => {
    renderView({ data: { age_impact: [] } });
    expect(screen.getAllByText(PENDING)).toHaveLength(3);
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull();
    // The titles stay, with the year where it applies
    expect(document.body.textContent).toContain("Average change by age, 2027-28");
    expect(document.body.textContent).toContain("Change by year, 2027-28 to 2028-29");
    expect(document.body.textContent).toContain("Effect of each policy, 2027-28");
  });

  it("draws the three cards once the table has rows, each with its downloads and About this chart", () => {
    renderView();
    expect(screen.queryByText(NOT_AVAILABLE)).toBeNull();
    expect(screen.queryByText(PENDING)).toBeNull();
    for (const id of ["age-change-card", "age-trend-card", "age-policies-card"]) {
      const root = card(id);
      expect(within(root).getByRole("button", { name: /Download/ }).disabled).toBe(false);
      // About this chart: what it shows, how it is calculated, and the two caveats
      fireEvent.click(within(root).getByRole("button", { name: "About this chart" }));
      expect(root.textContent).toContain("Each person takes the change in the net income of the household they live in");
      expect(root.textContent).toContain("A figure that rests on too few survey households is withheld");
      expect(root.textContent).toContain("do not add up to the cost of the policies");
      expect(root.textContent).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]/);
    }
    expect(card("age-change-card").querySelector(".recharts-surface")).toBeTruthy();
    expect(card("age-trend-card").querySelector(".recharts-surface")).toBeTruthy();
    expect(within(card("age-policies-card")).getByTestId("age-policy-rows")).toBeTruthy();
  });

  it("leaves a year's cards pending when the table has no rows for that year", () => {
    renderView({ selected: only("tax"), year: { year: 2029, label: "2029-30" }, years: [...YEARS, { year: 2029, label: "2029-30" }] });
    expect(within(card("age-change-card")).getByText(PENDING)).toBeTruthy();
    expect(within(card("age-policies-card")).getByText(PENDING)).toBeTruthy();
    // Change by year still draws the years the table covers, and no others
    const trend = card("age-trend-card");
    expect(trend.textContent).toContain("Change by year, 2027-28 to 2028-29");
    expect(tickTexts(trend, ".age-year-tick")).toEqual(["2027-28", "2028-29"]);
  });
});

describe("By age: average change by age", () => {
  it("has a bar per age band, its title's year, and one sentence from the figures", () => {
    renderView({ selected: only("tax", "payment") });
    const root = card("age-change-card");
    expect(root.textContent).toContain("Average change by age, 2027-28");
    expect(root.querySelector(".chart-description").textContent).toBe(
      "On average, household income rises by about £100 a year for under-16s and falls by about £28 a year for people aged 65 and over.",
    );
    expect(tickTexts(root, ".age-tick")).toEqual(AGE_BANDS.map((band) => band.label));
    expect(within(root).queryByTestId("age-left-out-note")).toBeNull();
    expect(within(root).queryByTestId("age-withheld-note")).toBeNull();
  });

  it("follows the year and the selection", () => {
    renderView({ selected: only("tax"), year: YEARS[1] });
    const root = card("age-change-card");
    expect(root.textContent).toContain("Average change by age, 2028-29");
    expect(root.querySelector(".chart-description").textContent).toContain("falls by about £30 a year for under-16s and falls by about £45 a year for people aged 65 and over");
  });

  it("leaves a withheld policy out of its band and names it, while the other policies' bars stay", () => {
    renderView({ selected: only("tax", "payment", "narrow") });
    const root = card("age-change-card");
    const note = within(root).getByTestId("age-left-out-note").textContent;
    expect(note).toMatch(/^Withheld, so left out of the bar and the net change \(marked \*\): Narrow relief for the age groups 16 to 24 and 65 and over\./);
    expect(tickTexts(root, ".age-tick")).toEqual(["Under 16", "16 to 24*", "25 to 34", "35 to 49", "50 to 64", "65 and over*"]);
    expect(root.querySelector(".age-tick.is-withheld")).toBeNull();
    expect(within(root).queryByTestId("age-withheld-note")).toBeNull();
    expect(root.querySelector(".chart-description").textContent).toMatch(/This leaves out withheld figures\.$/);
  });

  it("withholds the band itself when the only selected policy is withheld there, and never puts it into words", () => {
    renderView({ selected: only("narrow") });
    const root = card("age-change-card");
    expect(within(root).getByTestId("age-withheld-note").textContent).toMatch(/^Withheld: the age groups 16 to 24 and 65 and over\./);
    expect([...root.querySelectorAll(".age-tick.is-withheld")].map((tick) => tick.getAttribute("data-band"))).toEqual(["16-24", "65+"]);
    expect(root.querySelector(".age-tick.is-withheld").textContent).toContain("16 to 24withheld");
    expect(within(root).queryByTestId("age-left-out-note")).toBeNull();
    // 65 and over is an end of the sentence: the card keeps its plain description
    expect(root.querySelector(".chart-description").textContent).toBe(
      "Average change in household income per person, £ a year, by age group; bars add each policy's own effect.",
    );
  });

  it("names a selected policy with no rows by age for the year, which adds nothing", () => {
    renderView({ selected: only("tax", "late") });
    const root = card("age-change-card");
    expect(root.querySelector(".chart-description").textContent).toMatch(/Leaves out Later measure, which has no figures by age for 2027-28\.$/);
    cleanup();
    renderView({ selected: only("tax", "late"), year: YEARS[1] });
    expect(card("age-change-card").querySelector(".chart-description").textContent).not.toContain("Leaves out");
    cleanup();
    renderView({ selected: only("late") });
    expect(card("age-change-card").textContent).toContain("No figures by age for the selected policies in 2027-28.");
    expect(card("age-change-card").querySelector(".recharts-surface")).toBeNull();
  });

  it("on a phone, uses the short band names and explains the mark a withheld band gets", () => {
    const media = (query) => ({ matches: query === "(max-width: 768px)", media: query, addEventListener() {}, removeEventListener() {} });
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(media);
    try {
      renderView({ selected: only("narrow") });
      const root = card("age-change-card");
      expect(tickTexts(root, ".age-tick")).toEqual(AGE_BANDS.map((band) => band.short));
      expect(root.querySelector(".age-tick.is-withheld").textContent.endsWith("16–24–")).toBe(true);
      expect(within(root).getByTestId("age-withheld-note").textContent).toMatch(/^Withheld \(marked –\): the age groups/);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("By age: change by year", () => {
  it("shows the chosen band beside all ages for each policy year, 16 to 24 at first", () => {
    renderView({ selected: only("tax", "payment") });
    const root = card("age-trend-card");
    expect(root.textContent).toContain("Change by year, 2027-28 to 2028-29");
    expect(tickTexts(root, ".age-year-tick")).toEqual(["2027-28", "2028-29"]);
    expect(within(root).getByTestId("age-trend-key").textContent).toBe("16 to 24All ages");
    expect(root.querySelector(".chart-description").textContent).toBe(
      "On average, household income rises by about £30 a year for people aged 16 to 24 in both 2027-28 and 2028-29.",
    );
  });

  it("reads the years from the list given, however many", () => {
    const years = [2027, 2028, 2029, 2030, 2031].map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
    const age_impact = years.flatMap(({ year }) => measureRows("tax", year, [-20, -10, -60, -80, -70, -30, -50]));
    renderView({ data: { age_impact }, selected: only("tax"), years });
    const root = card("age-trend-card");
    expect(root.textContent).toContain("Change by year, 2027-28 to 2031-32");
    expect(tickTexts(root, ".age-year-tick")).toEqual(years.map((y) => y.label));
  });

  it("follows the age band chosen in its Options", () => {
    renderView({ selected: only("tax") });
    const root = card("age-trend-card");
    choose(root, "Age group", "35 to 49");
    expect(within(root).getByTestId("age-trend-key").textContent).toBe("35 to 49All ages");
    expect(root.querySelector(".chart-description").textContent).toBe(
      "On average, household income falls by about £80 a year for people aged 35 to 49 in 2027-28 and by about £120 in 2028-29.",
    );
  });

  it("marks a net that leaves a withheld policy out, and names the policy", () => {
    renderView({ selected: only("tax", "payment", "narrow") });
    const root = card("age-trend-card");
    expect(within(root).getByTestId("age-trend-left-out-note").textContent).toMatch(
      /^Withheld, so left out of the bar \(marked \*\): Narrow relief for 16 to 24 in 2027-28\./,
    );
    expect(tickTexts(root, ".age-year-tick")).toEqual(["2027-28*", "2028-29"]);
    expect(within(root).queryByTestId("age-trend-withheld-note")).toBeNull();
  });

  it("draws no bar for a figure with nothing to show, says which, and never puts it into words", () => {
    renderView({ selected: only("narrow") });
    const root = card("age-trend-card");
    expect(within(root).getByTestId("age-trend-withheld-note").textContent).toMatch(/^Withheld, so no bar: 16 to 24 in 2027-28\./);
    expect(root.querySelector(".age-year-tick.is-withheld").textContent).toContain("16–24 withheld");
    expect(root.querySelector(".chart-description").textContent).toBe("The average change for one age group in each year, beside all ages.");
  });

  it("names a policy with no rows by age in a year", () => {
    renderView({ selected: only("tax", "late") });
    expect(card("age-trend-card").querySelector(".chart-description").textContent).toMatch(
      /Leaves out Later measure, which has no figures by age for 2027-28\.$/,
    );
  });
});

describe("By age: effect of each policy", () => {
  const rowsOf = (root) =>
    [...within(root).getByTestId("age-policy-rows").querySelectorAll("[data-measure]")].map((row) => [
      row.getAttribute("data-measure"),
      ...[...row.querySelectorAll(".age-row-value")].map((cell) => cell.textContent),
    ]);

  it("has a row per selected policy for 16 to 24 and 65 and over, largest effect first", () => {
    renderView({ selected: only("tax", "payment") });
    const root = card("age-policies-card");
    expect(root.textContent).toContain("Effect of each policy, 2027-28");
    expect([...root.querySelectorAll(".age-row-head .age-row-value")].map((cell) => cell.textContent)).toEqual(["16 to 24", "65 and over"]);
    expect(rowsOf(root)).toEqual([
      ["payment", "+£40", "+£2.00"],
      ["tax", "−£10", "−£30"],
    ]);
    expect(root.querySelector(".chart-description").textContent).toBe(
      "Payment raised has the largest effect: a gain of about £40 a year for people aged 16 to 24 and a gain of about £2 a year for people aged 65 and over.",
    );
    expect(within(root).queryByTestId("age-policies-withheld-note")).toBeNull();
  });

  it("writes withheld for a withheld figure, never 0 or a blank, and lists that policy last", () => {
    renderView({ selected: only("tax", "payment", "narrow") });
    const root = card("age-policies-card");
    expect(rowsOf(root)).toEqual([
      ["payment", "+£40", "+£2.00"],
      ["tax", "−£10", "−£30"],
      ["narrow", "withheld", "withheld"],
    ]);
    const narrow = root.querySelector('[data-measure="narrow"]');
    expect(narrow.querySelectorAll(".age-row-value.withheld")).toHaveLength(2);
    expect(narrow.querySelector(".age-row-bar")).toBeNull();
    expect(narrow.getAttribute("aria-label")).toBe("Narrow relief: 16 to 24 withheld, 65 and over withheld");
    expect(within(root).getByTestId("age-policies-withheld-note").textContent).toMatch(/^Withheld: the figure rests on too few survey households/);
    expect(root.querySelector(".chart-description").textContent).toMatch(/^Payment raised has the largest effect of the figures shown: /);
  });

  it("follows the two age groups chosen in its Options, which never hold the same group", () => {
    renderView({ selected: only("tax", "payment", "narrow") });
    const root = card("age-policies-card");
    choose(root, "Age group", "Under 16");
    choose(root, "Beside", "All ages");
    expect([...root.querySelectorAll(".age-row-head .age-row-value")].map((cell) => cell.textContent)).toEqual(["Under 16", "All ages"]);
    expect(rowsOf(root)).toEqual([
      ["payment", "+£120", "+£50"],
      ["tax", "−£20", "−£50"],
      ["narrow", "+£3.00", "+£1.50"],
    ]);
    const beside = optionsOf(root, "Beside").map((radio) => radio.textContent);
    expect(beside).not.toContain("Under 16");
    expect(beside).toContain("65 and over");
  });

  it("follows the year, and names a selected policy with no rows by age for it", () => {
    renderView({ selected: only("tax", "late") });
    const root = card("age-policies-card");
    expect(rowsOf(root).map(([id]) => id)).toEqual(["tax"]);
    expect(root.querySelector(".chart-description").textContent).toMatch(/Leaves out Later measure, which has no figures by age for 2027-28\.$/);
    cleanup();
    renderView({ selected: only("tax", "late"), year: YEARS[1] });
    expect(rowsOf(card("age-policies-card"))).toEqual([
      ["tax", "−£15", "−£45"],
      ["late", "+£6.00", "+£6.00"],
    ]);
  });
});

describe("By age: nothing to draw", () => {
  const NONE = [null, null, null, null, null, null, null];
  const ZERO = [0, 0, 0, 0, 0, 0, 0];

  it("draws no empty chart when every figure of the selection is withheld, and says which are", () => {
    const age_impact = YEARS.flatMap(({ year }) => measureRows("narrow", year, NONE));
    renderView({ data: { age_impact }, selected: only("narrow") });
    const change = card("age-change-card");
    expect(change.querySelector(".recharts-surface")).toBeNull();
    expect(change.textContent).toContain("No figures for this selection in 2027-28.");
    expect(within(change).getByTestId("age-withheld-note").textContent).toContain("under 16, 16 to 24, 25 to 34, 35 to 49, 50 to 64 and 65 and over");
    const trend = card("age-trend-card");
    expect(trend.querySelector(".recharts-surface")).toBeNull();
    expect(within(trend).getByTestId("age-trend-withheld-note").textContent).toContain("16 to 24 in 2027-28 and 2028-29; all ages in 2027-28 and 2028-29");
    // Every row reads withheld, with the zero line alone under them
    const policies = card("age-policies-card");
    expect([...policies.querySelectorAll("[data-measure] .age-row-value")].map((cell) => cell.textContent)).toEqual(["withheld", "withheld"]);
    expect([...policies.querySelectorAll(".age-row-tick")].map((tick) => tick.textContent)).toEqual(["£0"]);
    for (const root of [change, trend, policies]) expect(root.textContent).not.toMatch(/£0\.0|\bNaN\b/);
  });

  it("says so when the selected policies change no household's income, never a flat chart", () => {
    const age_impact = YEARS.flatMap(({ year }) => measureRows("tax", year, ZERO));
    renderView({ data: { age_impact }, selected: only("tax") });
    expect(card("age-change-card").textContent).toContain("None of the selected policies changes household incomes in 2027-28.");
    expect(card("age-trend-card").textContent).toContain("None of the selected policies changes household incomes in 2027-28 to 2028-29.");
    expect(document.querySelector(".recharts-surface")).toBeNull();
    expect([...card("age-policies-card").querySelectorAll("[data-measure] .age-row-value")].map((cell) => cell.textContent)).toEqual(["£0", "£0"]);
  });
});

describe("By age: tooltips", () => {
  const inCatalogue = (node) => render(<MeasureCatalogueProvider catalogue={catalogue}>{node}</MeasureCatalogueProvider>);

  it("names a withheld policy in its band's tooltip, and says the net adds the figures shown", () => {
    const measures = only("tax", "payment", "narrow");
    const point = agePoints(AGE_IMPACT, measures, 2027).find((p) => p.band === "16-24");
    inCatalogue(
      <SegmentTooltip
        active
        activeKey="measure:payment"
        payload={[{ dataKey: "measure:payment", value: point["measure:payment"], name: "Payment raised", payload: point }]}
        labelOf={(row) => `${agedLabel(row.band)}, 2027-28`}
        format={poundsText}
        netKey="netChange"
        netLabel="Net change"
      />,
    );
    const tip = document.querySelector(".chart-tooltip");
    expect(tip.textContent).toContain("Aged 16 to 24, 2027-28");
    expect(tip.textContent).toContain("+£40");
    expect(within(tip).getByTestId("tooltip-left-out").textContent).toBe("Narrow reliefwithheld");
    expect(tip.textContent).toContain("Net change, figures shown+£30");
  });

  it("writes withheld for a year's figure with nothing to show, and names what a net leaves out", () => {
    const series = trendSeries("16-24");
    const alone = trendPoints(AGE_IMPACT, only("narrow"), YEARS, "16-24");
    inCatalogue(<TrendTooltip active label={2027} payload={[]} points={alone} series={series} nameOf={() => "Narrow relief"} />);
    const rows = [...document.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent);
    expect(rows).toEqual(["16 to 24withheld", "All ages+£1.50"]);
    expect(document.querySelector(".chart-tooltip-value.withheld")).toBeTruthy();
    cleanup();
    const mixed = trendPoints(AGE_IMPACT, only("tax", "payment", "narrow"), YEARS, "16-24");
    inCatalogue(<TrendTooltip active label={2027} payload={[{ payload: mixed[0] }]} points={mixed} series={series} nameOf={() => "Narrow relief"} />);
    expect(document.querySelector(".chart-tooltip").textContent).toContain("16 to 24, figures shown+£30");
    expect(document.querySelector(".chart-tooltip-note").textContent).toBe("16 to 24 leaves out Narrow relief: withheld.");
  });
});

describe("By age on the page", () => {
  it("draws the cards for the band's policies and year once results.json carries results by age", () => {
    // Synthetic rows for the template's first two charted measures, not results
    const [first, second] = results.measures.filter((m) => Array.isArray(m.budgetary_impact));
    const age_impact = results.meta.years.flatMap(({ year }) => [
      ...measureRows(first.id, year, [10, 20, 30, 40, 30, 20, 25]),
      ...measureRows(second.id, year, [-5, -4, -3, -2, -1, null, -2]),
    ]);
    window.history.replaceState(null, "", `/?tab=dashboard&sub=age&policies=${first.id},${second.id}`);
    render(<Dashboard data={{ ...results, age_impact }} />);
    const view = screen.getByTestId("by-age-view");
    expect(within(view).queryByText(NOT_AVAILABLE)).toBeNull();
    const label = results.meta.years[0].label;
    expect(within(view).getByTestId("age-change-card").textContent).toContain(`Average change by age, ${label}`);
    expect(within(view).getByTestId("age-left-out-note").textContent).toContain("for the age group 65 and over");
    expect(within(view).getByTestId("age-policy-rows").querySelectorAll("[data-measure]")).toHaveLength(2);
    expect(view.textContent).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]|Infinity/);
  });
});
