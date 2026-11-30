import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { toCsv } from "../utils/format";
import { budgetCsvRows, budgetRows } from "./BudgetaryImpactChart";
import OfficialComparison from "./OfficialComparison";
import PovertyCard from "./PovertyCard";
import ScotlandVsRestOfUk from "./ScotlandVsRestOfUk";
import StatTiles from "./StatTiles";
import WinnersLosers from "./WinnersLosers";

afterEach(cleanup);

// A figure resting on too few survey households comes with its values null
// and the reason in `withheld` (src/scottish_budget/publication.py).
const WITHHELD = "fewer than 3 survey households";
const YEAR = { year: 2027, label: "2027-28" };

describe("withheld figures", () => {
  it("shows a withheld winners row as withheld, never as all unchanged", () => {
    const rows = [{ year: 2027, gain_share: null, lose_share: null, survey_households: null, withheld: WITHHELD }];
    render(<WinnersLosers rows={rows} year={2027} />);
    expect(screen.getAllByText("withheld")).toHaveLength(3);
    expect(document.body.textContent).not.toContain("100.0%");
  });

  it("shows a withheld child poverty row", () => {
    const rows = [
      { year: 2027, group: "children", basis: "ahc", baseline_rate: null, reform_rate: null, change_count: null, withheld: WITHHELD },
    ];
    render(<PovertyCard rows={rows} year={2027} />);
    expect(screen.getAllByText("withheld")).toHaveLength(3);
  });

  it("leaves a withheld cost out of the revenue total and says so", () => {
    const measures = [
      { budgetary_impact: [{ year: 2027, value_bn: -0.25, survey_households: "30+" }] },
      { budgetary_impact: [{ year: 2027, value_bn: null, survey_households: null, withheld: WITHHELD }] },
      { budgetary_impact: null },
    ];
    const versus = [{ year: 2027, scenario: "with_measures", share_paying_less: null, withheld: WITHHELD }];
    const poverty = [{ year: 2027, basis: "ahc", change_count: null, withheld: WITHHELD }];
    render(<StatTiles measures={measures} year={YEAR} versus={versus} poverty={poverty} placeholder={false} />);
    const tiles = screen.getByTestId("stat-tiles").textContent;
    expect(tiles).toContain("−£0.25bn");
    expect(tiles).toContain("Leaves out 1 withheld figure.");
    expect(screen.getAllByText("withheld")).toHaveLength(2);
  });

  it("marks a withheld cost beside the official costing", () => {
    const measures = [{ id: "m", name: "M", budgetary_impact: [{ year: 2027, value_bn: null, withheld: WITHHELD }] }];
    const costings = [{ measure_id: "m", year: 2027, official_value_bn: -0.1, basis: "static" }];
    render(<OfficialComparison measures={measures} costings={costings} year={2027} />);
    expect(screen.getByText("withheld")).toBeTruthy();
  });

  it("writes a withheld cost as withheld in the chart's CSV, not as a blank", () => {
    const measures = [
      {
        name: "Narrow",
        budgetary_impact: [
          { year: 2027, value_bn: null, survey_households: null, withheld: WITHHELD },
          { year: 2028, value_bn: -0.01, survey_households: "<10" },
        ],
      },
    ];
    const years = [YEAR, { year: 2028, label: "2028-29" }];
    expect(toCsv(budgetCsvRows(budgetRows(measures, years)))).toBe("measure,2027-28,2028-29\nNarrow,withheld,-0.01");
  });

  it("marks withheld rows against the rest of the UK", () => {
    const rows = [{ year: 2027, scenario: "with_measures", share_paying_less: null, share_paying_more: null, withheld: WITHHELD }];
    render(<ScotlandVsRestOfUk rows={rows} year={2027} />);
    expect(screen.getAllByText("withheld")).toHaveLength(2);
  });
});
