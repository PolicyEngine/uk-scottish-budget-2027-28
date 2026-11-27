import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatTiles from "./StatTiles";

const year = { year: 2027, label: "2027-28" };
const tile = () => screen.getByTestId("stat-tiles").querySelector(".metric-card");

describe("net effect tile", () => {
  it("shows a dash, not £0.00bn, when no measure has a figure", () => {
    render(
      <StatTiles measures={[{ budgetary_impact: [{ year: 2027, value_bn: null }] }, {}]} year={year} versus={[]} poverty={[]} />,
    );
    expect(tile().textContent).toContain("–");
    expect(tile().textContent).not.toContain("£0.00bn");
    expect(tile().textContent).toContain("2 without a figure are not included.");
  });

  it("sums the measures with figures and names how many are left out", () => {
    render(
      <StatTiles
        measures={[
          { budgetary_impact: [{ year: 2027, value_bn: -0.12 }] },
          { budgetary_impact: [{ year: 2027, value_bn: -0.003 }] },
          { budgetary_impact: [{ year: 2027, value_bn: null }] },
        ]}
        year={year}
        versus={[]}
        poverty={[]}
      />,
    );
    expect(tile().textContent).toContain("−£0.12bn");
    expect(tile().textContent).toContain("1 without a figure is not included.");
  });
});
