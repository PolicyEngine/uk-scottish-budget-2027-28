import { describe, expect, it } from "vitest";
import { divergingAxis, tickDecimals } from "../../utils/chartTheme";
import { formatPoints } from "./povertyData";

describe("a change in the child poverty rate, in words", () => {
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
