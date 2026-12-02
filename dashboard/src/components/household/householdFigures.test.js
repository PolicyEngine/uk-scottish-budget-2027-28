import { describe, expect, it } from "vitest";
import { figureText, toneOf } from "./householdFigures";
import { householdIcon } from "./HouseholdCards";

describe("household figures", () => {
  it("reads Placeholder while the figures are placeholders, whatever the value", () => {
    expect(figureText(null, { placeholder: true })).toBe("Placeholder");
    expect(figureText(123, { placeholder: true, change: true })).toBe("Placeholder");
  });

  it("reads withheld for a null figure on a model file, never 0 or a blank", () => {
    expect(figureText(null)).toBe("withheld");
    expect(figureText(undefined, { change: true })).toBe("withheld");
  });

  it("writes amounts in pounds, a change with its sign", () => {
    expect(figureText(30000)).toBe("£30,000");
    expect(figureText(-50, { change: true })).toBe("−£50");
    expect(figureText(50, { change: true })).toBe("+£50");
  });

  it("tones a change by its rounded pounds", () => {
    expect(toneOf(0.4)).toBe("is-none");
    expect(toneOf(1)).toBe("is-gain");
    expect(toneOf(-1)).toBe("is-loss");
    expect(toneOf(null)).toBe("is-muted");
  });

  it("gives each example an icon by its id, and the house to any other", () => {
    expect(householdIcon("pensioner_full_state_pension")).not.toBe(householdIcon("single_25k"));
    expect(householdIcon("something_else")).toBe(householdIcon("another"));
  });
});
