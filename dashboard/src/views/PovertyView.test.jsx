import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import PovertyView from "./PovertyView";
import PovertyRateCard, { povertyRateTitle } from "../components/poverty/PovertyRateCard";
import PolicyPovertyCard, { policyPovertyFallback, policyPovertyTitle } from "../components/poverty/PolicyPovertyCard";
import { formatPoints, povertyCsv, povertyPoints, povertySentence } from "../components/poverty/povertyData";
import { POVERTY_GROUPS, groupOption, offeredGroups, resolveGroup } from "../components/poverty/povertyGroup";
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

// Synthetic policies and rows, not results: three policies on their own and the package, after and before housing
// costs. ROWS is a file from before the four groups (children only); GROUPED has all four
const impact = [{ year: 2027, value_bn: -0.1, survey_households: "30+" }];
const POLICIES = buildMeasureCatalogue(
  ["a", "b", "c", "later"].map((id) => ({ id, name: `Policy ${id.toUpperCase()}`, description: id, topic: "income_tax", budgetary_impact: impact })),
).displayable;
// The package's change in people: the three groups add up to all people
const COUNTS = { all: -9000, children: -2000, working_age: -6000, pensioners: -1000 };
const row = (measure_id, basis, baseline_rate, reform_rate, group = "children") => ({
  measure_id,
  year: 2027,
  group,
  basis,
  baseline_rate,
  reform_rate,
  change_count: measure_id === "package" ? COUNTS[group] : null,
  survey_households: "30+",
});
const held = (measure_id, basis, group = "children") => ({
  measure_id,
  year: 2027,
  group,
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
const GROUPED = [
  // Children first, as an older file has them: all people is still the default
  ...ROWS,
  row("package", "ahc", 0.2, 0.19, "all"),
  row("a", "ahc", 0.2, 0.198, "all"),
  row("b", "ahc", 0.2, 0.194, "all"),
  row("c", "ahc", 0.2, 0.2004, "all"),
  row("package", "bhc", 0.17, 0.165, "all"),
  row("a", "bhc", 0.17, 0.17, "all"),
  row("b", "bhc", 0.17, 0.166, "all"),
  row("c", "bhc", 0.17, 0.1702, "all"),
  row("package", "ahc", 0.21, 0.2, "working_age"),
  row("a", "ahc", 0.21, 0.209, "working_age"),
  row("b", "ahc", 0.21, 0.203, "working_age"),
  row("c", "ahc", 0.21, 0.21, "working_age"),
  // Pensioners: the package's row is shown, each policy's own is withheld
  row("package", "ahc", 0.15, 0.147, "pensioners"),
  held("a", "ahc", "pensioners"),
  held("b", "ahc", "pensioners"),
  held("c", "ahc", "pensioners"),
];
const openOptions = (cardId) => fireEvent.click(within(screen.getByTestId(cardId)).getByRole("button", { name: /^Options:/ }));
const titleOf = (cardId) => screen.getByTestId(cardId).querySelector(".title-text").textContent;
const view = (poverty, selected = ABC) => render(<PovertyView data={{ ...results, poverty }} year={years[0]} years={years} selected={selected} />);

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty"));
afterEach(cleanup);

describe("Poverty", () => {
  it("is pending while results.json has no poverty rows, in both cards", () => {
    render(<PovertyView data={results} year={years[0]} years={years} />);
    expect(within(screen.getByTestId("poverty-rate-card")).getByText(PENDING)).toBeTruthy();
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
    render(<PovertyRateCard rows={rows} years={years} year={years[0]} />);
    const tiles = screen.getByTestId("poverty-tiles");
    expect(within(tiles).getAllByText("withheld")).toHaveLength(3);
    // No bar for the withheld year; its tick says withheld
    const card = screen.getByTestId("poverty-rate-card");
    expect(card.querySelector(".recharts-surface")).toBeTruthy();
    expect(card.querySelector(".recharts-surface").textContent).toContain("withheld");
    expect(tiles.textContent).not.toMatch(/\d%/);
    expect(povertySentence(povertyPoints(rows, years, "ahc")[0], "ahc")).toBeNull();
    expect(povertyCsv(povertyPoints(rows, years, "ahc"), "ahc")).toContain("2027-28,Children,withheld,withheld,withheld,withheld");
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
    render(<PovertyRateCard rows={rows} years={years} year={years[0]} />);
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

describe("Which policies move poverty", () => {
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
    expect(card.textContent).toContain("Which policies move poverty among children, 2027-28");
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
    openOptions("poverty-rate-card");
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
    expect(card.querySelector(".chart-description").textContent).toBe(policyPovertyFallback("children"));
    expect(screen.getByTestId("poverty-policies-rows").textContent).not.toMatch(/Policy [ABC][−+]?0/);
    expect(screen.getByTestId("poverty-withheld-note").textContent).toContain("Withheld: each selected policy's own change.");
    const csv = policyPovertyCsv(policyPovertyRows(rows, ABC, 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" });
    for (const name of ["Policy A", "Policy B", "Policy C"]) expect(csv).toContain(`${name},Children,withheld,withheld,withheld`);
    expect(csv).toContain(`${TOGETHER},Children,0.25,0.23,-2`);
  });

  it("writes the CSV of the rows shown, in the card's order", () => {
    const csv = policyPovertyCsv(policyPovertyRows(ROWS, ABC, 2027, "ahc"), { yearLabel: "2027-28", basis: "ahc" });
    const lines = csv.replace(/^﻿/, "").trim().split("\r\n");
    expect(lines[0]).toBe('"# Change in the poverty rate among children by policy, 2027-28 (relative poverty, after housing costs)"');
    expect(lines.slice(2, 7)).toEqual([
      "Policy,Group,Current law,With the policy,Change (percentage points)",
      "Policy B,Children,0.25,0.238,-1.2",
      "Policy A,Children,0.25,0.246,-0.4",
      "Policy C,Children,0.25,0.251,0.1",
      `${TOGETHER},Children,0.25,0.23,-2`,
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

describe("The people in poverty", () => {
  it("offers the groups the file has rows for, all people first", () => {
    expect(offeredGroups(GROUPED).map((g) => g.label)).toEqual(["All people", "Children", "Working-age adults", "Pensioners"]);
    expect(offeredGroups(ROWS).map((g) => g.value)).toEqual(["children"]);
    expect(offeredGroups([])).toEqual([]);
    expect(offeredGroups(undefined)).toEqual([]);
    // A file with two of the groups offers those two
    const two = GROUPED.filter((r) => ["all", "children"].includes(r.group));
    expect(groupOption(two, "all", () => {}).options).toEqual([
      { value: "all", label: "All people" },
      { value: "children", label: "Children" },
    ]);
    // A choice of one is no choice
    expect(groupOption(ROWS, "children", () => {})).toBeNull();
    expect(groupOption([], "all", () => {})).toBeNull();
  });

  it("shows all people unless the address asks for a group the file has", () => {
    expect(resolveGroup(GROUPED, null)).toBe("all");
    expect(resolveGroup(GROUPED, "pensioners")).toBe("pensioners");
    expect(resolveGroup(GROUPED, "someone")).toBe("all");
    // Children's rows only: children, whatever is asked for
    expect(resolveGroup(ROWS, null)).toBe("children");
    expect(resolveGroup(ROWS, "all")).toBe("children");
    expect(resolveGroup(ROWS, "pensioners")).toBe("children");
    // No rows yet: titled for all people, as the cards will be
    expect(resolveGroup([], null)).toBe("all");
    expect(resolveGroup(undefined, "children")).toBe("all");
  });

  it("titles both cards and words their sentences for the group", () => {
    expect(POVERTY_GROUPS.map((g) => povertyRateTitle(g.value))).toEqual([
      "Change in the poverty rate",
      "Change in the poverty rate among children",
      "Change in the poverty rate among working-age adults",
      "Change in the poverty rate among pensioners",
    ]);
    expect(POVERTY_GROUPS.map((g) => policyPovertyTitle(g.value))).toEqual([
      "Which policies move poverty",
      "Which policies move poverty among children",
      "Which policies move poverty among working-age adults",
      "Which policies move poverty among pensioners",
    ]);
    expect(policyPovertyFallback("all")).toBe("The change in the poverty rate from each selected policy on its own, largest first.");
    expect(policyPovertyFallback("pensioners")).toBe(
      "The change in the poverty rate among pensioners from each selected policy on its own, largest first.",
    );
    const sentence = (group, basis = "ahc") => povertySentence(povertyPoints(GROUPED, years, basis, group)[0], basis);
    expect(sentence("all")).toBe("In 2027-28, the measures lower the share of people in relative poverty after housing costs by 1.0 points.");
    expect(sentence("all", "bhc")).toBe("In 2027-28, the measures lower the share of people in relative poverty before housing costs by 0.5 points.");
    expect(sentence("children")).toBe("In 2027-28, the measures lower the share of children in relative poverty after housing costs by 2.0 points.");
    expect(sentence("working_age")).toBe(
      "In 2027-28, the measures lower the share of working-age adults in relative poverty after housing costs by 1.0 points.",
    );
    expect(sentence("pensioners")).toBe("In 2027-28, the measures lower the share of pensioners in relative poverty after housing costs by 0.3 points.");
    const policies = (group) => policyPovertySentence(policyPovertyRows(GROUPED, ABC, 2027, "ahc", group), { yearLabel: "2027-28", basis: "ahc" });
    expect(policies("all")).toBe(
      "Of the selected policies on their own, the largest change in 2027-28 comes from Policy B: a fall of 0.6 points in the share of people in relative poverty after housing costs.",
    );
    expect(policies("working_age")).toBe(
      "Of the selected policies on their own, the largest change in 2027-28 comes from Policy B: a fall of 0.7 points in the share of working-age adults in relative poverty after housing costs.",
    );
    // Pensioners' own rows are withheld: never put into words
    expect(policies("pensioners")).toBeNull();
  });

  it("opens on all people: the titles, the sentence, the tiles and the count of people", () => {
    view(GROUPED);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate");
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty, 2027-28");
    expect(screen.getByTestId("poverty-view").textContent).toContain("Poverty in Scotland, with every measure together.");
    expect(screen.getByTestId("poverty-view").textContent).toContain("The change in poverty from each policy on its own.");
    expect(screen.getByTestId("poverty-rate-card").querySelector(".chart-description").textContent).toBe(
      "In 2027-28, the measures lower the share of people in relative poverty after housing costs by 1.0 points.",
    );
    const tiles = [...screen.getByTestId("poverty-tiles").querySelectorAll(".stat-tile")].map((t) => [
      t.querySelector(".stat-label").textContent,
      t.querySelector(".stat-value").textContent,
    ]);
    expect(tiles).toEqual([
      ["People in poverty, current law", "20.0%"],
      ["People in poverty, with the measures", "19.0%"],
      ["People in poverty, change", "−9,000"],
    ]);
    const rows = within(screen.getByTestId("poverty-policies-rows")).getAllByRole("row");
    expect(rows.map((r) => r.textContent)).toEqual([
      "Policy B−0.60 points",
      "Policy A−0.20 points",
      "Policy C+0.04 points",
      `${TOGETHER}−1.00 points`,
    ]);
    expect(screen.getByRole("table").getAttribute("aria-label")).toBe("Change in the poverty rate by policy, 2027-28");
    // All people is the default, so the address does not name it; both cards' Options say it
    expect(window.location.search).not.toContain("people=");
    for (const id of ["poverty-rate-card", "poverty-policies-card"]) {
      expect(within(screen.getByTestId(id)).getByRole("button", { name: "Options: After housing costs · All people" })).toBeTruthy();
    }
  });

  it("moves both cards to the group chosen in either, and keeps it in the address", () => {
    view(GROUPED);
    openOptions("poverty-rate-card");
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual([
      "After housing costs",
      "Before housing costs",
      "All people",
      "Children",
      "Working-age adults",
      "Pensioners",
    ]);
    fireEvent.click(screen.getByRole("radio", { name: "Children" }));
    expect(window.location.search).toContain("people=children");
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate among children");
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty among children, 2027-28");
    expect(screen.getByTestId("poverty-view").textContent).toContain("Poverty among children in Scotland, with every measure together.");
    expect(screen.getByTestId("poverty-view").textContent).toContain("The change in child poverty from each policy on its own.");
    const tiles = screen.getByTestId("poverty-tiles");
    expect([...tiles.querySelectorAll(".stat-label")].map((l) => l.textContent)).toEqual([
      "Children in poverty, current law",
      "Children in poverty, with the measures",
      "Children in poverty, change",
    ]);
    expect(tiles.textContent).toContain("−2,000");
    expect(screen.getByTestId("poverty-policy-b").textContent).toBe("Policy B−1.2 points");
    cleanup();
    // From the card below, and back to all people: the address drops the choice
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=children");
    view(GROUPED);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate among children");
    openOptions("poverty-policies-card");
    fireEvent.click(screen.getByRole("radio", { name: "Working-age adults" }));
    expect(window.location.search).toContain("people=working_age");
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate among working-age adults");
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("Working-age adults in poverty, change");
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("−6,000");
    expect(screen.getByTestId("poverty-policy-c").textContent).toBe("Policy CNo change");
    fireEvent.click(screen.getByRole("radio", { name: "All people" }));
    expect(window.location.search).not.toContain("people=");
    expect(window.location.search).toContain("sub=poverty");
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty, 2027-28");
  });

  it("reads the group and the housing costs from the address together", () => {
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&poverty=bhc&people=all");
    view(GROUPED);
    expect(screen.getByTestId("poverty-rate-card").querySelector(".chart-description").textContent).toBe(
      "In 2027-28, the measures lower the share of people in relative poverty before housing costs by 0.5 points.",
    );
    expect(screen.getByTestId("poverty-policy-b").textContent).toBe("Policy B−0.40 points");
    expect(screen.getByTestId("poverty-policy-a").textContent).toBe("Policy ANo change");
    cleanup();
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=pensioners");
    view(GROUPED);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate among pensioners");
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("Pensioners in poverty, change");
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("−1,000");
    expect(within(screen.getByTestId("poverty-rate-card")).getByRole("button", { name: "Options: After housing costs · Pensioners" })).toBeTruthy();
  });

  it("shows a file with children's rows only as children, with no choice of people", () => {
    // An address from a file with the groups is not followed into a group this file does not have
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=pensioners");
    view(ROWS);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate among children");
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty among children, 2027-28");
    const tiles = screen.getByTestId("poverty-tiles");
    expect(tiles.textContent).toContain("Children in poverty, current law");
    expect(tiles.textContent).toContain("−2,000");
    for (const id of ["poverty-rate-card", "poverty-policies-card"]) {
      expect(within(screen.getByTestId(id)).getByRole("button", { name: "Options: After housing costs" })).toBeTruthy();
    }
    openOptions("poverty-rate-card");
    expect(screen.getAllByRole("radio").map((r) => r.textContent)).toEqual(["After housing costs", "Before housing costs"]);
  });

  it("titles the cards for all people while the table is empty or absent", () => {
    render(<PovertyView data={results} year={years[0]} years={years} />);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate");
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty, 2027-28");
    expect(within(screen.getByTestId("poverty-rate-card")).getByRole("button", { name: "Options: After housing costs" })).toBeTruthy();
  });

  it("shows a withheld group as withheld, never as another group's figure", () => {
    // All people's package row is withheld; children's is not
    const rows = [...GROUPED.filter((r) => !(r.group === "all" && r.measure_id === "package" && r.basis === "ahc")), held("package", "ahc", "all")];
    view(rows);
    expect(titleOf("poverty-rate-card")).toBe("Change in the poverty rate");
    const tiles = screen.getByTestId("poverty-tiles");
    expect(within(tiles).getAllByText("withheld")).toHaveLength(3);
    expect(tiles.textContent).toContain("People in poverty, change");
    expect(tiles.textContent).not.toMatch(/\d/);
    expect(screen.getByTestId("poverty-rate-card").querySelector(".chart-description").textContent).toBe(
      "The change in the share of people in relative poverty after housing costs, every measure together.",
    );
    expect(screen.getByTestId("poverty-policy-package").textContent).toBe(`${TOGETHER}withheld`);
    expect(screen.queryByTestId("poverty-bar-package")).toBeNull();
    expect(povertyCsv(povertyPoints(rows, years, "ahc", "all"), "ahc")).toContain("2027-28,All people,withheld,withheld,withheld,withheld");
    cleanup();
    // Pensioners: each policy's own row withheld, the package's shown
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=pensioners");
    view(GROUPED);
    for (const id of ["a", "b", "c"]) {
      expect(screen.getByTestId(`poverty-policy-${id}`).textContent).toMatch(/withheld$/);
      expect(screen.queryByTestId(`poverty-bar-${id}`)).toBeNull();
    }
    expect(screen.getByTestId("poverty-policy-package").textContent).toBe(`${TOGETHER}−0.3 points`);
    expect(screen.getByTestId("poverty-policies-card").querySelector(".chart-description").textContent).toBe(policyPovertyFallback("pensioners"));
    expect(screen.getByTestId("poverty-withheld-note").textContent).toContain("Withheld: each selected policy's own change.");
    const csv = policyPovertyCsv(policyPovertyRows(GROUPED, ABC, 2027, "ahc", "pensioners"), { yearLabel: "2027-28", basis: "ahc" });
    for (const name of ["Policy A", "Policy B", "Policy C"]) expect(csv).toContain(`${name},Pensioners,withheld,withheld,withheld`);
    expect(csv).toContain(`${TOGETHER},Pensioners,0.15,0.147,-0.3`);
  });

  it("names the group in both CSVs, in a column of its own", () => {
    const lines = (csv) => csv.replace(/^\uFEFF/, "").trim().split("\r\n");
    const rate = lines(povertyCsv(povertyPoints(GROUPED, years, "ahc", "all"), "ahc"));
    expect(rate[0]).toBe('"# Poverty in Scotland (relative poverty), after housing costs, all measures together"');
    expect(rate[1]).toContain("rates as shares of people (0 to 1); change in percentage points; people");
    expect(rate[2]).toBe('Year,Group,Current law,With the measures,Change (percentage points),"People in poverty, change"');
    expect(rate[3]).toBe("2027-28,All people,0.2,0.19,-1,-9000");
    const working = lines(povertyCsv(povertyPoints(GROUPED, years, "ahc", "working_age"), "ahc"));
    expect(working[0]).toBe('"# Poverty among working-age adults in Scotland (relative poverty), after housing costs, all measures together"');
    expect(working[2]).toContain('"Working-age adults in poverty, change"');
    expect(working[3]).toBe("2027-28,Working-age adults,0.21,0.2,-1,-6000");
    const policies = lines(policyPovertyCsv(policyPovertyRows(GROUPED, ABC, 2027, "ahc", "all"), { yearLabel: "2027-28", basis: "ahc" }));
    expect(policies[0]).toBe('"# Change in the poverty rate by policy, 2027-28 (relative poverty, after housing costs)"');
    expect(policies[1]).toContain("rates as shares of people (0 to 1)");
    expect(policies.slice(2, 7)).toEqual([
      "Policy,Group,Current law,With the policy,Change (percentage points)",
      "Policy B,All people,0.2,0.194,-0.6",
      "Policy A,All people,0.2,0.198,-0.2",
      "Policy C,All people,0.2,0.2004,0.04",
      `${TOGETHER},All people,0.2,0.19,-1`,
    ]);
  });

  it("says who the figures are about in About this chart, and defines the groups where the file has them", () => {
    const about = (cardId) => {
      const card = screen.getByTestId(cardId);
      fireEvent.click(within(card).getByRole("button", { name: "About this chart" }));
      return card.textContent;
    };
    view(GROUPED);
    expect(about("poverty-rate-card")).toContain("The change in the share of people in Scotland in relative poverty, with every measure together");
    expect(about("poverty-rate-card")).toContain("Children, working-age adults and pensioners");
    expect(about("poverty-policies-card")).toContain("The change in the share of people in Scotland in relative poverty from each selected policy on its own");
    expect(about("poverty-policies-card")).toContain("Each person is in one group, so the three add up to all people.");
    cleanup();
    view(ROWS);
    expect(about("poverty-rate-card")).toContain("The change in the share of children in Scotland in relative poverty, with every measure together");
    expect(about("poverty-rate-card")).not.toContain("Children, working-age adults and pensioners");
  });

  it("says the per-policy card is not available for a group with the package's rows only", () => {
    // Each policy's own rows for children only, the package's for all people too
    const rows = [...ROWS, row("package", "ahc", 0.2, 0.19, "all")];
    expect(hasPolicyRows(rows, "all")).toBe(false);
    expect(hasPolicyRows(rows, "children")).toBe(true);
    view(rows);
    expect(titleOf("poverty-policies-card")).toBe("Which policies move poverty, 2027-28");
    expect(within(screen.getByTestId("poverty-policies-card")).getByText(NOT_AVAILABLE)).toBeTruthy();
    expect(screen.getByTestId("poverty-tiles").textContent).toContain("−9,000");
  });

  it("words the empty states and the note on policies without a figure for the group", () => {
    render(<PolicyPovertyCard rows={GROUPED} selected={[]} year={years[0]} basis="ahc" />);
    expect(screen.getByTestId("poverty-policies-empty").textContent).toBe("Select one or more policies to see each one's own change in poverty.");
    cleanup();
    render(<PolicyPovertyCard rows={GROUPED} selected={POLICIES.filter((m) => m.id === "later")} year={years[0]} basis="ahc" group="working_age" />);
    expect(screen.getByTestId("poverty-policies-empty").textContent).toBe("None of the selected policies has a working-age poverty figure for 2027-28.");
    cleanup();
    render(<PolicyPovertyCard rows={GROUPED} selected={POLICIES} year={years[0]} basis="ahc" group="pensioners" />);
    expect(screen.getByTestId("poverty-absent-note").textContent).toBe("No pensioner poverty figure for 2027-28: Policy LATER.");
    cleanup();
    render(<PolicyPovertyCard rows={GROUPED} selected={POLICIES} year={years[0]} basis="ahc" />);
    expect(screen.getByTestId("poverty-absent-note").textContent).toBe("No poverty figure for 2027-28: Policy LATER.");
  });
});
