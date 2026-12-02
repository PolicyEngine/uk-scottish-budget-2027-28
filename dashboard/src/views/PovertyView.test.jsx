import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import PovertyView from "./PovertyView";
import ChildPovertyCard from "../components/poverty/ChildPovertyCard";
import PolicyPovertyCard, { POLICY_POVERTY_FALLBACK } from "../components/poverty/PolicyPovertyCard";
import { formatPoints, povertyCsv, povertyPoints, povertySentence } from "../components/poverty/povertyData";
import {
  TOGETHER,
  hasPolicyRows,
  pointDecimals,
  policyPovertyCsv,
  policyPovertyRows,
  policyPovertySentence,
} from "../components/poverty/policyPovertyData";
import { NOT_AVAILABLE, PENDING } from "../components/NotAvailable";
import { buildMeasureCatalogue } from "../utils/measureCatalogue";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

const years = results.meta.years;
const WITHHELD = "fewer than 3 survey households";

// Synthetic policies and rows, not results: three policies on their own and the package, after and before housing costs
const impact = [{ year: 2027, value_bn: -0.1, survey_households: "30+" }];
const POLICIES = buildMeasureCatalogue(
  ["a", "b", "c", "later"].map((id) => ({ id, name: `Policy ${id.toUpperCase()}`, description: id, topic: "income_tax", budgetary_impact: impact })),
).displayable;
const row = (measure_id, basis, baseline_rate, reform_rate) => ({
  measure_id,
  year: 2027,
  group: "children",
  basis,
  baseline_rate,
  reform_rate,
  change_count: measure_id === "package" ? -2000 : null,
  survey_households: "30+",
});
const held = (measure_id, basis) => ({
  measure_id,
  year: 2027,
  group: "children",
  basis,
  baseline_rate: null,
  reform_rate: null,
  change_count: null,
  survey_households: null,
  withheld: WITHHELD,
});
const ROWS = [
  row("package", "ahc", 0.25, 0.23),
  row("a", "ahc", 0.25, 0.246),
  row("b", "ahc", 0.25, 0.238),
  row("c", "ahc", 0.25, 0.251),
  row("package", "bhc", 0.2, 0.19),
  row("a", "bhc", 0.2, 0.2),
  row("b", "bhc", 0.2, 0.193),
  row("c", "bhc", 0.2, 0.2004),
];
const ABC = POLICIES.filter((m) => m.id !== "later");

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty"));
afterEach(cleanup);

describe("Poverty", () => {
  it("is pending while results.json has no poverty rows, in both cards", () => {
    render(<PovertyView data={results} year={years[0]} years={years} />);
    expect(within(screen.getByTestId("child-poverty-card")).getByText(PENDING)).toBeTruthy();
    expect(within(screen.getByTestId("poverty-policies-card")).getByText(PENDING)).toBeTruthy();
    expect(screen.getByText(/See without them/)).toBeTruthy();
  });

  it("says the per-policy card is not available in a file without the table, or with the package's rows only", () => {
    const { poverty: _poverty, ...without } = results;
    render(<PovertyView data={without} year={years[0]} years={years} selected={ABC} />);
    expect(within(screen.getByTestId("poverty-policies-card")).getByText(NOT_AVAILABLE)).toBeTruthy();
    cleanup();
    const packageOnly = ROWS.filter((r) => r.measure_id === "package");
    expect(hasPolicyRows(packageOnly)).toBe(false);
    render(<PovertyView data={{ ...results, poverty: packageOnly }} year={years[0]} years={years} selected={ABC} />);
    expect(within(screen.getByTestId("poverty-policies-card")).getByText(NOT_AVAILABLE)).toBeTruthy();
    // The card above still draws the package
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("23.0%");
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
    expect(tiles.textContent).toContain("−1,000");
  });

  it("keeps the child poverty card on the package's rows once each policy has rows of its own", () => {
    // A policy's row first, so a card that took the first row for the year would read it
    const rows = [row("b", "ahc", 0.25, 0.238), ...ROWS];
    const [point] = povertyPoints(rows, years, "ahc");
    expect(point).toMatchObject({ withheld: false, change: -2, baseline: 0.25, reform: 0.23, count: -2000 });
    // A policy's row has no count of children; the package's point is not withheld for it
    const policyHeld = [...ROWS.filter((r) => r.measure_id === "package"), held("a", "ahc"), held("b", "ahc"), held("c", "ahc")];
    expect(povertyPoints(policyHeld, years, "ahc")[0].withheld).toBe(false);
    render(<PovertyView data={{ ...results, poverty: rows }} year={years[0]} years={years} selected={ABC} />);
    const tiles = screen.getByTestId("poverty-tiles");
    expect(tiles.textContent).toContain("25.0%");
    expect(tiles.textContent).toContain("23.0%");
    expect(tiles.textContent).toContain("−2,000");
  });
});

describe("Which policies move child poverty", () => {
  it("reads each selected policy's own row, largest change first, then the package's", () => {
    const read = policyPovertyRows(ROWS, ABC, 2027, "ahc");
    expect(read.policies.map((p) => [p.id, p.change])).toEqual([
      ["b", -1.2],
      ["a", -0.4],
      ["c", 0.1],
    ]);
    expect(read.together).toMatchObject({ id: "package", kind: "package", name: TOGETHER, change: -2, withheld: false });
    expect(read.absent).toEqual([]);
    // Only the selected policies, and one without a row for the year is named apart
    const some = policyPovertyRows(ROWS, POLICIES.filter((m) => ["a", "later"].includes(m.id)), 2027, "ahc");
    expect(some.policies.map((p) => p.id)).toEqual(["a"]);
    expect(some.absent.map((m) => m.id)).toEqual(["later"]);
    expect(some.together.change).toBe(-2);
  });

  it("shows the changes at the decimals the smallest needs, never as zero", () => {
    expect(pointDecimals([-1.2, -0.4, 0.1])).toBe(1);
    expect(pointDecimals([-0.7, 0, 0.04])).toBe(2);
    expect(pointDecimals([0.004])).toBe(3);
    expect(pointDecimals([])).toBe(1);
    expect(formatPoints(0.04, 2)).toBe("+0.04 points");
    expect(formatPoints(-0.004, 2)).toBe("0.00 points");
    expect(formatPoints(-0.4)).toBe("−0.4 points");
  });

  it("names the largest change in its sentence, and nothing when a figure is withheld", () => {
    const read = policyPovertyRows(ROWS, ABC, 2027, "ahc");
    expect(policyPovertySentence(read, { yearLabel: "2027-28", basis: "ahc" })).toBe(
      "Of the selected policies on their own, the largest change in 2027-28 comes from Policy B: a fall of 1.2 points in the share of children in relative poverty after housing costs.",
    );
    const one = policyPovertyRows(ROWS, ABC.filter((m) => m.id === "c"), 2027, "ahc");
    expect(policyPovertySentence(one, { yearLabel: "2027-28", basis: "ahc" })).toBe(
      "In 2027-28, Policy C on its own brings a rise of 0.1 points in the share of children in relative poverty after housing costs.",
    );
    const flat = policyPovertyRows(ROWS, ABC.filter((m) => m.id === "a"), 2027, "bhc");
    expect(policyPovertySentence(flat, { yearLabel: "2027-28", basis: "bhc" })).toBe(
      "In 2027-28, Policy A on its own leaves the share of children in relative poverty before housing costs almost unchanged.",
    );
    const withheld = policyPovertyRows([ROWS[0], held("a", "ahc"), held("b", "ahc"), held("c", "ahc")], ABC, 2027, "ahc");
    expect(policyPovertySentence(withheld, { yearLabel: "2027-28", basis: "ahc" })).toBeNull();
    expect(policyPovertySentence(policyPovertyRows(ROWS, [], 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" })).toBeNull();
  });

  it("draws one bar per policy and a separate one for the package, and says they do not add up", () => {
    render(<PovertyView data={{ ...results, poverty: ROWS }} year={years[0]} years={years} selected={ABC} />);
    const card = screen.getByTestId("poverty-policies-card");
    expect(card.textContent).toContain("Which policies move child poverty, 2027-28");
    expect(card.textContent).toContain("the largest change in 2027-28 comes from Policy B: a fall of 1.2 points");
    const rows = within(screen.getByTestId("poverty-policies-rows")).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Policy B−1.2 points",
      "Policy A−0.4 points",
      "Policy C+0.1 points",
      `${TOGETHER}−2.0 points`,
    ]);
    for (const id of ["a", "b", "c", "package"]) expect(screen.getByTestId(`poverty-bar-${id}`)).toBeTruthy();
    // The package's row is its own kind of row, with its own bar colour
    expect(screen.getByTestId("poverty-policy-package").className).toContain("pp-package");
    expect(screen.getByTestId("poverty-bar-package").style.background).not.toBe(screen.getByTestId("poverty-bar-b").style.background);
    expect(screen.getByTestId("poverty-not-additive-note").textContent).toContain("The policies' own changes do not add up to it.");
    expect(within(card).queryByText(NOT_AVAILABLE)).toBeNull();
  });

  it("follows the housing costs choice of the card above", () => {
    render(<PovertyView data={{ ...results, poverty: ROWS }} year={years[0]} years={years} selected={ABC} />);
    const above = screen.getByTestId("child-poverty-card");
    fireEvent.click(within(above).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Before housing costs" }));
    expect(window.location.search).toContain("poverty=bhc");
    const rows = within(screen.getByTestId("poverty-policies-rows")).getAllByRole("row");
    // Before housing costs: B −0.7, C +0.04 and A no change, at the two decimals the smallest needs
    expect(rows.map((r) => r.textContent)).toEqual([
      "Policy B−0.70 points",
      "Policy C+0.04 points",
      "Policy ANo change",
      `${TOGETHER}−1.00 points`,
    ]);
    expect(screen.queryByTestId("poverty-bar-a")).toBeNull();
    expect(within(screen.getByTestId("poverty-policies-card")).getByRole("button", { name: /^Options: Before housing costs/ })).toBeTruthy();
  });

  it("shows a withheld policy as withheld with no bar, and keeps the package's bar", () => {
    const rows = [ROWS[0], held("a", "ahc"), held("b", "ahc"), held("c", "ahc")];
    render(<PolicyPovertyCard rows={rows} selected={ABC} year={years[0]} basis="ahc" />);
    const card = screen.getByTestId("poverty-policies-card");
    for (const id of ["a", "b", "c"]) {
      expect(screen.getByTestId(`poverty-policy-${id}`).textContent).toMatch(/withheld$/);
      expect(screen.queryByTestId(`poverty-bar-${id}`)).toBeNull();
    }
    expect(screen.getByTestId("poverty-bar-package")).toBeTruthy();
    expect(screen.getByTestId("poverty-policy-package").textContent).toBe(`${TOGETHER}−2.0 points`);
    // Never in words, and never a 0
    expect(card.querySelector(".chart-description").textContent).toBe(POLICY_POVERTY_FALLBACK);
    expect(screen.getByTestId("poverty-policies-rows").textContent).not.toMatch(/Policy [ABC][−+]?0/);
    expect(screen.getByTestId("poverty-withheld-note").textContent).toContain("Withheld: each selected policy's own change.");
    const csv = policyPovertyCsv(policyPovertyRows(rows, ABC, 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" });
    for (const name of ["Policy A", "Policy B", "Policy C"]) expect(csv).toContain(`${name},withheld,withheld,withheld`);
    expect(csv).toContain(`${TOGETHER},0.25,0.23,-2`);
  });

  it("writes the CSV of the rows shown, in the card's order", () => {
    const csv = policyPovertyCsv(policyPovertyRows(ROWS, ABC, 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" });
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe('"# Change in the child poverty rate by policy, 2027-28 (relative poverty, after housing costs)"');
    expect(lines.slice(2, 7)).toEqual([
      "Policy,Current law,With the policy,Change (percentage points)",
      "Policy B,0.25,0.238,-1.2",
      "Policy A,0.25,0.246,-0.4",
      "Policy C,0.25,0.251,0.1",
      `${TOGETHER},0.25,0.23,-2`,
    ]);
    expect(csv).toContain("the policies' own changes do not add up to the change from all of them together");
  });

  it("asks for a selection, and says when no selected policy has a figure for the year", () => {
    render(<PolicyPovertyCard rows={ROWS} selected={[]} year={years[0]} basis="ahc" />);
    expect(screen.getByTestId("poverty-policies-empty").textContent).toBe("Select one or more policies to see each one's own change in child poverty.");
    cleanup();
    render(<PolicyPovertyCard rows={ROWS} selected={POLICIES.filter((m) => m.id === "later")} year={years[0]} basis="ahc" />);
    expect(screen.getByTestId("poverty-policies-empty").textContent).toBe("None of the selected policies has a child poverty figure for 2027-28.");
    cleanup();
    render(<PolicyPovertyCard rows={ROWS} selected={POLICIES} year={years[0]} basis="ahc" />);
    expect(screen.getByTestId("poverty-absent-note").textContent).toBe("No child poverty figure for 2027-28: Policy LATER.");
  });
});
