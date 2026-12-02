// "Where you sit", after the Autumn Budget 2026 dashboard's
// personal/IncomePositionChart.test.jsx: the two cards' keys, options and
// words, on results.json's tables.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { DATA, EXAMPLE, reducedMotion, without } from "../../test/householdResultFixture";
import { exampleToAnswer } from "./answer";
import { positionFor } from "./incomePlace";
import { changeFromLine, niceTicks } from "./IncomePositionChart";
import WhereYouSit from "./WhereYouSit";

beforeEach(() => vi.stubGlobal("matchMedia", reducedMotion));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show({ row = EXAMPLE, data = DATA, pending = false, steps = null } = {}) {
  const answer = exampleToAnswer(row);
  return render(<WhereYouSit answer={answer} place={positionFor(answer, data, pending)} data={data} id="where-you-sit" policySteps={steps} name="single_test" />);
}

const where = () => screen.getByTestId("position-where");
const compare = () => screen.getByTestId("position-compare");
const gainsAlt = () => compare().querySelector('[role="img"]').getAttribute("aria-label");
/** Choose an option in a card's Options pill (still open just after a choice). */
function choose(card, option) {
  const pill = within(card).getByRole("button", { name: /^Options: / });
  if (pill.getAttribute("aria-expanded") !== "true") fireEvent.click(pill);
  fireEvent.click(within(card).getByRole("radio", { name: option }));
}
const heldBack = (ids) => (...tenths) => ({
  ...DATA,
  decile_impact: DATA.decile_impact.map((cell) =>
    ids(cell.measure_id) && tenths.includes(cell.decile)
      ? { ...cell, avg_change_gbp: null, pct_change: null, survey_households: null, withheld: "too few survey households" }
      : cell,
  ),
});
/** The file with every measure's cell in some tenths held back. */
const held = heldBack(() => true);
/** The file with one measure's cell in some tenths held back. */
const partly = heldBack((id) => id === "beta");

describe("Where you sit", () => {
  it("has its heading and both cards, named and dated", () => {
    show();
    expect(screen.getByRole("heading", { level: 2, name: "Where you sit" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Where your income sits, 2027-28", "How your change compares, 2027-28"]);
    expect(where().textContent).toContain("How many people in Scotland live at each household income");
    expect(compare().textContent).toContain("for each tenth of people in Scotland by income; you're in the fifth (+0.53%).");
  });

  it("keys the Spread view under the plot: your tenth's band, the curve, you and the median lines", () => {
    show();
    const labels = [...where().querySelectorAll(".chart-legend .series-toggle-label")].map((node) => node.textContent);
    expect(labels).toEqual(["Your income tenth", "Share of people at each income", "You", "Median and its half/double"]);
    expect(where().querySelector('[role="img"]').getAttribute("aria-label")).toBe(
      "The income distribution in Scotland with the policies, on a log scale, with you at the 43rd percentile and in the fifth tenth.",
    );
    // You, at your income adjusted for who lives there
    expect(where().querySelector("svg.position-where").textContent).toContain("You, £30,692");
  });

  it("has Current law, and the same distribution as a rank", () => {
    show();
    choose(where(), "Current law");
    expect(where().querySelector("svg.position-where").textContent).toContain("You, £30,531");
    choose(where(), "Rank");
    const rank = where().querySelector("svg.position-rank");
    expect(rank.textContent).toContain("You: 43 in 100");
    expect(rank.textContent).toContain("Adjusted income under current law (log scale)");
    // Rank draws no band and labels its own lines
    expect(where().querySelector(".chart-legend")).toBeNull();
  });

  it("draws a bar for each tenth with you on yours, and each key item shows or hides its part", () => {
    show();
    const gains = () => compare().querySelector("svg.position-gains");
    const bars = () => gains().querySelectorAll("rect[rx]").length;
    const chips = [...compare().querySelectorAll("button.series-toggle-chip")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["Your income tenth", "Change for each tenth", "You"]);
    expect(bars()).toBe(10);
    expect(gains().textContent).toContain("You +0.53%");
    fireEvent.click(chips[2]);
    expect(chips[2].getAttribute("aria-pressed")).toBe("false");
    expect(gains().textContent).not.toContain("You");
    fireEvent.click(chips[1]);
    expect(bars()).toBe(0);
  });

  it("adds up the measures in each tenth, in % or £", () => {
    show();
    expect(gainsAlt()).toMatch(/% of net income: 1: \+0\.03%, 2: \+0\.06%.*10: \+0\.30%\. You, in the fifth tenth: \+0\.53%\.$/);
    choose(compare(), "£");
    expect(gainsAlt()).toMatch(/£ a year: 1: \+£6, .*10: \+£60\. You, in the fifth tenth: \+£108\.$/);
  });

  it("sets you beside your tenth and the middle income, and says what is behind your change", () => {
    show({ steps: [{ id: "alpha", label: "Alpha rise", rounded: 62 }, { id: "beta", label: "Beta freeze", rounded: 45 }] });
    choose(compare(), "You, your tenth and the middle income");
    const rows = within(compare()).getAllByRole("listitem").map((row) => [row.querySelector(".position-compare-label").textContent, row.querySelector("strong").textContent]);
    expect(rows).toEqual([
      ["Your household", "+0.53%"],
      ["Average in your tenth (the fifth)", "+0.15%"],
      ["Middle income in Scotland, adjusted for household size", "+0.11%"],
    ]);
    expect(compare().textContent).toContain("Largest effects: Alpha rise (+£62) and Beta freeze (+£45).");
  });

  it("says a withheld tenth is withheld, with no bar, and never as no change", () => {
    show({ data: held(3, 4, 5) });
    const tenth = (n) => compare().querySelector(`[data-tenth="${n}"]`);
    expect(tenth(3).querySelectorAll("rect[rx]")).toHaveLength(0);
    expect(tenth(3).textContent).toBe("3withheld");
    expect(tenth(2).querySelectorAll("rect[rx]")).toHaveLength(1);
    expect(gainsAlt()).toContain("2: +0.06%, 3: withheld, 4: withheld, 5: withheld, 6: +0.18%");
    expect(screen.getByTestId("tenths-withheld").textContent).toContain("Withheld: tenths 3 to 5.");
    // You are still marked on your tenth
    expect(compare().querySelector("svg.position-gains").textContent).toContain("You +0.53%");
    choose(compare(), "You, your tenth and the middle income");
    const tenthRow = within(compare()).getAllByRole("listitem")[1];
    expect(tenthRow.querySelector("strong").textContent).toBe("withheld");
    expect(tenthRow.querySelector(".position-compare-bar")).toBeNull();
  });

  it("leaves one policy's withheld figure out of its tenth's bar, marks the tenth and names the policy", () => {
    show({ data: partly(3, 4, 5) });
    const tenth = (n) => compare().querySelector(`[data-tenth="${n}"]`);
    expect(tenth(3).querySelectorAll("rect[rx]")).toHaveLength(1);
    expect(tenth(3).textContent).toBe("3*");
    expect(tenth(2).textContent).toBe("2");
    expect(screen.queryByTestId("tenths-withheld")).toBeNull();
    expect(screen.getByTestId("tenths-left-out").textContent).toContain("Withheld, so left out of the bar (marked *): Beta freeze in tenths 3 to 5. Each rests on too few survey households");
    choose(compare(), "You, your tenth and the middle income");
    expect(within(compare()).getAllByRole("listitem")[1].textContent).toContain("Average in your tenth (the fifth; figures shown)");
  });

  it("reads each income and each tenth from the keyboard", () => {
    show({ data: held(3) });
    const tenths = within(compare()).getByRole("group", { name: "Hover or use the arrow keys for each tenth" });
    fireEvent.keyDown(tenths, { key: "Home" });
    expect(within(compare()).getByRole("status").textContent).toBe("Tenth 1 (lowest 10%): +0.03% of net income, +£6 a year");
    fireEvent.keyDown(tenths, { key: "ArrowRight" });
    fireEvent.keyDown(tenths, { key: "ArrowRight" });
    expect(within(compare()).getByRole("status").textContent).toBe("Tenth 3 (20th–30th percentile): withheld");
    const incomes = within(where()).getByRole("group", { name: "Hover or use the arrow keys for each income" });
    fireEvent.keyDown(incomes, { key: "End" });
    expect(within(where()).getByRole("status").textContent).toMatch(/^£[\d,]+: the top 1%\.$/);
  });

  it("draws nothing broken for a household far below the curves, or with no income", () => {
    show({ row: { ...EXAMPLE, baseline_net_income: -1150, reform_net_income: -1100, change: 50 } });
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/);
    choose(where(), "Rank");
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("draws the curves from the percentiles there are", () => {
    const rows = DATA.income_distribution.filter((row) => row.percentile % 3 === 0);
    show({ data: { ...DATA, income_distribution: rows } });
    expect(where().querySelector("svg.position-where path")).toBeTruthy();
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity/);
  });

  it("says the tenths are not available without their cells for the year", () => {
    show({ data: { ...DATA, decile_impact: [] } });
    expect(compare().textContent).toContain("The changes by tenth are not available for this year.");
  });
});

describe("Where you sit, without what it needs", () => {
  it.each([
    ["no table", { data: without(DATA, ["income_distribution"]) }],
    ["an empty table", { data: { ...DATA, income_distribution: [] } }],
    ["a household whose people are not known", { row: without(EXAMPLE, ["people"]) }],
  ])("with %s says both cards are not available yet", (_, options) => {
    show(options);
    expect(screen.getByRole("heading", { level: 2, name: "Where you sit" })).toBeTruthy();
    expect(screen.getAllByTestId("not-available")).toHaveLength(2);
    expect(screen.queryByTestId("position-where")).toBeNull();
  });

  it("on the pre-release file waits for the measures", () => {
    show({ pending: true });
    expect(screen.getAllByTestId("pending-panel")).toHaveLength(2);
  });
});

describe("the tenths' axis", () => {
  it("has at least two round ticks besides zero", () => {
    const shown = (min, max) => niceTicks(min, max).map((tick) => Number(tick.toFixed(6))).filter((tick) => tick !== 0);
    expect(shown(0, 0.22)).toEqual([0.1, 0.2]);
    expect(shown(-0.147, 0.166)).toEqual([-0.1, 0.1]);
    expect(shown(0, 60)).toEqual([20, 40, 60]);
    expect(shown(0, 0)).toEqual([]);
  });
});

describe("changeFromLine: the policies behind your change", () => {
  it("names the two largest", () => {
    const steps = [
      { id: "a", label: "Alpha rise", rounded: 343 },
      { id: "b", label: "Beta freeze", rounded: 248 },
      { id: "c", label: "Gamma payment", rounded: -73 },
      { id: "interaction", name: "Interaction between policies", rounded: 900 },
    ];
    expect(changeFromLine(steps)).toBe("Largest effects: Alpha rise (+£343) and Beta freeze (+£248).");
    expect(changeFromLine(steps.slice(0, 1))).toBe("Largest effect: Alpha rise (+£343).");
    expect(changeFromLine(null)).toBeNull();
  });
});
