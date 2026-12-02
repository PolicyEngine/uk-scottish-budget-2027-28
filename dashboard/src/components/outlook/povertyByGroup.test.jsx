import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PovertyCards } from "./OutlookCards";
import PovertyByGroupCard, { SMALL_GROUPS_CAVEAT, SPLIT_FLOOR_CAVEAT, valueLabels } from "./PovertyByGroupCard";
import {
  breakdownMeasures,
  formatPointChange,
  pointChange,
  povertyBreakdowns,
  povertyGroupCsv,
  povertyGroupRows,
  povertyGroupSentence,
  povertyYears,
  withheldGroupPoints,
} from "./povertyByGroupData";

// The card on its own: PovertyCards holds the measure chosen for the tab (povertyMeasure.js), opened here on
// relative poverty after housing costs
function Card(props) {
  const [measure, setMeasure] = useState("relative_ahc");
  return <PovertyByGroupCard measure={measure} onMeasureChange={setMeasure} {...props} />;
}

// What the card hands its Download menu (chartDownloads), kept so a test can read the CSV as the card builds it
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
const lastDownload = () => downloads.specs.findLast((spec) => spec.name.startsWith("poverty-by-group"));

afterEach(() => {
  cleanup();
  downloads.specs.length = 0;
});

// A synthetic outlook file in the data contract's format: illustrative figures, not results.
const YEARS = [2024, 2025, 2026, 2027].map((year) => ({ year, label: `${year}-${String(year + 1).slice(-2)}` }));
const ok = (keys, value) => ({ ...keys, value, survey_households: "30+" });
const held = (keys) => ({ ...keys, value: null, survey_households: null, withheld: "rests on too few survey households" });

// Rates by year, 2024-25 to 2027-28
const RATES = {
  relative_ahc: { all: [0.2, 0.2, 0.21, 0.21], children: [0.24, 0.25, 0.26, 0.27], working_age: [0.19, 0.19, 0.19, 0.19], pensioners: [0.16, 0.15, 0.15, 0.14] },
  relative_bhc: { all: [0.17, 0.17, 0.17, 0.18], children: [0.2, 0.2, 0.21, 0.22], working_age: [0.15, 0.15, 0.15, 0.15], pensioners: [0.18, 0.18, 0.17, 0.17] },
};
// People in poverty in 2024-25, in thousands; ten thousand more each year
const PEOPLE = { all: 1000, children: 240, working_age: 600, pensioners: 160 };
const MEASURES = Object.keys(RATES);
const table = (cell) =>
  YEARS.flatMap(({ year }, i) => MEASURES.flatMap((measure) => Object.keys(RATES[measure]).map((group) => cell({ year, measure, group }, i))));

// Today's file: the person types, no splits
const DOC = {
  meta: { years: YEARS, forecast: { vintage: "OBR EFO October 2026" }, label: "a synthetic build" },
  median_income: [],
  poverty: table((keys, i) => ok(keys, RATES[keys.measure][keys.group][i])),
  people_in_poverty: table((keys, i) => ok(keys, PEOPLE[keys.group] + 10 * i)),
};

// The file to come: two splits named by meta.poverty_splits, one of all people and one of children
const SPLITS = [
  {
    id: "tenure",
    label: "Tenure",
    of: "all",
    groups: [
      { id: "owned_outright", label: "Outright owners" },
      { id: "mortgage", label: "Mortgage holders" },
      { id: "social_rent", label: "Social renters" },
      { id: "private_rent", label: "Private renters" },
    ],
  },
  {
    id: "children_by_parents",
    label: "Children by parents",
    of: "children",
    groups: [
      { id: "lone_parent", label: "Children of lone parents" },
      { id: "couple", label: "Children of couples" },
    ],
  },
];
const SPLIT_RATES = {
  tenure: { owned_outright: [0.1, 0.1, 0.1, 0.09], mortgage: [0.08, 0.08, 0.08, 0.08], social_rent: [0.4, 0.41, 0.42, 0.43], private_rent: [0.35, 0.34, 0.33, 0.33] },
  children_by_parents: { lone_parent: [0.4, 0.41, 0.42, 0.44], couple: [0.18, 0.18, 0.19, 0.2] },
};
const splitCells = (rates) =>
  Object.entries(rates).flatMap(([split, groups]) =>
    Object.entries(groups).flatMap(([group, values]) =>
      YEARS.flatMap(({ year }, i) => [
        ok({ year, measure: "relative_ahc", split, group }, values[i]),
        // Before housing costs: nine tenths of the rate after
        ok({ year, measure: "relative_bhc", split, group }, Math.round(values[i] * 900) / 1000),
      ]),
    ),
  );
const WITH_SPLITS = { ...DOC, meta: { ...DOC.meta, poverty_splits: SPLITS }, poverty_by_group: splitCells(SPLIT_RATES) };

const card = () => screen.getByTestId("outlook-poverty-groups");
const rowNames = () => within(card()).getAllByRole("rowheader").map((th) => th.textContent);
const row = (id) => within(card()).getByTestId(`poverty-group-${id}`);
const chip = (id) => within(card()).queryByTestId(`poverty-group-change-${id}`)?.textContent ?? null;
const openOptions = () => fireEvent.click(within(card()).getByRole("button", { name: /^Options:/ }));
const optionsSummary = () => within(card()).getByRole("button", { name: /^Options:/ }).getAttribute("aria-label");
const choose = (name) => fireEvent.click(screen.getByRole("radio", { name }));
const yearRadio = (side, label) => within(screen.getByText(side).closest(".control-bar-group")).getByRole("radio", { name: label });
const sentence = () => card().querySelector(".chart-description").textContent;

describe("the poverty-by-group data", () => {
  it("has the person types alone where the file has no splits", () => {
    for (const doc of [DOC, { ...DOC, poverty_by_group: [], meta: { ...DOC.meta, poverty_splits: [] } }, { ...DOC, meta: { ...DOC.meta, poverty_splits: SPLITS } }]) {
      const breakdowns = povertyBreakdowns(doc);
      expect(breakdowns.map((b) => b.label)).toEqual(["Age group"]);
      expect(breakdowns[0].groups.map((g) => g.label)).toEqual(["Children", "Working-age adults", "Pensioners"]);
      expect(breakdowns[0].of).toBe("all");
    }
    expect(povertyBreakdowns({ ...DOC, poverty: [] })).toEqual([]);
    expect(povertyBreakdowns({ meta: DOC.meta })).toEqual([]);
  });

  it("reads the splits, their order, labels and reference group from meta.poverty_splits, never a fixed list", () => {
    expect(povertyBreakdowns(WITH_SPLITS).map((b) => [b.label, b.of])).toEqual([
      ["Age group", "all"],
      ["Tenure", "all"],
      ["Children by parents", "children"],
    ]);
    // A split no list here knows, in the order the file gives; one the file names but has no rows for is left out
    const other = {
      ...DOC,
      meta: {
        ...DOC.meta,
        poverty_splits: [
          { id: "island", label: "Island or mainland", of: "all", groups: [{ id: "mainland", label: "Mainland residents" }, { id: "island", label: "Island residents" }] },
          SPLITS[0],
          SPLITS[1],
        ],
      },
      poverty_by_group: splitCells({ island: { mainland: [0.2, 0.2, 0.2, 0.2], island: [0.22, 0.22, 0.22, 0.22] }, children_by_parents: SPLIT_RATES.children_by_parents }),
    };
    const breakdowns = povertyBreakdowns(other);
    expect(breakdowns.map((b) => b.label)).toEqual(["Age group", "Island or mainland", "Children by parents"]);
    expect(breakdowns[1].groups.map((g) => g.label)).toEqual(["Mainland residents", "Island residents"]);
    expect(breakdownMeasures(other, breakdowns[1])).toEqual(["relative_bhc", "relative_ahc"]);
  });

  it("gives each group its two years, the change from the figures shown, and the reference group", () => {
    expect(povertyYears(DOC).map((y) => y.label)).toEqual(["2024-25", "2025-26", "2026-27", "2027-28"]);
    const [ages, tenure, parents] = povertyBreakdowns(WITH_SPLITS);
    const read = povertyGroupRows(WITH_SPLITS, ages, "relative_ahc", 2024, 2027);
    // From the highest rate in the end year to the lowest
    expect(read.rows.map((r) => [r.label, r.a, r.z, r.d])).toEqual([
      ["Children", 0.24, 0.27, 3],
      ["Working-age adults", 0.19, 0.19, 0],
      ["Pensioners", 0.16, 0.14, -2],
    ]);
    expect(read.rows[0].people).toEqual({ a: 240, z: 270, aHeld: false, zHeld: false });
    expect(read.reference).toMatchObject({ label: "All people", a: 0.2, z: 0.21, d: 1 });
    // A split has no count of people, and a split of children is read beside all children
    const split = povertyGroupRows(WITH_SPLITS, tenure, "relative_ahc", 2025, 2026);
    expect(split.rows.map((r) => [r.label, r.d])).toEqual([["Social renters", 1], ["Private renters", -1], ["Outright owners", 0], ["Mortgage holders", 0]]);
    expect(split.rows[0].people).toBeUndefined();
    expect(povertyGroupRows(WITH_SPLITS, parents, "relative_ahc", 2024, 2027).reference).toMatchObject({ label: "All children", z: 0.27 });
    // 12.2% beside 11.9% reads −0.3 points, whatever the digits behind them
    expect(pointChange(0.12249, 0.11851)).toBe(-0.3);
    expect(pointChange(null, 0.2)).toBeNull();
    expect([formatPointChange(1.2), formatPointChange(-0.3), formatPointChange(0)]).toEqual(["+1.2 points", "−0.3 points", "no change"]);
  });

  it("keeps a withheld rate out of the rows' figures, the change and the sentence, and names it", () => {
    const doc = {
      ...DOC,
      // A withheld cell that still carries a value is not read either
      poverty: DOC.poverty.map((c) => (c.measure === "relative_ahc" && c.group === "children" && c.year === 2027 ? { ...c, value: 0.5, withheld: "too few" } : c)),
    };
    const [ages] = povertyBreakdowns(doc);
    const { rows, reference } = povertyGroupRows(doc, ages, "relative_ahc", 2024, 2027);
    const children = rows.find((r) => r.id === "children");
    expect(children).toMatchObject({ a: 0.24, z: null, aHeld: false, zHeld: true, d: null });
    // Its count of people in the withheld year goes with it
    expect(children.people).toMatchObject({ a: 240, z: null, zHeld: true });
    expect(withheldGroupPoints(rows, reference, "2024-25", "2027-28")).toEqual(["Children, 2027-28"]);
    // The sentence is about a group with a figure in the end year
    expect(povertyGroupSentence(rows, { of: "all", words: "relative poverty after housing costs", fromLabel: "2024-25", toLabel: "2027-28" })).toBe(
      "Under current law, the highest rate of relative poverty after housing costs in 2027-28 is 19.0% (Working-age adults), the same as in 2024-25.",
    );
    expect(povertyGroupSentence([children], { of: "all", words: "relative poverty after housing costs", fromLabel: "2024-25", toLabel: "2027-28" })).toBeNull();
  });

  it("writes the CSV a row per group and the reference group, withheld in words", () => {
    const [ages, tenure] = povertyBreakdowns(WITH_SPLITS);
    const spec = { words: "relative poverty after housing costs", fromLabel: "2024-25", toLabel: "2027-28" };
    const csv = povertyGroupCsv({ title: "T", breakdown: ages, ...povertyGroupRows(WITH_SPLITS, ages, "relative_ahc", 2024, 2027), ...spec }).split("\r\n");
    expect(csv[1]).toBe(
      "\"# Units: Share of the group's people in relative poverty after housing costs (fraction: 0.2 is 20%); change in percentage points, from the rates as shown to one decimal place; people in thousands | Source: PolicyEngine UK microsimulation, Scottish Budget 2027-28 dashboard; current law before the Budget's measures\"",
    );
    expect(csv.slice(2, 7)).toEqual([
      "Age group,2024-25,2027-28,Change (points),\"People in poverty, 2024-25\",\"People in poverty, 2027-28\"",
      "Children,0.24,0.27,3,240,270",
      "Working-age adults,0.19,0.19,0,600,630",
      "Pensioners,0.16,0.14,-2,160,190",
      "All people,0.2,0.21,1,1000,1030",
    ]);
    const split = povertyGroupCsv({ title: "T", breakdown: tenure, ...povertyGroupRows(WITH_SPLITS, tenure, "relative_ahc", 2024, 2027), ...spec }).split("\r\n");
    expect(split.slice(2, 8)).toEqual([
      "Tenure,2024-25,2027-28,Change (points)",
      "Social renters,0.4,0.43,3",
      "Private renters,0.35,0.33,-2",
      "Outright owners,0.1,0.09,-1",
      "Mortgage holders,0.08,0.08,0",
      "All people,0.2,0.21,1",
    ]);
    const withheld = { ...DOC, poverty: DOC.poverty.map((c) => (c.measure === "relative_ahc" && c.group === "pensioners" ? held(c) : c)) };
    const held4 = povertyGroupCsv({ title: "T", breakdown: ages, ...povertyGroupRows(withheld, ages, "relative_ahc", 2024, 2027), ...spec }).split("\r\n");
    expect(held4).toContain("Pensioners,withheld,withheld,withheld,withheld,withheld");
    expect(held4).toContain("# withheld: the figure rests on too few survey households to publish");
  });

  it("puts each value on the outer side of its mark, and both on one side where there is no room", () => {
    const scale = (rate) => rate * 200;
    // Unmeasured: everything fits
    expect(valueLabels({ a: 0.24, z: 0.27 }, scale, 0).map((l) => [l.text, l.side, l.kind])).toEqual([
      ["24.0%", "left", "from"],
      ["27.0%", "right", "to"],
    ]);
    // A fall: the end year is the lower value, on the left
    expect(valueLabels({ a: 0.16, z: 0.14 }, scale, 0).map((l) => [l.text, l.side, l.kind])).toEqual([
      ["14.0%", "left", "to"],
      ["16.0%", "right", "from"],
    ]);
    // The two read the same: one label
    expect(valueLabels({ a: 0.19, z: 0.19004 }, scale, 0).map((l) => l.text)).toEqual(["19.0%"]);
    // No room on the left of a mark near 0: both on the right
    expect(valueLabels({ a: 0.01, z: 0.03 }, scale, 300).map((l) => [l.text, l.side])).toEqual([["1.0% → 3.0%", "right"]]);
    // A withheld year has no label
    expect(valueLabels({ a: 0.24, z: null }, scale, 0).map((l) => [l.text, l.kind])).toEqual([["24.0%", "from"]]);
    expect(valueLabels({ a: null, z: null }, scale, 0)).toEqual([]);
  });
});

describe("Change in poverty by group", () => {
  it("takes the place of Who is in poverty on the Poverty sub-tab, beside Depth of poverty", () => {
    render(<PovertyCards doc={DOC} />);
    expect(within(card()).getByRole("heading", { name: "Change in poverty by group" })).toBeTruthy();
    expect(screen.queryByText("Who is in poverty")).toBeNull();
    expect(screen.getByTestId("outlook-depth").parentElement).toBe(card().parentElement);
  });

  it("draws the person types alone where the file has no splits: a dumbbell per group beside all people", () => {
    for (const doc of [DOC, { ...DOC, poverty_by_group: [], meta: { ...DOC.meta, poverty_splits: [] } }]) {
      render(<Card doc={doc} />);
      expect(rowNames()).toEqual(["Children", "Working-age adults", "Pensioners"]);
      // The file's first and last year until the reader chooses: a ring, a dot, each value, and the change
      const children = row("children");
      expect(children.querySelectorAll("[data-mark='from']")).toHaveLength(1);
      expect(children.querySelectorAll("[data-mark='to']")).toHaveLength(1);
      expect(children.querySelector(".pbg-link")).toBeTruthy();
      expect([...children.querySelectorAll(".pbg-value")].map((l) => l.textContent)).toEqual(["24.0%", "27.0%"]);
      expect([chip("children"), chip("working_age"), chip("pensioners")]).toEqual(["+3.0 points", "no change", "−2.0 points"]);
      // A rise in poverty in the loss colour, a fall in the gain colour
      expect(within(card()).getByTestId("poverty-group-change-children").className).toContain("less");
      expect(within(card()).getByTestId("poverty-group-change-pensioners").className).toContain("more");
      // No line between two marks that read the same
      expect(row("working_age").querySelector(".pbg-link")).toBeNull();
      // Every second row on the faint band
      expect(within(card()).getAllByRole("row").map((r) => r.classList.contains("is-banded"))).toEqual([true, false, true]);
      // The reference group, named once above the rows, and its dashed line in every row
      expect(within(card()).getByTestId("outlook-poverty-groups-reference").textContent).toBe("All people 21.0%");
      expect(card().querySelectorAll(".pbg-all")).toHaveLength(3);
      expect(within(card()).getByTestId("outlook-poverty-groups-key").textContent).toBe(" 2027-28 2024-25 All people, 2027-28");
      expect(card().querySelector(".pbg-unit").textContent).toBe("Share of people in poverty");
      expect(sentence()).toBe("Under current law, the highest rate of relative poverty after housing costs in 2027-28 is 27.0% (Children), up 3.0 points since 2024-25.");
      // Nothing to choose a breakdown from
      expect(optionsSummary()).toBe("Options: 2024-25 → 2027-28 · Relative · After housing costs");
      openOptions();
      expect(screen.queryByText("Breakdown")).toBeNull();
      expect(within(card()).queryByTestId("outlook-poverty-groups-withheld")).toBeNull();
      cleanup();
    }
  });

  it("offers the file's splits as breakdowns, with the labels the file gives", () => {
    render(<Card doc={WITH_SPLITS} />);
    // The person types first, and shown until another is chosen
    expect(rowNames()).toEqual(["Children", "Working-age adults", "Pensioners"]);
    openOptions();
    const group = screen.getByText("Breakdown").closest(".control-bar-group");
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Age group", "Tenure", "Children by parents"]);
    choose("Tenure");
    expect(rowNames()).toEqual(["Social renters", "Private renters", "Outright owners", "Mortgage holders"]);
    expect([chip("social_rent"), chip("private_rent"), chip("owned_outright"), chip("mortgage")]).toEqual(["+3.0 points", "−2.0 points", "−1.0 points", "no change"]);
    expect(within(card()).getByTestId("outlook-poverty-groups-reference").textContent).toBe("All people 21.0%");
    expect(sentence()).toBe("Under current law, the highest rate of relative poverty after housing costs in 2027-28 is 43.0% (Social renters), up 3.0 points since 2024-25.");
    expect(optionsSummary()).toBe("Options: 2024-25 → 2027-28 · Tenure · Relative · After housing costs");
    expect(lastDownload().name).toBe("poverty-by-group-tenure-relative-ahc");
  });

  it("reads a split of children beside all children, its own reference line", () => {
    render(<Card doc={WITH_SPLITS} />);
    openOptions();
    choose("Children by parents");
    expect(rowNames()).toEqual(["Children of lone parents", "Children of couples"]);
    expect(within(card()).getByTestId("outlook-poverty-groups-reference").textContent).toBe("All children 27.0%");
    // The line sits at all children's rate, not all people's
    // 27% on an axis from 0% to 50%
    const place = (rate) => (rate * 100 / 50) * 100;
    expect(parseFloat(row("lone_parent").querySelector(".pbg-all").style.left)).toBeCloseTo(place(0.27), 6);
    expect(within(card()).getByTestId("outlook-poverty-groups-key").textContent).toContain("All children, 2027-28");
    expect(card().querySelector(".pbg-unit").textContent).toBe("Share of children in poverty");
    expect(sentence()).toBe(
      "Under current law, the highest rate of relative child poverty after housing costs in 2027-28 is 44.0% (Children of lone parents), up 4.0 points since 2024-25.",
    );
    expect([chip("lone_parent"), chip("couple")]).toEqual(["+4.0 points", "+2.0 points"]);
  });

  it("says withheld on a withheld row, with no mark and no change, and keeps the other year's mark", () => {
    const doc = {
      ...DOC,
      poverty: DOC.poverty.map((c) => {
        if (c.measure !== "relative_ahc") return c;
        // Children in the end year alone (the cell still carrying a value); pensioners in every year
        if (c.group === "children" && c.year === 2027) return { ...c, value: 0.5, withheld: "too few" };
        return c.group === "pensioners" ? held(c) : c;
      }),
    };
    render(<Card doc={doc} />);
    // A group with no figure in either year comes last
    expect(rowNames()).toEqual(["Children", "Working-age adults", "Pensioners"]);
    const children = row("children");
    expect(children.querySelector("[data-mark='from']")).toBeTruthy();
    expect(children.querySelector("[data-mark='to']")).toBeNull();
    expect(children.querySelector(".pbg-link")).toBeNull();
    expect([...children.querySelectorAll(".pbg-value")].map((l) => l.textContent)).toEqual(["24.0%"]);
    expect(children.querySelector(".pbg-held").textContent).toBe("2027-28 withheld");
    expect(chip("children")).toBeNull();
    expect(children.textContent).not.toContain("50.0%");
    const pensioners = row("pensioners");
    expect(pensioners.querySelector("[data-mark]")).toBeNull();
    expect(pensioners.querySelector(".pbg-value")).toBeNull();
    expect(pensioners.querySelector(".pbg-held").textContent).toBe("withheld");
    expect(chip("pensioners")).toBeNull();
    // Never a 0 or a blank in the row's name for screen readers either
    expect(pensioners.getAttribute("aria-label")).toBe("Pensioners: 2027-28 withheld, 2024-25 withheld");
    expect(within(card()).getByTestId("outlook-poverty-groups-withheld").textContent).toBe("Withheld: Children, 2027-28; Pensioners, 2024-25; Pensioners, 2027-28.");
    expect(sentence()).toBe("Under current law, the highest rate of relative poverty after housing costs in 2027-28 is 19.0% (Working-age adults), the same as in 2024-25.");
    // The tooltip, the table and the CSV say it in words too
    fireEvent.mouseEnter(children, { clientX: 10, clientY: 10 });
    const tip = document.querySelector(".viewport-tooltip").textContent;
    expect(tip).toContain("2027-28withheld");
    expect(tip).toContain("People in poverty, 2027-28withheld");
    expect(tip).not.toContain("50.0%");
    const csv = lastDownload().csv().split("\r\n");
    expect(csv).toContain("Children,0.24,withheld,withheld,240,withheld");
    expect(csv).toContain("Pensioners,withheld,withheld,withheld,withheld,withheld");
    fireEvent.click(within(card()).getByRole("radio", { name: "Show as table" }));
    const cells = (name) => [...within(card()).getByRole("rowheader", { name }).closest("tr").querySelectorAll("td")].map((td) => td.textContent);
    expect(cells("Children")).toEqual(["24.0%", "withheld", "withheld", "240,000", "withheld"]);
    expect(cells("Pensioners")).toEqual(["withheld", "withheld", "withheld", "withheld", "withheld"]);
  });

  it("draws no reference line where the reference group's rate is withheld, and names it", () => {
    const doc = { ...DOC, poverty: DOC.poverty.map((c) => (c.measure === "relative_ahc" && c.group === "all" && c.year === 2027 ? held(c) : c)) };
    render(<Card doc={doc} />);
    expect(within(card()).queryByTestId("outlook-poverty-groups-reference")).toBeNull();
    expect(card().querySelector(".pbg-all")).toBeNull();
    expect(within(card()).getByTestId("outlook-poverty-groups-key").textContent).toBe(" 2027-28 2024-25");
    expect(within(card()).getByTestId("outlook-poverty-groups-withheld").textContent).toBe("Withheld: All people, 2027-28.");
    expect(lastDownload().csv().split("\r\n")).toContain("All people,0.2,withheld,withheld,1000,withheld");
  });

  it("compares the two years the reader chooses, the start before the end", () => {
    render(<Card doc={DOC} />);
    openOptions();
    // Every year but the last can start, every year but the first can end
    const from = screen.getByText("From").closest(".control-bar-group");
    expect(within(from).getAllByRole("radio").map((radio) => radio.getAttribute("aria-label"))).toEqual(["2024-25", "2025-26", "2026-27"]);
    expect(yearRadio("To", "2027-28").getAttribute("aria-checked")).toBe("true");
    fireEvent.click(yearRadio("From", "2025-26"));
    // The end year cannot be the start year or before it
    expect(yearRadio("To", "2025-26").disabled).toBe(true);
    expect(yearRadio("To", "2026-27").disabled).toBe(false);
    fireEvent.click(yearRadio("To", "2026-27"));
    expect(optionsSummary()).toBe("Options: 2025-26 → 2026-27 · Relative · After housing costs");
    const children = row("children");
    expect([...children.querySelectorAll(".pbg-value")].map((l) => l.textContent)).toEqual(["25.0%", "26.0%"]);
    expect([chip("children"), chip("working_age"), chip("pensioners")]).toEqual(["+1.0 points", "no change", "no change"]);
    expect(within(card()).getByTestId("outlook-poverty-groups-reference").textContent).toBe("All people 21.0%");
    expect(within(card()).getByTestId("outlook-poverty-groups-key").textContent).toBe(" 2026-27 2025-26 All people, 2026-27");
    expect(sentence()).toBe("Under current law, the highest rate of relative poverty after housing costs in 2026-27 is 26.0% (Children), up 1.0 points since 2025-26.");
    expect(lastDownload().csv().split("\r\n")[0]).toBe("﻿\"# Change in poverty by group: age group, relative poverty after housing costs, 2025-26 to 2026-27\"");
  });

  it("follows the file's years: a later file's first and last year, and one year alone has no start year", () => {
    const later = YEARS.map(({ year }) => ({ year: year + 4, label: `${year + 4}-${String(year + 5).slice(-2)}` }));
    const move = (cells) => cells.map((c) => ({ ...c, year: c.year + 4 }));
    render(<Card doc={{ ...DOC, meta: { ...DOC.meta, years: later }, poverty: move(DOC.poverty), people_in_poverty: move(DOC.people_in_poverty) }} />);
    expect(optionsSummary()).toBe("Options: 2028-29 → 2031-32 · Relative · After housing costs");
    cleanup();
    const one = (cells) => cells.filter((c) => c.year === 2027);
    render(<Card doc={{ ...DOC, poverty: one(DOC.poverty), people_in_poverty: one(DOC.people_in_poverty) }} />);
    expect(optionsSummary()).toBe("Options: Relative · After housing costs");
    expect(row("children").querySelector("[data-mark='from']")).toBeNull();
    expect(row("children").querySelector("[data-mark='to']")).toBeTruthy();
    expect(chip("children")).toBeNull();
    expect(sentence()).toBe("Under current law, the highest rate of relative poverty after housing costs in 2027-28 is 27.0% (Children).");
  });

  it("shows relative poverty before housing costs when chosen, and offers no line the file does not have", () => {
    render(<Card doc={WITH_SPLITS} />);
    openOptions();
    const group = screen.getByText("Housing costs").closest(".control-bar-group");
    expect(within(group).getAllByRole("radio").map((radio) => radio.textContent)).toEqual(["Before housing costs", "After housing costs"]);
    const line = screen.getByText("Poverty line").closest(".control-bar-group");
    expect(within(line).getAllByRole("radio").map((radio) => [radio.textContent, radio.disabled])).toEqual([["Absolute", true], ["Relative", false]]);
    choose("Before housing costs");
    // The order follows the rates: pensioners above working-age adults before housing costs
    expect(rowNames()).toEqual(["Children", "Pensioners", "Working-age adults"]);
    expect([chip("children"), chip("pensioners"), chip("working_age")]).toEqual(["+2.0 points", "−1.0 points", "no change"]);
    expect(within(card()).getByTestId("outlook-poverty-groups-reference").textContent).toBe("All people 18.0%");
    expect(sentence()).toBe("Under current law, the highest rate of relative poverty before housing costs in 2027-28 is 22.0% (Children), up 2.0 points since 2024-25.");
    // The choice stays when the breakdown changes
    choose("Tenure");
    expect(optionsSummary()).toBe("Options: 2024-25 → 2027-28 · Tenure · Relative · Before housing costs");
    expect([...row("social_rent").querySelectorAll(".pbg-value")].map((l) => l.textContent)).toEqual(["36.0%", "38.7%"]);
  });

  it("downloads the CSV of what is drawn, and the image of the plot", () => {
    render(<Card doc={WITH_SPLITS} />);
    const spec = lastDownload();
    expect(spec.name).toBe("poverty-by-group-person-type-relative-ahc");
    expect(spec.chartRef.current).toBe(card().querySelector(".chart-plot"));
    expect(spec.exportOptions.title).toBe("Change in poverty by group: age group (relative poverty after housing costs)");
    const csv = spec.csv().split("\r\n");
    expect(csv[0]).toBe("﻿\"# Change in poverty by group: age group, relative poverty after housing costs, 2024-25 to 2027-28\"");
    expect(csv.slice(3, 7)).toEqual(["Children,0.24,0.27,3,240,270", "Working-age adults,0.19,0.19,0,600,630", "Pensioners,0.16,0.14,-2,160,190", "All people,0.2,0.21,1,1000,1030"]);
    expect(csv).toContain("# All people: the group the others are part of (the chart's dashed line)");
    openOptions();
    choose("Children by parents");
    expect(lastDownload().csv().split("\r\n").slice(2, 6)).toEqual([
      "Children by parents,2024-25,2027-28,Change (points)",
      "Children of lone parents,0.4,0.44,4",
      "Children of couples,0.18,0.2,2",
      "All children,0.24,0.27,3",
    ]);
  });

  it("lists a row's two years, its change, the people and the reference group on hover", () => {
    render(<Card doc={DOC} />);
    fireEvent.mouseEnter(row("children"), { clientX: 10, clientY: 10 });
    const tip = document.querySelector(".viewport-tooltip");
    expect(tip.querySelector(".chart-tooltip-label").textContent).toBe("Children: relative poverty after housing costs");
    expect([...tip.querySelectorAll(".chart-tooltip-row")].map((r) => r.textContent)).toEqual([
      "2027-2827.0%",
      "2024-2524.0%",
      "Change+3.0 points",
      "People in poverty, 2027-28270,000",
      "People in poverty, 2024-25240,000",
      "All people, 2027-2821.0%",
    ]);
  });

  it("shows the same rows as a table, with the people in poverty for the person types", () => {
    render(<Card doc={WITH_SPLITS} />);
    fireEvent.click(within(card()).getByRole("radio", { name: "Show as table" }));
    const table = () => within(card()).getByTestId("outlook-poverty-groups-table");
    const headers = () => within(table()).getAllByRole("columnheader").map((th) => th.textContent);
    const cells = (name) => [...within(table()).getByRole("rowheader", { name }).closest("tr").querySelectorAll("td")].map((td) => td.textContent);
    expect(headers()).toEqual(["Age group", "2024-25", "2027-28", "Change", "People in poverty, 2024-25", "People in poverty, 2027-28"]);
    expect(within(table()).getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["Children", "Working-age adults", "Pensioners", "All people"]);
    expect(cells("Children")).toEqual(["24.0%", "27.0%", "+3.0 points", "240,000", "270,000"]);
    expect(cells("All people")).toEqual(["20.0%", "21.0%", "+1.0 points", "1,000,000", "1,030,000"]);
    // No marks, so no key of them
    expect(within(card()).queryByTestId("outlook-poverty-groups-key")).toBeNull();
    openOptions();
    choose("Tenure");
    expect(headers()).toEqual(["Tenure", "2024-25", "2027-28", "Change"]);
    expect(cells("Social renters")).toEqual(["40.0%", "43.0%", "+3.0 points"]);
  });

  it("says in About this chart what small groups rest on and when a split is shown", () => {
    render(<Card doc={WITH_SPLITS} shared={{ caveats: ["A shared caveat."], sources: [{ label: "PolicyEngine UK microsimulation" }] }} />);
    fireEvent.click(within(card()).getByRole("button", { name: "About this chart" }));
    const text = card().textContent;
    expect(text).toContain("a ring for 2024-25, a dot for 2027-28");
    expect(text).toContain("The dashed line is all people in 2027-28.");
    expect(text).toContain("equivalised household income below 60% of the UK median for the same year");
    expect(text).toContain(SMALL_GROUPS_CAVEAT);
    expect(text).toContain(SPLIT_FLOOR_CAVEAT);
    expect(SPLIT_FLOOR_CAVEAT).toContain("30 or more survey households");
    expect(text).toContain("A shared caveat.");
  });

  it("says the card is not available where the file has no poverty rates, with nothing to download", () => {
    for (const poverty of [[], undefined]) {
      render(<PovertyCards doc={{ ...DOC, poverty }} />);
      expect(within(card()).getByRole("heading", { name: "Change in poverty by group" })).toBeTruthy();
      expect(within(card()).getByTestId("not-available").textContent).toBe("Not available for this analysis yet");
      expect(within(card()).queryAllByRole("row")).toHaveLength(0);
      expect(within(card()).queryByRole("button", { name: /^Options:/ })).toBeNull();
      expect(within(card()).queryByRole("radio", { name: "Show as table" })).toBeNull();
      expect(lastDownload()).toBeUndefined();
      cleanup();
      downloads.specs.length = 0;
    }
  });
});
