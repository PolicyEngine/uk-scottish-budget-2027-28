import { describe, expect, it } from "vitest";
import { tickDecimals } from "../../utils/chartTheme";
import { formatPoints } from "./povertyData";

describe("a change in the child poverty rate, in words", () => {
  it("takes its sign from the figure shown, so a small change never reads −0.0", () => {
    expect(formatPoints(-0.04)).toBe("0.0 points");
    expect(formatPoints(0.04)).toBe("0.0 points");
    expect(formatPoints(-0.06)).toBe("−0.1 points");
    expect(formatPoints(0.4)).toBe("+0.4 points");
    expect(formatPoints(null)).toBe("withheld");
  });

  it("gives the axis enough decimals that no two ticks read the same", () => {
    // A change of about a tenth of a point: ticks 0.02 apart
    expect(tickDecimals([-0.1, -0.08, -0.06, -0.04, -0.02, 0], 1, 3)).toBe(2);
    expect(tickDecimals([-1, -0.5, 0, 0.5], 1, 3)).toBe(1);
  });
});
