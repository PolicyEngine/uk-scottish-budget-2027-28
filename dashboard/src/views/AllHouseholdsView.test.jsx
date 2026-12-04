import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { cloneElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../test/templateResults.json";
import AllHouseholdsView from "./AllHouseholdsView";
import WinnersLosersCard, { winnersCsv, winnersRows } from "../components/households/WinnersLosersCard";
import { decileCsv, decileList, decilePoints, decileRows, decileSentence, leftOutBlocks, officialFindings, thinNote } from "../components/households/decileData";
import { NOT_AVAILABLE, PENDING } from "../components/NotAvailable";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";
import { COUNCIL_SHAPES } from "../components/area/councilData";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead
vi.mock("recharts", async (original) => ({
  ...(await original()),
  ResponsiveContainer: ({ children }) => cloneElement(children, { width: 800, height: 400 }),
}));

const catalogue = buildMeasureCatalogue(results.measures);
const years = results.meta.years;
const WITHHELD = "fewer than 3 survey households";

function renderView(selected = catalogue.displayable, year = years[0], data = results) {
  return render(
    <MeasureCatalogueProvider catalogue={catalogue}>
      <AllHouseholdsView data={data} selected={selected} selectedIds={selected.map((m) => m.id)} year={year} years={years} />
    </MeasureCatalogueProvider>,
  );
}

beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=all"));
afterEach(cleanup);

describe("All households", () => {
  it("has the Autumn Budget sections, in order, with the decile pair's anchor", () => {
    renderView();
    const titles = [...document.querySelectorAll(".section-heading h2")].map((h) => h.textContent);
    expect(titles).toEqual(["By area", "By income", "Who gains and who loses"]);
    expect(document.getElementById("deciles")).toBeTruthy();
  });

  it("says the map and the household scatter are not available until results.json carries their tables", () => {
    // Whether or not the committed file has the tables yet
    const { council_impact: _councils, household_scatter: _scatter, ...withoutTables } = results;
    renderView(catalogue.displayable, years[0], withoutTables);
    for (const id of ["area-map-placeholder", "scatter-card"]) {
      expect(within(screen.getByTestId(id)).getByText(NOT_AVAILABLE)).toBeTruthy();
    }
    expect(screen.getByTestId("scatter-card").textContent).toContain(`Household income impacts, ${years[0].label}`);
  });

  it("leaves the household scatter pending while its table is an empty list", () => {
    renderView(catalogue.displayable, years[0], { ...results, household_scatter: [] });
    const card = screen.getByTestId("scatter-card");
    expect(within(card).getByText(PENDING)).toBeTruthy();
    expect(within(card).queryByText(NOT_AVAILABLE)).toBeNull();
  });

  it("draws the household scatter once results.json carries its table, for one policy or for all of them", () => {
    // Synthetic bins and rows for the first measure and the package, not results
    const [first, second, third] = catalogue.displayable;
    const scatter_bins = { income_width: 10000, income_max: 50000, change_edges: [-100, -1, 1, 100] };
    const cell = (measure_id, income_band, change_band, change_band_upper, households) => ({
      measure_id,
      year: years[0].year,
      income_band,
      change_band,
      change_band_upper,
      households,
    });
    const household_scatter = [
      cell(first.id, 0, -1, 1, 5000),
      cell(first.id, 10000, 1, 100, 2000),
      cell("package", 0, -1, 1, 4000),
      cell("package", 10000, 1, 100, 2500),
      cell("package", 20000, -100, -1, 500),
    ];
    const data = { ...results, meta: { ...results.meta, scatter_bins }, household_scatter };
    const drawn = () => [...screen.getByTestId("scatter-card").querySelectorAll(".scatter-dot")];
    // The groups the dots stand in
    const groups = () => new Set(drawn().map((dot) => dot.getAttribute("data-cell"))).size;
    // One policy: about 500 dots, in its own groups
    renderView([first], years[0], data);
    expect(drawn()).toHaveLength(500);
    expect(groups()).toBe(2);
    expect(within(screen.getByTestId("scatter-card")).getByTestId("scatter-left-out-note").textContent).toMatch(
      /^Groups resting on too few survey households are left out, so the dots do not show every household/,
    );
    cleanup();
    // Every policy: the groups of the run of them all together
    renderView(catalogue.displayable, years[0], data);
    expect(drawn()).toHaveLength(500);
    expect(groups()).toBe(3);
    cleanup();
    // Some of the policies: a notice and no chart, as the groups do not add up
    renderView([second, third], years[0], data);
    expect(drawn()).toHaveLength(0);
    expect(within(screen.getByTestId("scatter-card")).getByTestId("scatter-notice").textContent).toMatch(/one policy on its own, or for all of them together/);
    cleanup();
    // A year with no rows: a notice, never an empty plot
    renderView([first], years[1], data);
    expect(within(screen.getByTestId("scatter-card")).getByTestId("scatter-notice").textContent).toContain(years[1].label);
  });

  it("draws the council map once results.json carries council results", () => {
    // Synthetic rows for the first measure, not results
    const [first] = catalogue.displayable;
    const council_impact = COUNCIL_SHAPES.councils.map(({ code, name }) => ({
      measure_id: first.id,
      year: years[0].year,
      council_code: code,
      council_name: name,
      avg_change_gbp: 5,
      pct_change: 0.01,
      survey_households: "30+",
    }));
    renderView(catalogue.displayable, years[0], { ...results, council_impact });
    expect(screen.queryByTestId("area-map-placeholder")).toBeNull();
    expect(document.querySelectorAll("[data-testid=council-map] path.council-path")).toHaveLength(32);
  });

  it("draws the decile card from results.json, and leaves the package tables pending while empty", () => {
    renderView();
    const card = screen.getByTestId("decile-card");
    expect(within(card).queryByText(PENDING)).toBeNull();
    expect(card.textContent).toContain(`Impact by income decile, ${years[0].label}`);
    expect(results.winners_losers).toHaveLength(0);
    expect(within(screen.getByTestId("winners-card")).getByText(PENDING)).toBeTruthy();
    // The council tax band card was dropped (María Juaristi, 2 December 2026)
    expect(screen.queryByTestId("bands-card")).toBeNull();
  });

  // The decile card, with its About this chart open: its reading notes are there
  const decileCard = () => {
    const card = screen.getByTestId("decile-card");
    fireEvent.click(within(card).getByRole("button", { name: "About this chart" }));
    return card;
  };

  it("leaves a withheld block out of its decile and names it, while the other policies' bars stay", () => {
    const cell = results.decile_impact.find((c) => c.withheld && c.year === years[0].year);
    expect(cell).toBeTruthy();
    renderView();
    const card = decileCard();
    // The note names the policy and its deciles; the decile's tick takes the asterisk, not the word
    const note = within(card).getByTestId("left-out-note").textContent;
    expect(note).toMatch(/^Withheld, so left out of the bar and the net change \(marked \*\): /);
    expect(note).toMatch(new RegExp(`in income deciles? [0-9, toand]*\\b${cell.decile}\\b`));
    expect(card.querySelector(".recharts-surface")).toBeTruthy();
    expect([...card.querySelectorAll(".decile-tick")].map((tick) => tick.querySelector("text").textContent)).toContain(`${cell.decile}*`);
    expect(card.querySelector(".decile-tick.is-withheld")).toBeNull();
    expect(within(card).queryByTestId("withheld-note")).toBeNull();
  });

  it("puts its notes in About this chart, first among its caveats, and none outside it", () => {
    renderView();
    const card = screen.getByTestId("decile-card");
    // Closed, none is in the card: not under the key, not in the plot
    expect(card.querySelector(".chart-notes")).toBeNull();
    expect(card.querySelector(".chart-plot .note")).toBeNull();
    expect(within(card).queryByTestId("left-out-note")).toBeNull();
    fireEvent.click(within(card).getByRole("button", { name: "About this chart" }));
    const note = within(card).getByTestId("left-out-note");
    expect(note.closest(".chart-more-info")).toBeTruthy();
    // The card's own notes first, then the general caveat on withheld figures
    const caveats = [...note.closest("ul").querySelectorAll(":scope > li")].map((li) => li.textContent);
    const at = caveats.findIndex((text) => /^Withheld, so left out of the bar/.test(text));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(at).toBeLessThan(caveats.length - 1);
    expect(caveats.at(-1)).toMatch(/^Where a policy's figure for a decile rests on too few survey households/);
  });

  it("withholds the decile itself when the only selected policy is withheld there", () => {
    const cell = results.decile_impact.find((c) => c.withheld && c.year === years[0].year);
    renderView(catalogue.displayable.filter((m) => m.id === cell.measure_id));
    const card = decileCard();
    expect(within(card).getByTestId("withheld-note").textContent).toMatch(new RegExp(`^Withheld: income decile [0-9, ]*\\b${cell.decile}\\b`));
    expect(card.querySelector(".decile-tick.is-withheld")?.textContent).toContain(`${cell.decile}withheld`);
    expect(within(card).queryByTestId("left-out-note")).toBeNull();
  });

  it("on a phone, explains the short mark a withheld decile gets", () => {
    const cell = results.decile_impact.find((c) => c.withheld && c.year === years[0].year);
    const media = (query) => ({ matches: query === "(max-width: 768px)", media: query, addEventListener() {}, removeEventListener() {} });
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(media);
    try {
      // The withheld policy alone, so its decile has no figure at all
      renderView(catalogue.displayable.filter((m) => m.id === cell.measure_id));
      const card = decileCard();
      // The tick's title says why; under the number, the short mark
      expect(card.querySelector(".decile-tick.is-withheld")?.textContent.endsWith(`${cell.decile}–`)).toBe(true);
      expect(within(card).getByTestId("withheld-note").textContent).toMatch(/^Withheld \(marked –\): income decile/);
    } finally {
      spy.mockRestore();
    }
  });

  it("shows no withheld note when no selected measure has a withheld cell that year", () => {
    const clean = catalogue.displayable.filter(
      (m) => !results.decile_impact.some((c) => c.measure_id === m.id && c.year === years[0].year && c.withheld),
    );
    renderView(clean);
    expect(within(decileCard()).queryByTestId("withheld-note")).toBeNull();
  });
});

describe("decile data", () => {
  it("a withheld cell is left out of its decile's sum, and years are kept apart (the template's decileRows)", () => {
    const cells = [
      { measure_id: "a", year: 2027, decile: 1, avg_change_gbp: 5 },
      { measure_id: "a", year: 2028, decile: 1, avg_change_gbp: 7 },
      { measure_id: "b", year: 2027, decile: 1, avg_change_gbp: null, withheld: WITHHELD },
    ];
    expect(decileRows(cells, ["a"], 2027)[0].value).toBe(5);
    expect(decileRows(cells, ["a"], 2028)[0].value).toBe(7);
    // b's cell is withheld: it is left out of the sum, which says so; b alone leaves nothing to show
    expect(decileRows(cells, ["a", "b"], 2027)[0]).toMatchObject({ value: 5, partial: true, withheld: false });
    expect(decileRows(cells, ["b"], 2027)[0]).toMatchObject({ value: null, withheld: true });
  });

  it("a withheld block is left out of its decile and its CSV cell reads withheld; with no figure left, the decile is withheld", () => {
    const measures = [
      { id: "a", seriesKey: "measure:a", label: "A" },
      { id: "b", seriesKey: "measure:b", label: "B" },
    ];
    const cells = [
      { measure_id: "a", year: 2027, decile: 1, avg_change_gbp: 5, pct_change: 0.1 },
      { measure_id: "b", year: 2027, decile: 1, avg_change_gbp: null, pct_change: null, withheld: WITHHELD },
      { measure_id: "a", year: 2027, decile: 2, avg_change_gbp: 4, pct_change: 0.1 },
      { measure_id: "b", year: 2027, decile: 2, avg_change_gbp: -1, pct_change: 0 },
    ];
    const points = decilePoints(cells, measures, 2027, "avg_change_gbp");
    expect(points[0]).toMatchObject({ withheld: false, netChange: 5, "measure:a": 5, "measure:b": null, leftOut: ["measure:b"] });
    expect(points[1]).toMatchObject({ withheld: false, netChange: 3, leftOut: [] });
    expect(leftOutBlocks(points, measures)).toEqual([{ measure: measures[1], deciles: [1] }]);
    const csv = decileCsv(points, measures, { metric: "avg_change_gbp", year: 2027 });
    const lines = csv.trim().split(/\r\n/);
    expect(lines[2]).toBe('Income decile,A,B,"Net change, figures shown"');
    expect(lines[3]).toBe("1,5,withheld,5");
    expect(lines[4]).toBe("2,4,-1,3");
    // B alone: decile 1 has no figure, so it is withheld as a whole
    const alone = decilePoints(cells, [measures[1]], 2027, "avg_change_gbp");
    expect(alone[0]).toMatchObject({ withheld: true, netChange: null, "measure:b": null });
    expect(decileCsv(alone, [measures[1]], { metric: "avg_change_gbp", year: 2027 }).split(/\r\n/)).toContain("1,withheld,withheld");
    expect(decileList([2, 3, 4, 5, 6, 7, 8, 9])).toBe("2 to 9");
    expect(decileList([1, 3, 4, 10])).toBe("1, 3, 4 and 10");
  });

  it("never puts a withheld end into words", () => {
    const measures = [{ id: "a", seriesKey: "measure:a" }];
    const cells = Array.from({ length: 10 }, (_, i) => ({
      measure_id: "a",
      year: 2027,
      decile: i + 1,
      avg_change_gbp: i === 9 ? null : 20,
      withheld: i === 9 ? WITHHELD : undefined,
    }));
    expect(decileSentence(decilePoints(cells, measures, 2027, "avg_change_gbp"), "absolute")).toBeNull();
    cells[9] = { measure_id: "a", year: 2027, decile: 10, avg_change_gbp: -20 };
    expect(decileSentence(decilePoints(cells, measures, 2027, "avg_change_gbp"), "absolute")).toBe(
      "The lowest-income tenth gains about £20 a year and the highest loses about £20.",
    );
  });

  it("does not lead with a decile on fewer than 30 survey households, and says which ones are", () => {
    const measures = [{ id: "a", seriesKey: "measure:a" }];
    const band = (decile) => (decile === 1 ? "10–29" : decile < 7 ? "<10" : "30+");
    const cells = Array.from({ length: 10 }, (_, i) => ({
      measure_id: "a",
      year: 2027,
      decile: i + 1,
      avg_change_gbp: i === 9 ? -136 : -20,
      survey_households: band(i + 1),
    }));
    const points = decilePoints(cells, measures, 2027, "avg_change_gbp");
    expect(points.filter((p) => p.thin).map((p) => p.decile)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(decileSentence(points, "absolute")).toBe("The highest-income tenth loses about £140 a year.");
    expect(thinNote(points)).toBe(
      "Income deciles 1 to 6 rest on fewer than 30 survey households whose income changes, so their figures, and the differences between deciles, are uncertain.",
    );
    expect(decileCsv(points, measures, { metric: "avg_change_gbp", year: 2027 })).toContain("Income deciles 1 to 6 rest on fewer than 30");
    // A 0 on few households is no figure to doubt; both ends thin say nothing
    const zero = cells.map((c) => (c.decile === 1 ? { ...c, avg_change_gbp: 0 } : c));
    expect(decilePoints(zero, measures, 2027, "avg_change_gbp")[0].thin).toBe(false);
    const both = cells.map((c) => ({ ...c, survey_households: "<10" }));
    expect(decileSentence(decilePoints(both, measures, 2027, "avg_change_gbp"), "absolute")).toBeNull();
  });

  it("sets the Scottish Government's own finding beside the property income rates' deciles, from the year it describes", () => {
    const rates = [{ id: "scottish_property_income_rates", seriesKey: "measure:scottish_property_income_rates" }];
    const [finding] = officialFindings(rates, 2027);
    expect(finding.text).toContain("higher-income households lose most, in cash and as a share of income");
    expect(finding.source.href).toMatch(/^https:\/\/www\.gov\.scot\//);
    expect(officialFindings(rates, 2026)).toEqual([]);
    expect(officialFindings([{ id: "council_tax_energy_credit" }], 2027)).toEqual([]);
    const cells = Array.from({ length: 10 }, (_, i) => ({ measure_id: rates[0].id, year: 2027, decile: i + 1, avg_change_gbp: -20, survey_households: "30+" }));
    const points = decilePoints(cells, rates, 2027, "avg_change_gbp");
    expect(decileCsv(points, rates, { metric: "avg_change_gbp", year: 2027 })).toContain("distributional analysis, Part Two");
  });
});

describe("winners and losers", () => {
  it("shows a withheld row as withheld in every share, never as all unchanged", () => {
    const rows = [{ measure_id: "package", year: 2027, gain_share: null, lose_share: null, survey_households: null, withheld: WITHHELD }];
    render(<WinnersLosersCard rows={rows} years={years} year={years[0]} />);
    const table = screen.getByTestId("winners-rows");
    expect(within(table).getAllByText("withheld")).toHaveLength(4);
    expect(table.textContent).not.toContain("100.0%");
    expect(winnersCsv(winnersRows(rows, years))).toContain("2027-28,withheld,withheld,withheld");
  });

  it("shows each year's shares, with the little-change share the rest", () => {
    const rows = [
      { measure_id: "package", year: 2027, gain_share: 0.25, lose_share: 0.25, survey_households: "30+" },
      { measure_id: "package", year: 2028, gain_share: 0.5, lose_share: 0.25, survey_households: "30+" },
    ];
    render(<WinnersLosersCard rows={rows} years={years} year={years[1]} />);
    const table = screen.getByTestId("winners-rows");
    expect(within(table).getAllByText("25.0%")).toHaveLength(4);
    expect(within(table).getAllByText("50.0%")).toHaveLength(2);
    expect(table.querySelector(".share-row.is-focus").textContent).toContain(years[1].label);
  });
});
