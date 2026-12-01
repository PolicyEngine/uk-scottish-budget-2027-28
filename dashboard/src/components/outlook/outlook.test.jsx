import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import results from "../../../public/data/results.json";
import MethodologyPage from "../methodology/MethodologyPage";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import OutlookView from "../../views/OutlookView";
import { LivingCards, PovertyCards } from "./OutlookCards";
import {
  decileRows,
  decileSentence,
  formatChange,
  formatPeople,
  formatShare,
  lineCsv,
  lineRows,
  pickYear,
  withheldPoints,
} from "./outlookData";

afterEach(cleanup);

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
  inequality: YEARS.flatMap(({ year }) => ["bhc", "ahc"].map((basis) => ok({ year, basis, measure: "gini" }, basis === "bhc" ? 0.3 : 0.33))),
  poverty: YEARS.flatMap(({ year }) =>
    ["relative_bhc", "relative_ahc"].flatMap((measure) =>
      GROUPS.map((group) =>
        year === 2025 && measure === "relative_ahc" && group === "children" ? held({ year, measure, group }) : ok({ year, measure, group }, 0.2),
      ),
    ),
  ),
  people_in_poverty: YEARS.flatMap(({ year }) =>
    ["relative_bhc", "relative_ahc"].flatMap((measure) =>
      GROUPS.map((group) =>
        year === 2025 && measure === "relative_ahc" && group === "children" ? held({ year, measure, group }) : ok({ year, measure, group }, 100),
      ),
    ),
  ),
  poverty_depth_ahc: YEARS.flatMap(({ year }) =>
    ["below_40_pc_of_uk_median", "below_50_pc_of_uk_median", "below_60_pc_of_uk_median"].map((measure, i) => ok({ year, measure }, 0.05 * (i + 1))),
  ),
};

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

  it("counts deciles that gain and lose, and the withheld, never one decile's figure", () => {
    const points = decileRows(DOC, 2025, "ahc");
    expect(points.find((p) => p.decile === 3)).toMatchObject({ value: null, withheld: true });
    expect(decileSentence(points, "2025-26", "after housing costs")).toBe(
      "In 2025-26, under current law, real income after housing costs rises in 6 of the 9 deciles shown and falls in 3. 1 of the 10 is withheld.",
    );
  });

  it("shows the year chosen in the title band where the file has it, else the latest", () => {
    expect(pickYear(YEARS, "2025-26").year).toBe(2025);
    expect(pickYear(YEARS, "2028-29").year).toBe(2026);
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
    render(<LivingCards doc={DOC} yearLabel="2025-26" />);
    const growth = screen.getByTestId("outlook-decile-growth");
    expect(within(growth).getByText("Growth across the distribution, 2025-26")).toBeTruthy();
    expect(growth.textContent).toContain("Withheld: income decile 3.");
    expect(screen.getByTestId("outlook-incomes").textContent).toContain(
      "Median household income after housing costs: £27,000 in 2024-25 and £28,000 in 2026-27, in 2027-28 prices.",
    );
    expect(screen.getByTestId("outlook-inequality").textContent).toContain("The Gini coefficient after housing costs: 0.330");
  });

  it("draws poverty, its depth and who is in it, with the withheld named and in the table", () => {
    render(<PovertyCards doc={DOC} />);
    expect(screen.getByTestId("outlook-poverty").textContent).toContain("People in Scotland in relative poverty after housing costs: 20.0% in 2024-25");
    const who = screen.getByTestId("outlook-who");
    expect(within(who).getByTestId("outlook-who-withheld").textContent).toBe("Withheld: Children, 2025-26.");
    fireEvent.click(within(who).getByRole("radio", { name: "Show as table" }));
    const table = within(who).getByTestId("outlook-who-table");
    const row = within(table).getByRole("rowheader", { name: "2025-26" }).closest("tr");
    expect(within(row).getAllByText("withheld")).toHaveLength(2);
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toContain("Children: people in poverty");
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
