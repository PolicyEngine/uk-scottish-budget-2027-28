import { describe, expect, it } from "vitest";
import { DETAIL_KEYS, EXAMPLE, OLDER, without } from "../../test/householdResultFixture";
import { ABSENT, PENDING, READY, exampleStates } from "./exampleDetail";

const all = (state) => ({ byPolicy: state, programmes: state, sweep: state });

describe("an example's parts", () => {
  it("are ready when the row holds them", () => {
    expect(exampleStates(EXAMPLE, false)).toEqual(all(READY));
  });

  it("wait for the run on the pre-release file, whatever the row holds", () => {
    expect(exampleStates(EXAMPLE, true)).toEqual(all(PENDING));
    expect(exampleStates(without(EXAMPLE, DETAIL_KEYS), true)).toEqual(all(PENDING));
  });

  it("wait for the run where the row holds them as null", () => {
    const nulls = { ...EXAMPLE, ...Object.fromEntries(DETAIL_KEYS.map((key) => [key, null])) };
    expect(exampleStates(nulls, false)).toEqual(all(PENDING));
  });

  it("are absent from an older file's row, in the form it has them too", () => {
    expect(exampleStates(without(EXAMPLE, DETAIL_KEYS), false)).toEqual(all(ABSENT));
    // Each measure's own change is drawn still
    expect(exampleStates(OLDER, false)).toEqual({ byPolicy: READY, programmes: ABSENT, sweep: ABSENT });
    // Each part on its own
    expect(exampleStates(without(EXAMPLE, ["sweep"]), false)).toEqual({ byPolicy: READY, programmes: READY, sweep: ABSENT });
    expect(exampleStates(without(EXAMPLE, ["interaction"]), false)).toEqual({ byPolicy: ABSENT, programmes: READY, sweep: READY });
  });

  it("are absent where the page cannot read them", () => {
    const state = (changes) => exampleStates({ ...EXAMPLE, ...changes }, false);
    expect(state({ by_measure: EXAMPLE.by_measure.slice(1) }).byPolicy).toBe(ABSENT);
    expect(state({ interaction: "1.2" }).byPolicy).toBe(ABSENT);
    expect(state({ programmes: "none" }).programmes).toBe(ABSENT);
    expect(state({ sweep: { points: [] } }).sweep).toBe(ABSENT);
  });

  it("each measure's part waits for the row's own change", () => {
    expect(exampleStates({ ...EXAMPLE, change: null }, false).byPolicy).toBe(PENDING);
    expect(exampleStates({ ...EXAMPLE, change: null }, false).programmes).toBe(READY);
  });

  it("with no measure applied are ready, with nothing to split", () => {
    expect(exampleStates({ ...EXAMPLE, measures: [], by_measure: [], interaction: 0 }, false).byPolicy).toBe(READY);
  });
});
