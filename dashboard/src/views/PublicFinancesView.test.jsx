import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import results from "../../public/data/results.json";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";
import PublicFinancesView from "./PublicFinancesView";

afterEach(cleanup);

const catalogue = buildMeasureCatalogue(results.measures);
const years = results.meta.years;

function renderView(selected = catalogue.displayable) {
  return render(
    <MeasureCatalogueProvider catalogue={catalogue}>
      <PublicFinancesView data={results} selected={selected} year={years[0]} years={years} placeholder={results.meta.placeholder} />
    </MeasureCatalogueProvider>,
  );
}

describe("Public finances", () => {
  it("has the section heading, the headline figures, Revenue impact and the official costings card", () => {
    renderView();
    expect(screen.getByRole("heading", { level: 2, name: "Public finances" })).toBeTruthy();
    expect(screen.getByTestId("stat-tiles")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "Revenue impact" })).toBeTruthy();
    expect(screen.getByTestId("official-pending")).toBeTruthy();
  });

  it("stacks a bar per measure and year, keys every measure, and shades the year", () => {
    renderView();
    const card = screen.getByTestId("revenue-impact");
    const figures = catalogue.displayable.flatMap((m) => m.budgetary_impact.filter((f) => typeof f.value_bn === "number" && f.value_bn !== 0));
    expect(card.querySelectorAll("path.recharts-rectangle")).toHaveLength(figures.length);
    expect(card.querySelectorAll(".selected-year-shade")).toHaveLength(1);
    const key = card.querySelector(".revenue-key").textContent;
    for (const measure of catalogue.displayable) expect(key).toContain(measure.name);
    expect(screen.getByTestId("revenue-sentence").textContent).toMatch(/^In 2027-28, the selected policies/);
  });

  it("follows the selection: one measure, no net line", () => {
    const [one] = catalogue.displayable;
    renderView([one]);
    const card = screen.getByTestId("revenue-impact");
    expect(card.querySelectorAll("path.recharts-rectangle")).toHaveLength(one.budgetary_impact.length);
    expect(card.querySelector(".recharts-line-curve")).toBeNull();
  });

  it("marks placeholder figures on the revenue tile, not the notice", () => {
    renderView();
    expect(screen.getByTestId("tile-revenue").textContent).toContain("Placeholder figures.");
    expect(document.body.textContent).not.toContain(results.meta.notice);
  });

  it("says when the official costings fill in, as the pre-release file has none", () => {
    expect(results.official_costings).toEqual([]);
    renderView();
    expect(screen.getByTestId("official-pending").textContent).toContain("Scottish Fiscal Commission");
  });
});
