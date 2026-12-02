import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AcrossEarnings from "./AcrossEarnings";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { bareSweep, chooseOption, familySweep, optionsLabel } from "./acrossEarningsFixture";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 600, height: 400 }),
}));

afterEach(cleanup);

const show = (sweep = familySweep(), props = {}) =>
  render(<AcrossEarnings sweep={sweep} salary={25000} yearLabel="2027-28" {...props} />);
const cards = (container) => container.querySelectorAll(".single-year-chart-pair > .single-year-card");
const chipsOf = (card) =>
  [...card.querySelectorAll(".single-year-legend .series-toggle-chip:not(.series-toggle-more)")].map((chip) => chip.textContent);
const pressed = (card, name) => within(card).getByRole("button", { name }).getAttribute("aria-pressed");
const tip = () => document.querySelector(".tip[role='tooltip']").textContent;

describe("the two Across earnings cards", () => {
  it("are one pair in the charts grid: net income, then the marginal rate", () => {
    const { container } = show();
    const [net, rate] = cards(container);
    expect(cards(container)).toHaveLength(2);
    expect(net.parentElement.classList.contains("charts-grid")).toBe(true);
    expect(within(net).getByRole("heading", { name: "Household net income, 2027-28" })).toBeTruthy();
    expect(within(rate).getByRole("heading", { name: "Marginal tax rate across earnings, 2027-28" })).toBeTruthy();
    // Each card's rows line up with the other's: controls, plot, key, logo, About this chart
    for (const card of [net, rate]) {
      for (const row of ["chart-header", "chart-controls", "chart-plot", "chart-legend", "chart-logo", "chart-footer"]) {
        expect(card.querySelector(`:scope > .${row}`), row).not.toBeNull();
      }
    }
  });

  it("each draw the same Show chips under their plot, one state for both", () => {
    const { container } = show();
    const [net, rate] = cards(container);
    for (const card of [net, rate]) {
      const legend = card.querySelector(".single-year-legend");
      // Under the plot, before the logo and About this chart
      expect(legend.querySelector(".series-toggle-lead").textContent).toBe("Show:");
      expect(legend.compareDocumentPosition(card.querySelector(".chart-footer")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // What applies on either card, once each, then the total; the same on both
    const chips = chipsOf(net);
    expect(chipsOf(rate)).toEqual(chips);
    expect(chips).toEqual([
      "Earnings and other income",
      "Universal Credit",
      "Child Benefit and its charge",
      "Scottish Child Payment",
      "Income tax",
      "Personal allowance taper",
      "National Insurance",
      "Council tax",
      "Council Tax Reduction",
      "Total",
    ]);
    // A chip on one card switches it on both keys
    expect(pressed(net, "Income tax")).toBe("true");
    expect(pressed(rate, "Income tax")).toBe("true");
    expect(net.querySelector('[data-layer="income_tax"]')).not.toBeNull();
    fireEvent.click(within(net).getByRole("button", { name: "Income tax" }));
    expect(pressed(net, "Income tax")).toBe("false");
    expect(pressed(rate, "Income tax")).toBe("false");
    expect(net.querySelector('[data-layer="income_tax"]')).toBeNull();
    fireEvent.click(within(rate).getByRole("button", { name: "Income tax" }));
    expect(pressed(net, "Income tax")).toBe("true");
    expect(pressed(rate, "Income tax")).toBe("true");
    // Those that apply on neither fold into one text toggle on each, opened together
    fireEvent.click(within(rate).getByRole("button", { name: /^\d+ more with no effect for you$/ }));
    for (const card of [net, rate]) {
      expect(within(card).getByRole("button", { name: /^Hide the \d+ with no effect$/ }).getAttribute("aria-expanded")).toBe("true");
    }
    expect(chipsOf(rate)).toEqual(chipsOf(net));
    // Hovering a chip says what it is, and on which chart it has no effect
    fireEvent.mouseEnter(within(net).getByRole("button", { name: "Council tax" }));
    expect(tip()).toMatch(/^Council tax: no effect on your marginal tax rate — appears on Household net income only\. The local tax on your home/);
    fireEvent.mouseLeave(within(net).getByRole("button", { name: "Council tax" }));
    fireEvent.mouseEnter(within(rate).getByRole("button", { name: "National Insurance" }));
    expect(tip()).toBe("Employee National Insurance on earnings.");
    fireEvent.mouseLeave(within(rate).getByRole("button", { name: "National Insurance" }));
    // One view for both
    chooseOption(rate, "Change");
    expect(optionsLabel(net)).toBe("Change");
  });

  it("bring a chip's component forward on both while it is hovered", () => {
    const { container } = show();
    const [net, rate] = cards(container);
    const chip = within(rate).getByRole("button", { name: "Universal Credit" });
    const opacity = (layer) => net.querySelector(`[data-layer="${layer}"]`).getAttribute("fill-opacity");
    expect(opacity("income_tax")).toBe("0.85");
    fireEvent.mouseEnter(chip);
    expect(opacity("universal_credit")).toBe("0.95");
    expect(opacity("income_tax")).toBe("0.2");
    fireEvent.mouseLeave(chip);
    expect(opacity("income_tax")).toBe("0.85");
  });

  it("mark on one the salary hovered on the other", () => {
    const { container } = show();
    const [net, rate] = cards(container);
    const guides = () => rate.querySelectorAll(".recharts-reference-line-line").length;
    const before = guides();
    fireEvent.mouseMove(net.querySelector("svg.earnings-svg rect[fill='transparent']"), { clientX: 300, clientY: 100 });
    expect(net.querySelector(".earnings-tooltip")).not.toBeNull();
    expect(guides()).toBe(before + 1);
    expect(rate.querySelector(".mtr-tooltip")).toBeNull();
    fireEvent.mouseLeave(net.querySelector("svg.earnings-svg rect[fill='transparent']"));
    expect(guides()).toBe(before);
    // And the other way
    const plot = rate.querySelector(".mtr-plot");
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400, x: 0, y: 0 });
    fireEvent.mouseMove(plot, { clientX: 300, clientY: 200 });
    expect(net.querySelector(".earnings-synced-guide")).not.toBeNull();
    fireEvent.mouseLeave(plot);
    expect(net.querySelector(".earnings-synced-guide")).toBeNull();
  });

  it("draw Both on both cards when it is picked on either: two total lines, no parts", () => {
    const { container } = show();
    const [net, rate] = cards(container);
    chooseOption(rate, "Both");
    // Picked on the rate card, the net income card follows
    expect(net.querySelector("svg.earnings-svg").getAttribute("data-view")).toBe("both");
    expect(rate.querySelector(".mtr-plot").getAttribute("data-view")).toBe("both");
    // Net income: current law dashed and with the policies solid, no layers or chips
    expect(net.querySelectorAll(".earnings-total")).toHaveLength(2);
    expect(net.querySelector(".earnings-total-before").getAttribute("stroke-dasharray")).toBeTruthy();
    expect(net.querySelector(".earnings-layer")).toBeNull();
    for (const card of [net, rate]) {
      expect(card.querySelector(".series-toggle-chip")).toBeNull();
      const legend = card.querySelector(".single-year-legend").textContent;
      expect(legend).toContain("Under current law");
      expect(legend).toContain("With the policies");
    }
    // "You" gives both values
    expect(net.querySelector(".earnings-you text").textContent).toMatch(/^You: £[\d,]+ → £[\d,]+$/);
    expect(net.querySelector(".chart-description").textContent).toMatch(/under current law and £[\d,]+ with the policies\.$/);
    // Back on the net income card, both switch again
    chooseOption(net, "Change");
    expect(rate.querySelector(".mtr-plot").getAttribute("data-view")).toBe("change");
    chooseOption(net, "Both");
    expect(rate.querySelector(".mtr-plot").getAttribute("data-view")).toBe("both");
  });

  it("drop the 'Click to show or hide' hint from both keys at the first click", () => {
    window.sessionStorage.removeItem("pe-series-toggle-hint-seen");
    const { container } = show();
    const [net, rate] = cards(container);
    expect(net.querySelector(".series-toggle-hint").textContent).toContain("Click to show or hide");
    expect(rate.querySelector(".series-toggle-hint").textContent).toContain("Click to show or hide");
    fireEvent.click(within(rate).getByRole("button", { name: "Income tax" }));
    expect(net.querySelector(".series-toggle-hint")).toBeNull();
    expect(rate.querySelector(".series-toggle-hint")).toBeNull();
    window.sessionStorage.removeItem("pe-series-toggle-hint-seen");
  });

  it("say so when the answer has no breakdown by tax and benefit, rather than silently drawing one line", () => {
    const { container } = show(bareSweep());
    expect(screen.getByRole("note").textContent).toBe(
      "This result has no breakdown of net income or the marginal tax rate by tax and benefit, so both charts show the total only.",
    );
    const [net, rate] = cards(container);
    for (const card of [net, rate]) expect(card.querySelector(".chart-legend").textContent).toBe("With the policies".concat(card === net ? "Net income falls as salary rises" : ""));
    cleanup();
    // One of the two: that chart alone
    show({ ...familySweep(), parts: null });
    expect(screen.getByRole("note").textContent).toBe(
      "This result has no breakdown of the marginal tax rate by tax and benefit, so that chart shows the total only.",
    );
    cleanup();
    // With the parts, no note
    show();
    expect(screen.queryByRole("note")).toBeNull();
  });

  it("say 'With no earnings' at a salary of £0, with the You marker there", () => {
    const { container } = show(familySweep(0), { salary: 0 });
    const [net, rate] = cards(container);
    expect(net.querySelector(".chart-description").textContent).toMatch(/^With no earnings, your household's net income is about £[\d,]+ a year with the policies\.$/);
    expect(rate.querySelector(".chart-description").textContent).toMatch(/^On your first £200 of earnings, your marginal tax rate stays at 0%, so you keep £200\.$/);
    expect(net.querySelector(".earnings-you")).not.toBeNull();
  });

  it("start again for each example, with its own view and chips", () => {
    const { container, rerender } = show(familySweep(), { name: "One" });
    chooseOption(cards(container)[0], "Change");
    rerender(<AcrossEarnings sweep={familySweep(30000)} salary={30000} yearLabel="2027-28" name="Two" />);
    expect(optionsLabel(cards(container)[0])).toBe("With the policies");
    expect(optionsLabel(cards(container)[1])).toBe("With the policies");
  });

  it("mark the answer's own point when the salary is not given", () => {
    const { container } = show(familySweep(25000), { salary: null });
    expect(container.querySelector(".earnings-you text").textContent).toMatch(/^You: £/);
    expect(container.querySelector(".single-year-mtr .chart-description").textContent).toMatch(/^At £25,000 your marginal tax rate/);
  });

  it("keep the two cards, not available, when the answer has no sweep", () => {
    const { container } = show(null);
    expect(container.querySelector(".charts-grid").children).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Household net income, 2027-28" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Marginal tax rate across earnings, 2027-28" })).toBeTruthy();
    for (const panel of screen.getAllByTestId("not-available")) expect(panel.textContent).toBe(NOT_AVAILABLE);
    expect(screen.getAllByTestId("not-available")).toHaveLength(2);
    cleanup();
    // On the pre-release file it comes on the day
    show(null, { pending: true });
    expect(screen.getAllByTestId("pending-panel").map((panel) => panel.textContent)).toEqual([PENDING, PENDING]);
  });
});
