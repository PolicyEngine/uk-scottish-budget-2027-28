import { describe, expect, it } from "vitest";
import {
  AGE_BANDS,
  ALL_BAND,
  ageCsv,
  ageHasEffect,
  agePoints,
  ageSentence,
  ageState,
  agedLabel,
  cellFigure,
  figureText,
  groupFigure,
  groupSubject,
  hasAgeFigures,
  isPartial,
  leftOutBands,
  leftOutBandsText,
  listWords,
  noAgeFiguresNote,
  policyCsv,
  policyRows,
  policySentence,
  poundTickFormat,
  poundsText,
  signedPounds,
  trendCsv,
  trendLeftOutText,
  trendNoFiguresNote,
  trendPoints,
  trendSentence,
  trendWithheldText,
  withAgeFigures,
  withoutAgeFigures,
} from "./ageData";

// Synthetic rows in the contract's shape ({measure_id, year, age_band,
// avg_change_gbp, survey_households, withheld?}): illustrative values, not
// model figures.
const REASON = "fewer than 3 survey households";
const BAND_KEYS = [...AGE_BANDS.map((band) => band.key), ALL_BAND];
const cell = (measure_id, year, age_band, avg_change_gbp) => ({ measure_id, year, age_band, avg_change_gbp, survey_households: "30+" });
const held = (measure_id, year, age_band) => ({ measure_id, year, age_band, avg_change_gbp: null, survey_households: null, withheld: REASON });
/** A measure's rows for a year: `values` in the bands' order, then all ages; null is a withheld cell. */
const measureRows = (id, year, values) => BAND_KEYS.map((band, i) => (values[i] === null ? held(id, year, band) : cell(id, year, band, values[i])));

const TAX = { id: "tax", seriesKey: "measure:tax", name: "Tax change", label: "Tax change" };
const PAYMENT = { id: "payment", seriesKey: "measure:payment", name: "Payment raised", label: "Payment raised" };
const NARROW = { id: "narrow", seriesKey: "measure:narrow", name: "Narrow relief", label: "Narrow relief" };
const LATE = { id: "late", seriesKey: "measure:late", name: "Later measure", label: "Later measure" };
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const ROWS = [
  ...measureRows("tax", 2027, [-20, -10, -60, -80, -70, -30, -50]),
  ...measureRows("tax", 2028, [-30, -15, -90, -120, -105, -45, -75]),
  ...measureRows("payment", 2027, [120, 40, 90, 60, 5, 2, 50]),
  ...measureRows("payment", 2028, [130, 45, 95, 65, 6, 2, 55]),
  // Withheld for 16 to 24 and 65 and over in 2027-28
  ...measureRows("narrow", 2027, [3, null, 3, 3, 3, null, 1.5]),
  ...measureRows("narrow", 2028, [4, 4, 4, 4, 4, 4, 2]),
  // No rows before it starts
  ...measureRows("late", 2028, [6, 6, 6, 6, 6, 6, 6]),
];

describe("the table's state", () => {
  it("is absent without the table, pending when empty, ready with rows", () => {
    expect(ageState(undefined)).toBe("absent");
    expect(ageState(null)).toBe("absent");
    expect(ageState([])).toBe("pending");
    expect(ageState(ROWS)).toBe("ready");
  });

  it("knows which years and which selected policies have figures by age", () => {
    expect(hasAgeFigures(ROWS, 2027)).toBe(true);
    expect(hasAgeFigures(ROWS, 2031)).toBe(false);
    expect(withAgeFigures(ROWS, [TAX, LATE], 2027)).toEqual([TAX]);
    expect(withoutAgeFigures(ROWS, [TAX, LATE], 2027)).toEqual([LATE]);
    expect(withoutAgeFigures(ROWS, [TAX, LATE], 2028)).toEqual([]);
  });

  it("names the policies with no figures by age, as the council map names its own", () => {
    expect(noAgeFiguresNote([], "2027-28")).toBeNull();
    expect(noAgeFiguresNote([LATE], "2027-28")).toBe("Leaves out Later measure, which has no figures by age for 2027-28.");
    expect(noAgeFiguresNote([LATE, NARROW], "2027-28")).toBe("Leaves out Later measure and Narrow relief, which have no figures by age for 2027-28.");
  });

  it("never adds a run of every measure together to a selection", () => {
    const rows = [...ROWS, cell("package", 2027, "16-24", 999)];
    expect(cellFigure(rows, "package", 2027, "16-24")).toEqual({ value: null, withheld: false, missing: true });
    expect(hasAgeFigures([cell("package", 2030, "16-24", 1)], 2030)).toBe(false);
  });
});

describe("a group's figure", () => {
  it("reads a cell as a value, as withheld, or as missing", () => {
    expect(cellFigure(ROWS, "tax", 2027, "16-24")).toEqual({ value: -10, withheld: false, missing: false });
    expect(cellFigure(ROWS, "narrow", 2027, "16-24")).toEqual({ value: null, withheld: true, missing: false });
    expect(cellFigure(ROWS, "late", 2027, "16-24")).toEqual({ value: null, withheld: false, missing: true });
    // A row marked withheld never gives its value, whatever the row holds
    expect(cellFigure([{ ...cell("x", 2027, "all", 7), withheld: REASON }], "x", 2027, "all").value).toBeNull();
  });

  it("adds the selected policies' own cells, and keeps the years apart", () => {
    expect(groupFigure(ROWS, [TAX, PAYMENT], 2027, "16-24")).toMatchObject({ netChange: 30, withheld: false, leftOut: [], missing: false });
    expect(groupFigure(ROWS, [TAX, PAYMENT], 2028, "16-24").netChange).toBe(30);
    expect(groupFigure(ROWS, [TAX, PAYMENT], 2027, ALL_BAND).netChange).toBe(0);
  });

  it("leaves a withheld cell out of the net and names it; with no figure left, the group is withheld", () => {
    const some = groupFigure(ROWS, [TAX, PAYMENT, NARROW], 2027, "16-24");
    expect(some).toMatchObject({ netChange: 30, withheld: false, leftOut: ["measure:narrow"] });
    expect(some.parts["measure:narrow"]).toBeNull();
    const alone = groupFigure(ROWS, [NARROW], 2027, "16-24");
    expect(alone).toMatchObject({ netChange: null, withheld: true, leftOut: ["measure:narrow"] });
  });

  it("a policy with no rows for the year adds nothing and is not called withheld", () => {
    expect(groupFigure(ROWS, [TAX, LATE], 2027, "16-24")).toMatchObject({ netChange: -10, leftOut: [], withheld: false });
    expect(groupFigure(ROWS, [LATE], 2027, "16-24")).toMatchObject({ netChange: null, withheld: false, missing: true });
  });
});

describe("average change by age", () => {
  const measures = [TAX, PAYMENT, NARROW];
  const points = agePoints(ROWS, measures, 2027);

  it("has one point per band, youngest first, never all ages", () => {
    expect(points.map((point) => point.band)).toEqual(["0-15", "16-24", "25-34", "35-49", "50-64", "65+"]);
    expect(points[0]).toMatchObject({ "measure:tax": -20, "measure:payment": 120, "measure:narrow": 3, netChange: 103, withheld: false, leftOut: [] });
  });

  it("leaves a withheld policy out of its band, marks the band partial and names the policy", () => {
    expect(points[1]).toMatchObject({ netChange: 30, withheld: false, leftOut: ["measure:narrow"] });
    expect(points[1]["measure:narrow"]).toBeNull();
    expect(isPartial(points[1])).toBe(true);
    expect(isPartial(points[0])).toBe(false);
    const blocks = leftOutBands(points, measures);
    expect(blocks).toEqual([{ measure: NARROW, bands: ["16 to 24", "65 and over"] }]);
    expect(leftOutBandsText(blocks)).toBe("Narrow relief for the age groups 16 to 24 and 65 and over");
  });

  it("withholds a band when the only selected policy is withheld there", () => {
    const alone = agePoints(ROWS, [NARROW], 2027);
    expect(alone[1]).toMatchObject({ netChange: null, withheld: true });
    expect(isPartial(alone[1])).toBe(false);
    expect(leftOutBands(alone, [NARROW])).toEqual([]);
  });

  it("counts a withheld cell as an effect, and all zeros as none", () => {
    expect(ageHasEffect(ROWS, "narrow", 2027)).toBe(true);
    expect(ageHasEffect(ROWS, "late", 2027)).toBe(false);
    expect(ageHasEffect(measureRows("zero", 2027, [0, 0, 0, 0, 0, 0, 0]), "zero", 2027)).toBe(false);
  });

  it("writes one sentence from the two ends, and none when an end is withheld", () => {
    expect(ageSentence(agePoints(ROWS, [TAX, PAYMENT], 2027))).toBe(
      "On average, household income rises by about £100 a year for under-16s and falls by about £28 a year for people aged 65 and over.",
    );
    // 65 and over has no figure at all: never put into words
    expect(ageSentence(agePoints(ROWS, [NARROW], 2027))).toBeNull();
    // Both ends shown, a withheld figure left out of one of them: said
    expect(ageSentence(points)).toMatch(/for under-16s and falls by about £28 a year for people aged 65 and over\. This leaves out withheld figures\.$/);
    expect(ageSentence(agePoints(measureRows("zero", 2027, [0.2, 5, 5, 5, 5, -0.3, 1]), [{ id: "zero", seriesKey: "measure:zero" }], 2027))).toBe(
      "On average, household income barely changes for under-16s or for people aged 65 and over.",
    );
  });

  it("writes withheld in the CSV, never a blank or 0, and says the net adds the figures shown", () => {
    const csv = ageCsv(points, measures, { year: 2027, notes: ["Leaves out Later measure, which has no figures by age for 2027-28."] });
    const lines = csv.split("\r\n");
    expect(lines[0]).toContain("# Average change by age, 2027-28");
    expect(lines[2]).toBe("Age group,Tax change,Payment raised,Narrow relief,\"Net change, figures shown\"");
    expect(lines.find((line) => line.startsWith("Under 16,"))).toBe("Under 16,-20,120,3,103");
    expect(lines.find((line) => line.startsWith("16 to 24,"))).toBe("16 to 24,-10,40,withheld,30");
    expect(csv).toContain("# A withheld figure is left out of its age group's net change");
    expect(csv).toContain("# Leaves out Later measure, which has no figures by age for 2027-28.");
    const alone = ageCsv(agePoints(ROWS, [NARROW], 2027), [NARROW], { year: 2027 });
    expect(alone).toMatch(/^16 to 24,withheld,withheld$/m);
    expect(alone.split("\r\n")[2]).toBe("Age group,Narrow relief,Net change");
    for (const line of lines.slice(3, 9)) expect(line).not.toMatch(/,,|,$/);
  });
});

describe("change by year", () => {
  it("has the band's net change beside everyone's for each policy year", () => {
    const points = trendPoints(ROWS, [TAX, PAYMENT], YEARS, "16-24");
    expect(points).toEqual([
      { year: 2027, label: "2027-28", missing: false, group: 30, all: 0, groupWithheld: false, allWithheld: false, groupLeftOut: [], allLeftOut: [] },
      { year: 2028, label: "2028-29", missing: false, group: 30, all: -20, groupWithheld: false, allWithheld: false, groupLeftOut: [], allLeftOut: [] },
    ]);
  });

  it("reads the years from the list given, and marks one the table does not cover", () => {
    const five = [...YEARS, { year: 2029, label: "2029-30" }];
    const points = trendPoints(ROWS, [TAX], five, "65+");
    expect(points.map((point) => point.missing)).toEqual([false, false, true]);
    expect(points[2]).toMatchObject({ group: null, all: null, groupWithheld: false });
  });

  it("leaves a withheld policy out of the band's net and names it; alone, the bar is withheld", () => {
    const measures = [TAX, PAYMENT, NARROW];
    const points = trendPoints(ROWS, measures, YEARS, "16-24");
    expect(points[0]).toMatchObject({ group: 30, groupLeftOut: ["measure:narrow"], all: 1.5, allLeftOut: [] });
    expect(points[1]).toMatchObject({ group: 34, groupLeftOut: [] });
    expect(trendLeftOutText(points, measures, "16-24")).toBe("Narrow relief for 16 to 24 in 2027-28");
    expect(trendWithheldText(points, "16-24")).toBe("");
    const alone = trendPoints(ROWS, [NARROW], YEARS, "16-24");
    expect(alone[0]).toMatchObject({ group: null, groupWithheld: true, groupLeftOut: [], all: 1.5 });
    expect(trendWithheldText(alone, "16-24")).toBe("16 to 24 in 2027-28");
    expect(trendLeftOutText(alone, [NARROW], "16-24")).toBe("");
  });

  it("names a policy with no rows in a year the table covers", () => {
    expect(trendNoFiguresNote(ROWS, [TAX, LATE], YEARS)).toBe("Leaves out Later measure, which has no figures by age for 2027-28.");
    expect(trendNoFiguresNote(ROWS, [TAX], YEARS)).toBeNull();
  });

  it("writes one sentence from the first and last year, and none when an end is withheld", () => {
    expect(trendSentence(trendPoints(ROWS, [TAX], YEARS, "35-49"), "35-49")).toBe(
      "On average, household income falls by about £80 a year for people aged 35 to 49 in 2027-28 and by about £120 in 2028-29.",
    );
    expect(trendSentence(trendPoints(ROWS, [TAX, PAYMENT], YEARS, "16-24"), "16-24")).toBe(
      "On average, household income rises by about £30 a year for people aged 16 to 24 in both 2027-28 and 2028-29.",
    );
    expect(trendSentence(trendPoints(ROWS, [TAX], [YEARS[0]], "0-15"), "0-15")).toBe(
      "On average, household income falls by about £20 a year for under-16s in 2027-28.",
    );
    expect(trendSentence(trendPoints(ROWS, [NARROW], YEARS, "16-24"), "16-24")).toBeNull();
    expect(trendSentence(trendPoints(ROWS, [TAX, PAYMENT, NARROW], YEARS, "16-24"), "16-24")).toMatch(/This leaves out withheld figures\.$/);
    expect(trendSentence(trendPoints([], [TAX], YEARS, "16-24"), "16-24")).toBeNull();
  });

  it("writes withheld in the CSV and names what a net leaves out", () => {
    const measures = [TAX, PAYMENT, NARROW];
    const csv = trendCsv(trendPoints(ROWS, measures, YEARS, "16-24"), measures, { band: "16-24" });
    const lines = csv.split("\r\n");
    expect(lines[2]).toBe('Year,"16 to 24, figures shown","All ages, figures shown","Left out of 16 to 24, as withheld","Left out of all ages, as withheld"');
    expect(lines[3]).toBe("2027-28,30,1.5,Narrow relief,");
    expect(lines[4]).toBe("2028-29,34,-18,,");
    const alone = trendCsv(trendPoints(ROWS, [NARROW], YEARS, "65+"), [NARROW], { band: "65+" });
    expect(alone.split("\r\n")[2]).toBe("Year,65 and over,All ages");
    expect(alone).toMatch(/^2027-28,withheld,1\.5$/m);
    expect(alone).toContain("# withheld: the figure rests on too few survey households to publish");
  });
});

describe("effect of each policy", () => {
  it("has a row per policy with rows for the year, largest effect first", () => {
    const rows = policyRows(ROWS, [TAX, PAYMENT, NARROW, LATE], 2027, "16-24", "65+");
    expect(rows.map((row) => row.id)).toEqual(["payment", "tax", "narrow"]);
    expect(rows[0]).toMatchObject({ name: "Payment raised", a: { value: 40 }, b: { value: 2 }, size: 40 });
    // Tax is ranked by its larger figure, the loss of 30 for 65 and over
    expect(rows[1].size).toBe(30);
  });

  it("puts a policy with no figure to show last, whatever its order, and reads its figures as withheld", () => {
    const rows = policyRows(ROWS, [NARROW, TAX], 2027, "16-24", "65+");
    expect(rows.map((row) => row.id)).toEqual(["tax", "narrow"]);
    expect(rows[1]).toMatchObject({ a: { withheld: true }, b: { withheld: true }, size: -1 });
    expect(figureText(rows[1].a)).toBe("withheld");
    // One group withheld: ranked by the figure shown alone
    const mixed = policyRows(ROWS, [NARROW, TAX], 2027, "16-24", "0-15");
    expect(mixed.find((row) => row.id === "narrow")).toMatchObject({ a: { withheld: true }, b: { value: 3 }, size: 3 });
  });

  it("follows the two groups chosen, all ages among them", () => {
    const rows = policyRows(ROWS, [TAX, PAYMENT], 2028, "0-15", ALL_BAND);
    expect(rows.map((row) => [row.id, row.a.value, row.b.value])).toEqual([
      ["payment", 130, 55],
      ["tax", -30, -75],
    ]);
  });

  it("writes one sentence on the largest figure shown, never a withheld one", () => {
    expect(policySentence(policyRows(ROWS, [TAX, PAYMENT], 2027, "16-24", "65+"), "16-24", "65+")).toBe(
      "Payment raised has the largest effect: a gain of about £40 a year for people aged 16 to 24 and a gain of about £2 a year for people aged 65 and over.",
    );
    expect(policySentence(policyRows(ROWS, [TAX], 2027, "16-24", "65+"), "16-24", "65+")).toBe(
      "Tax change: a loss of about £10 a year for people aged 16 to 24 and a loss of about £30 a year for people aged 65 and over.",
    );
    // A withheld figure in the rows: the largest of the figures shown
    expect(policySentence(policyRows(ROWS, [TAX, NARROW], 2027, "16-24", "65+"), "16-24", "65+")).toMatch(/^Tax change has the largest effect of the figures shown: /);
    // The only policy is withheld for both groups: nothing to say
    expect(policySentence(policyRows(ROWS, [NARROW], 2027, "16-24", "65+"), "16-24", "65+")).toBeNull();
    // One group withheld: only the group with a figure is put into words
    expect(policySentence(policyRows(ROWS, [NARROW], 2027, "16-24", "0-15"), "16-24", "0-15")).toBe("Narrow relief: a gain of about £3 a year for under-16s.");
    expect(policySentence([], "16-24", "65+")).toBeNull();
  });

  it("writes withheld in the CSV, never a blank or 0", () => {
    const csv = policyCsv(policyRows(ROWS, [TAX, PAYMENT, NARROW], 2027, "16-24", "65+"), { year: 2027, bandA: "16-24", bandB: "65+" });
    const lines = csv.split("\r\n");
    expect(lines[0]).toContain("# Effect of each policy by age group, 2027-28");
    expect(lines[2]).toBe("Policy,16 to 24,65 and over");
    expect(lines.slice(3, 6)).toEqual(["Payment raised,40,2", "Tax change,-10,-30", "Narrow relief,withheld,withheld"]);
    expect(csv).toContain("# withheld: the figure rests on too few survey households to publish");
  });
});

describe("words and money", () => {
  it("names the groups", () => {
    expect(agedLabel("0-15")).toBe("Aged under 16");
    expect(agedLabel("65+")).toBe("Aged 65 and over");
    expect(agedLabel(ALL_BAND)).toBe("All ages");
    expect(groupSubject("16-24")).toBe("people aged 16 to 24");
    expect(groupSubject(ALL_BAND)).toBe("people of all ages");
    expect(listWords(["a"])).toBe("a");
    expect(listWords(["a", "b", "c"])).toBe("a, b and c");
  });

  it("writes pence under £10, whole pounds from there, and no sign on a zero", () => {
    expect(poundsText(3.2)).toBe("£3.20");
    expect(poundsText(-1240.4)).toBe("£1,240");
    expect(poundsText(9.996)).toBe("£10");
    expect(signedPounds(-14)).toBe("−£14");
    expect(signedPounds(0.42)).toBe("+£0.42");
    expect(signedPounds(0.001)).toBe("£0");
    expect(signedPounds(0)).toBe("£0");
    expect(figureText({ value: null, withheld: false, missing: true })).toBe("no figure");
  });

  it("formats an axis's ticks in pounds, with the decimals they need", () => {
    expect([-50, 0, 50].map(poundTickFormat([-50, 0, 50]))).toEqual(["−£50", "£0", "£50"]);
    expect([0, 0.5, 1].map(poundTickFormat([0, 0.5, 1]))).toEqual(["£0.0", "£0.5", "£1.0"]);
  });
});
