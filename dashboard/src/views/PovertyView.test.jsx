import { cleanup, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../../public/data/results.json";
import PovertyView from "./PovertyView";
import ChildPovertyCard from "../components/poverty/ChildPovertyCard";
import { povertyCsv, povertyPoints, povertySentence } from "../components/poverty/povertyData";
import { NOT_AVAILABLE, PENDING } from "../components/NotAvailable";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

const years = results.meta.years;
const WITHHELD = "fewer than 3 survey households";

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty"));
afterEach(cleanup);

describe("Poverty", () => {
  it("is pending while results.json has no poverty rows, with the per-policy card not available", () => {
    render(<PovertyView data={results} year={years[0]} years={years} />);
    expect(within(screen.getByTestId("child-poverty-card")).getByText(PENDING)).toBeTruthy();
    expect(within(screen.getByTestId("poverty-policies-placeholder")).getByText(NOT_AVAILABLE)).toBeTruthy();
    expect(screen.getByText(/See without them/)).toBeTruthy();
  });

  it("shows a withheld child poverty row as withheld, never as a rate", () => {
    const rows = [
      { year: 2027, group: "children", basis: "ahc", baseline_rate: null, reform_rate: null, change_count: null, survey_households: null, withheld: WITHHELD },
    ];
    render(<ChildPovertyCard rows={rows} years={years} year={years[0]} />);
    const tiles = screen.getByTestId("poverty-tiles");
    expect(within(tiles).getAllByText("withheld")).toHaveLength(3);
    // No bar for the withheld year; its tick says withheld
    const card = screen.getByTestId("child-poverty-card");
    expect(card.querySelector(".recharts-surface")).toBeTruthy();
    expect(card.querySelector(".recharts-surface").textContent).toContain("withheld");
    expect(tiles.textContent).not.toMatch(/\d%/);
    expect(povertySentence(povertyPoints(rows, years, "ahc")[0], "ahc")).toBeNull();
    expect(povertyCsv(povertyPoints(rows, years, "ahc"), "ahc")).toContain("2027-28,withheld,withheld,withheld,withheld");
  });

  it("gives the band's year's rates, the change in points and the children", () => {
    const rows = [
      { year: 2027, group: "children", basis: "ahc", baseline_rate: 0.25, reform_rate: 0.24, change_count: -1000, survey_households: "30+" },
      { year: 2027, group: "children", basis: "bhc", baseline_rate: 0.2, reform_rate: 0.2, change_count: 0, survey_households: "30+" },
    ];
    const [point] = povertyPoints(rows, years, "ahc");
    expect(point.change).toBe(-1);
    expect(povertySentence(point, "ahc")).toBe(
      "In 2027-28, the measures lower the share of children in relative poverty after housing costs by 1.0 points.",
    );
    render(<ChildPovertyCard rows={rows} years={years} year={years[0]} />);
    const tiles = screen.getByTestId("poverty-tiles");
    expect(tiles.textContent).toContain("25.0%");
    expect(tiles.textContent).toContain("24.0%");
    expect(tiles.textContent).toContain("-1,000");
  });
});
