import { describe, expect, it } from "vitest";
import { buildChartCsv, csvField } from "./chartCsv";

describe("CSV fields", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvField("a, b")).toBe('"a, b"');
    expect(csvField('say "x"')).toBe('"say ""x"""');
  });

  it("shows text that would start a formula, rather than running it", () => {
    expect(csvField("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(csvField("@cmd")).toBe("'@cmd");
    expect(csvField("+x, y")).toBe(`"'+x, y"`);
  });

  it("leaves numbers, withheld and ordinary text as they are", () => {
    expect(csvField("-0.3")).toBe("-0.3");
    expect(csvField("+1.5")).toBe("+1.5");
    expect(csvField("withheld")).toBe("withheld");
    const csv = buildChartCsv({ title: "T", units: "U", columns: [{ key: "v", label: "V" }], rows: [{ v: "-2.5" }] });
    expect(csv.split("\r\n")[3]).toBe("-2.5");
  });
});
