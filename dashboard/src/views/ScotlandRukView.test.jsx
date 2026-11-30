import { cleanup, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../../public/data/results.json";
import ScotlandRukView from "./ScotlandRukView";
import RukSharesCard, { rukCsv, rukRows } from "../components/ruk/RukSharesCard";
import IncomeTaxCurveCards from "../components/ruk/IncomeTaxCurveCards";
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
    expect(titles).toEqual(["Scotland and the rest of the UK", "Income tax by earnings"]);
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
  });

  it("shows current law and the measures, with about the same the rest", () => {
    const rows = [
      { year: 2027, scenario: "current_law", share_paying_less: 0.5, share_paying_more: 0.25, survey_households: "30+" },
      { year: 2027, scenario: "with_measures", share_paying_less: 0.5, share_paying_more: 0.5, survey_households: "30+" },
    ];
    render(<RukSharesCard rows={rows} year={years[0]} />);
    const table = screen.getByTestId("ruk-rows");
    const names = [...table.querySelectorAll("[role=rowheader]")].map((n) => n.textContent);
    expect(names).toEqual(["Current law", "With the measures"]);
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
    expect(data[0].rate_scotland).toBeNull();
    expect(curveCsv(data, "2027-28").trim().split(/\r\n/).at(-1)).toBe("1000,10,20,22,20");
  });

  it("draws both cards, each with its line toggles as the key", () => {
    render(<IncomeTaxCurveCards rows={rows} yearLabel="2027-28" />);
    for (const id of ["curve-gap-card", "curve-rates-card"]) {
      const card = screen.getByTestId(id);
      expect(within(card).queryByText(PENDING)).toBeNull();
      expect(card.querySelector(".series-toggle")).toBeTruthy();
      expect(card.querySelectorAll(".recharts-line").length).toBe(2);
    }
  });
});
