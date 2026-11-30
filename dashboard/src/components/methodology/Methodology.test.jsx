import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import results from "../../../public/data/results.json";
import MethodologyView from "../../views/MethodologyView";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import MethodologyPage, { BASIS_LABELS, METHOD_CONTENTS, REPORT } from "./MethodologyPage";
import { GLOSSARY, glossaryAnchor } from "./glossary";
import { METHOD_ANCHORS } from "./anchors";

const catalogue = buildMeasureCatalogue(results.measures);

beforeEach(() => window.history.replaceState(null, "", "/?tab=methodology"));
afterEach(cleanup);

describe("Methodology view", () => {
  it("lists its sections beside them, each section in the page", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    const nav = screen.getByRole("navigation", { name: "Methodology contents" });
    for (const { id, title } of METHOD_CONTENTS) {
      expect(within(nav).getByRole("link", { name: title }).getAttribute("href")).toBe(`#${id}`);
      expect(document.getElementById(id)?.tagName).toBe("SECTION");
    }
    expect(within(nav).getAllByRole("option")).toHaveLength(METHOD_CONTENTS.length);
  });

  it("keeps the template's anchors, which other views link to", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    for (const id of ["basis", "engine", "distribution", "disclosure", "limits"]) {
      expect(document.getElementById(id), id).toBeTruthy();
    }
    for (const id of new Set(Object.values(METHOD_ANCHORS))) expect(document.getElementById(id), id).toBeTruthy();
  });

  it("names the model and data from results.json", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    const line = screen.getByTestId("replication").textContent;
    expect(line).toContain(results.meta.engine_label);
    expect(line).toContain("certified in policyengine");
    expect(line).toContain("PolicyEngine/uk-scottish-budget-2027-28");
  });

  it("states the basis once, from results.json", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    const basis = document.getElementById("basis");
    for (const [key, value] of Object.entries(results.meta.basis)) {
      expect(within(basis).getByText(BASIS_LABELS[key])).toBeTruthy();
      expect(within(basis).getByText(value)).toBeTruthy();
    }
  });

  it("states the disclosure floors from results.json, not from the code", () => {
    // Synthetic floors, to show the page reads them
    const meta = { ...results.meta, disclosure_floor: 12, headline_floor: 4 };
    render(<MethodologyPage meta={meta} measures={catalogue.measures} />);
    const rules = screen.getByTestId("disclosure-rules").textContent;
    expect(rules).toContain("fewer than 12 survey households");
    expect(rules).toContain("resting on fewer than 4.");
    expect(rules).toContain("withheld");
  });

  it("links each not-computable measure to its card on the Policies tab", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    const notComputable = results.measures.filter((m) => m.status === "not-computable");
    expect(notComputable.length).toBeGreaterThan(0);
    const links = within(screen.getByTestId("not-computable-links")).getAllByRole("link", { hidden: true });
    expect(links.map((a) => a.textContent)).toEqual(
      catalogue.measures.filter((m) => m.status === "not-computable").map((m) => m.name),
    );
    for (const a of links) expect(a.getAttribute("href")).toMatch(/[?&]tab=policies.*#policy-/);
  });

  it("keeps the report's button in place, disabled, until the report exists", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    const button = screen.getByTestId("report-download");
    expect(button.disabled).toBe(true);
    expect(screen.getByText(REPORT.pending)).toBeTruthy();
    expect(screen.getAllByText("Not available for this analysis yet").length).toBeGreaterThan(0);
  });

  it("defines every shared term once, each at its own anchor", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    for (const [key, { term }] of Object.entries(GLOSSARY)) {
      const row = document.getElementById(glossaryAnchor(key));
      expect(row?.textContent, key).toContain(term);
    }
  });

  it("uses h2 for its sections, under the page's h1", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    expect(document.querySelectorAll("h1")).toHaveLength(0);
    expect(document.querySelectorAll("h2").length).toBe(METHOD_CONTENTS.length);
  });
});
