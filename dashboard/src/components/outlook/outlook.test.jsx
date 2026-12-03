import { cloneElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import results from "../../test/templateResults.json";
import MethodologyPage from "../methodology/MethodologyPage";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import OutlookView from "../../views/OutlookView";
import { FIFTHS, GROUPING_PARAM, outlookGroupings } from "../living/growthGroups";
import { LivingCards, PovertyCards, STATE_PENSION_AGE_NOTE } from "./OutlookCards";
import {
  decileRows,
  formatChange,
  formatPeople,
  formatShare,
  growthCsv,
  growthRows,
  growthSentence,
  lineCsv,
  lineRows,
  withheldDeciles,
  withheldPoints,
} from "./outlookData";

// happy-dom lays nothing out, so a ResponsiveContainer measures 0 wide and
// draws nothing: here it hands the chart a fixed size instead. It has no
// pointer either: a test opens a chart's tooltip on one year by setting
// `tooltip.year` to that year's place in the chart (Recharts' defaultIndex)
const tooltip = vi.hoisted(() => ({ year: undefined }));
vi.mock("recharts", async (original) => {
  const actual = await original();
  const ChartTooltip = actual.Tooltip;
  return {
    ...actual,
    ResponsiveContainer: ({ children }) => cloneElement(children, { width: 900, height: 320 }),
    Tooltip: (props) => <ChartTooltip {...props} defaultIndex={tooltip.year} />,
  };
});

// What each card hands its Download menu (chartDownloads), kept so a test can read the image's key and
// notes and the CSV as the card builds them; the downloads themselves are untouched
const downloads = vi.hoisted(() => ({ specs: [] }));
vi.mock("../../utils/chartDownloads", async (original) => {
  const actual = await original();
  return {
    ...actual,
    chartDownloads: (spec) => {
      downloads.specs.push(spec);
      return actual.chartDownloads(spec);
    },
  };
});
const downloadOf = (name) => downloads.specs.findLast((spec) => spec.name === name);

afterEach(() => {
  cleanup();
  downloads.specs.length = 0;
  tooltip.year = undefined;
  // The fifths or tenths choice is kept in the address: each test starts without it
  window.history.replaceState(null, "", "/");
});

// A phone: the growth chart keeps each year's cluster readable, so it is wider than its card and scrolls
function onAPhone(run) {
  const width = (name, value) =>
    Object.defineProperty(HTMLDivElement.prototype, name, {
      configurable: true,
      get() {
        return this.classList.contains("outlook-growth-scroll") ? value : 0;
      },
    });
  width("scrollWidth", 560);
  width("clientWidth", 311);
  try {
    run();
  } finally {
    delete HTMLDivElement.prototype.scrollWidth;
    delete HTMLDivElement.prototype.clientWidth;
  }
}

// A synthetic outlook file in the format of docs/RESULTS_SCHEMA.md: illustrative
// figures, not results. Children's AHC rate in 2025-26 and decile 3's
// growth in 2025-26 are withheld.
const YEARS = [
  { year: 2024, label: "2024-25" },
  { year: 2025, label: "2025-26" },
  { year: 2026, label: "2026-27" },
];
const ok = (keys, value) => ({ ...keys, value, survey_households: "30+" });
const held = (keys) => ({ ...keys, value: null, survey_households: null, withheld: "rests on too few survey households" });
const GROUPS = ["all", "children", "working_age", "pensioners"];
const MEASURES = ["absolute_bhc", "absolute_ahc", "relative_bhc", "relative_ahc"];
const DOC = {
  meta: {
    years: YEARS,
    price_base: "2027-28",
    forecast: { vintage: "OBR EFO October 2026" },
    floors: { disclosure_floor: 3, headline_floor: 3 },
    label: "a synthetic build",
  },
  median_income: YEARS.flatMap(({ year }, i) => ["bhc", "ahc"].map((basis) => ok({ year, basis }, (basis === "bhc" ? 30000 : 27000) + 500 * i))),
  income_growth_by_decile: [2025, 2026].flatMap((year) =>
    ["bhc", "ahc"].flatMap((basis) =>
      Array.from({ length: 10 }, (_, d) =>
        year === 2025 && basis === "ahc" && d === 2 ? held({ year, basis, decile: 3 }) : ok({ year, basis, decile: d + 1 }, d < 4 ? -0.004 : 0.01),
      ),
    ),
  ),
  median_income_uk: YEARS.flatMap(({ year }, i) => ["bhc", "ahc"].map((basis) => ok({ year, basis }, (basis === "bhc" ? 32000 : 29000) + 500 * i))),
  inequality: YEARS.flatMap(({ year }) => ["bhc", "ahc"].map((basis) => ok({ year, basis, measure: "gini" }, basis === "bhc" ? 0.3 : 0.33))),
  inequality_uk: YEARS.flatMap(({ year }) => ["bhc", "ahc"].map((basis) => ok({ year, basis, measure: "gini" }, basis === "bhc" ? 0.32 : 0.35))),
  poverty: YEARS.flatMap(({ year }) =>
    MEASURES.flatMap((measure) =>
      GROUPS.map((group) =>
        year === 2025 && measure === "relative_ahc" && group === "children"
          ? held({ year, measure, group })
          : ok({ year, measure, group }, measure.startsWith("absolute") ? 0.15 : 0.2),
      ),
    ),
  ),
  people_in_poverty: YEARS.flatMap(({ year }) =>
    MEASURES.flatMap((measure) =>
      GROUPS.map((group) =>
        year === 2025 && measure === "relative_ahc" && group === "children" ? held({ year, measure, group }) : ok({ year, measure, group }, 100),
      ),
    ),
  ),
  poverty_depth: YEARS.flatMap(({ year }) =>
    MEASURES.flatMap((measure) => [40, 50, 60].map((line, i) => ok({ year, measure, line }, (measure.startsWith("absolute") ? 0.04 : 0.05) * (i + 1)))),
  ),
};

// The same file with growth by fifths beside the tenths, as the contract's income_growth_by_quintile: the
// lowest two fifths falling and the rest rising; the second fifth's growth after housing costs in 2025-26
// is withheld
const fifthCells = (years) =>
  years.flatMap((year) => ["bhc", "ahc"].flatMap((basis) => Array.from({ length: 5 }, (_, q) => ok({ year, basis, quintile: q + 1 }, q < 2 ? -0.003 : 0.008))));
const WITH_FIFTHS = {
  ...DOC,
  income_growth_by_quintile: fifthCells([2025, 2026]).map((c) => (c.year === 2025 && c.basis === "ahc" && c.quintile === 2 ? held(c) : c)),
};

// The same file run to later years, as the next run will: growth for each year after `first`, the lowest
// four deciles falling and the rest rising, nothing withheld
const growthCells = (years) =>
  years.flatMap((year) =>
    ["bhc", "ahc"].flatMap((basis) => Array.from({ length: 10 }, (_, d) => ok({ year, basis, decile: d + 1 }, d < 4 ? -0.004 : 0.01))),
  );
const docTo = (first, last) => {
  const years = Array.from({ length: last - first + 1 }, (_, i) => ({ year: first + i, label: `${first + i}-${String(first + i + 1).slice(-2)}` }));
  return { ...DOC, meta: { ...DOC.meta, years }, income_growth_by_decile: growthCells(years.slice(1).map((y) => y.year)) };
};

const SAMPLING_FIFTHS =
  "Scotland's survey sample is small, so small differences between fifths, or from year to year, may be sampling error, most of all for the lowest fifth.";
const SAMPLING_TENTHS =
  "Scotland's survey sample is small, so small differences between tenths, or from year to year, may be sampling error, most of all for the lowest tenth.";

describe("the outlook's data", () => {
  it("formats changes, shares and people", () => {
    expect(formatChange(0.012)).toBe("+1.2%");
    expect(formatChange(-0.0004)).toBe("0.0%");
    expect(formatChange(-0.004)).toBe("−0.4%");
    expect(formatShare(0.2)).toBe("20.0%");
    expect(formatPeople(100)).toBe("100,000");
  });

  it("puts each line on the years, withheld where the file withholds it, never 0", () => {
    const lines = [
      { key: "children", label: "Children", match: { measure: "relative_ahc", group: "children" } },
      { key: "all", label: "Everyone", match: { measure: "relative_ahc", group: "all" } },
    ];
    const rows = lineRows(DOC, "poverty", lines);
    expect(rows.map((r) => r.label)).toEqual(["2024-25", "2025-26", "2026-27"]);
    expect(rows[1].children).toBeNull();
    expect(rows[1].withheld).toEqual(["children"]);
    expect(withheldPoints(rows, lines)).toEqual(["Children, 2025-26"]);
    const csv = lineCsv(rows, lines, { title: "T", units: "U" }).split("\r\n");
    expect(csv.find((l) => l.startsWith("2025-26"))).toBe("2025-26,withheld,0.2");
  });

  it("puts the growth years side by side: a row per year, a figure per decile, the withheld null and named", () => {
    expect(decileRows(DOC, 2025, "ahc").find((p) => p.group === 3)).toMatchObject({ value: null, withheld: true });
    const rows = growthRows(DOC, "ahc");
    // The first year has no year before, so no growth
    expect(rows.map((r) => r.label)).toEqual(["2025-26", "2026-27"]);
    expect(rows[0]).toMatchObject({ g1: -0.004, g3: null, g10: 0.01, withheld: [3] });
    expect(rows[1]).toMatchObject({ g3: -0.004, withheld: [] });
    expect(withheldDeciles(rows)).toEqual(["the 3rd tenth in 2025-26"]);
    // A later run adds a year: the rows follow the file, not a list of years
    expect(growthRows(docTo(2024, 2030), "bhc").map((r) => r.label)).toEqual(["2025-26", "2026-27", "2027-28", "2028-29", "2029-30", "2030-31"]);
    const two = { ...DOC, income_growth_by_decile: DOC.income_growth_by_decile.map((c) => (c.year === 2026 && c.basis === "ahc" && c.decile > 8 ? held(c) : c)) };
    expect(withheldDeciles(growthRows(two, "ahc"))).toEqual(["the 3rd tenth in 2025-26", "the 9th and 10th tenths in 2026-27"]);
  });

  it("reads growth by fifths from its own table, and offers fifths only where the file has them", () => {
    expect(outlookGroupings(WITH_FIFTHS)).toEqual(["fifths", "tenths"]);
    expect(outlookGroupings(DOC)).toEqual(["tenths"]);
    expect(outlookGroupings({ ...DOC, income_growth_by_quintile: [] })).toEqual(["tenths"]);
    expect(outlookGroupings(null)).toEqual([]);
    const rows = growthRows(WITH_FIFTHS, "ahc", FIFTHS);
    expect(rows.map((r) => r.label)).toEqual(["2025-26", "2026-27"]);
    expect(rows[0].points).toHaveLength(5);
    expect(rows[0]).toMatchObject({ g1: -0.003, g2: null, g5: 0.008, withheld: [2] });
    expect(rows[0].g6).toBeUndefined();
    expect(withheldDeciles(rows, FIFTHS)).toEqual(["the 2nd fifth in 2025-26"]);
    expect(growthSentence(rows, "after housing costs", { groups: FIFTHS })).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 3 of the 4 fifths shown and falls in 1; in 2026-27 it rises in 3 of the 5 fifths and falls in 2.",
    );
    // The tenths of the same file are untouched
    expect(growthRows(WITH_FIFTHS, "ahc")).toEqual(growthRows(DOC, "ahc"));
    const csv = growthCsv(rows, { title: "T", groups: FIFTHS }).split("\r\n");
    const header = csv.indexOf("Financial year,Income quintile,Real change");
    expect(header).toBeGreaterThan(0);
    expect(csv.slice(header + 1, header + 3)).toEqual(["2025-26,1,-0.003", "2025-26,2,withheld"]);
    expect(csv.filter((line) => /^20\d\d-\d\d,/.test(line))).toHaveLength(10);
  });

  it("says in how many tenths income rises and falls in the first and the last year, never one tenth's figure", () => {
    expect(growthSentence(growthRows(DOC, "ahc"), "after housing costs")).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 6 of the 9 tenths shown and falls in 3; in 2026-27 it rises in 6 of the 10 tenths and falls in 4.",
    );
    // The first and the last of six years, not the years between
    expect(growthSentence(growthRows(docTo(2024, 2030), "bhc"), "before housing costs")).toBe(
      "Under current law, in 2025-26 real income before housing costs rises in 6 of the 10 tenths and falls in 4; in 2030-31 it rises in 6 of the 10 tenths and falls in 4.",
    );
  });

  it("keeps the sentence whole where a year is missing, withheld or flat", () => {
    expect(growthSentence([], "after housing costs")).toBeNull();
    expect(growthSentence(growthRows({ meta: { years: YEARS } }, "ahc"), "after housing costs")).toBeNull();
    // One year of growth: that year alone
    expect(growthSentence(growthRows(docTo(2024, 2025), "ahc"), "after housing costs")).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 6 of the 10 tenths and falls in 4.",
    );
    // Every tenth of the first year withheld
    const allHeld = { ...DOC, income_growth_by_decile: DOC.income_growth_by_decile.map((c) => (c.year === 2025 ? held(c) : c)) };
    expect(growthSentence(growthRows(allHeld, "ahc"), "after housing costs")).toBe(
      "Under current law, in 2025-26 every tenth's figure is withheld; in 2026-27 real income after housing costs rises in 6 of the 10 tenths and falls in 4.",
    );
    // A year with no cell for the basis is passed over; a tenth that reads 0.0% neither rises nor falls
    const partial = {
      ...DOC,
      income_growth_by_decile: DOC.income_growth_by_decile
        .filter((c) => !(c.year === 2026 && c.basis === "bhc"))
        .map((c) => (c.year === 2025 && c.basis === "bhc" && c.decile === 10 ? { ...c, value: 0.0002 } : c)),
    };
    expect(growthSentence(growthRows(partial, "bhc"), "before housing costs")).toBe(
      "Under current law, in 2025-26 real income before housing costs rises in 5 of the 10 tenths and falls in 4.",
    );
    expect(growthSentence(growthRows({ ...DOC, income_growth_by_decile: [ok({ year: 2025, basis: "ahc", decile: 1 }, 0.01), held({ year: 2025, basis: "ahc", decile: 2 })] }, "ahc"), "after housing costs")).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 1 of the 1 tenth shown and falls in 0.",
    );
  });

  it("writes the growth CSV a row per year and decile, withheld in words", () => {
    const csv = growthCsv(growthRows(DOC, "ahc"), { title: "T", notes: ["A note"] }).split("\r\n");
    const header = csv.indexOf("Financial year,Income decile,Real change");
    expect(header).toBeGreaterThan(0);
    const body = csv.slice(header + 1).filter((line) => line && !line.startsWith("#"));
    expect(body).toHaveLength(20);
    expect(body[0]).toBe("2025-26,1,-0.004");
    expect(body[2]).toBe("2025-26,3,withheld");
    expect(body.at(-1)).toBe("2026-27,10,0.01");
    expect(csv).toContain("# withheld: the figure rests on too few survey households to publish");
    expect(csv).toContain("# A note");
  });
});

describe("withheld cells", () => {
  it("never draws or quotes a withheld cell's value, and names a withheld count apart", () => {
    const doc = {
      ...DOC,
      // A withheld cell that still carries a value, and a withheld count beside a shown rate
      poverty: DOC.poverty.map((c) =>
        c.year === 2026 && c.measure === "relative_ahc" && c.group === "all" ? { ...c, value: 0.31, withheld: "too few" } : c,
      ),
      people_in_poverty: DOC.people_in_poverty.map((c) =>
        c.year === 2024 && c.measure === "relative_ahc" && c.group === "all" ? { ...c, value: null, survey_households: null, withheld: "too few" } : c,
      ),
    };
    const lines = [{ key: "all", label: "Everyone", match: { measure: "relative_ahc", group: "all" }, extra: { table: "people_in_poverty", label: "people in poverty", format: String } }];
    const rows = lineRows(doc, "poverty", lines);
    expect(rows.find((r) => r.year === 2026).all).toBeNull();
    expect(rows.find((r) => r.year === 2024).withheld).toEqual(["all__extra"]);
    expect(withheldPoints(rows, lines)).toEqual(["Everyone (people in poverty), 2024-25", "Everyone, 2026-27"]);
    const csv = lineCsv(rows, lines, { title: "T", units: "U" }).split("\r\n");
    expect(csv.find((l) => l.startsWith("2024-25"))).toBe("2024-25,0.2,withheld");
    expect(csv.find((l) => l.startsWith("2026-27"))).toBe("2026-27,withheld,withheld");
  });
});

describe("the outlook's cards", () => {
  it("draws living standards: growth by decile, incomes and inequality", () => {
    render(<LivingCards doc={DOC} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    expect(within(growth).getByRole("heading", { name: "Growth across the distribution" })).toBeTruthy();
    expect(growth.textContent).toContain("Withheld: the 3rd tenth in 2025-26.");
    expect(screen.getByTestId("outlook-incomes").textContent).toContain(
      "Median household income in Scotland after housing costs: £27,000 in 2024-25 and £28,000 in 2026-27, in 2027-28 prices (UK: £29,000 and £30,000).",
    );
    expect(screen.getByTestId("outlook-inequality").textContent).toContain(
      "The Gini coefficient in Scotland after housing costs: 0.330 in 2024-25 and 0.330 in 2026-27 (UK: 0.350 and 0.350).",
    );
  });

  it("draws the UK's line beside Scotland's on both housing costs, and Scotland's alone from a file without it", () => {
    const names = (id) => [...screen.getByTestId(id).querySelectorAll(".series-toggle button, .series-toggle-item")].map((b) => b.textContent);
    render(<LivingCards doc={DOC} />);
    for (const id of ["outlook-incomes", "outlook-inequality"]) {
      expect(names(id)).toEqual(["Scotland, after housing costs", "Scotland, before housing costs", "UK, after housing costs", "UK, before housing costs"]);
      expect(screen.getByTestId(id).querySelectorAll(".recharts-line")).toHaveLength(4);
    }
    cleanup();
    const { median_income_uk: _incomes, inequality_uk: _gini, ...older } = DOC;
    render(<LivingCards doc={older} />);
    for (const id of ["outlook-incomes", "outlook-inequality"]) {
      expect(names(id)).toEqual(["Scotland, after housing costs", "Scotland, before housing costs"]);
      expect(screen.getByTestId(id).textContent).not.toContain("UK:");
    }
  });

  it("opens every poverty card on absolute poverty before housing costs, and one choice moves all three", () => {
    render(<PovertyCards doc={DOC} />);
    const cards = ["outlook-poverty", "outlook-depth", "outlook-poverty-groups"].map((id) => screen.getByTestId(id));
    const options = (card) => within(card).getByRole("button", { name: /^Options:/ }).getAttribute("aria-label");
    for (const card of cards) expect(options(card)).toContain("Absolute · Before housing costs");
    expect(cards[0].textContent).toContain("People in Scotland in absolute poverty before housing costs: 15.0% in 2024-25 and 15.0% in 2026-27.");
    expect(cards[1].textContent).toContain("People below half of the 2024-25 UK median income, held constant in real terms, before housing costs: 8.0% in 2024-25");
    expect(cards[2].textContent).toContain("the highest rate of absolute poverty before housing costs");
    // All people and the three groups, a line each
    expect(cards[0].querySelectorAll(".recharts-line")).toHaveLength(4);
    fireEvent.click(within(cards[1]).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(within(screen.getByText("Poverty line").closest(".control-bar-group")).getByRole("radio", { name: "Relative" }));
    for (const card of cards) expect(options(card)).toContain("Relative · Before housing costs");
    expect(cards[0].textContent).toContain("in relative poverty before housing costs: 20.0% in 2024-25");
    expect(window.location.search).toContain("ls_poverty=relative_bhc");
    cleanup();
    // The address keeps the choice
    render(<PovertyCards doc={DOC} />);
    expect(screen.getByTestId("outlook-poverty").textContent).toContain("in relative poverty before housing costs");
    window.history.replaceState(null, "", "/");
  });

  it("draws poverty, its depth and its change by group, with the withheld named and in the table", () => {
    window.history.replaceState(null, "", "/?ls_poverty=relative_ahc");
    render(<PovertyCards doc={DOC} />);
    window.history.replaceState(null, "", "/");
    expect(screen.getByTestId("outlook-poverty").textContent).toContain("People in Scotland in relative poverty after housing costs: 20.0% in 2024-25");
    expect(screen.getByTestId("outlook-poverty-withheld").textContent).toBe("Withheld: Children, 2025-26.");
    // Change in poverty by group (povertyByGroup.test.jsx has its own tests) compares the file's first and
    // last year; children's rate is withheld in 2025-26, so it is named once that year is one of the two
    const groups = screen.getByTestId("outlook-poverty-groups");
    expect(within(groups).getByRole("heading", { name: "Change in poverty by group" })).toBeTruthy();
    expect(within(groups).queryByTestId("outlook-poverty-groups-withheld")).toBeNull();
    fireEvent.click(within(groups).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(within(screen.getByText("From").closest(".control-bar-group")).getByRole("radio", { name: "2025-26" }));
    expect(within(groups).getByTestId("outlook-poverty-groups-withheld").textContent).toBe("Withheld: Children, 2025-26.");
    fireEvent.click(within(groups).getByRole("radio", { name: "Show as table" }));
    const table = within(groups).getByTestId("outlook-poverty-groups-table");
    const row = within(table).getByRole("rowheader", { name: "Children" }).closest("tr");
    // The rate, the change from it and the people in poverty that year
    expect(within(row).getAllByText("withheld")).toHaveLength(3);
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toContain("People in poverty, 2025-26");
  });

  it("draws growth across the distribution with its years side by side, a bar per decile, none for a withheld cell", () => {
    render(<LivingCards doc={DOC} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    // Two years of ten deciles, less decile 3 in 2025-26
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(19);
    const plot = growth.querySelector(".recharts-surface").textContent;
    expect(plot).toContain("2025-26");
    expect(plot).toContain("2026-27");
    expect(growth.querySelector(".chart-description").textContent).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 6 of the 9 tenths shown and falls in 3; in 2026-27 it rises in 6 of the 10 tenths and falls in 4.",
    );
    // The key is the income ramp, a swatch per decile, its ends named
    const key = within(growth).getByTestId("outlook-ramp-key");
    expect(key.textContent).toBe("Lowest tenthHighest tenth");
    expect(key.querySelectorAll(".outlook-ramp-swatches > span")).toHaveLength(10);
    expect(within(growth).getByTestId("outlook-decile-growth-withheld").textContent).toBe("Withheld: the 3rd tenth in 2025-26.");
    // The file has no growth by fifths: tenths are drawn, and there is no choice of groups
    expect(within(growth).getByRole("button", { name: "Options: After housing costs" })).toBeTruthy();
    // The chart fits its card here, so nothing says to scroll
    expect(within(growth).queryByTestId("outlook-decile-scroll-hint")).toBeNull();
  });

  it("draws every year a later file has, and before housing costs when chosen", () => {
    render(<LivingCards doc={docTo(2024, 2031)} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(70);
    expect(within(growth).queryByTestId("outlook-decile-growth-withheld")).toBeNull();
    fireEvent.click(within(growth).getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Before housing costs" }));
    expect(growth.querySelector(".chart-description").textContent).toBe(
      "Under current law, in 2025-26 real income before housing costs rises in 6 of the 10 tenths and falls in 4; in 2031-32 it rises in 6 of the 10 tenths and falls in 4.",
    );
  });

  it("shows growth as a table, a row per year and a column per decile, withheld in words", () => {
    render(<LivingCards doc={DOC} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    fireEvent.click(within(growth).getByRole("radio", { name: "Show as table" }));
    const table = within(growth).getByTestId("outlook-decile-table");
    const headers = within(table).getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers).toEqual(["Financial year", ...Array.from({ length: 10 }, (_, i) => `Income tenth ${i + 1}`)]);
    expect(growth.textContent).toContain("Real change on the year before, by income tenth: 1 is the lowest tenth, 10 the highest.");
    expect(within(table).getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["2025-26", "2026-27"]);
    const first = within(table).getByRole("rowheader", { name: "2025-26" }).closest("tr");
    expect([...first.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["−0.4%", "−0.4%", "withheld", "−0.4%", "+1.0%", "+1.0%", "+1.0%", "+1.0%", "+1.0%", "+1.0%"]);
    // No bars, so no key of their colours; the withheld cell is still named
    expect(within(growth).queryByTestId("outlook-ramp-key")).toBeNull();
    expect(within(growth).getByTestId("outlook-decile-growth-withheld")).toBeTruthy();
  });

  it("says on the card and in its downloads that the sample is small, worded for the groups shown", () => {
    const doc = docTo(2024, 2029);
    const fifths = { ...doc, income_growth_by_quintile: fifthCells([2025, 2026, 2027, 2028, 2029]) };
    render(<LivingCards doc={fifths} />);
    expect(screen.getByTestId("outlook-decile-growth-sampling").textContent).toBe(SAMPLING_FIFTHS);
    expect(downloadOf("outlook-quintile-growth").exportOptions.notes).toContain(SAMPLING_FIFTHS);
    expect(downloadOf("outlook-quintile-growth").csv()).toContain(`# ${SAMPLING_FIFTHS}`);
    cleanup();
    render(<LivingCards doc={docTo(2024, 2027)} />);
    expect(screen.getByTestId("outlook-decile-growth-sampling").textContent).toBe(SAMPLING_TENTHS);
    // In the table view too
    fireEvent.click(within(screen.getByTestId("outlook-decile-growth")).getByRole("radio", { name: "Show as table" }));
    expect(screen.getByTestId("outlook-decile-growth-sampling").textContent).toBe(SAMPLING_TENTHS);
  });

  it("notes the State Pension age only once the years shown reach 2028-29", () => {
    render(<LivingCards doc={docTo(2024, 2027)} />);
    expect(screen.queryByTestId("outlook-decile-growth-pension-age")).toBeNull();
    expect(downloadOf("outlook-decile-growth").exportOptions.notes).toEqual([SAMPLING_TENTHS]);
    cleanup();
    render(<LivingCards doc={docTo(2024, 2028)} />);
    expect(screen.getByTestId("outlook-decile-growth-pension-age").textContent).toBe(STATE_PENSION_AGE_NOTE);
    // In the table view too
    fireEvent.click(within(screen.getByTestId("outlook-decile-growth")).getByRole("radio", { name: "Show as table" }));
    expect(screen.getByTestId("outlook-decile-growth-pension-age").textContent).toBe(STATE_PENSION_AGE_NOTE);
  });

  it("gives the image the ramp key and the notes, and the CSV a row per year and decile", () => {
    const doc = docTo(2024, 2029);
    render(<LivingCards doc={{ ...doc, income_growth_by_decile: doc.income_growth_by_decile.map((c) => (c.year === 2028 && c.basis === "ahc" && c.decile === 1 ? held(c) : c)) }} />);
    const spec = downloadOf("outlook-decile-growth");
    const legend = spec.exportOptions.legendItems;
    expect(legend.map((item) => item.label)).toEqual(["1 Lowest tenth", "2", "3", "4", "5", "6", "7", "8", "9", "10 Highest tenth"]);
    expect(new Set(legend.map((item) => item.color)).size).toBe(10);
    // The notes, without the page's pointer to its Caveats list
    expect(spec.exportOptions.notes).toEqual([
      "Withheld: the 1st tenth in 2028-29.",
      SAMPLING_TENTHS,
      "From 2028-29 the State Pension age is 67 for everyone in the model, which overstates the fall in the lowest tenth's income.",
    ]);
    const csv = spec.csv().split("\r\n");
    expect(csv[0]).toBe("﻿\"# Growth across the distribution, 2025-26 to 2029-30, after housing costs\"");
    expect(csv.filter((line) => /^20\d\d-\d\d,/.test(line))).toHaveLength(50);
    expect(csv).toContain("2028-29,1,withheld");
    expect(csv).toContain("2029-30,10,0.01");
  });

  it("lists every decile's figure for the hovered year, the withheld in words", () => {
    tooltip.year = 0;
    render(<LivingCards doc={DOC} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    const tip = growth.querySelector(".recharts-wrapper .chart-tooltip");
    expect(tip.querySelector(".chart-tooltip-label").textContent).toBe("2025-26, real change on the year before");
    const rows = [...tip.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent);
    expect(rows).toHaveLength(10);
    expect(rows.slice(0, 5)).toEqual(["1st tenth (lowest)−0.4%", "2nd tenth−0.4%", "3rd tenthwithheld", "4th tenth−0.4%", "5th tenth+1.0%"]);
    expect(rows.at(-1)).toBe("10th tenth (highest)+1.0%");
  });

  it("scrolls the growth chart sideways inside its card where the years do not fit, and says so", () => {
    onAPhone(() => {
      render(<LivingCards doc={docTo(2024, 2030)} />);
      const growth = screen.getByTestId("outlook-decile-growth");
      expect(within(growth).getByTestId("outlook-decile-scroll-hint").textContent).toBe(
        "Scroll sideways to see every year. Tap a year for each tenth's figure.",
      );
      // The scrolling plot can be reached and scrolled from the keyboard
      const scroller = within(growth).getByTestId("outlook-decile-scroll");
      expect(scroller.getAttribute("tabindex")).toBe("0");
      // Six clusters of 80px and the axis: wider than a 375px phone's card
      expect(parseInt(scroller.firstChild.style.getPropertyValue("--growth-min-width"), 10)).toBeGreaterThan(480);
      expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(60);
    });
  });

  it("lists the tapped year's figures under the plot where the chart scrolls, not in a tooltip the card would cut off", () => {
    tooltip.year = 0;
    onAPhone(() => {
      render(<LivingCards doc={DOC} />);
      const growth = screen.getByTestId("outlook-decile-growth");
      const panel = within(growth).getByTestId("outlook-decile-year-panel");
      // Outside the part that scrolls
      expect(within(growth).getByTestId("outlook-decile-scroll").contains(panel)).toBe(false);
      expect(growth.querySelector(".recharts-wrapper .chart-tooltip")).toBeNull();
      expect(panel.querySelector(".chart-tooltip-label").textContent).toBe(
        "2025-26, real change on the year before, by income tenth (1 is the lowest)",
      );
      const rows = [...panel.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent);
      expect(rows).toEqual(["1−0.4%", "2−0.4%", "3withheld", "4−0.4%", "5+1.0%", "6+1.0%", "7+1.0%", "8+1.0%", "9+1.0%", "10+1.0%"]);
    });
  });

  it("does not follow the page's Year pill: every year is drawn whichever is chosen", () => {
    const text = (year) => {
      render(<OutlookView active onOpenTab={() => {}} data={results} year={year} outlook={DOC} />);
      const growth = screen.getByTestId("outlook-decile-growth");
      const seen = { text: growth.textContent, bars: growth.querySelectorAll("path.recharts-rectangle").length };
      cleanup();
      return seen;
    };
    const first = text({ year: 2025, label: "2025-26" });
    expect(first.bars).toBe(19);
    expect(text({ year: 2026, label: "2026-27" })).toEqual(first);
    expect(text(undefined)).toEqual(first);
  });

  it("draws fifths where the file has them: five bars a year, the key, the sentence and the downloads in fifths", () => {
    render(<LivingCards doc={WITH_FIFTHS} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    // Two years of five fifths, less the second fifth in 2025-26
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(9);
    expect(growth.querySelector(".chart-description").textContent).toBe(
      "Under current law, in 2025-26 real income after housing costs rises in 3 of the 4 fifths shown and falls in 1; in 2026-27 it rises in 3 of the 5 fifths and falls in 2.",
    );
    const key = within(growth).getByTestId("outlook-ramp-key");
    expect(key.textContent).toBe("Lowest fifthHighest fifth");
    expect(key.querySelectorAll(".outlook-ramp-swatches > span")).toHaveLength(5);
    expect(within(growth).getByTestId("outlook-decile-growth-withheld").textContent).toBe("Withheld: the 2nd fifth in 2025-26.");
    // The choice, fifths first, sits in the card's options
    expect(within(growth).getByRole("button", { name: "Options: Fifths · After housing costs" })).toBeTruthy();
    const spec = downloadOf("outlook-quintile-growth");
    expect(spec.exportOptions.legendItems.map((item) => item.label)).toEqual(["1 Lowest fifth", "2", "3", "4", "5 Highest fifth"]);
    const csv = spec.csv().split("\r\n");
    expect(csv).toContain("Financial year,Income quintile,Real change");
    expect(csv).toContain("2025-26,2,withheld");
    // The table has a column per fifth; the words quintile and decile are only in About this chart
    fireEvent.click(within(growth).getByRole("radio", { name: "Show as table" }));
    const headers = within(within(growth).getByTestId("outlook-decile-table")).getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers).toEqual(["Financial year", "Income fifth 1", "Income fifth 2", "Income fifth 3", "Income fifth 4", "Income fifth 5"]);
    expect(growth.textContent).toContain("Real change on the year before, by income fifth: 1 is the lowest fifth, 5 the highest.");
  });

  it("lists each fifth's figure for the hovered year, the withheld in words", () => {
    tooltip.year = 0;
    render(<LivingCards doc={WITH_FIFTHS} />);
    const tip = screen.getByTestId("outlook-decile-growth").querySelector(".recharts-wrapper .chart-tooltip");
    expect([...tip.querySelectorAll(".chart-tooltip-row")].map((row) => row.textContent)).toEqual([
      "1st fifth (lowest)−0.3%",
      "2nd fifthwithheld",
      "3rd fifth+0.8%",
      "4th fifth+0.8%",
      "5th fifth (highest)+0.8%",
    ]);
  });

  it("switches to tenths when chosen, and keeps the choice in the address for its twin", () => {
    render(<LivingCards doc={WITH_FIFTHS} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    fireEvent.click(within(growth).getByRole("button", { name: /^Options:/ }));
    expect(within(screen.getByRole("dialog")).getAllByRole("radio").map((radio) => radio.textContent).slice(0, 2)).toEqual(["Fifths", "Tenths"]);
    fireEvent.click(screen.getByRole("radio", { name: "Tenths" }));
    expect(new URLSearchParams(window.location.search).get(GROUPING_PARAM)).toBe("tenths");
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(19);
    expect(within(growth).getByTestId("outlook-ramp-key").textContent).toBe("Lowest tenthHighest tenth");
    expect(growth.querySelector(".chart-description").textContent).toContain("rises in 6 of the 9 tenths shown");
    // Back to fifths (the options are still open): the default leaves the address
    fireEvent.click(screen.getByRole("radio", { name: "Fifths" }));
    expect(new URLSearchParams(window.location.search).has(GROUPING_PARAM)).toBe(false);
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(9);
  });

  it("opens on tenths from an address that asks for them, and ignores the address where the file has no fifths", () => {
    window.history.replaceState(null, "", `/?${GROUPING_PARAM}=tenths`);
    render(<LivingCards doc={WITH_FIFTHS} />);
    expect(screen.getByTestId("outlook-decile-growth").querySelectorAll("path.recharts-rectangle")).toHaveLength(19);
    cleanup();
    // A file with an empty table of fifths: tenths, and no choice
    window.history.replaceState(null, "", "/");
    render(<LivingCards doc={{ ...DOC, income_growth_by_quintile: [] }} />);
    const growth = screen.getByTestId("outlook-decile-growth");
    expect(growth.querySelectorAll("path.recharts-rectangle")).toHaveLength(19);
    fireEvent.click(within(growth).getByRole("button", { name: /^Options:/ }));
    expect(screen.queryByRole("radio", { name: "Fifths" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Tenths" })).toBeNull();
  });

  it("words the State Pension age note for fifths without naming a tenth", () => {
    const doc = docTo(2024, 2028);
    render(<LivingCards doc={{ ...doc, income_growth_by_quintile: fifthCells([2025, 2026, 2027, 2028]) }} />);
    const note = screen.getByTestId("outlook-decile-growth-pension-age").textContent;
    expect(note).toBe("From 2028-29 the State Pension age is 67 for everyone in the model, which overstates the fall in the lowest incomes (see Caveats).");
  });

  it("says growth is not available where the file has none, with nothing to download", () => {
    for (const growthTable of [[], undefined]) {
      render(<LivingCards doc={{ ...DOC, income_growth_by_decile: growthTable }} />);
      const growth = screen.getByTestId("outlook-decile-growth");
      expect(within(growth).getByTestId("not-available").textContent).toBe("Not available for this analysis yet");
      expect(growth.querySelector("path.recharts-rectangle")).toBeNull();
      expect(within(growth).queryByTestId("outlook-ramp-key")).toBeNull();
      expect(within(growth).queryByRole("radio", { name: "Show as table" })).toBeNull();
      expect(downloadOf("outlook-decile-growth")).toBeUndefined();
      // The cards beside it are still drawn
      expect(screen.getByTestId("outlook-incomes").querySelector(".recharts-surface")).toBeTruthy();
      cleanup();
      downloads.specs.length = 0;
    }
  });

  it("replaces the Outlook placeholders once the file is there, and keeps them until then", () => {
    render(<OutlookView active onOpenTab={() => {}} data={results} year={{ year: 2025, label: "2025-26" }} outlook={DOC} />);
    expect(screen.getByTestId("outlook-decile-growth")).toBeTruthy();
    expect(screen.queryByTestId("placeholder-card")).toBeNull();
    cleanup();
    render(<OutlookView active onOpenTab={() => {}} data={results} year={{ year: 2025, label: "2025-26" }} outlook={null} />);
    expect(screen.queryByTestId("outlook-decile-growth")).toBeNull();
    expect(screen.getAllByTestId("placeholder-card").length).toBeGreaterThan(0);
  });

  it("describes the outlook in Methodology from its file", () => {
    const catalogue = buildMeasureCatalogue(results.measures);
    render(<MethodologyPage meta={results.meta} measures={catalogue.measures} outlook={DOC} />);
    const text = document.body.textContent;
    expect(text).toContain("from one run of the baseline on the OBR EFO October 2026 forecast for 2024-25 to 2026-27");
    expect(text).toContain("A figure resting on fewer than 3 survey households is withheld. It is not re-run with the measures.");
  });
});
