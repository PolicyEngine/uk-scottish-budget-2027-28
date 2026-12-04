import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import YearChoice, { A_YEAR, cardRows, changePeriod, exampleYears, measuresInForce } from "./YearChoice";

afterEach(cleanup);

// Synthetic measures and rows only, never model output
const YEARS = [2026, 2027, 2028].map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
const ONCE = { id: "once", name: "Paid once", topic: "council_tax", first_year: 2026, last_year: 2026 };
const RATES = { id: "rates", name: "Rates from the Budget year", topic: "income_tax", first_year: null, last_year: null };
const row = (id, year, change) => ({ id, year, change });

describe("the years the examples are worked out in", () => {
  it("are those the file has rows for, in the page's order", () => {
    expect(exampleYears([row("a", 2027, 0), row("a", 2026, 0)], YEARS).map((y) => y.year)).toEqual([2026, 2027]);
    expect(exampleYears([], YEARS)).toEqual([]);
  });
});

describe("the row an example's card shows", () => {
  const rows = [
    // Paid once, in the year before
    row("gets_it", 2027, 0),
    row("gets_it", 2026, 100),
    // Changes in the Budget year alone
    row("loses", 2027, -300),
    row("loses", 2026, 0),
    // Never changes
    row("same", 2027, 0),
    row("same", 2026, 0.2),
    // Changes in both
    row("both", 2027, -40),
    row("both", 2026, 100),
  ];
  const shown = (year, open) => Object.fromEntries(cardRows(rows, year, open).map((r) => [r.id, r.year]));

  it("is the year it changes in, whichever year is chosen, never No change beside a change", () => {
    expect(shown(2027)).toEqual({ gets_it: 2026, loses: 2027, same: 2027, both: 2027 });
    expect(shown(2026)).toEqual({ gets_it: 2026, loses: 2027, same: 2026, both: 2026 });
  });

  it("is the year chosen for the one whose result is open", () => {
    expect(shown(2027, "gets_it").gets_it).toBe(2027);
    expect(shown(2026, "loses").loses).toBe(2026);
  });

  it("keeps the examples' order, and leaves none out", () => {
    expect(cardRows(rows, 2027).map((r) => r.id)).toEqual(["gets_it", "loses", "same", "both"]);
    expect(cardRows([], 2027)).toEqual([]);
    // A file with one year shows it, whatever is chosen, and one with no results its rows
    expect(cardRows([row("a", 2027, null)], 2026)).toEqual([row("a", 2027, null)]);
  });
});

describe("the policies in force in a year", () => {
  it("leaves out one not yet in force, and one that has ended", () => {
    const ids = (year) => measuresInForce([RATES, ONCE], year, 2027).map((m) => m.id);
    expect(ids(2026)).toEqual(["once"]);
    expect(ids(2027)).toEqual(["rates"]);
    expect(ids(2028)).toEqual(["rates"]);
  });

  it("says a change is in the one year a payment is made in, and a year otherwise", () => {
    expect(changePeriod([RATES, ONCE], 2026, 2027)).toBe("in 2026-27");
    expect(changePeriod([RATES, ONCE], 2027, 2027)).toBe(A_YEAR);
    // With another policy in force that year, the change is not all paid once
    expect(changePeriod([{ ...RATES, first_year: 2026 }, ONCE], 2026, 2027)).toBe(A_YEAR);
    expect(changePeriod([], 2027, 2027)).toBe(A_YEAR);
  });
});

describe("the year's control", () => {
  const draw = (value, onChange = vi.fn(), years = YEARS.slice(0, 2)) => {
    render(<YearChoice years={years} value={value} onChange={onChange} measures={[RATES, ONCE]} budgetYear={2027} />);
    return onChange;
  };

  it("is a radio group, with the policies in force in the year chosen", () => {
    draw(2026);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(["2026-27", "2027-28"]);
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    // One tab stop, the checked one
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1]);
    expect(screen.getByTestId("household-year").textContent).toContain("In force in 2026-27: Paid once.");
  });

  it("chooses by click and by arrow key, round the ends", () => {
    const onChange = draw(2027);
    fireEvent.click(screen.getByRole("radio", { name: "2026-27" }));
    expect(onChange).toHaveBeenLastCalledWith(2026);
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith(2026);
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith(2026);
    onChange.mockClear();
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "Enter" });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is not there with one year to choose", () => {
    draw(2027, vi.fn(), YEARS.slice(1, 2));
    expect(screen.queryByTestId("household-year")).toBeNull();
  });
});
