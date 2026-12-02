import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ChartTooltip, { SegmentTooltip, signedChange } from "./ChartTooltip";
import { RevenueTooltip } from "./finances/RevenueImpactCard";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";

afterEach(cleanup);

// Synthetic measures and values
const catalogue = buildMeasureCatalogue([
  { id: "a", name: "Measure A", description: "A", topic: "income_tax", budgetary_impact: [{ year: 2027, value_bn: -0.1, survey_households: "30+" }] },
  { id: "b", name: "Measure B", description: "B", topic: "social_security", budgetary_impact: [{ year: 2027, value_bn: 0.05, survey_households: "30+" }] },
]);
const [A, B] = catalogue.measures.map((m) => m.seriesKey);
const pounds = (v) => `£${Math.round(v)}`;
const withCatalogue = (node) => <MeasureCatalogueProvider catalogue={catalogue}>{node}</MeasureCatalogueProvider>;

describe("tooltip signs", () => {
  it("signs a change only when it reads as more than zero", () => {
    expect(signedChange(3.4, pounds)).toBe("+£3");
    expect(signedChange(-3.4, pounds)).toBe("−£3");
    expect(signedChange(0.3, pounds)).toBe("£0");
    expect(signedChange(-0.3, pounds)).toBe("£0");
  });

  it("gives a rounded zero no sign in the generic tooltip either", () => {
    const payload = [{ dataKey: "gap", name: "Gap", value: 0.3, payload: {} }];
    render(<ChartTooltip active payload={payload} label="£25,000" format={pounds} showPlus grouped={false} />);
    expect(screen.getByText("£0")).toBeTruthy();
    expect(screen.queryByText("+£0")).toBeNull();
  });
});

describe("keyboard focus on a stacked chart", () => {
  const row = { decile: 4, [A]: -13, [B]: 5, netChange: -8 };
  // The net Scatter's x entry comes in the payload as type "none"
  const payload = [
    { dataKey: A, name: "Measure A", value: -13, payload: row },
    { dataKey: B, name: "Measure B", value: 5, payload: row },
    { dataKey: "decile", name: "decile", type: "none", value: 4, payload: row },
    { dataKey: "netChange", name: "Net change", value: -8, payload: row },
  ];
  const label = (r) => `Income decile ${r.decile}`;

  it("lists every segment and the net, never the decile's own number", () => {
    render(withCatalogue(<SegmentTooltip active payload={payload} activeKey={null} focusAll labelOf={label} format={pounds} netKey="netChange" />));
    const text = document.body.textContent;
    expect(text).toContain("Income decile 4");
    expect(text).toContain("−£13");
    expect(text).toContain("+£5");
    expect(text).toContain("Net change−£8");
    expect(text).not.toMatch(/decile\+£4|\+£4/);
  });

  it("says withheld for a withheld decile", () => {
    const held = { decile: 2, withheld: true };
    const heldPayload = [{ dataKey: "decile", name: "decile", type: "none", value: 2, payload: held }];
    render(withCatalogue(<SegmentTooltip active payload={heldPayload} activeKey={null} focusAll labelOf={label} format={pounds} netKey="netChange" />));
    expect(document.body.textContent).toBe("Income decile 2withheld");
  });

  it("lists the year's every figure on the revenue chart", () => {
    const yearRow = { label: "2027-28", year: 2027, [A]: -0.1, [B]: 0.05, netImpact: -0.05, withheld: [] };
    const revenuePayload = [
      { dataKey: A, value: -0.1, payload: yearRow },
      { dataKey: B, value: 0.05, payload: yearRow },
      { dataKey: "netImpact", value: -0.05, payload: yearRow },
    ];
    render(withCatalogue(<RevenueTooltip active payload={revenuePayload} activeKey={null} focusAll />));
    const text = document.body.textContent;
    expect(text).toContain("−£100m");
    expect(text).toContain("+£50m");
    expect(text).toContain("Net change−£50m");
  });
});
