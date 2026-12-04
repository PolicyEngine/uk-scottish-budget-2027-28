import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import ScotlandRukView from "./ScotlandRukView";
import RukSharesCard, { rukCsv, rukRows, rukSentence, tenthRows } from "../components/ruk/RukSharesCard";
import IncomeTaxCurveCards, { RATE_CAP, histogramSteps, offScale, rateSeries } from "../components/ruk/IncomeTaxCurveCards";
import { curveCsv, curveRows, hasNet, histogramOf, rowsInYear } from "../components/ruk/curveData";
import { PENDING } from "../components/NotAvailable";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

const years = results.meta.years;
const Y2027 = { year: 2027, label: "2027-28" };
const WITHHELD = "fewer than 3 survey households";

afterEach(cleanup);

const share = (scenario, better, worse, extra = {}) => ({
  year: 2027,
  scenario,
  group: "all",
  better_off_share: better,
  worse_off_share: worse,
  avg_difference_gbp: 120,
  pct_difference: 0.4,
  survey_households: "30+",
  ...extra,
});

describe("Scotland and the rest of the UK", () => {
  it("has its two sections, each card pending while results.json has no rows", () => {
    render(<ScotlandRukView data={results} year={years[0]} years={years} />);
    const titles = [...document.querySelectorAll(".section-heading h2")].map((h) => h.textContent);
    expect(titles).toEqual(["Scotland and the rest of the UK", "Household types by income"]);
    for (const id of ["ruk-card", "curve-gap-card", "curve-rates-card"]) {
      expect(within(screen.getByTestId(id)).getByText(PENDING)).toBeTruthy();
    }
  });

  it("marks a withheld row as withheld in every share, never as a share", () => {
    const rows = [
      { year: 2027, scenario: "with_measures", group: "all", better_off_share: null, worse_off_share: null, avg_difference_gbp: null, pct_difference: null, survey_households: null, withheld: WITHHELD },
    ];
    render(<RukSharesCard rows={rows} year={Y2027} />);
    const table = screen.getByTestId("ruk-rows");
    expect(within(table).getAllByText("withheld")).toHaveLength(4);
    expect(table.textContent).not.toMatch(/\d%/);
    expect(rukCsv(rukRows(rows, 2027), 2027)).toContain("With the measures,Everyone in Scotland,withheld,withheld,withheld,withheld,withheld");
    // A withheld share is never put into words
    expect(rukSentence(rukRows(rows, 2027))).toBeNull();
  });

  it("shows current law and the measures on net income, with about the same the rest", () => {
    const rows = [share("current_law", 0.5, 0.25), share("with_measures", 0.5, 0.5, { avg_difference_gbp: -80 })];
    render(<RukSharesCard rows={rows} year={Y2027} />);
    const table = screen.getByTestId("ruk-rows");
    const names = [...table.querySelectorAll("[role=rowheader]")].map((n) => n.textContent);
    // Each row says which of Scotland's rules it compares
    expect(names).toEqual(["Current lawScotland's rules before the Budget", "With the measuresScotland's rules with every measure"]);
    // What is compared with what is said above the bars, and in the card's sentence
    const card = screen.getByTestId("ruk-card");
    const terms = [...card.querySelectorAll(".ruk-compare dt")].map((dt) => dt.textContent);
    expect(terms).toEqual(["Who", "What we compare", "The two rows", "The Scottish Government"]);
    expect(card.textContent).toContain("Council tax and Council Tax Reduction are left out of both.");
    // The Scottish Government's own figure is on income tax alone, and said so
    expect(screen.getByTestId("ruk-official").textContent).toContain("It compares income tax alone: over 52% of Scottish taxpayers pay less");
    expect(card.textContent).toContain(
      "With the measures, 50.0% of people in Scotland live in households better off than under the rest of the UK's rules (50.0% under current law), and 50.0% in households worse off (25.0% under current law). On average a household has £80 a year less in Scotland.",
    );
    expect(within(table).getByText("Better off in Scotland")).toBeTruthy();
    expect(within(table).getAllByText("25.0%")).toHaveLength(2);
    expect(within(table).getAllByText("0.0%")).toHaveLength(1);
    // Another year has no official figure beside it
    cleanup();
    render(<RukSharesCard rows={rows.map((r) => ({ ...r, year: 2028 }))} year={{ year: 2028, label: "2028-29" }} />);
    expect(screen.queryByTestId("ruk-official")).toBeNull();
  });

  it("shows each tenth of income with the measures, from its Options", () => {
    const tenths = Array.from({ length: 10 }, (_, i) => share("with_measures", 0.9 - i * 0.08, 0.05 + i * 0.08, { group: String(i + 1) }));
    const rows = [share("current_law", 0.5, 0.3), share("with_measures", 0.5, 0.3), ...tenths];
    expect(tenthRows(rows, 2027).map((r) => r.name)).toEqual([
      "Lowest tenth",
      "2nd tenth",
      "3rd tenth",
      "4th tenth",
      "5th tenth",
      "6th tenth",
      "7th tenth",
      "8th tenth",
      "9th tenth",
      "Highest tenth",
    ]);
    render(<RukSharesCard rows={rows} year={Y2027} />);
    fireEvent.click(within(screen.getByTestId("ruk-card")).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "By tenth of income" }));
    expect(screen.getByTestId("ruk-tenths").querySelectorAll("[role=rowheader]")).toHaveLength(10);
    expect(rukCsv([...rukRows(rows, 2027), ...tenthRows(rows, 2027).map((r) => ({ ...r, scenarioLabel: "With the measures", groupLabel: r.name }))], 2027)).toContain(
      "With the measures,Highest tenth,",
    );
  });
});

describe("household types by income", () => {
  // Net income on each side: Scotland under current law, with the measures,
  // and under the rest of the UK's rules
  const row = (year, gross, now, after, ruk) => ({
    year,
    gross,
    scotland_current_law: 0,
    scotland_with_measures: 0,
    rest_of_uk: 0,
    scotland_current_law_net: now,
    scotland_with_measures_net: after,
    rest_of_uk_net: ruk,
  });
  const rows = [row(2027, 0, 100, 100, 100), row(2027, 1000, 800, 790, 820)];

  it("gives the difference and the marginal effective rates over net income", () => {
    const data = curveRows(rows);
    expect(data[1].gap_now).toBe(-20);
    expect(data[1].gap_after).toBe(-30);
    // Of the extra £1,000, the share not kept
    expect(data[1].rate_scotland_now).toBe(30);
    expect(data[1].rate_scotland).toBe(31);
    expect(data[1].rate_ruk).toBe(28);
    expect(data[0].rate_scotland).toBeNull();
    expect(curveCsv(data, "2027-28").trim().split(/\r\n/).at(-1)).toBe("1000,-20,-30,30,31,28");
    // A file made before the rerun has income tax alone: no net income to compare
    expect(hasNet(rows)).toBe(true);
    expect(hasNet(rows.map(({ rest_of_uk_net: _left, ...r }) => r))).toBe(false);
  });

  it("draws the band's year", () => {
    const both = [...rows, row(2028, 0, 100, 100, 100), row(2028, 1000, 900, 900, 850)];
    expect(rowsInYear(both, 2028)).toHaveLength(2);
    // A file whose rows have no year has the Budget year's alone
    expect(rowsInYear([{ gross: 0 }], 2028)).toHaveLength(1);
    render(<IncomeTaxCurveCards curves={[{ id: "single_earner", label: "Single adult, earnings", description: "A single adult", income_label: "Gross earnings", rows: both }]} year={{ year: 2028, label: "2028-29" }} />);
    expect(screen.getByTestId("curve-gap-card").textContent).toContain("Net income in Scotland minus the rest of the UK, 2028-29");
    expect(screen.getByTestId("curve-rates-card").textContent).toContain("Marginal effective tax rate, 2028-29");
  });

  it("draws both cards, each with its line toggles as the key", () => {
    render(<IncomeTaxCurveCards rows={rows} year={Y2027} />);
    // These rows' measures change the rate, so the rates card has current law's line too
    for (const [id, lines] of [
      ["curve-gap-card", 2],
      ["curve-rates-card", 3],
    ]) {
      const card = screen.getByTestId(id);
      expect(card.querySelector(".series-toggle")).toBeTruthy();
      expect(card.querySelectorAll(".recharts-line").length).toBe(lines);
      // No histogram in the file: the chart, and pending under it alone
      expect(within(card).getAllByText(PENDING)).toHaveLength(1);
      expect(card.querySelector("[data-testid=curve-histogram]")).toBeNull();
    }
  });

  it("puts how many people have each income under both charts", () => {
    const histogram = [
      ...Array.from({ length: 30 }, (_, i) => ({
        year: 2027,
        population: "earners",
        band_from: i * 5000,
        band_to: (i + 1) * 5000,
        people_in_band: i === 3 ? null : 10_000,
        survey_households: i === 3 ? null : "30+",
        ...(i === 3 ? { withheld: WITHHELD } : {}),
      })),
      { year: 2027, population: "earners", band_from: 150_000, band_to: null, people_in_band: 4_000, survey_households: "30+" },
    ];
    const people = histogramOf(histogram, "lone_parent", 2027);
    expect(people.population).toBe("earners");
    expect(people.points).toHaveLength(31);
    expect(people.points[3].people).toBeNull();
    expect(people.withheld).toBe(1);
    expect(histogramOf(histogram, "pensioner", 2027)).toBeNull();
    render(<IncomeTaxCurveCards rows={rows} histogram={histogram} year={Y2027} />);
    for (const id of ["curve-gap-card", "curve-rates-card"]) {
      const card = screen.getByTestId(id);
      const below = card.querySelector("[data-testid=curve-histogram]");
      expect(below.querySelector(".recharts-area")).toBeTruthy();
      // Its own title, and a line on what it counts, above it
      expect(below.querySelector(".curve-histogram-title").textContent).toBe("How many people have each income");
      expect(below.querySelector(".curve-histogram-line").textContent).toBe(
        "Adults with earnings in Scotland, by their own gross earnings. Each bar counts those in a £5,000 band, to the nearest 100. Another 4,000 have £150,000 or more. One band is withheld, shaded: too few survey households.",
      );
      // The income's axis title under each chart: the first one's goes into the image downloads
      expect(below.textContent).toContain("Gross earnings (£ a year)");
      expect(card.querySelector(".recharts-wrapper").textContent).toContain("Gross earnings (£ a year)");
      // No note under the key for the histogram; what it rests on is in About this chart
      expect(card.querySelector(".chart-notes")).toBeNull();
      fireEvent.click(within(card).getByRole("button", { name: "About this chart" }));
      expect(card.querySelector(".chart-more-info").textContent).toContain("each band rests on a limited number of survey households");
    }
  });

  it("draws a withheld band at nothing, shaded, and every band to its upper edge", () => {
    const bands = [
      { year: 2027, population: "earners", band_from: 0, band_to: 5000, people_in_band: 2000, survey_households: "30+" },
      { year: 2027, population: "earners", band_from: 5000, band_to: 10000, people_in_band: null, survey_households: null, withheld: WITHHELD },
      { year: 2027, population: "earners", band_from: 10000, band_to: 15000, people_in_band: 1000, survey_households: "10–29" },
    ];
    const steps = histogramSteps(histogramOf(bands, "single_earner", 2027), 15000);
    // The band before the withheld one is drawn to £5,000, not cut at £4,000
    expect(steps.find((x) => x.gross === 4000)).toMatchObject({ people: 2000, withheld: false });
    // The withheld band: nothing drawn, shaded the plot's height, and a tooltip of its own
    expect(steps.find((x) => x.gross === 7000)).toMatchObject({ people: 0, shade: 2000, withheld: true, from: 5000, to: 10000 });
    expect(steps.every((x) => x.people !== null)).toBe(true);
  });

  it("draws the first £1,000 of the marginal rates, from £0", () => {
    const three = [row(2027, 0, 100, 100, 100), row(2027, 1000, 800, 790, 820), row(2027, 2000, 1500, 1480, 1540)];
    render(<IncomeTaxCurveCards rows={three} year={Y2027} />);
    const lines = screen.getByTestId("curve-rates-card").querySelectorAll(".recharts-line-curve");
    // Each line starts at £0, at the first interval's rate, not at £1,000
    for (const line of lines) expect(line.getAttribute("d")).toMatch(/^M\s*[0-9.]+/);
    const starts = [...lines].map((line) => Number(line.getAttribute("d").match(/^M\s*([0-9.]+)/)[1]));
    // The card's own £0 tick on the income axis
    const zero = [...screen.getByTestId("curve-rates-card").querySelectorAll("text.recharts-cartesian-axis-tick-value")].find(
      (t) => t.textContent === "£0",
    );
    const x = Number(zero.getAttribute("x"));
    for (const start of starts) expect(start).toBeCloseTo(x, 0);
  });

  it("stops the rate axis at 100% and gives a rate above it in a note", () => {
    // The Scottish Child Payment stops: £3,000 lost on £1,000 more pay
    const cliff = [row(2027, 0, 10_000, 10_000, 9_000), row(2027, 1000, 7_500, 7_500, 9_600)];
    const data = curveRows(cliff).slice(1);
    expect(data[0].rate_scotland).toBe(350);
    expect(offScale(data, rateSeries(data))).toEqual([
      { key: "rate_scotland-1000", label: "Scotland, with the measures", gross: 1000, value: 350 },
    ]);
    expect(RATE_CAP).toBe(100);
    render(<IncomeTaxCurveCards rows={cliff} year={Y2027} />);
    expect(screen.getByTestId("curve-rates-card").textContent).toContain(
      "Off the scale, where the household keeps less than nothing of the extra income: Scotland, with the measures, 350% at £1,000.",
    );
  });

  it("draws Scotland's rate under current law too, for a household whose rate the measures change", () => {
    // A landlord: 6p more on each pound of rental profit with the measures
    const landlord = rows.map((r) => ({ ...r, scotland_with_measures_net: r.scotland_current_law_net - 0.06 * r.gross }));
    // An earner whose rates the measures leave alone: two lines, not the same one twice
    const earner = rows.map((r) => ({ ...r, scotland_with_measures_net: r.scotland_current_law_net }));
    const curves = [
      { id: "single_earner", label: "Single adult, earnings", description: "A single adult with earnings only", income_label: "Gross earnings", rows: earner },
      { id: "landlord", label: "Single landlord", description: "A single adult with rental profit only.", income_label: "Rental profit", rows: landlord },
    ];
    expect(rateSeries(curveRows(earner).slice(1)).map((s) => s.key)).toEqual(["rate_scotland", "rate_ruk"]);
    expect(rateSeries(curveRows(landlord).slice(1)).map((s) => s.key)).toEqual(["rate_scotland_now", "rate_scotland", "rate_ruk"]);
    render(<IncomeTaxCurveCards curves={curves} year={Y2027} />);
    const rates = screen.getByTestId("curve-rates-card");
    expect(rates.querySelectorAll(".recharts-line").length).toBe(2);
    fireEvent.click(within(screen.getByTestId("curve-gap-card")).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Single landlord" }));
    expect(rates.querySelectorAll(".recharts-line").length).toBe(3);
    expect(within(rates).getByRole("button", { name: /Scotland, current law/ })).toBeTruthy();
    expect(rates.textContent).toContain("Rental profit (£ a year)");
  });

  it("offers the household types the file has on the difference card, with their own axis, and none from a file with the single adult alone", () => {
    const curves = [
      { id: "single_earner", label: "Single adult, earnings", description: "A single adult with earnings only", income_label: "Gross earnings", rows },
      {
        id: "pensioner",
        label: "Single pensioner",
        description: "A single pensioner with the full new State Pension and a private pension.",
        income_label: "Private pension",
        rows: rows.map((r) => ({ ...r, scotland_with_measures_net: r.scotland_with_measures_net + 30 })),
      },
    ];
    render(<IncomeTaxCurveCards curves={curves} year={Y2027} />);
    const gap = screen.getByTestId("curve-gap-card");
    const rates = screen.getByTestId("curve-rates-card");
    expect(gap.textContent).toContain("A single adult with earnings only: above zero, better off in Scotland than under the rest of the UK's rules.");
    expect(within(rates).queryByRole("button", { name: /^Options:/ })).toBeNull();
    fireEvent.click(within(gap).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Single pensioner" }));
    expect(gap.textContent).toContain("A single pensioner with the full new State Pension and a private pension: above zero");
    expect(gap.textContent).toContain("Private pension (£ a year)");
    expect(curveCsv(curveRows(curves[1].rows), "2027-28", curves[1])).toContain("single pensioner, 2027-28");
    // The marginal rates follow: the same household, by the same income
    expect(rates.textContent).toContain(
      "A single pensioner with the full new State Pension and a private pension: of each extra pound of private pension, the share lost to taxes and withdrawn benefits.",
    );
    expect(rates.textContent).toContain("Private pension (£ a year)");
    cleanup();
    render(<IncomeTaxCurveCards rows={rows} year={Y2027} />);
    expect(within(screen.getByTestId("curve-gap-card")).queryByRole("button", { name: /^Options:/ })).toBeNull();
  });
});
