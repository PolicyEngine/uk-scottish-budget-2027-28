import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import ScotlandRukView from "./ScotlandRukView";
import RukSharesCard, { rukCsv, rukRows, rukSentence } from "../components/ruk/RukSharesCard";
import IncomeTaxCurveCards, { rateSeries } from "../components/ruk/IncomeTaxCurveCards";
import { curveCsv, curveRows } from "../components/ruk/curveData";
import { PENDING } from "../components/NotAvailable";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

const years = results.meta.years;
const WITHHELD = "fewer than 3 survey households";

afterEach(cleanup);

describe("Scotland and the rest of the UK", () => {
  it("has its two sections, each card pending while results.json has no rows", () => {
    render(<ScotlandRukView data={results} year={years[0]} years={years} />);
    const titles = [...document.querySelectorAll(".section-heading h2")].map((h) => h.textContent);
    expect(titles).toEqual(["Scotland and the rest of the UK", "Income tax by income"]);
    for (const id of ["ruk-card", "curve-gap-card", "curve-rates-card"]) {
      expect(within(screen.getByTestId(id)).getByText(PENDING)).toBeTruthy();
    }
  });

  it("marks a withheld row as withheld in every share, never as a share", () => {
    const rows = [{ year: 2027, scenario: "with_measures", share_paying_less: null, share_paying_more: null, survey_households: null, withheld: WITHHELD }];
    render(<RukSharesCard rows={rows} year={years[0]} />);
    const table = screen.getByTestId("ruk-rows");
    expect(within(table).getAllByText("withheld")).toHaveLength(4);
    expect(table.textContent).not.toMatch(/\d%/);
    expect(rukCsv(rukRows(rows, 2027), 2027)).toContain("With the measures,withheld,withheld,withheld");
    // A withheld share is never put into words
    expect(rukSentence(rukRows(rows, 2027))).toBeNull();
  });

  it("shows current law and the measures, with about the same the rest", () => {
    const rows = [
      { year: 2027, scenario: "current_law", share_paying_less: 0.5, share_paying_more: 0.25, survey_households: "30+" },
      { year: 2027, scenario: "with_measures", share_paying_less: 0.5, share_paying_more: 0.5, survey_households: "30+" },
    ];
    render(<RukSharesCard rows={rows} year={years[0]} />);
    const table = screen.getByTestId("ruk-rows");
    const names = [...table.querySelectorAll("[role=rowheader]")].map((n) => n.textContent);
    // Each row says which of Scotland's rules it compares
    expect(names).toEqual(["Current lawScotland's rules before the Budget", "With the measuresScotland's rules with every measure"]);
    // What is compared with what is said above the bars, and in the card's sentence
    const card = screen.getByTestId("ruk-card");
    const terms = [...card.querySelectorAll(".ruk-compare dt")].map((dt) => dt.textContent);
    expect(terms.slice(0, 3)).toEqual(["Who", "What we compare", "The two rows"]);
    // The Scottish Government's own share sits beside ours in 2027-28, and only then
    expect(terms.includes("The Scottish Government")).toBe(years[0].year === 2027);
    if (years[0].year === 2027) expect(screen.getByTestId("ruk-official").textContent).toContain("Over 52% of Scottish taxpayers pay less");
    expect(card.textContent).toContain(
      "With the measures, 50.0% of Scottish income taxpayers pay less income tax than they would on the same income in the rest of the UK (50.0% under current law), and 50.0% pay more (25.0% under current law).",
    );
    expect(within(table).getByText("Pay less in Scotland")).toBeTruthy();
    expect(within(table).getAllByText("25.0%")).toHaveLength(2);
    expect(within(table).getAllByText("0.0%")).toHaveLength(1);
  });
});

describe("income tax curve", () => {
  const rows = [
    { year: 2027, gross: 0, scotland_current_law: 0, scotland_with_measures: 0, rest_of_uk: 0 },
    { year: 2027, gross: 1000, scotland_current_law: 210, scotland_with_measures: 220, rest_of_uk: 200 },
  ];

  it("gives the gap and the marginal rates (the template's curveRows)", () => {
    const data = curveRows(rows);
    expect(data[1].gap_now).toBe(10);
    expect(data[1].gap_after).toBe(20);
    expect(data[1].rate_scotland).toBe(22);
    expect(data[1].rate_ruk).toBe(20);
    expect(data[1].rate_scotland_now).toBe(21);
    expect(data[0].rate_scotland).toBeNull();
    expect(curveCsv(data, "2027-28").trim().split(/\r\n/).at(-1)).toBe("1000,10,20,21,22,20");
  });

  it("draws both cards, each with its line toggles as the key", () => {
    render(<IncomeTaxCurveCards rows={rows} yearLabel="2027-28" />);
    // These rows' measures change the rate, so the rates card has current law's line too
    for (const [id, lines] of [
      ["curve-gap-card", 2],
      ["curve-rates-card", 3],
    ]) {
      const card = screen.getByTestId(id);
      expect(within(card).queryByText(PENDING)).toBeNull();
      expect(card.querySelector(".series-toggle")).toBeTruthy();
      expect(card.querySelectorAll(".recharts-line").length).toBe(lines);
    }
  });

  it("draws Scotland's rate under current law too, for a household whose rate the measures change", () => {
    // A landlord: 6p more on each pound of rental profit with the measures
    const landlord = rows.map((r) => ({ ...r, scotland_with_measures: r.scotland_current_law + 0.06 * r.gross }));
    const curves = [
      { id: "single_earner", label: "Single adult, earnings", description: "A single adult with earnings only", income_label: "Gross earnings", rows },
      { id: "landlord", label: "Single landlord", description: "A single adult with rental profit only.", income_label: "Rental profit", rows: landlord },
    ];
    // An earner whose rates the measures leave alone: two lines, not the same one twice
    const earner = rows.map((r) => ({ ...r, scotland_with_measures: r.scotland_current_law }));
    curves[0].rows = earner;
    expect(rateSeries(curveRows(earner).slice(1)).map((s) => s.key)).toEqual(["rate_scotland", "rate_ruk"]);
    expect(rateSeries(curveRows(landlord).slice(1)).map((s) => s.key)).toEqual(["rate_scotland_now", "rate_scotland", "rate_ruk"]);
    render(<IncomeTaxCurveCards rows={earner} curves={curves} yearLabel="2027-28" />);
    const rates = screen.getByTestId("curve-rates-card");
    expect(rates.querySelectorAll(".recharts-line").length).toBe(2);
    fireEvent.click(within(screen.getByTestId("curve-gap-card")).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Single landlord" }));
    expect(rates.querySelectorAll(".recharts-line").length).toBe(3);
    expect(within(rates).getByRole("button", { name: /Scotland, current law/ })).toBeTruthy();
    expect(rates.textContent).toContain("Rental profit (£ a year)");
  });

  it("offers the household types the file has on the gap card, with their own axis, and none from a file with the single adult alone", () => {
    const curves = [
      { id: "single_earner", label: "Single adult, earnings", description: "A single adult with earnings only", income_label: "Gross earnings", rows },
      {
        id: "pensioner",
        label: "Single pensioner",
        description: "A single pensioner with the full new State Pension and a private pension.",
        income_label: "Private pension",
        rows: rows.map((r) => ({ ...r, scotland_with_measures: r.scotland_with_measures + 30 })),
      },
    ];
    render(<IncomeTaxCurveCards rows={rows} curves={curves} yearLabel="2027-28" />);
    const gap = screen.getByTestId("curve-gap-card");
    const rates = screen.getByTestId("curve-rates-card");
    expect(gap.textContent).toContain("A single adult with earnings only: above zero, more income tax in Scotland than on the rest-of-UK schedule.");
    expect(within(rates).queryByRole("button", { name: /^Options:/ })).toBeNull();
    fireEvent.click(within(gap).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Single pensioner" }));
    expect(gap.textContent).toContain("A single pensioner with the full new State Pension and a private pension: above zero");
    expect(gap.textContent).toContain("Private pension (£ a year)");
    expect(curveCsv(curveRows(curves[1].rows), "2027-28", curves[1])).toContain("single pensioner, 2027-28");
    // The marginal rates follow: the same household, by the same income
    expect(rates.textContent).toContain("A single pensioner with the full new State Pension and a private pension: the income tax rate on each extra pound of private pension.");
    expect(rates.textContent).toContain("Private pension (£ a year)");
    cleanup();
    render(<IncomeTaxCurveCards rows={rows} yearLabel="2027-28" />);
    expect(within(screen.getByTestId("curve-gap-card")).queryByRole("button", { name: /^Options:/ })).toBeNull();
  });
});
