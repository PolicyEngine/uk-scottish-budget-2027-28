import { describe, expect, it } from "vitest";
import {
  LEFT_OUT_NOTE,
  PACKAGE,
  cellSentence,
  changeAxisLabels,
  changeBandLabel,
  changeBands,
  changeKind,
  changePhrase,
  dotRadius,
  incomeAxis,
  incomeBandLabel,
  incomeTick,
  placeCells,
  readBins,
  scatterCsv,
  scatterSelection,
  scatterSentence,
  scatterShares,
  scatterView,
  shownBands,
} from "./scatterData";

// Synthetic bins and rows written for these tests, not results: £10,000
// income bands to an open-ended band from £50,000, and seven change bands
// (two open-ended, one for no change)
const BINS = { income_width: 10000, income_max: 50000, change_edges: [-500, -100, -1, 1, 100, 500] };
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
  row("a", 2027, 10000, 1, 100, 1200),
  row("a", 2027, 20000, -100, -1, 600),
  row("a", 2027, 50000, 500, null, 200),
  row("a", 2028, 0, -1, 1, 4100),
  row("a", 2028, 10000, 100, 500, 900),
  row("b", 2027, 0, null, -500, 300),
  row(PACKAGE, 2027, 0, -1, 1, 3800),
  row(PACKAGE, 2027, 10000, 1, 100, 1500),
];
const bins = readBins(BINS);
const view = (selectedIds, year = 2027, rows = ROWS, allIds = ["a", "b", "c"]) =>
  scatterView({ rows, bins: BINS, selectedIds, allIds, year });

describe("the bins", () => {
  it("reads meta.scatter_bins, and nothing from a file without usable bins", () => {
    expect(bins).toEqual({ incomeWidth: 10000, incomeMax: 50000, changeEdges: [-500, -100, -1, 1, 100, 500] });
    expect(readBins(undefined)).toBeNull();
    expect(readBins({ ...BINS, income_width: 0 })).toBeNull();
    expect(readBins({ ...BINS, income_max: null })).toBeNull();
    expect(readBins({ ...BINS, change_edges: [1] })).toBeNull();
    expect(readBins({ ...BINS, change_edges: [1, -1] })).toBeNull();
    expect(readBins({ ...BINS, change_edges: [-1, "1"] })).toBeNull();
  });

  it("gives every change band, the open-ended ones at each end and no change as its own band", () => {
    const bands = changeBands(bins);
    expect(bands.map((b) => [b.lower, b.upper])).toEqual([
      [null, -500],
      [-500, -100],
      [-100, -1],
      [-1, 1],
      [1, 100],
      [100, 500],
      [500, null],
    ]);
    expect(bands.map((b) => b.kind)).toEqual(["loss", "loss", "loss", "none", "gain", "gain", "gain"]);
    expect(bands.map((b) => b.open)).toEqual(["lower", null, null, null, null, null, "upper"]);
    expect(changeKind(0, 50)).toBe("gain");
    expect(changeKind(-50, 0)).toBe("loss");
  });
});

describe("the bands in words", () => {
  it("labels a change band, an open end as or more and or less", () => {
    expect(changeBandLabel({ lower: -100, upper: -1 })).toBe("−£100 to −£1");
    expect(changeBandLabel({ lower: 100, upper: 500 })).toBe("£100 to £500");
    expect(changeBandLabel({ lower: -1, upper: 1 })).toBe("No change");
    expect(changeBandLabel({ lower: 500, upper: null })).toBe("£500 or more");
    expect(changeBandLabel({ lower: null, upper: -500 })).toBe("−£500 or less");
    expect(changeBandLabel({ lower: 1000, upper: 2500 })).toBe("£1,000 to £2,500");
  });

  it("says what a band's households do", () => {
    expect(changePhrase({ lower: -100, upper: -50 })).toBe("lose £50 to £100 a year");
    expect(changePhrase({ lower: 1, upper: 100 })).toBe("gain £1 to £100 a year");
    expect(changePhrase({ lower: null, upper: -500 })).toBe("lose £500 or more a year");
    expect(changePhrase({ lower: 500, upper: null })).toBe("gain £500 or more a year");
    expect(changePhrase({ lower: -1, upper: 1 })).toBe("see no change");
  });

  it("labels an income band, the last one open-ended", () => {
    expect(incomeBandLabel(20000, bins)).toBe("£20,000 to £30,000");
    expect(incomeBandLabel(50000, bins)).toBe("£50,000 or more");
  });

  it("writes a dot's tooltip as one sentence", () => {
    const cells = placeCells([row("a", 2027, 20000, -100, -1, 12300), row("a", 2027, 50000, 500, null, 200), row("a", 2027, 0, -1, 1, 4000)], bins);
    expect(cellSentence(cells[0], bins)).toBe("About 12,300 households with income of £20,000 to £30,000 lose £1 to £100 a year.");
    expect(cellSentence(cells[1], bins)).toBe("About 200 households with income of £50,000 or more gain £500 or more a year.");
    expect(cellSentence(cells[2], bins)).toBe("About 4,000 households with income of £0 to £10,000 see no change.");
  });
});

describe("which rows a selection reads", () => {
  it("reads one policy's own rows", () => {
    expect(scatterSelection(ROWS, ["a"])).toEqual({ kind: "measure", measureId: "a" });
    // Whether or not the table has rows for it: the card then says there are none
    expect(scatterSelection(ROWS, ["c"])).toEqual({ kind: "measure", measureId: "c" });
  });

  it("reads the package rows when every scored policy is selected", () => {
    expect(scatterSelection(ROWS, ["a", "b"])).toEqual({ kind: "package", measureId: PACKAGE });
    // A selected policy with no rows in the table does not change that
    expect(scatterSelection(ROWS, ["a", "b", "c"])).toEqual({ kind: "package", measureId: PACKAGE });
  });

  it("reads nothing for some but not all, or for none: the cells do not add up", () => {
    expect(scatterSelection(ROWS, ["a", "c"])).toEqual({ kind: "none" });
    expect(scatterSelection(ROWS, [])).toEqual({ kind: "none" });
    expect(scatterSelection(ROWS, undefined)).toEqual({ kind: "none" });
  });

  it("with package rows alone, takes every policy the page offers as the scored ones", () => {
    const packageOnly = ROWS.filter((r) => r.measure_id === PACKAGE);
    expect(scatterSelection(packageOnly, ["a", "b"], ["a", "b", "c"])).toEqual({ kind: "none" });
    expect(scatterSelection(packageOnly, ["a", "b", "c"], ["a", "b", "c"])).toEqual({ kind: "package", measureId: PACKAGE });
    expect(scatterSelection(packageOnly, ["a", "b"])).toEqual({ kind: "none" });
  });
});

describe("what the card shows", () => {
  it("is not available without the table, and pending while it is empty", () => {
    expect(scatterView({ rows: undefined, bins: BINS, selectedIds: ["a"], year: 2027 })).toEqual({ kind: "not-available" });
    expect(scatterView({ rows: [], bins: BINS, selectedIds: ["a"], year: 2027 })).toEqual({ kind: "pending" });
    // Pending does not wait for the bins
    expect(scatterView({ rows: [], bins: undefined, selectedIds: ["a"], year: 2027 })).toEqual({ kind: "pending" });
  });

  it("is not available when the rows cannot be read against the bins", () => {
    expect(scatterView({ rows: ROWS, bins: undefined, selectedIds: ["a"], year: 2027 })).toEqual({ kind: "not-available" });
    // A change band that is not between two neighbouring edges
    expect(view(["a"], 2027, [...ROWS, row("a", 2027, 0, -500, -1, 100)])).toEqual({ kind: "not-available" });
    // An income band past the open-ended one
    expect(view(["a"], 2027, [...ROWS, row("a", 2027, 60000, 1, 100, 100)])).toEqual({ kind: "not-available" });
  });

  it("gives a notice for a selection or a year with no rows", () => {
    expect(view(["a", "c"])).toEqual({ kind: "notice", reason: "selection" });
    expect(view([])).toEqual({ kind: "notice", reason: "empty" });
    expect(view(["c"])).toEqual({ kind: "notice", reason: "no-rows", run: "measure" });
    expect(view(["b"], 2028)).toEqual({ kind: "notice", reason: "no-rows", run: "measure" });
    expect(view(["a", "b"], 2028)).toEqual({ kind: "notice", reason: "no-rows", run: "package" });
  });

  it("gives one policy's cells for the year, each at the middle of its income band and in its change band", () => {
    const shown = view(["a"]);
    expect(shown.kind).toBe("cells");
    expect(shown.run).toBe("measure");
    expect(shown.cells.map((c) => [c.income, c.x, c.band, c.kind, c.households])).toEqual([
      [0, 5000, 3, "none", 4000],
      [10000, 15000, 4, "gain", 1200],
      [20000, 25000, 2, "loss", 600],
      // The open-ended income band: half a band past its edge
      [50000, 55000, 6, "gain", 200],
    ]);
    expect(shown.cells[3]).toMatchObject({ incomeOpen: true, open: "upper", lower: 500, upper: null });
  });

  it("gives the package's cells when every scored policy is selected, never a sum of the policies' own", () => {
    const shown = view(["a", "b"]);
    expect(shown.run).toBe("package");
    expect(shown.cells.map((c) => c.households)).toEqual([3800, 1500]);
  });

  it("keeps the rows of the change axis, the income axis and the dots' scale the same in every year of a run", () => {
    const [first, second] = [view(["a"], 2027), view(["a"], 2028)];
    expect(second.bands).toEqual(first.bands);
    expect(second.axis).toEqual(first.axis);
    // The largest group of either year
    expect(first.maxHouseholds).toBe(4100);
    expect(second.maxHouseholds).toBe(4100);
  });

  it("has no cell for a group the table leaves out, and never a zero in its place", () => {
    const shown = view(["a"]);
    // 5 income bands by 7 change bands, and 4 rows: the other 31 are simply absent
    expect(shown.cells).toHaveLength(4);
    expect(shown.cells.some((c) => c.households === 0)).toBe(false);
    // A row with no count, were one written against the contract, is left out too
    const odd = [
      ...ROWS,
      { ...row("a", 2027, 30000, 1, 100, null), withheld: "rests on too few survey households" },
      row("a", 2027, 40000, 1, 100, 0),
    ];
    expect(view(["a"], 2027, odd).cells).toHaveLength(4);
    expect(scatterCsv(view(["a"], 2027, odd).cells, { year: 2027, bins, run: "measure" })).not.toMatch(/£30,000 to|£40,000 to/);
  });
});

describe("the axes", () => {
  it("gives a row to each band from the lowest to the highest with a cell, and always to no change and its neighbours", () => {
    const bands = changeBands(bins);
    const at = (...indexes) => indexes.map((band) => ({ band }));
    expect(shownBands(bands, at(3)).map((b) => b.index)).toEqual([2, 3, 4]);
    expect(shownBands(bands, at(4, 5)).map((b) => b.index)).toEqual([2, 3, 4, 5]);
    expect(shownBands(bands, at(0, 6)).map((b) => b.index)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // Run "a" over its two years: bands 2 to 6
    expect(view(["a"]).bands.map((b) => b.index)).toEqual([2, 3, 4, 5, 6]);
  });

  it("labels the edge between two rows, £0 on the no-change row and an open-ended row as or more or or less", () => {
    const labels = changeAxisLabels(changeBands(bins), 40);
    expect(labels.filter((l) => l.type === "edge").map((l) => [l.at, l.text])).toEqual([
      [1, "−£500"],
      [2, "−£100"],
      // The no-change row's own edges, −£1 and £1, give way to its £0
      [5, "£100"],
      [6, "£500"],
    ]);
    expect(labels.filter((l) => l.type !== "edge")).toEqual([
      { at: 0.5, text: "or less", type: "open" },
      { at: 3.5, text: "£0", type: "zero" },
      { at: 6.5, text: "or more", type: "open" },
    ]);
  });

  it("drops the labels that would touch in short rows, counting out from the no-change row", () => {
    const short = changeAxisLabels(changeBands(bins), 10);
    expect(short.filter((l) => l.type === "open")).toEqual([]);
    expect(short.find((l) => l.type === "zero")).toBeTruthy();
    expect(short.filter((l) => l.type === "edge").map((l) => l.text)).toEqual(["−£500", "£500"]);
  });

  it("keeps the no-change row's edges when they are more than £1 from zero", () => {
    const wide = changeBands(readBins({ ...BINS, change_edges: [-100, -10, 10, 100] }));
    expect(changeAxisLabels(wide, 40).map((l) => l.text)).toEqual(["−£100", "−£10", "£10", "£100", "or less", "£0", "or more"]);
    // Too short for a label between its two edges
    expect(changeAxisLabels(wide, 20).some((l) => l.type === "zero")).toBe(false);
  });

  it("runs the income axis in £ to one band past the open-ended band's edge", () => {
    const axis = incomeAxis(bins, []);
    expect(axis.domain).toEqual([0, 60000]);
    expect(axis.ticks).toEqual([0, 10000, 20000, 30000, 40000, 50000]);
    expect(axis.ticks.map((t) => incomeTick(t, bins))).toEqual(["£0", "£10k", "£20k", "£30k", "£40k", "£50k+"]);
    // A wider range takes a rounder step
    const wide = readBins({ ...BINS, income_width: 5000, income_max: 150000 });
    expect(incomeAxis(wide, []).ticks).toEqual([0, 25000, 50000, 75000, 100000, 125000, 150000]);
  });

  it("sizes a dot by area, with a floor it can be seen at", () => {
    expect(dotRadius(4000, 4000, 16)).toBe(16);
    // A quarter of the households: a quarter of the area, half the radius
    expect(dotRadius(1000, 4000, 16)).toBe(8);
    expect(dotRadius(1, 4000, 16)).toBe(2);
    expect(dotRadius(0, 4000, 16)).toBe(0);
  });
});

describe("the sentence", () => {
  it("gives the shares of the households shown that gain, lose and see no change", () => {
    const { cells } = view(["a"]);
    // 1,400 gain, 600 lose and 4,000 see no change, of 6,000
    expect(scatterShares(cells)).toMatchObject({ total: 6000, lose: 0.1 });
    expect(scatterSentence(cells)).toBe("Of the households shown, 23% gain, 10% lose and 67% see no change.");
  });

  it("leaves out a share of nothing, and never rounds a small one to 0%", () => {
    expect(scatterSentence(view(["a", "b"]).cells)).toBe("Of the households shown, 28% gain and 72% see no change.");
    expect(scatterSentence(view(["b"]).cells)).toBe("All the households shown lose.");
    const tiny = placeCells([row("a", 2027, 0, -1, 1, 99900), row("a", 2027, 0, 1, 100, 100)], bins);
    expect(scatterSentence(tiny)).toBe("Of the households shown, under 1% gain and over 99% see no change.");
    expect(scatterSentence([])).toBeNull();
  });
});

describe("the CSV", () => {
  it("writes one row per group shown, an open end in words, and says groups are left out", () => {
    const { cells } = view(["a"]);
    const lines = scatterCsv(cells, { year: 2027, bins, run: "measure" }).trim().split(/\r\n/);
    // trim() took the byte-order mark with it
    expect(lines[0]).toBe('"# Household income impacts, 2027-28"');
    expect(lines[2]).toBe('"Income band, current law",Change band,Income from (£),Income to (£),Change from (£),Change to (£),Households');
    expect(lines.slice(3, 7)).toEqual([
      '"£0 to £10,000",No change,0,10000,-1,1,4000',
      '"£10,000 to £20,000",£1 to £100,10000,20000,1,100,1200',
      '"£20,000 to £30,000",−£100 to −£1,20000,30000,-100,-1,600',
      '"£50,000 or more",£500 or more,50000,open-ended,500,open-ended,200',
    ]);
    expect(lines).toHaveLength(10);
    expect(lines[7]).toBe("# One policy on its own");
    expect(lines[8]).toBe('"# Groups resting on too few survey households are left out, so these rows do not list every household"');
    expect(scatterCsv(view(["a", "b"]).cells, { year: 2027, bins, run: "package" })).toContain('"# Every policy together, in one run"');
  });

  it("carries the same note as the card", () => {
    expect(LEFT_OUT_NOTE).toBe("Groups resting on too few survey households are left out, so the dots do not show every household");
  });
});
