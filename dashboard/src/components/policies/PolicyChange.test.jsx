import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import PolicyChange, { DEFAULT_WIDTH, PHONE_WIDTH } from "./PolicyChange";
import { fiscalLabel } from "./policyParameters";

// Synthetic entries in the contract's shape (results.json measures[].what_changes):
// no figure here is a model's
const point = (year, before, after) => ({ key: String(year), label: fiscalLabel(year), year, before, after });
const row = (label, unit, points, primary = true) => ({ label, unit, primary, points, source: null });
const TWO = [2027, 2028];
const FIVE = [2027, 2028, 2029, 2030, 2031];

const thresholds = {
  display: "path",
  rows: [
    row("Top of the starter rate band, £ of income a year", "currency-GBP", [point(2027, 14000.4, 14500), point(2028, 14100, 14500)]),
    row("Top of the basic rate band, £ of income a year", "currency-GBP", [point(2027, 25000, 26000), point(2028, 25300, 26000)], false),
  ],
};
const rate = {
  display: "before-after",
  rows: [row("Intermediate rate of Scottish income tax", "/1", [point(2027, 0.21, 0.22), point(2028, 0.21, 0.22)])],
};
const weekly = {
  display: "path",
  rows: [row("Scottish Child Payment, £ a week for each child", "currency-GBP", [point(2027, 20.3, 25), point(2028, 21.05, 26.4)])],
};
// Five years, the change in the first two and current law after them
const fiveYears = {
  display: "switch",
  rows: [
    row(
      "Scottish Carer Supplement, £ a week",
      "currency-GBP",
      FIVE.map((year, i) => point(year, 10 + i / 2, i < 2 ? 11 + i / 2 : 10 + i / 2)),
    ),
  ],
};
const flag = {
  display: "before-after",
  rows: [row("New rule in effect", "bool", [point(2027, false, true), point(2028, false, true)])],
};

const show = (entry, props = {}) =>
  render(<PolicyChange entry={entry} years={TWO} direction="cost" name="A policy" {...props} />);
const plot = () => screen.getByRole("img");
const texts = (selector) => [...document.querySelectorAll(selector)].map((node) => node.textContent);
const xs = (selector) => [...document.querySelectorAll(selector)].map((node) => Number(node.getAttribute("x")));

afterEach(cleanup);

describe("What changes", () => {
  it("plots a threshold under current law and with the policy, a step a year", () => {
    show(thresholds);
    const block = screen.getByRole("region", { name: "What changes: A policy" });
    expect(within(block).getByText("What changes")).toBeTruthy();
    expect(within(block).getByText("Top of the starter rate band, £ of income a year")).toBeTruthy();
    expect(within(block).getByText("Current law")).toBeTruthy();
    expect(within(block).getByText("With the policy")).toBeTruthy();
    // The plot says every year in words, for a reader who cannot see it
    expect(plot().getAttribute("aria-label")).toBe(
      "Top of the starter rate band, £ of income a year. 2027-28: £14,000 → £14,500 (+£500); 2028-29: £14,100 → £14,500 (+£400).",
    );
    // One label a year, the axis from the lowest value to the highest
    expect(texts(".pchg-year")).toEqual(["2027-28", "2028-29"]);
    expect(texts(".pchg-tick")).toEqual(["£14,000", "£14,500"]);
    // The gap is labelled where it is largest and where it ends
    expect(texts(".pchg-gap-label")).toEqual(["+£500", "+£400"]);
    // A cost to the Budget is a gain to households
    expect(plot().classList.contains("is-gain")).toBe(true);
  });

  it("puts the years behind a button where the change differs by year, and every change where there are several", () => {
    show(thresholds);
    const years = screen.getByRole("button", { name: "Show the years" });
    expect(years.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(years);
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Year", "Current law", "With the policy", "Change"]);
    expect(within(table).getByRole("rowheader", { name: "2027-28" }).closest("tr").textContent).toBe("2027-28£14,000£14,500+£500");
    fireEvent.click(screen.getByRole("button", { name: "Hide the years" }));
    expect(screen.queryByRole("table")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show every change" }));
    const every = within(screen.getByRole("table")).getAllByRole("rowheader").map((th) => th.textContent);
    expect(every).toEqual([
      "Top of the starter rate band, £ of income a year, 2027-28",
      "Top of the starter rate band, £ of income a year, 2028-29",
      "Top of the basic rate band, £ of income a year, 2027-28",
      "Top of the basic rate band, £ of income a year, 2028-29",
    ]);
    expect(screen.getByRole("table").textContent).toContain("£25,300£26,000+£700");
  });

  it("plots a rate that holds, as its two rates and never as percentage points", () => {
    show(rate, { direction: "revenue" });
    expect(texts(".pchg-tick")).toEqual(["21%", "22%"]);
    // The same gap in both years is labelled once
    expect(texts(".pchg-gap-label")).toEqual(["21% → 22%"]);
    expect(plot().getAttribute("aria-label")).toBe("Intermediate rate of Scottish income tax. 2027-28: 21% → 22%; 2028-29: 21% → 22%.");
    expect(plot().classList.contains("is-loss")).toBe(true);
    // One value, the same each year: nothing more to show behind a button
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("writes an amount that changes each year with its pence", () => {
    show(weekly);
    expect(texts(".pchg-tick")).toEqual(["£20.30", "£26.40"]);
    // The largest gap is also the last: labelled once
    expect(texts(".pchg-gap-label")).toEqual(["+£5.35"]);
    fireEvent.click(screen.getByRole("button", { name: "Show the years" }));
    expect(screen.getByRole("table").textContent).toContain("2028-29£21.05£26.40+£5.35");
  });

  it("says a year in words when it is picked, by the pointer or the arrow keys", () => {
    show(weekly);
    expect(document.querySelector(".pchg-tip")).toBeNull();
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    expect(document.querySelector(".pchg-tip").textContent).toBe("2027-28: £20.30 → £25.00 (+£4.70)");
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    expect(document.querySelector(".pchg-tip").textContent).toBe("2028-29: £21.05 → £26.40 (+£5.35)");
    // The last year: the arrow stays on it
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    expect(document.querySelector(".pchg-tip").textContent).toContain("2028-29");
    fireEvent.keyDown(plot(), { key: "Escape" });
    expect(document.querySelector(".pchg-tip")).toBeNull();
    expect(document.querySelector(".pchg-guide")).toBeNull();
  });

  it("draws five policy years as it draws two, with the years back on current law shown as such", () => {
    show(fiveYears, { years: FIVE });
    expect(texts(".pchg-year")).toEqual(["2027-28", "2028-29", "2029-30", "2030-31", "2031-32"]);
    expect(plot().getAttribute("aria-label")).toContain("2029-30: £11.00, as under current law");
    fireEvent.click(screen.getByRole("button", { name: "Show the years" }));
    const rows = within(screen.getByRole("table")).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(5);
    expect(rows[4].textContent).toBe("2031-32£12.00£12.00no change");
  });

  it.each([
    ["two years", weekly, TWO, ["2027-28", "2028-29"]],
    ["five years", fiveYears, FIVE, ["27-28", "28-29", "29-30", "30-31", "31-32"]],
  ])("fits a 375px phone with %s", (_, entry, years, labels) => {
    // A card on a 375px phone leaves the plot about 300px
    show(entry, { years, width: PHONE_WIDTH });
    expect(Number(plot().getAttribute("width"))).toBe(PHONE_WIDTH);
    // Short year labels where the full ones would run together
    expect(texts(".pchg-year")).toEqual(labels);
    const at = xs(".pchg-year");
    const widest = Math.max(...labels.map((label) => label.length)) * 6.5;
    at.slice(1).forEach((x, i) => expect(x - at[i]).toBeGreaterThan(widest));
    // Every label, tick and gap label inside the plot's width
    for (const x of [...at, ...xs(".pchg-tick"), ...xs(".pchg-gap-label")]) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(PHONE_WIDTH);
    }
    expect(at[at.length - 1] + widest / 2).toBeLessThan(PHONE_WIDTH);
    // The picked year's line keeps inside the plot
    fireEvent.keyDown(plot(), { key: "ArrowRight" });
    const tip = document.querySelector(".pchg-tip");
    const left = parseFloat(tip.style.left);
    const half = parseFloat(tip.style.maxWidth) / 2;
    expect(left - half).toBeGreaterThanOrEqual(0);
    expect(left + half).toBeLessThanOrEqual(PHONE_WIDTH);
  });

  it("uses a card's width before the plot is measured", () => {
    show(rate);
    expect(Number(plot().getAttribute("width"))).toBe(DEFAULT_WIDTH);
  });

  it("gives a switch a table in the plot's place", () => {
    show(flag);
    expect(screen.queryByRole("img")).toBeNull();
    const table = screen.getByRole("table");
    expect(table.textContent).toContain("New rule in effect");
    expect(within(table).getByRole("rowheader", { name: "2027-28" }).closest("tr").textContent).toBe("2027-28NoYesNo → Yes");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("draws nothing for an entry with nothing that changes", () => {
    const same = { display: "path", rows: [row("Same", "/1", [point(2027, 0.1, 0.1), point(2028, 0.1, 0.1)])] };
    const { container } = show(same);
    expect(container.innerHTML).toBe("");
  });
});
