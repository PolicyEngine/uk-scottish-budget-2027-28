import { describe, expect, it } from "vitest";
import { DETAIL_TIMEOUT_MS, REQUEST_TIMEOUT_MS } from "./householdApi";
import { STAGE_TIMES, progressShare, timeText } from "./householdTiming";

// The live service, 2 December 2026: 35 to 37 seconds for the headline
describe("the household wait", () => {
  it("says the usual time, then from 45 seconds that it is still working, then from 75 that it is slow", () => {
    expect(timeText(0)).toBe("This usually takes about 35 seconds.");
    expect(timeText(45)).toBe("This usually takes about 35 seconds.");
    expect(timeText(46)).toMatch(/^Still working/);
    expect(timeText(75)).toMatch(/^Still working/);
    expect(timeText(76)).toMatch(/^Taking longer than usual/);
  });

  it("says each policy's part takes about a minute more, then that it is slow from two", () => {
    expect(timeText(0, "split")).toBe("This usually takes about a minute more.");
    expect(timeText(STAGE_TIMES.split.typical, "split")).toBe("This usually takes about a minute more.");
    expect(timeText(120, "split")).toMatch(/^Still working/);
    expect(timeText(121, "split")).toMatch(/^Taking longer than usual/);
  });

  it("fills its bar over the usual time, eased, and holds at 90% after", () => {
    expect(progressShare(0)).toBe(0);
    expect(progressShare(17)).toBeGreaterThan(0.5);
    expect(progressShare(35)).toBeCloseTo(0.9);
    expect(progressShare(200)).toBeCloseTo(0.9);
    expect(progressShare(30, STAGE_TIMES.split.typical)).toBeLessThan(0.9);
  });

  it("gives up only after the panel has said it is slow", () => {
    expect(REQUEST_TIMEOUT_MS / 1000).toBeGreaterThan(STAGE_TIMES.headline.slow);
    expect(DETAIL_TIMEOUT_MS / 1000).toBeGreaterThan(STAGE_TIMES.split.slow);
  });
});
