import { describe, expect, it } from "vitest";
import {
  LEFT_OUT_NOTE,
  PACKAGE,
  SCATTER_DOTS,
  aboutHouseholds,
  allocateDots,
  cellSentence,
  changeBandLabel,
  changeBands,
  changeKind,
  changeLimits,
  changePhrase,
  changeTick,
  clampToAxis,
  dotsSentence,
  drawingOrder,
  fitChangeAxis,
  fitChangeAxisAcrossYears,
  householdsPerDot,
  identifyDots,
  incomeAxis,
  incomeBandLabel,
  incomeTick,
  panelDots,
  placeCells,
  readBins,
  scatterCsv,
  scatterSelection,
  scatterSentence,
  scatterShares,
  scatterView,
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

  it("gives one policy's cells for the year, each in its income band and its change band", () => {
    const shown = view(["a"]);
    expect(shown.kind).toBe("cells");
    expect(shown.run).toBe("measure");
    expect(shown.cells.map((c) => [c.income, c.band, c.kind, c.households])).toEqual([
      [0, 3, "none", 4000],
      [10000, 4, "gain", 1200],
      [20000, 2, "loss", 600],
      [50000, 6, "gain", 200],
    ]);
    expect(shown.cells[3]).toMatchObject({ incomeOpen: true, open: "upper", lower: 500, upper: null });
  });

  it("gives the year's dots with its cells: about 500, each for the same number of households, only in cells the table holds", () => {
    const shown = view(["a"]);
    expect(shown.dots).toHaveLength(SCATTER_DOTS);
    // 6,000 households over 500 dots
    expect(shown.perDot).toBe(12);
    expect(shown.dots.every((dot) => shown.cells.includes(dot.cell))).toBe(true);
    // The open-ended band's dots sit at the end of the change axis, marked
    const open = shown.dots.filter((dot) => dot.cell.open === "upper");
    expect(open.length).toBeGreaterThan(0);
    expect(open.every((dot) => dot.clamped === "high" && dot.change === shown.changeAxis.domain[1])).toBe(true);
  });

  it("gives the package's cells when every scored policy is selected, never a sum of the policies' own", () => {
    const shown = view(["a", "b"]);
    expect(shown.run).toBe("package");
    expect(shown.cells.map((c) => c.households)).toEqual([3800, 1500]);
  });

  it("keeps the change axis and the income axis the same in every year of a run", () => {
    const [first, second] = [view(["a"], 2027), view(["a"], 2028)];
    expect(second.changeAxis).toEqual(first.changeAxis);
    expect(second.axis).toEqual(first.axis);
    // Fitted to both years' dots: 2028 alone would stop at its £500
    expect(first.changeAxis.ticks).toEqual([-250, 0, 250, 500]);
    // Each year's dots are its own cells', never another year's
    expect(second.dots.every((dot) => dot.cell.year === 2028)).toBe(true);
    expect(second.dots).toHaveLength(SCATTER_DOTS);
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

// One year of one run, written for these tests: 100,000 households in three
// income bands, so a dot is 200 households
const CLOUD = [
  row("a", 2027, 0, -1, 1, 30000),
  row("a", 2027, 0, 1, 100, 10000),
  row("a", 2027, 10000, -100, -1, 20000),
  row("a", 2027, 10000, -1, 1, 15000),
  row("a", 2027, 10000, 100, 500, 5000),
  row("a", 2027, 50000, 500, null, 19900),
  // Half a dot's worth
  row("a", 2027, 50000, null, -500, 100),
];

describe("the dots", () => {
  const cells = placeCells(CLOUD, bins);
  const dots = panelDots(cells, bins);
  const dotsIn = (cell) => dots.filter((dot) => dot.cell === cell).length;

  it("draws about 500 dots, each standing for the same number of households", () => {
    expect(SCATTER_DOTS).toBe(500);
    expect(dots).toHaveLength(500);
    expect(householdsPerDot(cells)).toBe(200);
    // Each cell's dots are its households over the households in a dot
    expect(cells.map(dotsIn)).toEqual([150, 50, 100, 75, 25, 100, 0]);
    expect(new Set(dots.map((dot) => dot.key)).size).toBe(500);
  });

  it("puts a dot on its cell's side of the zero line, and a no-change dot on it", () => {
    for (const dot of dots) {
      if (dot.cell.kind === "gain") expect(dot.change).toBeGreaterThan(0);
      else if (dot.cell.kind === "loss") expect(dot.change).toBeLessThan(0);
      else expect(dot.change).toBe(0);
    }
    expect(dots.some((dot) => dot.cell.kind === "loss")).toBe(true);
  });

  it("keeps a dot within its cell's two bands, in the same place on every call", () => {
    for (const dot of dots) {
      const { cell } = dot;
      expect(dot.income).toBeGreaterThanOrEqual(cell.income);
      expect(dot.income).toBeLessThan(cell.income + bins.incomeWidth);
      if (!cell.open && cell.kind !== "none") {
        expect(dot.change).toBeGreaterThanOrEqual(cell.lower);
        expect(dot.change).toBeLessThan(cell.upper);
      }
    }
    expect(panelDots(cells, bins)).toEqual(dots);
  });

  it("has no dot for a cell the table does not hold, and none for a cell much smaller than a dot", () => {
    // Every dot carries one of the table's cells: income bands £20,000 to £50,000 have none
    expect(dots.every((dot) => cells.includes(dot.cell))).toBe(true);
    expect(dots.some((dot) => dot.income >= 20000 && dot.income < 50000)).toBe(false);
    // 100 households, half a dot: no dot, though the table and the file list it
    const small = cells.find((cell) => cell.households === 100);
    expect(dotsIn(small)).toBe(0);
    expect(scatterCsv(cells, { year: 2027, bins, run: "measure" })).toContain('"£50,000 or more",−£500 or less,50000,open-ended,open-ended,-500,100');
    expect(panelDots([], bins)).toEqual([]);
  });

  it("marks a dot in an open-ended change band, which has no place in £", () => {
    const open = dots.filter((dot) => dot.cell.open === "upper");
    expect(open).toHaveLength(100);
    expect(open.every((dot) => dot.edge === "upper")).toBe(true);
    expect(dots.filter((dot) => !dot.cell.open).every((dot) => dot.edge === null)).toBe(true);
  });

  it("shares the dots out by households, to the total exactly", () => {
    const groups = [
      { key: "a", households: 4000 },
      { key: "b", households: 1200 },
      { key: "c", households: 600 },
      { key: "d", households: 200 },
    ];
    // 333.3, 100, 50 and 16.7 dots: the largest remainder takes the last one
    expect(allocateDots(groups)).toEqual([333, 100, 50, 17]);
    expect(allocateDots(groups, 10)).toEqual([7, 2, 1, 0]);
    expect(allocateDots([{ key: "a", households: 0 }])).toEqual([0]);
  });

  it("says how many households a dot is, to a round number", () => {
    expect(dotsSentence(5200)).toBe("Each dot is about 5,000 households: right of the line they gain, left they lose.");
    expect(aboutHouseholds(5600)).toBe(6000);
    expect(aboutHouseholds(1400)).toBe(1000);
    // Under 1,000 the Autumn Budget's nearest 1,000 would misstate it
    expect(aboutHouseholds(640)).toBe(600);
    expect(aboutHouseholds(12)).toBe(10);
    expect(aboutHouseholds(0.4)).toBe(1);
  });
});

describe("each dot's identity across the years", () => {
  // Hand-placed dots, written for these tests: a change on the axis and a
  // place up the band, in a group of a colour and an income band
  const at = (kind, change, income, band = 10000) => ({ change, income, cell: { kind, income: band } });
  const ids = (dots) => identifyDots(dots).map((dot) => [dot.id, dot.change, dot.income]);

  it("names a dot by its colour, its income band and its rank there out from £0, then up the band", () => {
    const dots = [
      at("gain", 50, 15000),
      at("gain", 10, 12000),
      at("gain", 30, 18000),
      at("loss", -5, 11000),
      at("loss", -40, 14000),
      at("none", 0, 17000),
      at("none", 0, 13000),
      // Two arrows on the axis edge: the same distance from £0, so up the band
      at("gain", 500, 26000, 20000),
      at("gain", 500, 22000, 20000),
    ];
    // In drawing order: by income band, then loss, no change and gain
    expect(ids(dots)).toEqual([
      ["loss:10000:0", -5, 11000],
      ["loss:10000:1", -40, 14000],
      ["none:10000:0", 0, 13000],
      ["none:10000:1", 0, 17000],
      ["gain:10000:0", 10, 12000],
      ["gain:10000:1", 30, 18000],
      ["gain:10000:2", 50, 15000],
      ["gain:20000:0", 500, 22000],
      ["gain:20000:1", 500, 26000],
    ]);
    // A pure function of the year's dots: the order they come in changes nothing
    expect(ids([...dots].reverse())).toEqual(ids(dots));
    // The next year: the k-th gain of the band out from £0 is the k-th again,
    // and the fourth, which only that year has, fades in
    expect(ids([at("gain", 80, 19000), at("gain", 20, 11000), at("gain", 60, 16000), at("gain", 40, 13000)])).toEqual([
      ["gain:10000:0", 20, 11000],
      ["gain:10000:1", 40, 13000],
      ["gain:10000:2", 60, 16000],
      ["gain:10000:3", 80, 19000],
    ]);
    expect(identifyDots([])).toEqual([]);
  });

  it("matches the k-th dot of a colour in a band from one year to the next, within the band", () => {
    const [first, second] = [view(["a"], 2027), view(["a"], 2028)];
    const byId = (shown) => new Map(shown.dots.map((dot) => [dot.id, dot]));
    const [before, after] = [byId(first), byId(second)];
    // One identity per dot in each year
    expect([before.size, after.size]).toEqual([SCATTER_DOTS, SCATTER_DOTS]);
    const shared = [...before.keys()].filter((id) => after.has(id));
    // The same identity is the same colour in the same income band, so a dot
    // keeps its colour and moves at most across its band
    for (const id of shared) {
      const [was, now] = [before.get(id), after.get(id)];
      expect([now.cell.kind, now.cell.income]).toEqual([was.cell.kind, was.cell.income]);
      expect(Math.abs(now.income - was.income)).toBeLessThan(bins.incomeWidth);
    }
    // As many dots as the colour has in the band in both years move; the
    // rest (the losses and the open-ended band's gains of 2027, the extra
    // no-change dots of 2028) fade out or in
    const count = (shown, kind, income) => shown.dots.filter((dot) => dot.cell.kind === kind && dot.cell.income === income).length;
    const both = (kind, income) => Math.min(count(first, kind, income), count(second, kind, income));
    expect(shared).toHaveLength(both("none", 0) + both("gain", 10000));
    expect(shared.some((id) => id.startsWith("loss:"))).toBe(false);
    // Each group's ranks count out from £0
    const gains = second.dots.filter((dot) => dot.cell.kind === "gain");
    expect(gains.map((dot) => dot.rank)).toEqual(gains.map((_, rank) => rank));
    expect(gains.map((dot) => dot.change)).toEqual([...gains.map((dot) => dot.change)].sort((a, b) => a - b));
  });

  it("draws the groups in panelDots' order, in one order for every year, so shared dots keep their order", () => {
    const [first, second] = [view(["a"], 2027), view(["a"], 2028)];
    expect([...first.dots].sort(drawingOrder)).toEqual(first.dots);
    // The groups (a colour in a band) in panelDots' own order
    const groups = (dots) => dots.map((dot) => `${dot.cell.kind}:${dot.cell.income}`).filter((group, i, all) => group !== all[i - 1]);
    expect(groups(first.dots)).toEqual(groups(panelDots(first.cells, bins)));
    expect(groups(first.dots)).toEqual(["none:0", "gain:10000", "loss:20000", "gain:50000"]);
    // The dots both years draw come in the same order in each, and the last
    // year's leaving dots merge in without moving them
    const inBoth = new Set(second.dots.map((dot) => dot.id).filter((id) => first.dots.some((dot) => dot.id === id)));
    const order = (dots) => dots.map((dot) => dot.id).filter((id) => inBoth.has(id));
    expect(order(second.dots)).toEqual(order(first.dots));
    const leaving = first.dots.filter((dot) => !second.dots.some((each) => each.id === dot.id));
    expect(order([...second.dots, ...leaving].sort(drawingOrder))).toEqual(order(first.dots));
  });
});

describe("the axes", () => {
  const at = (...changes) => changes.map((change) => ({ change, edge: null }));

  it("fits the change axis to the dots on each side of £0, on round steps", () => {
    expect(fitChangeAxis(at(-40, 120, 310), bins)).toEqual({
      domain: [-100, 400],
      ticks: [-100, 0, 100, 200, 300, 400],
      capped: { low: false, high: false },
    });
    // A side with no dots gets half a step of room
    expect(fitChangeAxis(at(0, 0), bins)).toEqual({ domain: [-5, 5], ticks: [0], capped: { low: false, high: false } });
    expect(fitChangeAxis(at(12, 30), bins).domain).toEqual([-5, 40]);
    expect(fitChangeAxis(at(0, 2400), readBins({ ...BINS, change_edges: [-5000, -1, 1, 5000] })).ticks.map(changeTick)).toEqual([
      "£0",
      "£1k",
      "£2k",
      "£3k",
    ]);
  });

  it("never runs the change axis past the bins' outer edges", () => {
    expect(changeLimits(bins)).toEqual([-500, 500]);
    const axis = fitChangeAxis(at(-4000, 3000), bins);
    expect(axis.domain).toEqual([-500, 500]);
    expect(axis.ticks).toEqual([-500, -250, 0, 250, 500]);
    expect(axis.capped).toEqual({ low: true, high: true });
    // An open-ended band's dots alone take their side to its edge
    const open = fitChangeAxis([{ change: 500, edge: "upper" }], bins);
    expect(open.domain).toEqual([-50, 500]);
    expect(open.capped).toEqual({ low: false, high: true });
  });

  it("stops a side short when a few far dots would squash the rest", () => {
    // 29 gains of £10 to £38 and one of £400
    const gains = [...Array.from({ length: 29 }, (_, i) => 10 + i), 400];
    const axis = fitChangeAxis(at(...gains), bins);
    expect(axis.domain).toEqual([-5, 40]);
    expect(axis.capped.high).toBe(true);
    // Too few dots to call any of them far: all are shown
    expect(fitChangeAxis(at(10, 20, 400), bins).domain[1]).toBe(500);
  });

  it("draws a dot beyond the axis, or in an open-ended band, at the edge it lies past", () => {
    const placed = clampToAxis(
      [
        { key: "in", change: 20, edge: null },
        { key: "far", change: 400, edge: null },
        { key: "low", change: -90, edge: null },
        { key: "more", change: 500, edge: "upper" },
        { key: "less", change: -500, edge: "lower" },
      ],
      [-50, 40],
    );
    expect(placed.map((dot) => [dot.key, dot.change, dot.clamped])).toEqual([
      ["in", 20, undefined],
      ["far", 40, "high"],
      ["low", -50, "low"],
      ["more", 40, "high"],
      ["less", -50, "low"],
    ]);
  });

  it("fits one change axis across the years of a run", () => {
    const first = placeCells(CLOUD, bins);
    const second = placeCells([row("a", 2028, 0, -500, -100, 500), row("a", 2028, 0, -1, 1, 500)], bins);
    expect(fitChangeAxis(panelDots(second, bins), bins).domain).toEqual([-500, 50]);
    expect(fitChangeAxisAcrossYears([first, second], bins)).toEqual({
      domain: [-500, 500],
      ticks: [-500, -250, 0, 250, 500],
      capped: { low: false, high: true },
    });
  });

  it("runs the income axis in £ to one band past the open-ended band's edge", () => {
    const axis = incomeAxis(bins, []);
    expect(axis.domain).toEqual([0, 60000]);
    expect(axis.ticks).toEqual([0, 10000, 20000, 30000, 40000, 50000]);
    // In £ thousands, as the axis title says
    expect(axis.ticks.map((t) => incomeTick(t, bins))).toEqual(["0", "10", "20", "30", "40", "50+"]);
    // A wider range takes a rounder step
    const wide = readBins({ ...BINS, income_width: 5000, income_max: 150000 });
    expect(incomeAxis(wide, []).ticks).toEqual([0, 25000, 50000, 75000, 100000, 125000, 150000]);
  });

  it("writes a change tick in pounds, with a true minus", () => {
    expect([-2500, -500, 0, 250, 1000].map(changeTick)).toEqual(["−£2.5k", "−£500", "£0", "£250", "£1k"]);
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
