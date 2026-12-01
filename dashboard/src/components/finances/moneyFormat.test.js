import { describe, expect, it } from "vitest";
import { formatBnOrM, formatSignedBnOrM, shownBn } from "./moneyFormat";

// Synthetic amounts in £bn
describe("money in £m and £bn", () => {
  it("shows amounts under £1bn to the nearest £1m, so close costings stay apart", () => {
    expect(formatBnOrM(-0.017)).toBe("−£17m");
    expect(formatBnOrM(-0.014)).toBe("−£14m");
    expect(formatBnOrM(-0.003)).toBe("−£3m");
    expect(formatBnOrM(0.154)).toBe("£154m");
    expect(shownBn(-0.017)).not.toBe(shownBn(-0.014));
  });

  it("says under £1m, never £0, for an amount that is not zero", () => {
    expect(formatBnOrM(0.0004)).toBe("under £1m");
    expect(formatBnOrM(-0.0004)).toBe("−under £1m");
    expect(formatBnOrM(0)).toBe("£0");
  });

  it("shows £1bn and over in £bn, switching at £1bn", () => {
    expect(formatBnOrM(1.234)).toBe("£1.2bn");
    expect(formatBnOrM(-1.234, 2)).toBe("−£1.23bn");
    expect(formatBnOrM(0.9994)).toBe("£999m");
    expect(formatBnOrM(0.9996)).toBe("£1.0bn");
    expect(formatBnOrM(1)).toBe("£1.0bn");
  });

  it("signs a difference, and gives a rounded zero no sign", () => {
    expect(formatSignedBnOrM(0.003)).toBe("+£3m");
    expect(formatSignedBnOrM(-0.003)).toBe("−£3m");
    expect(formatSignedBnOrM(0.0001)).toBe("£0");
    expect(formatSignedBnOrM(null)).toBe("—");
  });
});
