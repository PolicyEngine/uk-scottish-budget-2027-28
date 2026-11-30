import { describe, expect, it } from "vitest";
import results from "../../public/data/results.json";
import { silhouetteBars } from "../components/landing/LandingBackdrop";
import { MEASURE_RAMPS, measureRamp } from "./chartTheme";
import { legendMembership, noFigureReason } from "./legendMembership";
import { buildMeasureCatalogue, directionOf, publishedSize } from "./measureCatalogue";
import { measureCategoryOf } from "./measureCategory";

// Synthetic measures: the values only order them
const fig = (year, value_bn, extra = {}) => ({ year, label: `${year}`, value_bn, survey_households: value_bn === null ? null : "30+", ...extra });
const M = (id, figures, extra = {}) => ({ id, name: id.toUpperCase(), description: id, topic: "income_tax", budgetary_impact: figures, ...extra });

describe("measure catalogue", () => {
  const rows = [
    M("small_cost", [fig(2027, -0.1)]),
    M("ledger", null, { status: "ledger" }),
    M("big_raise", [fig(2027, 0.5), fig(2028, 0.6)]),
    M("big_cost", [fig(2027, -0.9)]),
    M("small_raise", [fig(2027, 0.2)]),
    M("withheld_cost", [fig(2027, null, { withheld: "fewer than 3 survey households" }), fig(2028, -0.05)]),
  ];
  const catalogue = buildMeasureCatalogue(rows);

  it("orders measures as the Autumn Budget dashboard does: revenue, then cost, then no figures, largest first", () => {
    expect(catalogue.measures.map((m) => m.id)).toEqual([
      "big_raise",
      "small_raise",
      "big_cost",
      "small_cost",
      "withheld_cost",
      "ledger",
    ]);
    expect(catalogue.displayable.map((m) => m.id)).not.toContain("ledger");
  });

  it("colours each direction from its ramp, largest darkest, and grey for no figures", () => {
    const byId = catalogue.byId;
    expect(byId.get("big_raise").color).toBe(measureRamp("revenue", 2)[0]);
    expect(byId.get("small_raise").color).toBe(measureRamp("revenue", 2)[1]);
    expect(byId.get("big_cost").color).toBe(measureRamp("cost", 3)[0]);
    expect(byId.get("ledger").color).toBe(MEASURE_RAMPS.neutral);
    expect(catalogue.policyColors[byId.get("big_cost").seriesKey]).toBe(byId.get("big_cost").color);
    expect(catalogue.revenueRaisingNames.has("measure:big_raise")).toBe(true);
    expect(catalogue.bySeriesKey.get("measure:small_cost").id).toBe("small_cost");
  });

  it("counts a withheld figure as nothing, so no order or colour depends on it", () => {
    const withheld = rows.find((m) => m.id === "withheld_cost");
    expect(publishedSize(withheld)).toBeCloseTo(0.05);
    expect(directionOf(withheld)).toBe("cost");
    expect(directionOf(rows.find((m) => m.id === "ledger"))).toBe("neutral");
  });

  it("builds from the committed results.json: every measure, the charted ones displayable", () => {
    const real = buildMeasureCatalogue(results.measures);
    expect(real.measures).toHaveLength(results.measures.length);
    expect(real.displayable.map((m) => m.id).sort()).toEqual(
      results.measures.filter((m) => Array.isArray(m.budgetary_impact)).map((m) => m.id).sort(),
    );
    for (const m of real.measures) expect(measureCategoryOf(m).label).toBeTruthy();
  });

  it("greys out a measure with no figure in the year, with the reason", () => {
    const later = M("later", [fig(2028, -0.1)], { first_year: 2028 });
    const cat = buildMeasureCatalogue([later, ...rows]);
    const members = legendMembership(
      cat,
      ["later", "withheld_cost", "big_cost"],
      (id) => cat.byId.get(id).budgetary_impact.some((f) => f.year === 2027 && f.value_bn),
      (id) => noFigureReason(cat.byId.get(id), 2027),
    );
    const reason = Object.fromEntries(members.map((m) => [m.id, m.reason]));
    expect(reason).toEqual({ big_cost: null, later: "from 2028-29", withheld_cost: "withheld" });
  });

  it("draws the landing backdrop from the page's own figures, a withheld one as no bar", () => {
    const bars = silhouetteBars(catalogue.displayable, [2027, 2028]);
    const withheld = bars[catalogue.displayable.findIndex((m) => m.id === "withheld_cost")];
    expect(withheld.values).toEqual([0, -0.05]);
  });
});
