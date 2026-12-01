import { describe, expect, it } from "vitest";
import { downloadFrame, frameSvg } from "./exportFrame";

// A plot of nothing: what matters is the frame drawn round it
const built = {
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><rect width="200" height="100"/></svg>',
  width: 200,
  height: 100,
};

describe("the downloaded image's frame", () => {
  it("says so while the figures are placeholders, and only then", async () => {
    const marked = await frameSvg(built, downloadFrame({ title: "A chart", provisional: "Placeholder figures: not a costing" }));
    expect(marked.svg).toContain("Placeholder figures: not a costing");
    expect(marked.svg).toContain("A chart");
    const plain = await frameSvg(built, downloadFrame({ title: "A chart" }));
    expect(plain.svg).not.toContain("Placeholder");
    // The label's line makes the image taller
    expect(marked.height).toBeGreaterThan(plain.height);
  });
});
