import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MAGNITUDE_RAMPS } from "../../utils/chartTheme";
import NetIncomeWaterfall, { largestSteps, waterfallScaleStart, waterfallSentence } from "./NetIncomeWaterfall";

afterEach(cleanup);

const step = (id, rounded, name = id) => ({ id, name, label: name, rounded });
const TOTALS = { before: 20456, after: 20564, change: 108 };
const STEPS = [step("alpha", 62, "Alpha rise"), step("beta", 45, "Beta freeze"), step("interaction", 1, "Interaction between policies")];

const rowsOf = (container) =>
  [...container.querySelectorAll(".waterfall-row")].map((row) => [row.querySelector(".waterfall-name").textContent, row.querySelector(".waterfall-value").textContent]);

describe("the waterfall", () => {
  it("steps from net income under current law through each policy to net income with the policies", () => {
    const { container } = render(<NetIncomeWaterfall totals={TOTALS} steps={STEPS} yearLabel="2027-28" />);
    expect(screen.getByRole("heading", { level: 3, name: "How each policy changes your income" })).toBeTruthy();
    expect(rowsOf(container)).toEqual([
      ["Current law", "£20,456"],
      ["Alpha rise", "+£62"],
      ["Beta freeze", "+£45"],
      ["Interaction between policies", "+£1"],
      ["With the policies", "£20,564"],
    ]);
    const panel = screen.getByTestId("household-by-measure");
    expect(panel.dataset.split).toBe("ready");
    // Where the bars start: the axis's one tick
    expect(panel.querySelector(".waterfall-axis-tick").textContent).toBe("£20,200");
    expect(panel.querySelector("ol").getAttribute("aria-label")).toBe(
      "Net income under current law and with the policies, 2027-28: Current law £20,456; Alpha rise +£62; Beta freeze +£45; Interaction between policies +£1; With the policies £20,564",
    );
  });

  it("shades each policy by its size, the largest darkest, and joins each bar to the next row", () => {
    const { container } = render(<NetIncomeWaterfall totals={{ before: 1000, after: 1030, change: 30 }} steps={[step("a", 60), step("b", -20), step("c", -10)]} yearLabel="2027-28" />);
    const bar = (id) => container.querySelector(`[data-row="${id}"]`).style.getPropertyValue("--bar");
    expect(bar("a")).toBe(MAGNITUDE_RAMPS.gain[0]);
    expect(bar("c")).toBe(MAGNITUDE_RAMPS.loss[2]);
    // One connector a row, but the last
    expect(container.querySelectorAll(".waterfall-link")).toHaveLength(4);
    // Chips on the largest of each direction
    expect([...container.querySelectorAll(".waterfall-chip")].map((chip) => chip.textContent)).toEqual(["Largest gain", "Largest loss"]);
  });

  it("is one step for all the policies while the split is calculated, or without one", () => {
    const { container } = render(
      <NetIncomeWaterfall totals={TOTALS} steps={null} yearLabel="2027-28" split="pending" foot={<p>Working it out</p>} />,
    );
    expect(rowsOf(container)[1]).toEqual(["All the policies", "+£108"]);
    expect(screen.getByTestId("household-by-measure").dataset.split).toBe("pending");
    expect(screen.getByText("Working it out")).toBeTruthy();
    cleanup();
    render(<NetIncomeWaterfall totals={TOTALS} steps={null} yearLabel="2027-28" />);
    expect(screen.getByTestId("household-by-measure").dataset.split).toBe("unavailable");
  });

  it("says in words when nothing changes, and only to assistive technology otherwise", () => {
    const { container, rerender } = render(<NetIncomeWaterfall totals={{ before: 900, after: 900, change: 0 }} steps={[]} yearLabel="2027-28" />);
    expect(container.querySelector(".waterfall-no-change").textContent).toBe("No change to your net income in 2027-28.");
    rerender(<NetIncomeWaterfall totals={TOTALS} steps={STEPS} yearLabel="2027-28" />);
    expect(container.querySelector(".waterfall-no-change")).toBeNull();
    expect(container.querySelector(".visually-hidden").textContent).toBe("Your net income rises in 2027-28, mostly from Alpha rise (+£62).");
  });

  it("gives each row's figure on focus, with the full name and the year", () => {
    const { container } = render(<NetIncomeWaterfall totals={TOTALS} steps={[{ id: "alpha", name: "Alpha rise of the thresholds", label: "Alpha", rounded: 108 }]} yearLabel="2027-28" />);
    const row = container.querySelector('[data-row="alpha"]');
    expect(row.getAttribute("aria-label")).toBe("Alpha rise of the thresholds: +£108");
    fireEvent.focus(row);
    const tip = screen.getByRole("tooltip");
    expect(tip.textContent).toContain("Alpha rise of the thresholds, 2027-28");
    expect(tip.textContent).toContain("+£108 a year");
  });
});

describe("the waterfall's words and scale", () => {
  it("leads with which way net income moves, then the policy that moves it most", () => {
    const say = (totals, steps) => waterfallSentence(totals, steps, "2027-28");
    expect(say({ before: 100, after: 108 }, [step("a", 8, "Alpha")])).toBe("Your net income rises in 2027-28, all from Alpha.");
    expect(say({ before: 100, after: 110 }, [step("a", 4, "Alpha"), step("b", 3, "Beta"), step("c", 3, "Gamma")])).toBe("Your net income rises in 2027-28; Alpha adds the most (+£4).");
    expect(say({ before: 100, after: 90 }, [step("a", 4, "Alpha"), step("b", -14, "Beta")])).toBe(
      "Your net income falls in 2027-28: Beta takes the most (−£14) and Alpha adds the most (+£4).",
    );
    expect(say({ before: 100, after: 100 }, [step("a", 4, "Alpha"), step("b", -4, "Beta")])).toBe(
      "No net change to your net income in 2027-28: Alpha adds the most (+£4) and Beta takes the most (−£4).",
    );
    expect(say({ before: 100, after: 108 }, null)).toBe("Your net income rises in 2027-28.");
  });

  it("marks the largest only among several", () => {
    expect(largestSteps([step("a", 8)])).toEqual({});
    expect(largestSteps(null)).toEqual({});
    expect(largestSteps([step("a", 8), step("b", 3), step("interaction", 90)])).toEqual({ a: "Largest" });
  });

  it("starts the bars at a round £100 below the lowest point, at £0 at the lowest", () => {
    expect(waterfallScaleStart(TOTALS, STEPS)).toBe(20200);
    expect(waterfallScaleStart({ before: 120, after: 220, change: 100 }, null)).toBe(0);
    // Council tax more than the household's income
    expect(waterfallScaleStart({ before: -1200, after: -1150, change: 50 }, null)).toBe(-1300);
  });
});
