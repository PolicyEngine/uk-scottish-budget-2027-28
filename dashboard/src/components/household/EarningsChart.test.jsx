import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import EarningsChart, { ownPoint, pointerOnPlot, poundsShort, ticksToDomain, tipPlacement, valueAt } from "./EarningsChart";
import { layerLegendItems, layerRows, layersInUse, stackLayers } from "./netIncomeParts";
import { CHART_COLOURS, divergingAxis } from "../../utils/chartTheme";
import { RATE_PARTS } from "./marginalRateParts";
import { chooseOption, familySweep, optionsLabel } from "./acrossEarningsFixture";

afterEach(cleanup);

const incomes = [0, 50000, 100000, 150000];
const sweep = {
  points: incomes.map((income) => ({
    income,
    before: income * 0.7 + 10000,
    after: income * 0.7 + 10100,
    change: 100,
  })),
  rates: [],
  own: null,
  min: 0,
  max: 150000,
};

// Net income's parts, adding up to each point's net income: income tax
// cut by £100 with the policies
const parts = (side) =>
  incomes.map((income) => ({
    employment_income: income,
    other_income: 0,
    universal_credit: income === 0 ? 8000 : 0,
    child_benefit: 2000,
    scottish_child_payment: income === 0 ? 1500 : 0,
    state_pension: 0,
    council_tax_reduction: income === 0 ? 400 : 0,
    other_benefits: 0,
    income_tax: -(income * 0.2) + (side === "after" ? 100 : 0),
    national_insurance: -(income * 0.1),
    student_loan: 0,
    council_tax: -2000,
    child_benefit_charge: income >= 100000 ? -2000 : 0,
    pension_contributions: 0,
    other_taxes: 0,
  }));
const withParts = (side) => parts(side).map((point) => Object.values(point).reduce((sum, v) => sum + v, 0));
const stackedSweep = {
  ...sweep,
  points: incomes.map((income, i) => ({
    income,
    before: withParts("before")[i],
    after: withParts("after")[i],
    change: withParts("after")[i] - withParts("before")[i],
  })),
  netParts: { names: Object.keys(parts("after")[0]), before: parts("before"), after: parts("after") },
};

const svg = () => document.querySelector("svg.earnings-svg");
const you = () => document.querySelector(".earnings-you").textContent;
const legend = () => document.querySelector(".chart-legend").textContent;
const hover = () => {
  const target = document.querySelector("svg.earnings-svg rect[fill='transparent']");
  // Above the plot's top: on no layer, so the tooltip lists them all
  fireEvent.mouseMove(target, { clientX: 400, clientY: -500 });
  return document.querySelector(".earnings-tooltip")?.textContent ?? "";
};

describe("EarningsChart", () => {
  it("is one card with its views in its Options pill, as the marginal rate card, With the policies first", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "Household net income, 2027-28" })).toBeTruthy();
    expect(container.querySelector(".chart-controls .control-bar-button")).not.toBeNull();
    expect(optionsLabel(container)).toBe("With the policies");
    expect(svg().dataset.view).toBe("after");
    expect(screen.getByRole("img", { name: /^Household net income, 2027-28\. Net income with the policies, for employment incomes from £0 to £150,000\.$/ })).toBe(svg());
  });

  it("without the parts: one side's line in the key and tooltip, and You marked", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    expect(legend()).toBe("With the policies");
    expect(document.querySelector(".earnings-layer")).toBeNull();
    expect(you()).toBe("You: £34,600");
    expect(hover()).toMatch(/Net income with the policies/);
    chooseOption(container, "Current law");
    expect(legend()).toBe("Under current law");
  });

  it("says the household's net income at its salary in one sentence, for each view", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    const sentence = () => container.querySelector(".chart-description").textContent;
    expect(sentence()).toBe("At your £35,000 salary, your household's net income is about £34,600 a year with the policies.");
    chooseOption(container, "Current law");
    expect(sentence()).toBe("At your £35,000 salary, your household's net income is about £34,500 a year under current law.");
    chooseOption(container, "Both");
    expect(sentence()).toBe("At your £35,000 salary, your household's net income is about £34,500 a year under current law and £34,600 with the policies.");
    expect(you()).toBe("You: £34,500 → £34,600");
    chooseOption(container, "Change");
    expect(sentence()).toBe("At your £35,000 salary, the policies add about £100 a year to your household's net income, about the same at every salary.");
    expect(you()).toBe("You: +£100");
  });

  it("marks You at the answer's own point, not at a reading between two steps of the sweep", () => {
    // A salary inside the step where the Scottish Child Payment stops: the
    // line between the two steps is £1,200 below the household's own income
    const family = familySweep(33400);
    expect(ownPoint(family, 33400)).toEqual({ before: family.own.before, after: family.own.after, change: family.own.after - family.own.before });
    expect(ownPoint(family, 30000)).toBeNull();
    expect(ownPoint({ ...family, own: null }, 33400)).toBeNull();
    expect(ownPoint(family, null)).toBeNull();
    const between = valueAt(family.points, 33400, "after");
    expect(family.own.after - between).toBeGreaterThan(1000);

    const { container } = render(<EarningsChart sweep={family} salary={33400} yearLabel="2027-28" />);
    const sentence = () => container.querySelector(".chart-description").textContent;
    const pounds = (value) => `£${(Math.round(value / 10) * 10).toLocaleString("en-GB")}`;
    expect(you()).toBe(`You: ${pounds(family.own.after)}`);
    expect(sentence()).toContain(`about ${pounds(family.own.after)} a year with the policies`);
    chooseOption(container, "Both");
    expect(you()).toBe(`You: ${pounds(family.own.before)} → ${pounds(family.own.after)}`);
    // The allowance (+£100) and the payment (+£200): the reading between the steps gives +£220
    chooseOption(container, "Change");
    expect(you()).toBe("You: +£300");
    expect(sentence()).toContain("the policies add about £300 a year");
  });

  it("reads another salary than the answer's own off the line", () => {
    const family = familySweep(25000);
    render(<EarningsChart sweep={family} salary={33400} yearLabel="2027-28" />);
    const between = valueAt(family.points, 33400, "after");
    expect(you()).toBe(`You: £${(Math.round(between / 10) * 10).toLocaleString("en-GB")}`);
  });

  it("without the parts, change: the gain and loss key, the change alone in the tooltip", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    chooseOption(container, "Change");
    expect(svg().dataset.view).toBe("change");
    expect(legend()).toBe("Higher net incomeLower net income");
    const tip = hover();
    expect(tip).toMatch(/Change in net income/);
    expect(tip).not.toMatch(/current law|with the policies/);
    expect(screen.getByRole("heading", { name: "Household net income, 2027-28" })).toBeTruthy();
  });

  it("with the parts: a layer per programme in use, the total over them, each layer's £ on hover", () => {
    render(<EarningsChart sweep={stackedSweep} salary={35000} yearLabel="2027-28" />);
    const drawn = [...document.querySelectorAll(".earnings-layer")].map((path) => path.dataset.layer);
    expect(drawn).toEqual([
      "market_income",
      "universal_credit",
      "child_benefit",
      "scottish_child_payment",
      "council_tax_reduction",
      "income_tax",
      "national_insurance",
      "council_tax",
      "child_benefit_charge",
    ]);
    expect(document.querySelector(".earnings-total")).not.toBeNull();
    expect(screen.getByText("Net income with the policies")).toBeTruthy();
    // Child Benefit and its charge: one key
    expect(screen.getByText("Child Benefit and its charge")).toBeTruthy();
    expect(screen.queryByText("Child Benefit charge")).toBeNull();
    const tip = hover();
    expect(tip).toMatch(/Income tax/);
    expect(tip).toMatch(/Council tax/);
    expect(tip).toMatch(/Net income with the policies/);
    expect(document.querySelector(".earnings-you")).not.toBeNull();
  });

  it("with the parts, change: only the programmes the policies change", () => {
    const { container } = render(<EarningsChart sweep={stackedSweep} salary={35000} yearLabel="2027-28" />);
    chooseOption(container, "Change");
    const drawn = [...document.querySelectorAll(".earnings-layer")].map((path) => path.dataset.layer);
    expect(drawn).toEqual(["income_tax"]);
    expect(legend()).toContain("Change in net income");
    expect(hover()).toMatch(/Income tax£100/);
  });

  it("shades where net income falls as salary rises: the salary where the Scottish Child Payment stops", () => {
    const { container } = render(<EarningsChart sweep={familySweep()} salary={25000} yearLabel="2027-28" />);
    expect(document.querySelectorAll(".earnings-drop")).toHaveLength(1);
    expect(legend()).toContain("Net income falls as salary rises");
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    expect(container.querySelector(".chart-more-info").textContent).toContain(
      "In the shaded bands net income falls as salary rises: taxes and benefit withdrawals take more than the extra pay.",
    );
    // None in Change, which has no net income to fall
    chooseOption(container, "Change");
    expect(document.querySelector(".earnings-drop")).toBeNull();
  });

  it("puts You's label left of its line where it would pass the plot's edge", () => {
    const label = () => document.querySelector(".earnings-you text").getAttribute("text-anchor");
    const { rerender } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    expect(label()).toBe("start");
    rerender(<EarningsChart sweep={sweep} salary={145000} yearLabel="2027-28" />);
    expect(label()).toBe("end");
  });

  it("marks no one without a salary, and says what the chart shows instead", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={null} yearLabel="2027-28" />);
    expect(document.querySelector(".earnings-you")).toBeNull();
    expect(container.querySelector(".chart-description").textContent).toBe(
      "Your household's net income with the policies as your salary varies, while partner income and everything else stay fixed.",
    );
  });

  it("names an example in its downloads, never in its heading", async () => {
    const blobs = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob) => (blobs.push(blob), "blob:x"), revokeObjectURL: () => {} }));
    render(<EarningsChart sweep={stackedSweep} salary={35000} yearLabel="2027-28" name="single_test" example={{ id: "single_test", label: "Single adult, test" }} />);
    expect(screen.getByRole("heading", { name: "Household net income, 2027-28" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Download chart: Household net income, 2027-28" }));
    fireEvent.click(screen.getByRole("button", { name: /CSV/ }));
    await vi.waitFor(() => expect(blobs).toHaveLength(1));
    const text = await blobs[0].text();
    expect(text).toContain('"# Household net income, 2027-28: Single adult, test"');
    expect(text).toContain("Scottish Budget 2027-28 dashboard");
    expect(text).toContain("Employment income (£),Earnings and other income (£),Universal Credit (£)");
    expect(text).toContain("Net income with the policies (£)");
    vi.unstubAllGlobals();
  });
});

describe("EarningsChart's About this chart", () => {
  const how = () => {
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    return document.querySelector(".chart-more-info").textContent;
  };

  it("says what each view draws: in Change, the parts of the change and the change as the line", () => {
    const { container } = render(<EarningsChart sweep={stackedSweep} salary={35000} yearLabel="2027-28" />);
    chooseOption(container, "Change");
    const text = how();
    expect(text).toContain(
      "Each layer is one tax or benefit's part of the change: above zero where it adds to net income, below where it takes away. The line is the change in net income.",
    );
    expect(text).not.toMatch(/part of net income|the line is net income/);
  });

  it("in a level view, the parts of net income, saying everything else stays fixed once", () => {
    render(<EarningsChart sweep={stackedSweep} salary={35000} yearLabel="2027-28" />);
    const text = how();
    expect(text).toContain("Each layer is one part of net income (earnings, a benefit or a tax), and the line is net income.");
    expect(text).toContain("We calculate your household again at each salary from £0 up.");
    expect(text.match(/everything else stay fixed/g)).toHaveLength(1);
    const link = within(document.querySelector(".chart-more-info")).getByRole("link", { name: "How the household calculation works" });
    expect(link.getAttribute("href")).toBe("?tab=methodology#method-personal");
  });

  it("without the parts, Change: the shaded area, never a line it does not draw", () => {
    const { container } = render(<EarningsChart sweep={sweep} salary={35000} yearLabel="2027-28" />);
    chooseOption(container, "Change");
    const text = how();
    expect(text).toContain("The shaded area is the change: above zero a gain, below a loss.");
    expect(text).not.toMatch(/The line is your household's net income/);
  });
});

describe("net income's layers", () => {
  it("add up to net income, stacked outward from zero", () => {
    const rows = layerRows(stackedSweep.points, stackedSweep.netParts, "after");
    const layers = layersInUse(rows);
    rows.forEach((row) => {
      const sum = layers.reduce((acc, layer) => acc + row[layer.key], 0);
      expect(sum).toBeCloseTo(row.total, 6);
    });
    const { bands } = stackLayers(rows, layers);
    // At £150k: earnings from 0 up, Child Benefit above them; income tax
    // from 0 down, National Insurance below it
    expect(bands.market_income[3]).toEqual({ lo: 0, hi: 150000 });
    expect(bands.child_benefit[3]).toEqual({ lo: 150000, hi: 152000 });
    expect(bands.income_tax[3]).toEqual({ lo: -29900, hi: 0 });
    expect(bands.national_insurance[3]).toEqual({ lo: -44900, hi: -29900 });
  });

  it("add up to net income at every point of a family's sweep, on both sides", () => {
    const { points, netParts } = familySweep();
    for (const view of ["before", "after", "change"]) {
      const rows = layerRows(points, netParts, view);
      const layers = layersInUse(rows);
      for (const row of rows) expect(layers.reduce((acc, layer) => acc + row[layer.key], 0)).toBeCloseTo(row.total, 6);
    }
  });

  it("take the marginal rate card's colour for the same programme", () => {
    const mtr = Object.fromEntries(RATE_PARTS.map((part) => [part.name, part.color]));
    const rows = layerRows(stackedSweep.points, stackedSweep.netParts, "after");
    const colour = Object.fromEntries(layersInUse(rows).map((layer) => [layer.key, layer.color]));
    expect(colour.income_tax).toBe(mtr.income_tax);
    expect(colour.national_insurance).toBe(mtr.national_insurance);
    expect(colour.universal_credit).toBe(mtr.universal_credit);
    expect(colour.scottish_child_payment).toBe(mtr.scottish_child_payment);
    expect(colour.council_tax_reduction).toBe(mtr.council_tax_reduction);
    expect(colour.child_benefit_charge).toBe(mtr.child_benefit_charge);
    expect(colour.child_benefit).toBe(mtr.child_benefit_charge);
    expect(colour.council_tax).toBe(CHART_COLOURS.netCouncilTax);
    expect(layerLegendItems(layersInUse(rows)).map((item) => item.label)).toContain("Child Benefit and its charge");
  });
});

describe("the change view's y axis", () => {
  it("keeps a +£110 change and its You dot inside the plot, with a tick above it", () => {
    const ticks = ticksToDomain(divergingAxis([110, -110], { pad: 0.1 }));
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(121);
    expect(ticks[0]).toBeLessThanOrEqual(-121);
    expect(ticks).toContain(0);
  });

  it("writes its ticks short, with a true minus", () => {
    expect([50000, 2500, 500, 0, -500, -2500].map(poundsShort)).toEqual(["£50k", "£2.5k", "£500", "£0", "−£500", "−£2.5k"]);
  });
});

describe("pointerOnPlot: the hover follows the pointer", () => {
  const plot = { plotW: 400, plotH: 200, xMax: 150_000, yLo: -100_000, yHi: 200_000 };
  it("maps the plot's left edge to £0 and its right edge to the axis's end", () => {
    expect(pointerOnPlot(0, 100, plot).income).toBe(0);
    expect(pointerOnPlot(400, 100, plot).income).toBe(150_000);
    expect(pointerOnPlot(200, 100, plot).income).toBe(75_000);
  });
  it("maps the plot's top to the axis's top and its foot to the bottom", () => {
    expect(pointerOnPlot(0, 0, plot).value).toBe(200_000);
    expect(pointerOnPlot(0, 200, plot).value).toBe(-100_000);
  });
});

describe("tipPlacement: the hover box keeps room for its names on a phone", () => {
  it("sits 12px right of the guide while there is room, left of it past 60%", () => {
    expect(tipPlacement(40, 1000)).toEqual({ left: 52 });
    expect(tipPlacement(700, 1000)).toEqual({ right: 312 });
  });

  it("moves in from the edge rather than squeezing below 220px", () => {
    // A 309px phone plot, the guide near the middle: 309 - 182 left only
    // 127px, and "Earnings and other income" took four lines
    expect(tipPlacement(170, 309)).toEqual({ left: 89 });
    expect(tipPlacement(250, 309)).toEqual({ right: 71 });
    // Narrower than the box: flush with the open edge
    expect(tipPlacement(100, 200)).toEqual({ left: 0 });
  });
});
