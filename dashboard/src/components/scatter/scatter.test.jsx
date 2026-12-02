import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HouseholdScatterCard, { scatterInfo } from "./HouseholdScatterCard";
import { LEFT_OUT_NOTE, readBins } from "./scatterData";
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

const dots = (card) => [...card.querySelectorAll("circle.scatter-dot")];
const downloadButton = (card) => card.querySelector(".chart-download-button");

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
});

describe("Household income impacts: the chart", () => {
  it("draws one dot per group of one policy, coloured as a gain, a loss or no change", () => {
    const card = renderCard();
    const drawn = dots(card);
    expect(drawn).toHaveLength(4);
    const fills = Object.fromEntries(drawn.map((dot) => [dot.getAttribute("data-kind"), dot.getAttribute("fill")]));
    expect(fills).toEqual({ gain: CHART_COLOURS.gain, loss: CHART_COLOURS.loss, none: CHART_COLOURS.noChange });
    expect(card.textContent).toContain("Of the households shown, 21% gain, 10% lose and 69% see no change.");
    expect(downloadButton(card).disabled).toBe(false);
  });

  it("draws the run of every policy together when all the scored policies are selected", () => {
    const card = renderCard({ selected: [A, B, C] });
    expect(dots(card).map((dot) => Number(dot.getAttribute("data-households")))).toEqual([3800, 1500]);
    expect(card.textContent).toContain("Of the households shown, 28% gain and 72% see no change.");
  });

  it("never draws a dot for a group the table leaves out, and says so beside the chart and in its caveats", () => {
    const card = renderCard();
    // 5 income bands by 5 rows of change bands, and only the table's 4 groups
    expect(card.querySelectorAll("circle.scatter-dot, circle.scatter-dot-hit")).toHaveLength(8);
    expect(dots(card).every((dot) => Number(dot.getAttribute("data-households")) > 0)).toBe(true);
    expect(within(card).getByTestId("scatter-left-out-note").textContent).toBe(`${LEFT_OUT_NOTE} (disclosure).`);
    expect(scatterInfo(readBins(BINS)).caveats[0]).toContain(LEFT_OUT_NOTE);
    expect(card.querySelector("svg.scatter-svg").getAttribute("aria-label")).toContain(LEFT_OUT_NOTE);
  });

  it("sizes a dot's area by its households", () => {
    const card = renderCard();
    const radius = (households) => Number(dots(card).find((dot) => dot.getAttribute("data-households") === String(households)).getAttribute("r"));
    // 4,000 against 1,000 households: four times the area, twice the radius
    expect(radius(4000) / radius(1000)).toBeCloseTo(2, 6);
  });

  it("puts each dot at the middle of its income band and in its change band's row, the zero row marked", () => {
    const card = renderCard();
    const at = (households) => {
      const dot = dots(card).find((d) => d.getAttribute("data-households") === String(households));
      return { x: Number(dot.getAttribute("cx")), y: Number(dot.getAttribute("cy")) };
    };
    // Higher income to the right; a gain above the no-change row and a loss below it
    expect(at(4000).x).toBeLessThan(at(1000).x);
    expect(at(1000).x).toBeLessThan(at(600).x);
    expect(at(600).x).toBeLessThan(at(200).x);
    expect(at(1000).y).toBeLessThan(at(4000).y);
    expect(at(600).y).toBeGreaterThan(at(4000).y);
    // The no-change dot sits in the shaded row, which the axis marks £0
    const zero = card.querySelector("rect.scatter-zero-row");
    const [top, height] = [Number(zero.getAttribute("y")), Number(zero.getAttribute("height"))];
    expect(at(4000).y).toBeCloseTo(top + height / 2, 6);
    const labels = [...card.querySelectorAll("text.scatter-change-label")].map((label) => label.textContent);
    expect(labels).toEqual(["−£100", "£100", "£500", "£0", "or more"]);
    expect([...card.querySelectorAll(".scatter-income-tick text")].map((tick) => tick.textContent)).toEqual([
      "£0",
      "£10k",
      "£20k",
      "£30k",
      "£40k",
      "£50k+",
    ]);
  });

  it("says a dot's two bands and its households in a tooltip", () => {
    const card = renderCard();
    const hit = (households) =>
      dots(card).find((dot) => dot.getAttribute("data-households") === String(households)).previousElementSibling;
    fireEvent.mouseEnter(hit(600), { clientX: 10, clientY: 10 });
    expect(document.querySelector(".scatter-tooltip").textContent).toBe(
      "2027-28About 600 households with income of £20,000 to £30,000 lose £1 to £100 a year.",
    );
    fireEvent.mouseLeave(hit(600));
    expect(document.querySelector(".scatter-tooltip")).toBeNull();
    // An open-ended band reads "or more", and says where its dot sits
    fireEvent.mouseEnter(hit(200), { clientX: 10, clientY: 10 });
    expect(document.querySelector(".scatter-tooltip").textContent).toContain(
      "About 200 households with income of £50,000 or more gain £500 or more a year.",
    );
    expect(document.querySelector(".scatter-tooltip").textContent).toContain("An open-ended band");
  });

  it("lists the same groups as a table, with the note in the table's words", () => {
    const card = renderCard();
    expect(within(card).getByTestId("scatter-key").textContent).toBe("GainLossNo changeA bigger dot is more households");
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
    expect(within(card).queryByTestId("scatter-key")).toBeNull();
    expect(within(card).getByTestId("scatter-left-out-note").textContent).toContain("so the table does not list every household");
  });

  it("follows the year, whichever of the file's years it is", () => {
    const card = renderCard({ year: { year: 2031, label: "2031-32" } });
    expect(card.textContent).toContain("Household income impacts, 2031-32");
    expect(dots(card).map((dot) => Number(dot.getAttribute("data-households")))).toEqual([4000, 900]);
    // The rows of the change axis are the run's, the same in every year
    cleanup();
    const first = renderCard();
    expect([...first.querySelectorAll("text.scatter-change-label")].map((label) => label.textContent)).toContain("or more");
  });

  it("fits a phone: a narrower plot with fewer income labels and every dot inside it", () => {
    const media = (query) => ({ matches: query === "(max-width: 768px)", media: query, addEventListener() {}, removeEventListener() {} });
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(media);
    try {
      const card = renderCard();
      const svg = card.querySelector("svg.scatter-svg");
      const width = Number(svg.getAttribute("width"));
      expect(width).toBeLessThanOrEqual(343);
      expect(dots(card)).toHaveLength(4);
      for (const dot of dots(card)) {
        const [cx, r] = [Number(dot.getAttribute("cx")), Number(dot.getAttribute("r"))];
        expect(cx - r).toBeGreaterThan(0);
        expect(cx + r).toBeLessThan(width);
      }
      const ticks = [...card.querySelectorAll(".scatter-income-tick text")].map((tick) => tick.textContent);
      expect(ticks.length).toBeLessThan(6);
      expect(ticks).toContain("£50k+");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("Household income impacts: about this chart", () => {
  it("reads the bands' sizes and what no change covers from the file", () => {
    const info = scatterInfo(readBins(BINS));
    expect(info.how[0]).toContain("each £10,000 wide, with one open-ended band from £50,000");
    expect(info.how).toContain("No change is a change of under £1 a year either way.");
    expect(info.caveats).toHaveLength(2);
  });
});
