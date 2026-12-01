import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import results from "../../public/data/results.json";
import MethodologyTab from "./MethodologyTab";

afterEach(cleanup);

describe("MethodologyTab", () => {
  it("states each data-limit caveat once, with the measures it applies to", () => {
    const measures = [
      { id: "a", name: "Measure A", status: "provisional", caveats: ["Thin data."] },
      { id: "b", name: "Measure B", status: "not-computable", caveats: ["Thin data.", "Inputs only."] },
      { id: "c", name: "Measure C", status: "provisional", caveats: [] },
    ];
    render(<MethodologyTab meta={results.meta} measures={measures} repoUrl="https://example.org" />);
    expect(screen.getByText("Thin data. (Measure A, Measure B)")).toBeTruthy();
    expect(screen.getByText("Inputs only. (Measure B)")).toBeTruthy();
  });

  it("states the committed file's caveats", () => {
    render(<MethodologyTab meta={results.meta} measures={results.measures} repoUrl="https://example.org" />);
    const texts = new Set(results.measures.flatMap((m) => m.caveats ?? []));
    expect(texts.size).toBeGreaterThan(0);
    for (const text of texts) expect(document.body.textContent).toContain(text);
  });
});
