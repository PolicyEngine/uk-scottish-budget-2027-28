import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HouseholdScatterCard, { scatterInfo } from "./HouseholdScatterCard";
import { LEFT_OUT_NOTE, dotsSentence, readBins } from "./scatterData";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { CHART_COLOURS } from "../../utils/chartTheme";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";

afterEach(cleanup);

// Synthetic measures, bins and rows written for these tests, not results.
// Three policies the page offers; "a" and "b" have rows in the table, and
// the package rows differ from any sum of theirs
const impact = [{ year: 2027, label: "2027-28", value_bn: -0.1, survey_households: "30+" }];
const catalogue = buildMeasureCatalogue([
  { id: "a", name: "Policy A", budgetary_impact: impact },
  { id: "b", name: "Policy B", budgetary_impact: impact },
  { id: "c", name: "Policy C", budgetary_impact: impact },
]);
const [A, B, C] = ["a", "b", "c"].map((id) => catalogue.byId.get(id));
const BINS = { income_width: 10000, income_max: 50000, change_edges: [-500, -100, -1, 1, 100, 500] };
const YEAR = { year: 2027, label: "2027-28" };
const row = (measure_id, year, income_band, change_band, change_band_upper, households) => ({
  measure_id,
  year,
  income_band,
  change_band,
  change_band_upper,
  households,
});
const ROWS = [
  row("a", 2027, 0, -1, 1, 4000),
  row("a", 2027, 10000, 1, 100, 1000),
  row("a", 2027, 20000, -100, -1, 600),
  row("a", 2027, 50000, 500, null, 200),
  row("a", 2031, 0, -1, 1, 4000),
  row("a", 2031, 10000, 100, 500, 900),
  row("b", 2027, 0, null, -500, 300),
  row("package", 2027, 0, -1, 1, 3800),
  row("package", 2027, 10000, 1, 100, 1500),
];

// An option given as undefined stays undefined (a file without the key)
function renderCard(options = {}) {
  const { rows, bins, selected, year } = { rows: ROWS, bins: BINS, selected: [A], year: YEAR, ...options };
  render(
    <MeasureCatalogueProvider catalogue={catalogue}>
      <HouseholdScatterCard rows={rows} bins={bins} selected={selected} year={year} />
    </MeasureCatalogueProvider>,
  );
  return screen.getByTestId("scatter-card");
}

// Every dot: the circles, and the arrows of dots past the end of the axis
const dots = (card) => [...card.querySelectorAll(".scatter-dot")];
const circles = (card) => [...card.querySelectorAll("circle.scatter-dot")];
const downloadButton = (card) => card.querySelector(".chart-download-button");
// How many dots stand in each of the table's cells ("year:income band:change band")
const dotsByCell = (card) => {
  const counts = {};
  for (const dot of dots(card)) counts[dot.getAttribute("data-cell")] = (counts[dot.getAttribute("data-cell")] ?? 0) + 1;
  return counts;
};
const zeroLine = (card) => Number(card.querySelector("line.scatter-zero-line").getAttribute("x1"));
const tickLabels = (card, axis) => [...card.querySelectorAll(`.scatter-${axis}-tick text`)].map((tick) => tick.textContent);

describe("Household income impacts: its states", () => {
  it("is not available for a file without the table", () => {
    const card = renderCard({ rows: undefined });
    expect(card.textContent).toContain("Household income impacts, 2027-28");
    expect(within(card).getByText(NOT_AVAILABLE)).toBeTruthy();
    expect(card.querySelector("svg.scatter-svg")).toBeNull();
    expect(downloadButton(card).disabled).toBe(true);
  });

  it("is pending while the table is an empty list", () => {
    const card = renderCard({ rows: [] });
    expect(within(card).getByText(PENDING)).toBeTruthy();
    expect(within(card).queryByText(NOT_AVAILABLE)).toBeNull();
    expect(card.querySelector("svg.scatter-svg")).toBeNull();
  });

  it("is not available when the file gives rows but no bins to place them in", () => {
    const card = renderCard({ bins: undefined });
    expect(within(card).getByText(NOT_AVAILABLE)).toBeTruthy();
  });

  it("gives a short notice, and no chart, for some but not all of the policies", () => {
    const card = renderCard({ selected: [A, C] });
    expect(within(card).getByTestId("scatter-notice").textContent).toBe(
      "This chart is shown for one policy on its own, or for all of them together. Select one policy or all of them.",
    );
    expect(card.querySelector("svg.scatter-svg")).toBeNull();
    expect(within(card).queryByTestId("scatter-left-out-note")).toBeNull();
    expect(downloadButton(card).disabled).toBe(true);
  });

  it("gives a notice for a policy or a year with no rows", () => {
    expect(within(renderCard({ selected: [C] })).getByTestId("scatter-notice").textContent).toBe(
      "There are no groups of households to show for this policy in 2027-28.",
    );
    cleanup();
    const later = { year: 2029, label: "2029-30" };
    expect(within(renderCard({ selected: [A, B, C], year: later })).getByTestId("scatter-notice").textContent).toBe(
      "There are no groups of households to show for all the policies together in 2029-30.",
    );
    cleanup();
    expect(within(renderCard({ selected: [] })).getByTestId("scatter-notice").textContent).toBe("Select a policy to see this chart.");
  });

  it("shows a notice for all policies and draws one policy's cells when the table has no package rows", () => {
    const rows = ROWS.filter((row) => row.measure_id !== "package");
    const allPolicies = renderCard({ rows, selected: [A, B, C] });
    expect(within(allPolicies).getByTestId("scatter-notice").textContent).toBe(
      `There are no groups of households to show for all the policies together in ${YEAR.label}.`,
    );
    expect(allPolicies.querySelector("svg.scatter-svg")).toBeNull();
    cleanup();

    const onePolicy = renderCard({ rows, selected: [B] });
    expect(Object.keys(dotsByCell(onePolicy))).toEqual([`${YEAR.year}:0:0`]);
  });
});

describe("Household income impacts: the chart", () => {
  it("draws about 500 equal dots for one policy, a gain and a loss in their colours and no change as a ring", () => {
    const card = renderCard();
    expect(dots(card)).toHaveLength(500);
    // 5,800 households shown: each dot the same share of them, each cell its share of the dots
    expect(dotsByCell(card)).toEqual({ "2027:0:3": 345, "2027:10000:4": 86, "2027:20000:2": 52, "2027:50000:6": 17 });
    expect(new Set(circles(card).map((dot) => dot.getAttribute("r"))).size).toBe(1);
    expect(new Set(dots(card).map((dot) => dot.getAttribute("opacity"))).size).toBe(1);
    for (const dot of circles(card)) {
      const kind = dot.getAttribute("data-kind");
      if (kind === "none") {
        expect(dot.getAttribute("fill")).toBe("none");
        expect(dot.getAttribute("stroke")).toBe(CHART_COLOURS.noChange);
      } else {
        expect(dot.getAttribute("fill")).toBe(kind === "gain" ? CHART_COLOURS.gain : CHART_COLOURS.loss);
      }
    }
    // 5,800 synthetic households over 500 dots: the line the data helper writes, with the key in it
    expect(within(card).getByTestId("scatter-dots-line").textContent).toBe(
      "Each dot is about 10 households: right of the line they gain, left they lose.",
    );
    expect(within(card).getByTestId("scatter-dots-line").textContent).toBe(dotsSentence(5800 / 500));
    expect(card.textContent).toContain("Of the households shown, 21% gain, 10% lose and 69% see no change.");
    expect(card.textContent).toContain("See example households");
    expect(downloadButton(card).disabled).toBe(false);
  });

  it("draws the run of every policy together when all the scored policies are selected", () => {
    const card = renderCard({ selected: [A, B, C] });
    expect(dots(card)).toHaveLength(500);
    expect(dotsByCell(card)).toEqual({ "2027:0:3": 358, "2027:10000:4": 142 });
    expect(card.textContent).toContain("Of the households shown, 28% gain and 72% see no change.");
  });

  it("never draws a dot for a group the table leaves out, and says so beside the chart and in its caveats", () => {
    const card = renderCard();
    // 5 income bands by 7 change bands, and dots only in the table's 4 groups
    expect(Object.keys(dotsByCell(card))).toHaveLength(4);
    expect(within(card).getByTestId("scatter-left-out-note").textContent).toBe(`${LEFT_OUT_NOTE} (disclosure).`);
    expect(scatterInfo(readBins(BINS)).caveats[0]).toContain(LEFT_OUT_NOTE);
    expect(card.querySelector("svg.scatter-svg").getAttribute("aria-label")).toContain(LEFT_OUT_NOTE);
  });

  it("puts a gain right of the zero line, a loss left of it and no change on it, with income up the plot", () => {
    const card = renderCard();
    const zero = zeroLine(card);
    const at = (dot) => ({ x: Number(dot.getAttribute("cx")), y: Number(dot.getAttribute("cy")) });
    for (const dot of circles(card)) {
      const kind = dot.getAttribute("data-kind");
      if (kind === "gain") expect(at(dot).x).toBeGreaterThan(zero);
      else if (kind === "loss") expect(at(dot).x).toBeLessThan(zero);
      else expect(at(dot).x).toBeCloseTo(zero, 6);
    }
    // £20,000 to £30,000 (the losses) sits above £0 to £10,000 (no change)
    const heights = (kind) => circles(card).filter((dot) => dot.getAttribute("data-kind") === kind).map((dot) => at(dot).y);
    expect(Math.max(...heights("loss"))).toBeLessThan(Math.min(...heights("none")));
    // Fitted to the run's dots in both its years: losses to £100, gains to the bins' last edge
    expect(tickLabels(card, "change")).toEqual(["−£250", "£0", "£250", "£500"]);
    expect(tickLabels(card, "income")).toEqual(["0", "10", "20", "30", "40", "50+"]);
  });

  it("draws a dot of an open-ended change band as an arrow at the end of the axis", () => {
    const card = renderCard();
    const arrows = [...card.querySelectorAll("path.scatter-dot")];
    expect(arrows).toHaveLength(17);
    expect(arrows.every((arrow) => arrow.getAttribute("data-cell") === "2027:50000:6" && arrow.getAttribute("data-capped") === "high")).toBe(true);
    expect(arrows[0].getAttribute("fill")).toBe(CHART_COLOURS.gain);
  });

  it("says a dot's group, its two bands and its households, in a tooltip", () => {
    const card = renderCard();
    const dotOf = (cell) => dots(card).find((dot) => dot.getAttribute("data-cell") === cell);
    fireEvent.mouseEnter(dotOf("2027:20000:2"), { clientX: 10, clientY: 10 });
    expect(document.querySelector(".scatter-tooltip").textContent).toBe(
      "2027-28About 600 households with income of £20,000 to £30,000 lose £1 to £100 a year.",
    );
    fireEvent.mouseLeave(dotOf("2027:20000:2"));
    expect(document.querySelector(".scatter-tooltip")).toBeNull();
    // An open-ended band reads "or more", and says why its dot is an arrow
    fireEvent.mouseEnter(dotOf("2027:50000:6"), { clientX: 10, clientY: 10 });
    expect(document.querySelector(".scatter-tooltip").textContent).toContain(
      "About 200 households with income of £50,000 or more gain £500 or more a year.",
    );
    expect(document.querySelector(".scatter-tooltip").textContent).toContain("beyond the axis");
  });

  it("lists every group as a table, with the note in the table's words", () => {
    const card = renderCard();
    // The key is in the sentence: a dot before "gain" and before "lose"
    expect(within(card).getByTestId("scatter-dots-line").querySelectorAll(".scatter-key-dot")).toHaveLength(2);
    fireEvent.click(within(card).getByRole("radio", { name: "Show as table" }));
    const lines = [...within(card).getByTestId("scatter-table").querySelectorAll("tbody tr")].map((tr) =>
      [...tr.children].map((cell) => cell.textContent),
    );
    expect(lines).toEqual([
      ["£0 to £10,000", "No change", "4,000"],
      ["£10,000 to £20,000", "£1 to £100", "1,000"],
      ["£20,000 to £30,000", "−£100 to −£1", "600"],
      ["£50,000 or more", "£500 or more", "200"],
    ]);
    expect(card.querySelector("svg.scatter-svg")).toBeNull();
    // No dots, so no line about them; the sentence stays
    expect(within(card).queryByTestId("scatter-dots-line")).toBeNull();
    expect(card.textContent).toContain("Of the households shown, 21% gain, 10% lose and 69% see no change.");
    expect(within(card).getByTestId("scatter-left-out-note").textContent).toContain("so the table does not list every household");
  });

  it("follows the year, whichever of the file's years it is, on the run's one change axis", () => {
    const card = renderCard({ year: { year: 2031, label: "2031-32" } });
    expect(card.textContent).toContain("Household income impacts, 2031-32");
    expect(dotsByCell(card)).toEqual({ "2031:0:3": 408, "2031:10000:5": 92 });
    const later = tickLabels(card, "change");
    cleanup();
    expect(tickLabels(renderCard(), "change")).toEqual(later);
  });

  it("fits a phone: a narrower plot with every dot inside it", () => {
    const media = (query) => ({ matches: query === "(max-width: 768px)", media: query, addEventListener() {}, removeEventListener() {} });
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(media);
    try {
      const card = renderCard();
      const svg = card.querySelector("svg.scatter-svg");
      const width = Number(svg.getAttribute("width"));
      expect(width).toBeLessThanOrEqual(343);
      expect(dots(card)).toHaveLength(500);
      for (const dot of circles(card)) {
        const [cx, r] = [Number(dot.getAttribute("cx")), Number(dot.getAttribute("r"))];
        expect(cx - r).toBeGreaterThan(0);
        expect(cx + r).toBeLessThan(width);
      }
      for (const arrow of card.querySelectorAll("path.scatter-dot")) {
        const xs = [...arrow.getAttribute("d").matchAll(/[ML](-?[\d.]+),/g)].map((match) => Number(match[1]));
        expect(Math.min(...xs)).toBeGreaterThan(0);
        expect(Math.max(...xs)).toBeLessThan(width);
      }
      // The change labels that fit, £0 and both ends among them
      expect(tickLabels(card, "change")).toEqual(expect.arrayContaining(["−£250", "£0", "£500"]));
    } finally {
      spy.mockRestore();
    }
  });
});

describe("Household income impacts: about this chart", () => {
  it("reads the bands' sizes and what no change covers from the file", () => {
    const info = scatterInfo(readBins(BINS));
    expect(info.how[0]).toContain("each £10,000 wide, with one open-ended band from £50,000");
    expect(info.how).toContain("No change, a change of under £1 a year either way, is an unfilled ring on £0.");
    expect(info.caveats).toHaveLength(2);
    // A dot is not followed from year to year, and the card never says it is
    expect(info.how.join(" ")).toContain("a dot does not stand for the same households from one year to the next");
  });
});
