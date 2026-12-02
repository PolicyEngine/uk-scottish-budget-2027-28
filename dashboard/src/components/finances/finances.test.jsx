import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import OfficialCostingsChart, { fitName } from "./OfficialCostingsChart";
import { approxTextWidth } from "../../utils/chartTheme";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../../utils/measureCatalogue";
import HeadlineTiles, { povertyTile, revenueTile } from "./HeadlineTiles";
import OfficialCostingsCard from "./OfficialCostingsCard";
import OfficialDifferencePanel from "./OfficialDifferencePanel";
import RevenueImpactCard from "./RevenueImpactCard";
import { basisKind, comparisonCsv, comparisonRows, comparisonSentence, isClose, shownDifference } from "./officialCostings";
import { laterRevenueNote, revenueChartData, revenueCsv, revenueSentence, withheldFigures } from "./revenueData";

afterEach(cleanup);

// Synthetic measures: illustrative values, not model figures. A figure
// resting on too few survey households comes with value_bn null and the
// reason in `withheld` (src/scottish_budget/publication.py).
const WITHHELD = "fewer than 3 survey households";
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const ROWS = [
  {
    id: "a",
    name: "Measure A",
    description: "A",
    topic: "income_tax",
    budgetary_impact: [
      { year: 2027, value_bn: -0.25, survey_households: "30+" },
      { year: 2028, value_bn: -0.2, survey_households: "30+" },
    ],
  },
  {
    id: "b",
    name: "Measure B",
    description: "B",
    topic: "social_security",
    budgetary_impact: [
      { year: 2027, value_bn: null, survey_households: null, withheld: WITHHELD },
      { year: 2028, value_bn: 0.1, survey_households: "<10" },
    ],
  },
  { id: "c", name: "Measure C", description: "C", topic: "other", budgetary_impact: null },
];
const catalogue = buildMeasureCatalogue(ROWS);
const charted = catalogue.displayable;
const withCatalogue = (node) => <MeasureCatalogueProvider catalogue={catalogue}>{node}</MeasureCatalogueProvider>;

describe("revenue data", () => {
  it("gives a withheld figure no value, lists it, and leaves it out of the net", () => {
    const data = revenueChartData(charted, YEARS);
    const a = catalogue.byId.get("a").seriesKey;
    const b = catalogue.byId.get("b").seriesKey;
    expect(data[0][b]).toBeNull();
    expect(data[0].withheld).toEqual([b]);
    expect(data[0].netImpact).toBe(-0.25);
    expect(data[1][a]).toBe(-0.2);
    expect(data[1].netImpact).toBe(-0.1);
    expect(withheldFigures(charted, YEARS).map((w) => [w.measure.id, w.label])).toEqual([["b", "2027-28"]]);
  });

  it("has no net when every figure in a year is withheld, never 0", () => {
    const only = charted.filter((m) => m.id === "b");
    expect(revenueChartData(only, YEARS)[0].netImpact).toBeNull();
  });

  it("writes withheld in the CSV, not a blank or 0", () => {
    const csv = revenueCsv(revenueChartData(charted, YEARS), charted);
    const lines = csv.replace(/^﻿/, "").split("\r\n");
    const header = lines[2].split(",");
    const first = lines[3].split(",");
    expect(first[header.indexOf("Measure B")]).toBe("withheld");
    expect(first[header.indexOf("Measure A")]).toBe("-0.25");
    expect(csv).toContain("the net change leaves it out");
  });

  it("says a withheld figure is left out of the year's net", () => {
    expect(revenueSentence(-0.25, "2027-28", 1)).toBe(
      "In 2027-28, the selected policies cost the Scottish Government £250 million. This leaves out 1 withheld figure.",
    );
    expect(revenueSentence(null, "2027-28", 2)).toBe("In 2027-28, every selected figure is withheld.");
    expect(revenueSentence(0.3, "2028-29")).toBe("In 2028-29, the selected policies raise £300 million for the Scottish Government.");
    // Scottish measures are small: a net of £45m or £3m is stated, never called a balance
    expect(revenueSentence(-0.045, "2027-28")).toBe("In 2027-28, the selected policies cost the Scottish Government £45 million.");
    expect(revenueSentence(-0.003, "2027-28")).toBe("In 2027-28, the selected policies cost the Scottish Government £3 million.");
    expect(revenueSentence(0.0004, "2027-28")).toBe(
      "In 2027-28, the selected policies roughly balance: their net effect on revenue is under £1 million.",
    );
    expect(revenueSentence(0, "2027-28")).toBe("In 2027-28, the selected policies change no revenue.");
  });

  it("names a later year that turns the picture round, never a figure", () => {
    expect(laterRevenueNote(-0.3, [{ yearLabel: "2028-29", net: 0.4 }])).toBe(
      "Later years differ: in 2028-29, the selected policies raise revenue.",
    );
    expect(laterRevenueNote(-0.3, [{ yearLabel: "2028-29", net: -0.2 }])).toBeNull();
    // A turn of £20m is clear at Scottish scale
    expect(laterRevenueNote(-0.02, [{ yearLabel: "2028-29", net: 0.02 }])).toBe(
      "Later years differ: in 2028-29, the selected policies raise revenue.",
    );
  });
});

describe("headline figures", () => {
  it("leaves a withheld cost out of the revenue total and says so", () => {
    const tile = revenueTile(charted, YEARS[0], false);
    expect(tile.value).toBe("−£250m");
    expect(tile.sub).toContain("Leaves out 1 withheld figure.");
  });

  it("adds only the policies with a figure, and names those without one", () => {
    // #31's cases for the template's net effect tile, on the revenue tile
    const year = { year: 2027, label: "2027-28" };
    const none = revenueTile([{ budgetary_impact: [{ year: 2027, value_bn: null }] }, {}], year, false);
    expect(none.value).toBe("–");
    expect(none.sub).toContain("2 without a figure are not included.");
    const some = revenueTile(
      [
        { budgetary_impact: [{ year: 2027, value_bn: -0.12 }] },
        { budgetary_impact: [{ year: 2027, value_bn: -0.003 }] },
        { budgetary_impact: [{ year: 2027, value_bn: null }] },
      ],
      year,
      false,
    );
    // To the nearest £1m, as the Commission publishes: never £5m steps
    expect(some.value).toBe("−£123m");
    expect(some.sub).toContain("1 without a figure is not included.");
  });

  it("shows withheld rows as withheld and empty tables as pending", () => {
    const versus = [{ year: 2027, scenario: "with_measures", share_paying_less: null, withheld: WITHHELD }];
    const poverty = [{ year: 2027, group: "children", basis: "ahc", change_count: null, withheld: WITHHELD }];
    render(<HeadlineTiles measures={charted} year={YEARS[0]} versus={versus} poverty={poverty} />);
    expect(screen.getByTestId("tile-rest-of-uk").textContent).toContain("withheld");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("withheld");
    cleanup();
    render(<HeadlineTiles measures={charted} year={YEARS[0]} />);
    expect(screen.getByTestId("tile-rest-of-uk").textContent).toContain("Shown once the measures are run");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("—");
  });

  it("counts all people in poverty when the file has them, else children", () => {
    // Synthetic rows. A policy's own row (no count of people) comes first: the tile reads the package's
    const poverty = (group, count, extra = {}) => ({ measure_id: "package", year: 2027, group, basis: "ahc", change_count: count, ...extra });
    const own = { measure_id: "a", year: 2027, group: "all", basis: "ahc", baseline_rate: 0.2, reform_rate: 0.19, change_count: null };
    const before = { ...poverty("all", -4000), basis: "bhc" };
    const grouped = [own, before, poverty("children", -2000), poverty("all", -9000), poverty("working_age", -6000), poverty("pensioners", -1000)];
    expect(povertyTile(grouped, YEARS[0])).toMatchObject({ who: "people", row: { group: "all", change_count: -9000 } });
    render(<HeadlineTiles measures={charted} year={YEARS[0]} poverty={grouped} />);
    expect(screen.getByTestId("tile-poverty").textContent).toContain("−9,000");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("Change in the number of people in poverty");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("Relative poverty after housing costs, all the measures.");
    cleanup();
    // A file from before the four groups: children, as it was
    const children = [{ ...own, group: "children" }, poverty("children", -2000)];
    expect(povertyTile(children, YEARS[0]).who).toBe("children");
    render(<HeadlineTiles measures={charted} year={YEARS[0]} poverty={children} />);
    expect(screen.getByTestId("tile-poverty").textContent).toContain("−2,000");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("Change in the number of children in poverty");
    cleanup();
    // All people withheld: withheld, never the children's count in its place
    const withheld = [poverty("children", -2000), poverty("all", null, { withheld: WITHHELD })];
    render(<HeadlineTiles measures={charted} year={YEARS[0]} poverty={withheld} />);
    expect(screen.getByTestId("tile-poverty").textContent).toContain("withheld");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("people in poverty");
    expect(screen.getByTestId("tile-poverty").textContent).not.toContain("2,000");
    cleanup();
    // All people in the file, but not for the band's year: no figure, and still people
    render(<HeadlineTiles measures={charted} year={YEARS[1]} poverty={grouped} />);
    expect(screen.getByTestId("tile-poverty").textContent).toContain("—");
    expect(screen.getByTestId("tile-poverty").textContent).toContain("Change in the number of people in poverty");
    cleanup();
    // Nothing yet: titled for people, as it will be
    render(<HeadlineTiles measures={charted} year={YEARS[0]} />);
    expect(screen.getByTestId("tile-poverty").textContent).toContain("Change in the number of people in poverty");
  });
});

describe("revenue impact card", () => {
  it("draws no bar for a withheld figure and names it under the key", () => {
    render(withCatalogue(<RevenueImpactCard measures={charted} years={YEARS} selectedYear={2027} meta={{ headline_floor: 3 }} />));
    const card = screen.getByTestId("revenue-impact");
    // Measure A in both years and Measure B in 2028-29: B's 2027-28 is withheld
    expect(card.querySelectorAll("path.recharts-rectangle")).toHaveLength(3);
    expect(card.querySelectorAll(".selected-year-shade")).toHaveLength(1);
    expect(screen.getByTestId("revenue-withheld").textContent).toMatch(/Measure B, 2027-28: withheld/);
    expect(screen.getByTestId("revenue-sentence").textContent).toContain("This leaves out 1 withheld figure.");
  });
});

describe("official costings comparison", () => {
  const costings = [
    { measure_id: "a", year: 2027, official_value_bn: -0.3, source: "Synthetic source", basis: "post-behavioural" },
    { measure_id: "b", year: 2027, official_value_bn: -0.05, source: "Synthetic source", basis: "post-behavioural" },
  ];

  it("says when it fills in while there are no official costings", () => {
    render(withCatalogue(<OfficialCostingsCard costings={[]} measures={charted} year={YEARS[0]} />));
    expect(screen.getByTestId("official-pending").textContent).toContain(
      "Filled from the Scottish Fiscal Commission's costings when they are published.",
    );
  });

  it("never differences a withheld estimate", () => {
    const rows = comparisonRows(costings, charted, 2027);
    expect(rows.map((row) => row.id)).toEqual(["a", "b"]);
    const withheld = rows.find((row) => row.id === "b");
    expect(withheld.peWithheld).toBe(true);
    expect(withheld.pe).toBeNull();
    const csv = comparisonCsv(rows, { title: "T" });
    const line = csv.split("\r\n").find((l) => l.startsWith("Measure B"));
    expect(line.split(",").slice(1, 4)).toEqual(["withheld", "-0.05", "withheld"]);
    expect(comparisonSentence(rows)).toContain("1 of ours is withheld");
  });

  it("shows the Commission's figure after behaviour beside the comparison, never differenced", () => {
    // Synthetic figures, not published costings
    const withAfter = [
      { measure_id: "a", year: 2027, official_value_bn: -0.3, official_post_behavioural_bn: -0.25, source: "Synthetic source", basis: "static" },
      { measure_id: "b", year: 2027, official_value_bn: -0.05, official_post_behavioural_bn: null, source: "Synthetic source", basis: "static" },
    ];
    const rows = comparisonRows(withAfter, charted, 2027);
    expect(rows.map((row) => row.afterBehaviour)).toEqual([-0.25, null]);
    const csv = comparisonCsv(rows, { title: "T" }).split("\r\n");
    // After Policy, Ours, the Commission's compared figure and the difference
    expect(csv.find((l) => l.startsWith("Policy,"))).toMatch(
      /Difference, ours minus official, each to the nearest £1m \(£bn\)",Scottish Fiscal Commission after behaviour \(£bn\),/,
    );
    expect(csv.find((l) => l.startsWith("Measure A")).split(",")[4]).toBe("-0.25");

    render(withCatalogue(<OfficialCostingsCard costings={withAfter} measures={charted} year={YEARS[0]} />));
    expect(within(screen.getByTestId("official-panel")).getByText("Official, after behaviour")).toBeTruthy();
    expect(screen.getByTestId("official-chart").querySelector("svg").getAttribute("aria-label")).toMatch(/after behaviour/);
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    const table = screen.getByTestId("official-table");
    expect(within(table).getByRole("columnheader", { name: "After behaviour" })).toBeTruthy();
    const rowB = within(table).getByText("Measure B").closest("tr");
    expect(rowB.lastElementChild.textContent).toBe("—");
  });

  it("adds no after-behaviour column when no costing has one", () => {
    render(withCatalogue(<OfficialCostingsCard costings={costings} measures={charted} year={YEARS[0]} />));
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    expect(within(screen.getByTestId("official-table")).queryByRole("columnheader", { name: "After behaviour" })).toBeNull();
    expect(screen.queryByText("Official, after behaviour")).toBeNull();
  });

  it("renders the rows once costings exist, with withheld in the table", () => {
    render(withCatalogue(<OfficialCostingsCard costings={costings} measures={charted} year={YEARS[0]} />));
    expect(screen.getByTestId("official-chart")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Show as table" }));
    const table = screen.getByTestId("official-table");
    const row = within(table).getByText("Measure B").closest("tr");
    expect(within(row).getAllByText("withheld")).toHaveLength(2);
    expect(within(table).getAllByRole("row")).toHaveLength(3);
  });
});

describe("the comparison chart on a phone", () => {
  it("cuts a long name to its room with an ellipsis, and leaves a short one", () => {
    expect(fitName("Short", 100, 12, approxTextWidth)).toBe("Short");
    const cut = fitName("A very long policy name that cannot fit", 100, 12, approxTextWidth);
    expect(cut.endsWith("…")).toBe(true);
    expect(approxTextWidth(cut, 12)).toBeLessThanOrEqual(100);
  });

  it("keeps a long name beside its difference, and whole in the row's label", () => {
    const name = "Synthetic measure with a name too long for a phone's row beside its difference";
    const rows = [{ id: "a", name, pe: -0.3, official: -0.2, peWithheld: false }];
    const media = (query) => ({ matches: query === "(max-width: 768px)", media: query, addEventListener() {}, removeEventListener() {} });
    const spy = vi.spyOn(window, "matchMedia").mockImplementation(media);
    try {
      render(<OfficialCostingsChart rows={rows} yearLabel="2027-28" />);
      const shown = document.querySelector(".mrl-svg-name").textContent;
      expect(shown.endsWith("…")).toBe(true);
      expect(name.startsWith(shown.slice(0, -1).trimEnd())).toBe(true);
      expect(document.querySelector(".obr-dumbbell-row").getAttribute("aria-label")).toContain(name);
    } finally {
      spy.mockRestore();
    }
  });
});

describe("the comparison's arithmetic", () => {
  // Synthetic figures in £bn
  it("takes differences from figures to the nearest £1m, at any size", () => {
    expect(shownDifference(1.04, 1.06)).toBe(-0.02);
    expect(shownDifference(0.9994, 1.04)).toBe(-0.041);
    expect(shownDifference(-0.017, -0.014)).toBe(-0.003);
    expect(shownDifference(null, 1)).toBeNull();
  });

  it("names the largest gap as the chart and table show it", () => {
    const rows = [
      { name: "First", pe: 0.0174, official: 0.014 },
      { name: "Second", pe: 0.0165, official: 0.0132 },
      { name: "Third", pe: 0.5, official: 0.5 },
    ].map((r) => ({ ...r, peWithheld: false }));
    // +£3m and +£4m as shown, so the second is the largest gap
    expect(comparisonSentence(rows)).toContain("the largest gap is Second");
  });

  it("calls an estimate close only within 10% of the costing, as reconcile does", () => {
    // Synthetic: a £20m rule called every one of these close
    expect(isClose(-0.0195, -0.018)).toBe(true); // 8.3%
    expect(isClose(-0.005, -0.009)).toBe(false); // £4m apart, but 44%
    expect(isClose(0.047, 0.033)).toBe(false); // 42%
    expect(isClose(0.164, 0.154)).toBe(true); // 6.5%
    expect(isClose(0, 0)).toBe(true);
    expect(isClose(0.001, 0)).toBe(false);
    expect(isClose(null, 0.1)).toBe(false);
    const rows = [
      { name: "First", pe: -0.0195, official: -0.018 },
      { name: "Second", pe: -0.005, official: -0.009 },
      { name: "Third", pe: 0.164, official: 0.154 },
    ].map((r) => ({ ...r, peWithheld: false }));
    expect(comparisonSentence(rows)).toMatch(/^For 2 of the 3 policies compared our static estimate is within 10% of the Commission's costing; the largest gap is Third/);
  });

  it("reads the basis cell's first word", () => {
    expect(basisKind("static")).toBe("static");
    expect(basisKind("Static; figure after behaviour beside")).toBe("static");
    expect(basisKind("post-behavioural; static not published")).toBe("post-behavioural");
    expect(basisKind("post-behavioral")).toBe("post-behavioural");
    expect(basisKind("as costed")).toBe("as costed");
    expect(basisKind("")).toBeNull();
  });
});

describe("the revenue CSV's net", () => {
  it("is blank where no selected policy has a figure, and withheld only where one is", () => {
    const none = [{ id: "n", name: "No figure", description: "N", topic: "other", budgetary_impact: [{ year: 2027, value_bn: null, survey_households: null }] }];
    const cat = buildMeasureCatalogue(none);
    const data = revenueChartData(cat.displayable.length ? cat.displayable : cat.measures, YEARS);
    expect(data[0].netImpact).toBeNull();
    const csv = revenueCsv(data, []).replace(/^\ufeff/, "").split("\r\n");
    expect(csv[3]).toBe("2027-28,");
    expect(csv.some((line) => line.includes("blank: no selected policy has a figure"))).toBe(true);
    expect(csv.some((line) => line.startsWith("withheld") || line.includes(",withheld"))).toBe(false);
  });
});

describe("the comparison's panel", () => {
  it("shows the official figures when we have no estimate of ours", () => {
    // Synthetic figures
    const row = { id: "x", name: "Measure X", pe: null, peWithheld: false, official: 0.025, afterBehaviour: 0.018 };
    render(<OfficialDifferencePanel row={row} yearLabel="2027-28" kind="static" />);
    const panel = screen.getByTestId("official-panel");
    expect(panel.textContent).toContain("None for 2027-28");
    expect(panel.textContent).toContain("£25m");
    expect(panel.textContent).toContain("£18m");
  });
});
