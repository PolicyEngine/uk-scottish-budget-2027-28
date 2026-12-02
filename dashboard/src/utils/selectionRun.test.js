import { describe, expect, it } from "vitest";
import {
  NONE_SELECTED_NOTICE,
  NO_FIGURES_NOTICE,
  NO_PACKAGE_NOTICE,
  ONE_OR_ALL_NOTICE,
  scoredMeasureIds,
  selectionRun,
} from "./selectionRun";

// Synthetic rows, not results: three scored policies and the package, two years each
const row = (measure_id, year, value) => ({ measure_id, year, value });
const TABLE = ["a", "b", "c", "package"].flatMap((id, i) => [row(id, 2027, i), row(id, 2028, i + 10)]);

describe("the rows a selection reads in a table that does not add up", () => {
  it("lists the policies with rows of their own, never the package", () => {
    expect(scoredMeasureIds(TABLE)).toEqual(["a", "b", "c"]);
    expect(scoredMeasureIds([])).toEqual([]);
    expect(scoredMeasureIds(undefined)).toEqual([]);
  });

  it("reads one selected policy's own rows", () => {
    const run = selectionRun(TABLE, ["b"]);
    expect(run.kind).toBe("measure");
    expect(run.measureId).toBe("b");
    expect(run.rows).toEqual([row("b", 2027, 1), row("b", 2028, 11)]);
    expect(run.notice).toBeNull();
  });

  it("reads the package's rows when every scored policy is selected, in any order", () => {
    const run = selectionRun(TABLE, ["c", "a", "b"]);
    expect(run.kind).toBe("package");
    expect(run.measureId).toBe("package");
    expect(run.rows).toEqual([row("package", 2027, 3), row("package", 2028, 13)]);
    expect(run.notice).toBeNull();
  });

  it("still reads the package when a policy the table does not score is selected beside them", () => {
    expect(selectionRun(TABLE, ["a", "b", "c", "unscored"]).kind).toBe("package");
  });

  it("reads no rows for some but not all policies, and says so, never a sum or the package", () => {
    for (const selected of [["a", "b"], ["a", "c"], ["a", "unscored"], ["b", "c", "unscored"]]) {
      const run = selectionRun(TABLE, selected);
      expect(run).toEqual({ kind: "none", measureId: null, rows: [], notice: ONE_OR_ALL_NOTICE });
    }
  });

  it("says a single selected policy has no figures when the table does not score it", () => {
    expect(selectionRun(TABLE, ["unscored"])).toEqual({ kind: "none", measureId: null, rows: [], notice: NO_FIGURES_NOTICE });
  });

  it("asks for a selection when none is made", () => {
    expect(selectionRun(TABLE, []).notice).toBe(NONE_SELECTED_NOTICE);
    expect(selectionRun(TABLE, undefined).notice).toBe(NONE_SELECTED_NOTICE);
  });

  it("counts a policy selected twice once", () => {
    expect(selectionRun(TABLE, ["a", "a"]).kind).toBe("measure");
    expect(selectionRun(TABLE, ["a", "a", "b"]).notice).toBe(ONE_OR_ALL_NOTICE);
  });

  it("reads a lone scored policy's own rows, not the package's", () => {
    const table = [row("a", 2027, 1), row("package", 2027, 2)];
    expect(selectionRun(table, ["a"])).toMatchObject({ kind: "measure", measureId: "a", rows: [row("a", 2027, 1)] });
  });

  it("takes the policies offered as the package's in a table with package rows only", () => {
    const table = [row("package", 2027, 2)];
    expect(selectionRun(table, ["a", "b"], { offered: ["a", "b"] })).toMatchObject({ kind: "package", rows: table });
    expect(selectionRun(table, ["a"], { offered: ["a", "b"] }).notice).toBe(NO_FIGURES_NOTICE);
    expect(selectionRun(table, ["a", "b"], { offered: ["a", "b", "c"] }).notice).toBe(ONE_OR_ALL_NOTICE);
    // Without the policies offered there is no telling what the package covers
    expect(selectionRun(table, ["a", "b"]).notice).toBe(ONE_OR_ALL_NOTICE);
  });

  it("does not ask for a scored policy the page does not offer", () => {
    // "c" has rows but is not in the Policies selector: a and b are everything that can be selected
    expect(selectionRun(TABLE, ["a", "b"], { offered: ["a", "b"] }).kind).toBe("package");
    expect(selectionRun(TABLE, ["a"], { offered: ["a", "b"] })).toMatchObject({ kind: "measure", measureId: "a" });
    // Offered and not scored changes nothing: every scored policy is still selected
    expect(selectionRun(TABLE, ["a", "b", "c", "d"], { offered: ["a", "b", "c", "d"] }).kind).toBe("package");
    expect(selectionRun(TABLE, ["a", "b", "d"], { offered: ["a", "b", "c", "d"] }).notice).toBe(ONE_OR_ALL_NOTICE);
  });

  it("says so when every policy is selected and the table has no package rows", () => {
    const table = [row("a", 2027, 1), row("b", 2027, 2)];
    expect(selectionRun(table, ["a", "b"]).notice).toBe(NO_PACKAGE_NOTICE);
    expect(selectionRun(table, ["a"]).kind).toBe("measure");
  });

  it("reads nothing from a table that is not there", () => {
    expect(selectionRun(undefined, ["a"])).toEqual({ kind: "none", measureId: null, rows: [], notice: NO_FIGURES_NOTICE });
    expect(selectionRun([], ["a", "b"]).notice).toBe(ONE_OR_ALL_NOTICE);
  });
});
