import { beforeEach, describe, expect, it } from "vitest";
import { divergingAxis, tickDecimals } from "../../utils/chartTheme";
import { formatPoints, isPackageRow, povertyPoints, shareInPoverty } from "./povertyData";
import { POVERTY_GROUP_PARAM, groupOf, readGroup, resolveGroup, writeGroup } from "./povertyGroup";

describe("a change in the poverty rate, in words", () => {
  it("takes its sign from the figure shown, so a small change never reads −0.0", () => {
    expect(formatPoints(-0.04)).toBe("0.0 points");
    expect(formatPoints(0.04)).toBe("0.0 points");
    expect(formatPoints(-0.06)).toBe("−0.1 points");
    expect(formatPoints(0.4)).toBe("+0.4 points");
    expect(formatPoints(null)).toBe("withheld");
  });

  it("gives the axis the decimals at which every tick is exact, on the axis the card draws", () => {
    // A fall of about a tenth of a point: the axis steps by 0.025
    const small = divergingAxis([0, -0.1]).ticks;
    expect(small).toContain(-0.025);
    expect(tickDecimals(small, 1, 3)).toBe(3);
    // A fall of about one point: steps of 0.25, which one decimal would round to −1.3, −0.8, −0.3
    const one = divergingAxis([0, -1.1]).ticks;
    expect(one).toContain(-0.25);
    expect(tickDecimals(one, 1, 3)).toBe(2);
    expect(tickDecimals([-1, -0.5, 0, 0.5], 1, 3)).toBe(1);
    expect(tickDecimals([-12.5, -10, -7.5, -5, -2.5, 0], 0, 2)).toBe(1);
  });
});

// Synthetic rows, not results: one year, after housing costs, the package and one policy for each group
const YEARS = [
  { year: 2027, label: "2027-28" },
  { year: 2028, label: "2028-29" },
];
const row = (group, measure_id, baseline_rate, reform_rate, change_count) => ({
  measure_id,
  year: 2027,
  group,
  basis: "ahc",
  baseline_rate,
  reform_rate,
  change_count,
  survey_households: "30+",
});
const FOUR = [
  row("children", "a", 0.25, 0.249, null),
  row("children", "package", 0.25, 0.24, -2000),
  row("all", "a", 0.2, 0.199, null),
  row("all", "package", 0.2, 0.195, -5000),
  row("working_age", "package", 0.2, 0.196, -2500),
  row("pensioners", "package", 0.15, 0.149, -500),
];

describe("the people a poverty figure is about", () => {
  it("reads the package's row of the group asked for, and counts that group's people", () => {
    const point = (group) => povertyPoints(FOUR, YEARS, "ahc", group)[0];
    expect(point("all")).toMatchObject({ group: "all", change: -0.5, baseline: 0.2, reform: 0.195, count: -5000, withheld: false });
    expect(point("children")).toMatchObject({ group: "children", change: -1, count: -2000 });
    expect(point("working_age")).toMatchObject({ group: "working_age", change: -0.4, count: -2500 });
    expect(point("pensioners")).toMatchObject({ group: "pensioners", change: -0.1, count: -500 });
    // A year with no row for the group is missing, not another group's
    expect(povertyPoints(FOUR, YEARS, "ahc", "all")[1]).toMatchObject({ group: "all", missing: true, change: null });
    expect(povertyPoints(FOUR, YEARS, "bhc", "all")[0].missing).toBe(true);
  });

  it("reads all people by default, and children in a file with children's rows only", () => {
    expect(povertyPoints(FOUR, YEARS, "ahc")[0]).toMatchObject({ group: "all", count: -5000 });
    const childrenOnly = FOUR.filter((r) => r.group === "children");
    expect(povertyPoints(childrenOnly, YEARS, "ahc")[0]).toMatchObject({ group: "children", count: -2000 });
    // A file from before each policy's own rows: no measure_id, still the package's
    const older = childrenOnly.filter((r) => r.measure_id === "package").map(({ measure_id: _id, ...rest }) => rest);
    expect(older.every(isPackageRow)).toBe(true);
    expect(isPackageRow(FOUR[0])).toBe(false);
    expect(povertyPoints(older, YEARS, "ahc")[0]).toMatchObject({ group: "children", change: -1 });
  });

  it("names each group in a sentence, a label and a title", () => {
    expect(shareInPoverty("all", "ahc")).toBe("the share of people in relative poverty after housing costs");
    expect(shareInPoverty("working_age", "bhc")).toBe("the share of working-age adults in relative poverty before housing costs");
    expect(["all", "children", "working_age", "pensioners"].map((g) => groupOf(g).among)).toEqual([
      "",
      " among children",
      " among working-age adults",
      " among pensioners",
    ]);
    expect(["all", "children", "working_age", "pensioners"].map((g) => groupOf(g).Who)).toEqual(["People", "Children", "Working-age adults", "Pensioners"]);
    // A group the page does not know reads as all people, and is never offered
    expect(groupOf("someone").value).toBe("all");
    expect(resolveGroup(FOUR, "someone")).toBe("all");
  });
});

describe("the group in the address", () => {
  beforeEach(() => window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty"));

  it("reads ?people= when it names a group, and nothing otherwise", () => {
    expect(POVERTY_GROUP_PARAM).toBe("people");
    expect(readGroup()).toBeNull();
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=working_age");
    expect(readGroup()).toBe("working_age");
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&people=everyone");
    expect(readGroup()).toBeNull();
  });

  it("keeps a group that is not all people, beside the address's other choices", () => {
    window.history.replaceState(null, "", "/?tab=dashboard&sub=poverty&poverty=bhc#poverty");
    writeGroup("pensioners");
    expect(window.location.search).toBe("?tab=dashboard&sub=poverty&poverty=bhc&people=pensioners");
    expect(window.location.hash).toBe("#poverty");
    writeGroup("children");
    expect(window.location.search).toBe("?tab=dashboard&sub=poverty&poverty=bhc&people=children");
    writeGroup("all");
    expect(window.location.search).toBe("?tab=dashboard&sub=poverty&poverty=bhc");
  });
});
