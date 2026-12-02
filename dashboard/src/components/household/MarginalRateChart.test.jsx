import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MarginalRateChart, { EdgeMarker, RateTooltip, changeRateTicks, rateExportDescription } from "./MarginalRateChart";
import { RATE_PARTS, breakdownRows, describeParts, drawnKey, partsInUse, rateAxis, stepAt } from "./marginalRateParts";
import { SWEEP_COMPONENTS, sweepChips } from "./sweepComponents";
import { axisWidth } from "../../utils/chartTheme";
import { CLIFF, bareSweep, chooseOption, familySweep, optionsLabel } from "./acrossEarningsFixture";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 600, height: 400 }),
}));

afterEach(cleanup);

// Three steps: basic rate, higher rate, then the allowance taper
const RATES = [
  { income: 0, to: 50000, before: 0.28, after: 0.28 },
  { income: 50000, to: 100000, before: 0.42, after: 0.42 },
  { income: 100000, to: 150000, before: 0.62, after: 0.62 },
];
const step = (tax, taper, ni, other = 0) => ({
  income_tax: tax,
  child_benefit_charge: 0,
  personal_allowance_taper: taper,
  national_insurance: ni,
  student_loan: 0,
  universal_credit: 0,
  scottish_child_payment: 0,
  council_tax_reduction: 0,
  other_benefits: 0,
  other,
});
const STEPS = [step(0.2, 0, 0.08), step(0.4, 0, 0.02), step(0.4, 0.2, 0.02)];
const OWN = { before: step(0.4, 0.2, 0.02), after: step(0.4, 0.2, 0.02) };
const sweep = (parts) => ({
  points: [],
  rates: RATES,
  parts,
  netParts: null,
  own: { income: 110000, beforeRate: 0.62, afterRate: 0.62 },
  min: 0,
  max: 150000,
});
const drawnSum = (row) => RATE_PARTS.reduce((sum, part) => sum + row[drawnKey(part.name)], 0);
const about = () => document.querySelector(".chart-more-info").textContent;
const legend = () => document.querySelector(".chart-legend").textContent;

describe("marginal rate parts", () => {
  it("keeps only the parts a step uses, in stacking order, and each row's stack reaches its total", () => {
    expect(partsInUse(STEPS).map((part) => part.name)).toEqual(["income_tax", "personal_allowance_taper", "national_insurance"]);
    const rows = breakdownRows(RATES, { after: STEPS });
    // The last step is drawn to the sweep's end
    expect(rows).toHaveLength(RATES.length + 1);
    expect(rows[rows.length - 1].income).toBe(150000);
    for (const row of rows) expect(drawnSum(row)).toBeCloseTo(row.after, 6);
  });

  it("reaches the total at every step of a family's sweep, the Scottish Child Payment and Council Tax Reduction among its parts", () => {
    const { rates, parts } = familySweep();
    expect(partsInUse(parts.after).map((part) => part.name)).toEqual([
      "income_tax",
      "child_benefit_charge",
      "personal_allowance_taper",
      "national_insurance",
      "universal_credit",
      "scottish_child_payment",
      "council_tax_reduction",
    ]);
    for (const side of ["before", "after"]) {
      for (const row of breakdownRows(rates, parts, side)) expect(drawnSum(row)).toBeCloseTo(row[side], 6);
    }
  });

  it("draws a negative part below zero, as the tooltip gives it", () => {
    // Universal Credit rising with pay (−5%), other +5%
    const negative = { ...step(0.2, 0, 0.08, 0.05), universal_credit: -0.05 };
    const [row] = breakdownRows([RATES[0]], { after: [negative] });
    expect(row.universal_credit).toBe(-0.05);
    expect(row[drawnKey("universal_credit")]).toBe(-0.05);
    expect(row[drawnKey("other")]).toBeCloseTo(0.05, 9);
    // The parts, signed, still add up to the total
    expect(drawnSum(row)).toBeCloseTo(0.28, 6);
  });

  it("never draws Other below zero: a negative remainder is no layer, and the axis stays at 0%", () => {
    // The named parts (28%) pass the step's total (25%): Other would be −3%
    const [row] = breakdownRows([{ income: 0, to: 50000, before: 0.25, after: 0.25 }], { after: [step(0.2, 0, 0.08)] });
    expect(row[drawnKey("other")]).toBe(0);
    // Flagged, so About this chart says it is not drawn
    expect(row.otherUndrawn).toBe(true);
    expect(rateAxis([row.after, row[drawnKey("other")]]).domain[0]).toBe(0);
    // A negative named part is still drawn below zero
    const [mixed] = breakdownRows([{ income: 0, to: 50000, before: 0.2, after: 0.2 }], {
      after: [{ ...step(0.2, 0, 0.08), universal_credit: -0.1 }],
    });
    expect(mixed[drawnKey("universal_credit")]).toBe(-0.1);
    expect(mixed[drawnKey("other")]).toBeCloseTo(0.02, 9);
  });

  it("widens the rate axis below 0% for a negative rate or part, within −100% to 200%", () => {
    expect(rateAxis([0.2, 0.6])).toEqual({ domain: [0, 1], ticks: [0, 0.2, 0.4, 0.6, 0.8, 1] });
    expect(rateAxis([-0.05, 0.6]).domain).toEqual([-0.2, 1]);
    expect(rateAxis([-3, 0.6]).domain).toEqual([-1, 1]);
    expect(rateAxis([0.3, 1.3]).domain[1]).toBeGreaterThanOrEqual(1.3);
    expect(rateAxis([0.3, 50])).toEqual({ domain: [0, 2], ticks: [0, 0.5, 1, 1.5, 2] });
  });

  it("hovers the step that holds the pointer's salary, not the nearest point", () => {
    const rows = [{ income: 0 }, { income: 50000 }, { income: 100000 }, { income: 150000 }];
    // Past a step's middle, still that step
    expect(stepAt(rows, 90000).income).toBe(50000);
    expect(stepAt(rows, 50000).income).toBe(50000);
    expect(stepAt(rows, 0).income).toBe(0);
    expect(stepAt(rows, -1)).toBeNull();
  });

  it("puts your rate's parts in words, largest first", () => {
    expect(describeParts(step(0.4, 0.2, 0.02))).toBe("income tax 40%, the personal allowance taper 20%, National Insurance 2%");
    expect(describeParts({ ...step(0.2, 0, 0.08), universal_credit: 0.4, scottish_child_payment: 14, council_tax_reduction: 0.06 })).toBe(
      "Scottish Child Payment 1400%, Universal Credit taper 40%, income tax 20%, National Insurance 8%, Council Tax Reduction taper 6%",
    );
    expect(describeParts(null)).toBe("");
  });
});

describe("a rate far past the axis: the Scottish Child Payment stops at one salary", () => {
  const cliffIndex = familySweep().rates.findIndex((rate) => rate.income === CLIFF.from);

  it("is several hundred per cent over its step, nearly all of it the payment", () => {
    const { rates, parts } = familySweep();
    expect(rates[cliffIndex].after).toBeGreaterThan(3);
    expect(parts.after[cliffIndex].scottish_child_payment).toBeCloseTo(3.2, 6);
    // Its neighbours are ordinary rates
    expect(rates[cliffIndex - 1].after).toBeLessThan(1);
    expect(rates[cliffIndex + 1].after).toBeLessThan(1);
  });

  it("draws the axis to 200% and marks the step at its edge, on both totals in Both", () => {
    const { container } = render(<MarginalRateChart sweep={familySweep()} salary={25000} yearLabel="2027-28" />);
    const ticks = [...container.querySelectorAll(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")].map((tick) => tick.textContent);
    expect(ticks).toEqual(["0%", "50%", "100%", "150%", "200%"]);
    expect(container.querySelectorAll(".mtr-edge")).toHaveLength(1);
    chooseOption(container, "Both");
    expect(container.querySelectorAll(".mtr-edge")).toHaveLength(2);
    // Change draws no edge marks: its axis covers every change
    chooseOption(container, "Change");
    expect(container.querySelectorAll(".mtr-edge")).toHaveLength(0);
  });

  it("gives the rate and its part in full on hover", () => {
    const { container } = render(<MarginalRateChart sweep={familySweep()} salary={25000} yearLabel="2027-28" />);
    const plot = container.querySelector(".mtr-plot");
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400, x: 0, y: 0 });
    // The plot is the width less the axis (its labels to "200%") and the 20px right margin: £33,500 of £150,000 along it
    const axis = axisWidth(["200%"]);
    fireEvent.mouseMove(plot, { clientX: axis + ((600 - axis - 20) * 33500) / 150000, clientY: 200 });
    const tip = container.querySelector(".mtr-tooltip").textContent;
    expect(tip).toContain("Employment income £33,500, 2027-28");
    expect(tip).toContain("Scottish Child Payment320%");
    expect(tip).toMatch(/Total rate with the policies3\d\d%/);
  });

  it("is marked by a triangle at the edge it passes, and by nothing inside the axis", () => {
    const edge = (raw) => {
      const { container, unmount } = render(
        <svg>
          <EdgeMarker cx={100} cy={50} dataKey="after" payload={{ afterRaw: raw }} stroke="currentColor" bounds={[-1, 2]} />
        </svg>,
      );
      const d = container.querySelector("path")?.getAttribute("d") ?? null;
      unmount();
      return d;
    };
    expect(edge(3.5)).toBe("M96,55L104,55L100,48Z");
    expect(edge(-1.5)).toBe("M96,45L104,45L100,52Z");
    expect(edge(2)).toBeNull();
    expect(edge(0.4)).toBeNull();
  });

  it("says what a family at the cliff loses of its next £200, never of £1,000", () => {
    render(<MarginalRateChart sweep={familySweep(33400)} salary={33400} yearLabel="2027-28" />);
    expect(document.querySelector(".chart-description").textContent).toMatch(
      /^At £33,400 your marginal tax rate rises from 1\d\d\d% to 1\d\d\d%, so of your next £200 you lose £[\d,]+ instead of £[\d,]+\.$/,
    );
  });

  it("says in About this chart that the payment stops all at once, and how a rate past the axis is shown", () => {
    render(<MarginalRateChart sweep={familySweep()} salary={25000} yearLabel="2027-28" />);
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    expect(about()).toContain("It does not taper: the whole payment stops at the salary where that benefit ends.");
    expect(about()).toContain("A rate beyond the axis shows as a mark at its edge, and the tooltip gives it in full.");
  });
});

describe("MarginalRateChart", () => {
  it("stacks the parts in use, with their notes in About this chart", () => {
    const { container } = render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    expect(screen.getByText("Personal allowance taper")).toBeTruthy();
    expect(container.querySelectorAll(".recharts-area-area")).toHaveLength(3);
    // One view at a time: With the policies first, with its total only
    expect(optionsLabel(container)).toBe("With the policies");
    expect(screen.getByText("Total rate with the policies")).toBeTruthy();
    expect(screen.queryByText("Total rate under current law")).toBeNull();
    // Every shared component has a chip, so the two cards' keys line up;
    // one with nothing for this household is disabled
    fireEvent.click(screen.getByRole("button", { name: /with no effect for you$/ }));
    expect(screen.getByRole("button", { name: "Student loan" }).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("button", { name: "Earnings and other income" }).getAttribute("aria-disabled")).toBe("true");
    // The parts are chips (shown, hidden or highlighted from the key)
    const taper = screen.getByRole("button", { name: "Personal allowance taper" });
    expect(taper.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(taper);
    expect(container.querySelectorAll(".recharts-area-area")).toHaveLength(2);
    // One sentence: the rate, then the rate as money; its parts in About this chart
    expect(screen.getByText("At £110,000 your marginal tax rate stays at 62%, so of your next £1,000 you keep £380.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    // The parts are always the rate with the policies (own.after), so it says so
    expect(about()).toContain("your marginal rate with the policies consists of income tax 40%, the personal allowance taper 20%, National Insurance 2%");
    expect(about()).toContain("Personal allowance taper");
  });

  it("names its plot for a reader who cannot see it, and is no stop for the Tab key", () => {
    const { container } = render(<MarginalRateChart sweep={familySweep()} salary={25000} yearLabel="2027-28" />);
    expect(container.querySelector(".mtr-plot").getAttribute("aria-label")).toBe(
      "Marginal tax rate across earnings, 2027-28. Share of each extra pound of salary that taxes and benefit withdrawals take in 2027-28 with the policies, by part.",
    );
    expect(container.querySelector(".recharts-surface").hasAttribute("tabindex")).toBe(false);
  });

  it("places the hover box beside the pointer, never over the top of the plot when the pointer is low, and follows a finger", () => {
    render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    const plot = document.querySelector(".mtr-plot");
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400, x: 0, y: 0 });
    const tip = () => document.querySelector(".mtr-tooltip");
    // Low in the plot: anchored above the pointer, not pinned to the top
    // (nothing is laid out here, so the box is given a height of 100px)
    const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100);
    fireEvent.mouseMove(plot, { clientX: 200, clientY: 300 });
    expect(tip()).not.toBeNull();
    expect(tip().style.top).toBe("188px");
    // High in the plot: below the pointer
    fireEvent.mouseMove(plot, { clientX: 200, clientY: 50 });
    expect(tip().style.top).toBe("62px");
    // Never above the plot's box, nor below it
    fireEvent.mouseMove(plot, { clientX: 200, clientY: 210 });
    expect(tip().style.top).toBe("98px");
    fireEvent.mouseMove(plot, { clientX: 200, clientY: 199 });
    expect(tip().style.top).toBe("211px");
    // A box taller than the room above the pointer (a phone) is held at the top
    height.mockReturnValue(250);
    fireEvent.mouseMove(plot, { clientX: 200, clientY: 220 });
    expect(tip().style.top).toBe("0px");
    height.mockRestore();
    // Right of the pointer, or left of it past 60% of the plot
    expect(tip().style.left).toBe("212px");
    fireEvent.mouseMove(plot, { clientX: 500, clientY: 200 });
    expect(tip().style.right).toBe("112px");
    fireEvent.mouseLeave(plot);
    expect(tip()).toBeNull();
    // A tap shows it and lifting the finger clears it
    fireEvent.touchStart(plot, { touches: [{ clientX: 300, clientY: 200 }] });
    expect(tip()).not.toBeNull();
    fireEvent.touchMove(plot, { touches: [{ clientX: 400, clientY: 220 }] });
    expect(tip()).not.toBeNull();
    fireEvent.touchEnd(plot, { touches: [], changedTouches: [{ clientX: 400, clientY: 220 }] });
    expect(tip()).toBeNull();
    // The mouse move a browser makes up after a tap does not bring it back
    fireEvent.mouseMove(plot, { clientX: 400, clientY: 220 });
    expect(tip()).toBeNull();
  });

  it("keeps the hover box inside a phone's plot", () => {
    render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    const plot = document.querySelector(".mtr-plot");
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 350, width: 300, height: 350, x: 0, y: 0 });
    // 220px of room from a pointer near the middle, where the box would otherwise pass the edge
    fireEvent.touchStart(plot, { touches: [{ clientX: 150, clientY: 200 }] });
    expect(document.querySelector(".mtr-tooltip").style.left).toBe("80px");
  });

  it("clears the hover box when the finger lifts off a line that was redrawn and left the page", () => {
    render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    const plot = document.querySelector(".mtr-plot");
    plot.getBoundingClientRect = () => ({ left: 0, top: 0, right: 600, bottom: 400, width: 600, height: 400, x: 0, y: 0 });
    const tip = () => document.querySelector(".mtr-tooltip");
    // A stand-in for a Recharts path under the finger
    const line = document.createElement("span");
    plot.appendChild(line);
    fireEvent.touchStart(line, { touches: [{ clientX: 300, clientY: 200 }] });
    expect(tip()).not.toBeNull();
    // Redrawn: the element leaves the page, so its touchend cannot bubble to the plot
    line.remove();
    fireEvent.touchEnd(line, { touches: [], changedTouches: [{ clientX: 300, clientY: 200 }] });
    expect(tip()).toBeNull();
  });

  it("switches between current law, the policies and the change, each with its own legend", () => {
    const { container } = render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    chooseOption(container, "Current law");
    expect(screen.getByText("Total rate under current law")).toBeTruthy();
    expect(screen.queryByText("Total rate with the policies")).toBeNull();
    expect(screen.getByText("Personal allowance taper")).toBeTruthy();
    chooseOption(container, "Change");
    expect(legend()).toBe("Change in marginal rate");
    expect(document.querySelector('[data-view="change"]')).not.toBeNull();
    expect(container.querySelectorAll(".recharts-area-area")).toHaveLength(0);
  });

  it("says in About this chart what the view draws: the change in points, no parts or edge marks in Change", () => {
    const { container } = render(<MarginalRateChart sweep={sweep({ before: STEPS, after: STEPS, own: OWN })} salary={110000} yearLabel="2027-28" />);
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    expect(about()).toContain("Each layer is one tax's or benefit taper's part of the rate; the line is the total rate.");
    expect(about()).toMatch(/A part that lowers the rate .* sits below 0%/);
    chooseOption(container, "Change");
    expect(about()).toContain("The line is the change in the total rate, in percentage points.");
    expect(about()).not.toMatch(/the line is the total rate|The line is the total rate\./);
    expect(about()).not.toMatch(/sits below 0%|shows as a mark at its edge/);
  });

  it("says nothing of a measure Scotland's page does not have", () => {
    // AB's caveat on the State Pension's income tax allowance rests on one UK measure
    const pensioner = { ...familySweep(), own: { income: 1000, beforeRate: 0.2, afterRate: 0.6 } };
    pensioner.netParts = { ...pensioner.netParts, after: pensioner.netParts.after.map((point) => ({ ...point, state_pension: 11000 })) };
    render(<MarginalRateChart sweep={pensioner} salary={1000} yearLabel="2027-28" />);
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    expect(about()).not.toMatch(/income tax reduction|State Pension/);
  });

  it("describes the downloaded image by the view drawn: one total, and that side's parts", () => {
    expect(rateExportDescription("before", true, "2027-28")).toBe(
      "Share of each extra pound of salary that taxes and benefit withdrawals take in 2027-28 under current law, by part.",
    );
    expect(rateExportDescription("after", false, "2027-28")).toBe(
      "Share of each extra pound of salary that taxes and benefit withdrawals take in 2027-28 with the policies.",
    );
    expect(rateExportDescription("change", false, "2027-28")).toBe(
      "The change the policies make to the share of each extra pound of salary that taxes and benefit withdrawals take in 2027-28, in percentage points.",
    );
    expect(rateExportDescription("both", true, "2027-28")).toBe(
      "Share of each extra pound of salary that taxes and benefit withdrawals take in 2027-28, under current law and with the policies.",
    );
    for (const view of ["before", "after", "change"]) {
      expect(rateExportDescription(view, true, "2027-28")).not.toMatch(/under current law and with/);
    }
  });

  it("gives in its tooltip only what the view draws", () => {
    const point = { income: 50000, ...step(0.4, 0, 0.02), beforeRaw: 0.42, afterRaw: 0.45, change: 0.03 };
    const parts = RATE_PARTS.filter((part) => ["income_tax", "national_insurance"].includes(part.name));
    const tip = (view, over = {}) => {
      const { container, unmount } = render(
        <RateTooltip active payload={[{ payload: { ...point, ...over } }]} yearLabel="2027-28" parts={view === "change" ? null : parts} view={view} />,
      );
      const text = container.textContent;
      unmount();
      return text;
    };
    expect(tip("before")).toMatch(/Income tax40%/);
    expect(tip("before")).toMatch(/Total rate under current law.*42%/);
    expect(tip("before")).not.toMatch(/Total rate with the policies/);
    expect(tip("after")).toMatch(/Total rate with the policies.*45%/);
    expect(tip("after")).not.toMatch(/Total rate under current law/);
    expect(tip("change")).toMatch(/Change in marginal rate\+3pp$/);
    expect(tip("change")).not.toMatch(/Income tax|Total rate/);
    // A fall is signed once
    expect(tip("change", { change: -0.03 })).toMatch(/Change in marginal rate−3pp$/);
  });

  it("lists both totals and the change in Both's tooltip", () => {
    const { container } = render(
      <RateTooltip active yearLabel="2027-28" parts={null} view="both" payload={[{ payload: { income: 30000, beforeRaw: 0.2, afterRaw: 0, change: -0.2 } }]} />,
    );
    const rows = [...container.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent);
    expect(rows).toEqual(["Total rate under current law20%", "Total rate with the policies0%", "Change−20pp"]);
  });

  it("draws the totals alone when the answer has no parts", () => {
    const { container } = render(<MarginalRateChart sweep={bareSweep()} salary={25000} yearLabel="2027-28" />);
    expect(legend()).toBe("With the policies");
    expect(container.querySelector(".recharts-area-area")).toBeNull();
    expect(container.querySelectorAll(".recharts-line-curve")).toHaveLength(1);
    expect(container.querySelector(".chart-description").textContent).toMatch(/^At £25,000 your marginal tax rate stays at \d+%, so of your next £1,000 you keep £\d+\.$/);
  });

  it("draws its axes alone for a sweep with no rates", () => {
    const { container } = render(<MarginalRateChart sweep={{ ...bareSweep(), rates: [], own: null }} salary={25000} yearLabel="2027-28" />);
    expect(container.querySelector(".recharts-surface")).not.toBeNull();
    expect(container.querySelector(".chart-description")).toBeNull();
    expect(screen.getByRole("heading", { name: "Marginal tax rate across earnings, 2027-28" })).toBeTruthy();
  });

  it("works the rate out from the step that holds the salary when the answer has no rates of its own", () => {
    render(<MarginalRateChart sweep={{ ...sweep(null), own: null }} salary={60000} yearLabel="2027-28" />);
    expect(document.querySelector(".chart-description").textContent).toBe("At £60,000 your marginal tax rate stays at 42%.");
  });
});

describe("the two Across earnings cards in step", () => {
  it("share one list of components: the same chips in the same order on both, those with nothing disabled", () => {
    const net = sweepChips("net", new Set(["market_income", "income_tax", "national_insurance"]), { label: "Net income", colour: "x" });
    const rate = sweepChips("rate", new Set(["income_tax", "national_insurance"]), { label: "Total rate", colour: "x" });
    expect(net.map((chip) => chip.label).slice(0, -1)).toEqual(rate.map((chip) => chip.label).slice(0, -1));
    expect(net.map((chip) => chip.key).slice(0, -1)).toEqual(SWEEP_COMPONENTS.map((component) => component.key));
    const by = (chips, key) => chips.find((chip) => chip.key === key);
    expect(by(net, "income_tax").disabled).toBe(false);
    expect(by(net, "universal_credit")).toMatchObject({ disabled: true, tip: "No effect for this household" });
    expect(by(net, "pa_taper")).toMatchObject({ disabled: true, tip: "Part of income tax on this card" });
    expect(by(rate, "earnings").disabled).toBe(true);
    // The same colour on both
    for (const chip of net.slice(0, -1)) expect(by(rate, chip.key).colour).toBe(chip.colour);
  });

  it("says 'On your first £200 of earnings' at a salary of £0", () => {
    const own = { before: step(0.2, 0, 0), after: step(0.4, 0, 0) };
    render(
      <MarginalRateChart
        sweep={{ ...sweep({ before: STEPS, after: STEPS, own }), own: { income: 0, beforeRate: 0.2, afterRate: 0.393 } }}
        salary={0}
        yearLabel="2027-28"
      />,
    );
    expect(document.querySelector(".chart-description").textContent).toBe(
      "On your first £200 of earnings, your marginal tax rate rises from 20% to 39%, so you keep £121 instead of £160.",
    );
  });
});

describe("changeRateTicks headroom", () => {
  it("never puts the largest change on the plot's edge", () => {
    expect(changeRateTicks(0.1).at(-1)).toBe(0.2);
    expect(changeRateTicks(0.03).at(-1)).toBe(0.04);
    // A cliff's change: whole hundreds of points
    expect(changeRateTicks(14).at(-1)).toBe(16);
  });
});
