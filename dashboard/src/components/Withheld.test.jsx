import { cleanup, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";
import HeadlineTiles from "./finances/HeadlineTiles";
import OfficialCostingsCard from "./finances/OfficialCostingsCard";
import { revenueChartData, revenueCsv } from "./finances/revenueData";
import { figureText } from "./household/householdFigures";
import CouncilTaxBandsCard, { bandCsv, bandRows } from "./households/CouncilTaxBandsCard";
import WinnersLosersCard from "./households/WinnersLosersCard";
import { decileCsv, decilePoints } from "./households/decileData";
import ChildPovertyCard from "./poverty/ChildPovertyCard";
import RukSharesCard from "./ruk/RukSharesCard";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

afterEach(cleanup);

// The page-wide rule, one case per table: a figure resting on too few
// survey households comes with its values null and the reason in
// `withheld` (src/scottish_budget/publication.py), and the page shows the
// word "withheld", never 0, a blank or a share that adds up to the rest.
// Each component's own tests go further; these keep the rule in one place.
// Synthetic values throughout: illustrative, not model figures.
const WITHHELD = "fewer than 3 survey households";
const YEAR = { year: 2027, label: "2027-28" };
const YEARS = [YEAR, { year: 2028, label: "2028-29" }];
const MEASURES = buildMeasureCatalogue([
  {
    id: "shown",
    name: "Shown",
    description: "Shown",
    topic: "income_tax",
    budgetary_impact: [{ year: 2027, value_bn: -0.25, survey_households: "30+" }],
  },
  {
    id: "narrow",
    name: "Narrow",
    description: "Narrow",
    topic: "social_security",
    budgetary_impact: [
      { year: 2027, value_bn: null, survey_households: null, withheld: WITHHELD },
      { year: 2028, value_bn: -0.01, survey_households: "<10" },
    ],
  },
  { id: "none", name: "None", description: "None", topic: "other", budgetary_impact: null },
]);

describe("withheld figures", () => {
  it("shows a withheld winners row as withheld, never as all unchanged", () => {
    const rows = [{ measure_id: "package", year: 2027, gain_share: null, lose_share: null, survey_households: null, withheld: WITHHELD }];
    render(<WinnersLosersCard rows={rows} years={YEARS} year={YEAR} />);
    const table = screen.getByTestId("winners-rows");
    expect(within(table).getAllByText("withheld").length).toBeGreaterThanOrEqual(3);
    expect(table.textContent).not.toContain("100.0%");
  });

  it("shows a withheld child poverty row", () => {
    const rows = [
      { year: 2027, group: "children", basis: "ahc", baseline_rate: null, reform_rate: null, change_count: null, survey_households: null, withheld: WITHHELD },
    ];
    render(<ChildPovertyCard rows={rows} years={YEARS} year={YEAR} />);
    expect(within(screen.getByTestId("poverty-tiles")).getAllByText("withheld")).toHaveLength(3);
  });

  it("leaves a withheld cost out of the revenue total and says so", () => {
    const versus = [{ year: 2027, scenario: "with_measures", share_paying_less: null, withheld: WITHHELD }];
    const poverty = [{ year: 2027, group: "children", basis: "ahc", change_count: null, withheld: WITHHELD }];
    render(<HeadlineTiles measures={MEASURES.displayable} year={YEAR} versus={versus} poverty={poverty} />);
    expect(screen.getByTestId("stat-tiles").textContent).toContain("Leaves out 1 withheld figure.");
    expect(screen.getByTestId("tile-rest-of-uk").textContent).toContain("withheld");
    expect(screen.getByTestId("tile-child-poverty").textContent).toContain("withheld");
  });

  it("marks a withheld cost beside the official costing", () => {
    const costings = [
      { measure_id: "shown", year: 2027, official_value_bn: -0.2, source: "SFC", basis: "static" },
      { measure_id: "narrow", year: 2027, official_value_bn: -0.05, source: "SFC", basis: "static" },
    ];
    render(
      <MeasureCatalogueProvider catalogue={MEASURES}>
        <OfficialCostingsCard costings={costings} measures={MEASURES.displayable} year={YEAR} />
      </MeasureCatalogueProvider>,
    );
    expect(screen.getAllByText("withheld").length).toBeGreaterThan(0);
  });

  it("writes a withheld cost as withheld in the chart's CSV, not as a blank", () => {
    const csv = revenueCsv(revenueChartData(MEASURES.displayable, YEARS), MEASURES.displayable);
    const first = csv.split("\r\n").find((line) => line.startsWith("2027-28"));
    expect(first).toContain("withheld");
    expect(first).not.toMatch(/,,|,$/);
  });

  it("marks withheld rows against the rest of the UK", () => {
    const rows = [{ year: 2027, scenario: "with_measures", share_paying_less: null, share_paying_more: null, survey_households: null, withheld: WITHHELD }];
    render(<RukSharesCard rows={rows} year={YEAR} />);
    expect(within(screen.getByTestId("ruk-rows")).getAllByText("withheld").length).toBeGreaterThanOrEqual(2);
  });

  it("leaves only a withheld block out of its decile, in the CSV too, and withholds the decile when nothing is left", () => {
    const cells = [
      { measure_id: "shown", year: 2027, decile: 1, avg_change_gbp: 5, pct_change: 0.1, survey_households: "30+" },
      { measure_id: "narrow", year: 2027, decile: 1, avg_change_gbp: null, pct_change: null, survey_households: null, withheld: WITHHELD },
    ];
    const points = decilePoints(cells, MEASURES.displayable, 2027, "avg_change_gbp");
    // The other policy's figure is still shown; the net adds the figures shown and the block is named
    expect(points[0].withheld).toBe(false);
    expect(points[0].netChange).toBe(5);
    expect(points[0].leftOut).toHaveLength(1);
    const csv = decileCsv(points, MEASURES.displayable, { metric: "avg_change_gbp", year: 2027 });
    const row = csv.split(/\r\n/).find((line) => line.startsWith("1,"));
    expect(row).not.toMatch(/,,|,$/);
    expect(row).toContain("withheld");
    expect(row.split(",").filter((cell) => cell === "5")).toHaveLength(2);
    expect(csv).toContain("Net change, figures shown");
    // The withheld policy on its own: no figure at all, so the decile is withheld
    const alone = MEASURES.displayable.filter((m) => m.id === "narrow");
    const only = decilePoints(cells, alone, 2027, "avg_change_gbp");
    expect(only[0].withheld).toBe(true);
    expect(only[0].netChange).toBeNull();
    expect(decileCsv(only, alone, { metric: "avg_change_gbp", year: 2027 })).toMatch(/^1,withheld,withheld$/m);
  });

  it("marks a withheld council tax band in the card's CSV", () => {
    const cells = [{ measure_id: "package", year: 2027, band: "H", avg_change_gbp: null, survey_households: null, withheld: WITHHELD }];
    expect(bandCsv(bandRows(cells, 2027), 2027)).toContain("withheld");
    render(<CouncilTaxBandsCard cells={cells} year={YEAR} />);
    expect(screen.getAllByText(/withheld/).length).toBeGreaterThan(0);
  });

  it("writes an example household's missing figure as withheld, and a placeholder as Placeholder", () => {
    expect(figureText(null)).toBe("withheld");
    expect(figureText(null, { placeholder: true })).toBe("Placeholder");
    expect(figureText(0, { change: true })).not.toBe("");
  });
});
