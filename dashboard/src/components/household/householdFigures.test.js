import { describe, expect, it } from "vitest";
import { buildChartCsv } from "../../utils/chartCsv";
import { HOUSEHOLD_COLUMNS, figureText, householdCsvRows, restOfUkLine, toneOf } from "./householdFigures";
import { householdIcon } from "./HouseholdCards";

// Synthetic figures only (never model output)
const household = {
  id: "couple_test",
  label: "Couple, test",
  baseline_net_income: 30000,
  reform_net_income: 29950,
  change: -50,
  rest_of_uk_net_income: 29900,
  scotland_minus_rest_of_uk: 50,
};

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

  it("says the household against the rest of the UK in words", () => {
    expect(restOfUkLine(household, false)).toBe("£50 a year more than the same household in the rest of the UK");
    expect(restOfUkLine({ ...household, scotland_minus_rest_of_uk: 0 }, false)).toBe(
      "The same net income as the same household in the rest of the UK",
    );
    expect(restOfUkLine(household, true)).toBe("Against the same household in the rest of the UK: Placeholder");
  });

  it("keeps words in the CSV: Placeholder and withheld are written, not left blank", () => {
    const columns = [{ key: "household", label: "Household" }, ...HOUSEHOLD_COLUMNS.map((c) => ({ ...c, decimals: 0 }))];
    const placeholder = buildChartCsv({ title: "t", units: "£", columns, rows: householdCsvRows([household], true) });
    expect(placeholder.trim().split("\r\n").pop()).toBe("\"Couple, test\",Placeholder,Placeholder,Placeholder,Placeholder,Placeholder");
    const withheld = buildChartCsv({
      title: "t",
      units: "£",
      columns,
      rows: householdCsvRows([{ ...household, rest_of_uk_net_income: null }], false),
    });
    expect(withheld.trim().split("\r\n").pop()).toBe("\"Couple, test\",30000,29950,-50,withheld,50");
  });

  it("gives each example an icon by its id, and the house to any other", () => {
    expect(householdIcon("pensioner_full_state_pension")).not.toBe(householdIcon("single_25k"));
    expect(householdIcon("something_else")).toBe(householdIcon("another"));
  });
});
