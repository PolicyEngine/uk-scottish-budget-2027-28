import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../../test/templateResults.json";
import published from "../../../public/data/results.json";
import MethodologyView from "../../views/MethodologyView";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import MethodologyPage, { BASIS_LABELS, METHOD_CONTENTS, REPORT, ReportCard } from "./MethodologyPage";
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

  it("says whether you can enter your own household, as the form does", () => {
    render(<MethodologyPage meta={results.meta} measures={catalogue.measures} />);
    const yours = () => document.getElementById(METHOD_ANCHORS.yourHousehold);
    expect(document.body.textContent).toContain("Entering your own household is not available for this analysis yet.");
    expect(yours().textContent).toContain("Not available");
    cleanup();
    vi.stubEnv("NEXT_PUBLIC_HOUSEHOLD_API_URL", "http://localhost:8010/api/household-impact");
    try {
      render(<MethodologyPage meta={results.meta} measures={catalogue.measures} />);
      // The pre-release file: the calculator gives current law until the day
      expect(document.body.textContent).toContain("and your own household, computed when you ask, under current law until the measures are set on the day.");
      expect(document.body.textContent).not.toContain("Entering your own household is not available");
      expect(yours().textContent).toContain("None until the measures are set on the day");
      expect(yours().textContent).toContain("A home where everyone is under 18, or 18 or 19 and at school or college, is exempt.");
      cleanup();
      render(<MethodologyPage meta={{ ...results.meta, placeholder: false }} measures={catalogue.measures} />);
      expect(document.body.textContent).toContain("and your own household, computed when you ask with the same measures.");
      expect(yours().textContent).toContain("Every measure the examples apply.");
    } finally {
      vi.unstubAllEnvs();
    }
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

  it("says council results are not available until the local-area build is in results.json, then describes them", () => {
    const { local_area_dataset: _build, ...national } = results.meta;
    render(<MethodologyPage meta={national} measures={catalogue.measures} />);
    expect(document.body.textContent).toContain("council results are not shown until the local data's fit is checked");
    expect(document.body.textContent).not.toContain("is on the map");
    cleanup();
    // A synthetic build name
    render(<MethodologyPage meta={{ ...national, local_area_dataset: "local-build-test", disclosure_floor: 3 }} measures={catalogue.measures} />);
    const text = document.body.textContent;
    expect(text).toContain("from the local-area file in the same release (local-build-test)");
    expect(text).toContain("in each of Scotland's 32 council areas is on the map");
    expect(text).toContain("A council figure resting on fewer than 3 survey households is withheld, as is one that would give a withheld figure back.");
    // Nowhere on the page, in the Data section or the Limitations
    expect(text).not.toMatch(/council results are not shown until/i);
    expect(text).toContain("Council results reweight the Scottish sample to each council");
  });

  it("names the baseline: current law and the decisions made before the statement", () => {
    // Synthetic baseline rows
    const measures = [
      { id: "x", name: "Decision X", in_baseline: true },
      { id: "y", name: "Decision Y", in_baseline: true },
      { id: "z", name: "A Budget measure" },
    ];
    render(<MethodologyPage meta={results.meta} measures={measures} />);
    const text = document.body.textContent;
    expect(text).toContain("Current law and the decisions made before the 3 December statement");
    expect(text).toContain("with Decision X and Decision Y.");
    expect(text).not.toContain("with A Budget measure");
    expect(text).toContain("Current law not modelled");
    expect(text).toContain("a twin under England's rules");
    // Neither Bands I and J nor the £100 is a Budget measure here, so both are current law not modelled
    expect(text).toContain("council tax Bands I and J (from 2028) and the £100 Household Energy Payment (a council tax rebate, paid in 2026-27)");
  });

  it("never calls one thing both current law not modelled and a Budget measure", () => {
    // Both are made Budget measures here, whether or not the file carries them (the baseline plan takes them out)
    const made = [
      { id: "council_tax_new_bands", name: "Council tax Bands I and J", status: "not-computable" },
      { id: "council_tax_energy_credit", name: "Household Energy Payment", status: "not-computable" },
    ];
    const measures = [...results.measures.filter((m) => !made.some((x) => x.id === m.id)), ...made];
    render(<MethodologyPage meta={results.meta} measures={buildMeasureCatalogue(measures).measures} />);
    const line = [...document.querySelectorAll("dt, dd, li, p")].find((el) => el.textContent.startsWith("Child Winter Heating Payment"));
    expect(line.textContent).not.toMatch(/Bands I and J|£100/);
    // And a decision made before the Budget is not listed with the Budget measures that have no figures
    const decided = results.measures.find((m) => m.in_baseline);
    const topic = document.getElementById("method-not-modelled");
    expect(topic).toBeTruthy();
    expect(topic.textContent).not.toContain(decided.name);
  });

  it("lists each data limit the measures carry once, with the measures it applies to", () => {
    // Synthetic caveats, in results.json's measures[].caveats shape (#36)
    const plain = catalogue.measures.map((m) => ({ ...m, caveats: [] }));
    const withCaveats = plain.map((m, i) => (i < 2 ? { ...m, caveats: ["A synthetic data limit."] } : m));
    render(<MethodologyPage meta={results.meta} measures={withCaveats} />);
    expect(document.body.textContent).toContain(`A synthetic data limit. (${withCaveats[0].name}, ${withCaveats[1].name})`);
    cleanup();
    // No fixed line in their place: the page says what the file carries
    render(<MethodologyPage meta={results.meta} measures={plain} />);
    expect(document.body.textContent).not.toMatch(/Data limit|Payments not calibrated/);
  });

  it("says which measures are under review and why, and no line when there are none", () => {
    const held = catalogue.measures.find((m) => m.displayable);
    const measures = catalogue.measures.map((m) =>
      m.id === held.id ? { ...m, status: "held", reason: "We are reviewing the data.", budgetary_impact: null, displayable: false } : m,
    );
    render(<MethodologyPage meta={results.meta} measures={measures} />);
    const line = screen.getByTestId("held-measure");
    expect(line.textContent).toContain(held.name);
    expect(line.textContent).toContain("We are reviewing the data.");
    // It is modelled: not among the measures that are not
    expect(document.getElementById("method-not-modelled").textContent).not.toContain(held.name);
    cleanup();
    render(<MethodologyPage meta={results.meta} measures={catalogue.measures} />);
    expect(screen.queryByTestId("held-measure")).toBeNull();
  });

  it("states the committed file's caveats (#36's MethodologyTab test, moved here)", () => {
    render(<MethodologyPage meta={results.meta} measures={catalogue.measures} />);
    const texts = new Set(results.measures.flatMap((m) => m.caveats ?? []));
    expect(texts.size).toBeGreaterThan(0);
    for (const text of texts) expect(document.body.textContent).toContain(text);
  });

  it("never throws on a malformed link", () => {
    window.history.replaceState(null, "", "/?tab=methodology#%E0%A4");
    expect(() => render(<MethodologyPage meta={results.meta} measures={catalogue.measures} />)).not.toThrow();
    window.history.replaceState(null, "", "/");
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

  it("shows the report card only once the report is published", () => {
    render(<MethodologyView data={results} catalogue={catalogue} />);
    expect(Boolean(screen.queryByTestId("report-card"))).toBe(Boolean(REPORT.file));
    if (!REPORT.file) expect(screen.queryByText("Our report")).toBeNull();
  });

  it("renders nothing for a report with no file", () => {
    const { container } = render(<ReportCard report={{ ...REPORT, file: null }} />);
    expect(container.innerHTML).toBe("");
  });

  it("offers the PDF and the explainers once the report is turned on", () => {
    const report = { ...REPORT, file: "reports/report.pdf", explainers: [{ slug: "an-explainer", title: "An explainer" }] };
    render(<ReportCard report={report} />);
    const download = screen.getByRole("link", { name: "Download the PDF" });
    expect(download.getAttribute("href")).toMatch(/\/reports\/report\.pdf$/);
    expect(download.hasAttribute("download")).toBe(true);
    expect(screen.getByRole("link", { name: /An explainer/ }).getAttribute("href")).toBe(
      "https://policyengine.org/uk/research/an-explainer",
    );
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

  it("lists the published Bands I and J once as a Budget policy with no cost estimate", () => {
    const { measures } = buildMeasureCatalogue(published.measures);
    const bands = measures.filter((m) => m.id === "council_tax_new_bands");
    expect(bands).toHaveLength(1);
    const [policy] = bands;
    render(<MethodologyPage meta={published.meta} measures={measures} />);
    expect(screen.getByText(/^Child Winter Heating Payment.*The model has none/).textContent).not.toContain("Bands I and J");
    expect(policy.status).toBe("not-computable");
    expect(policy.budgetary_impact).toBeNull();
    expect(policy.calculator).toBe(false);
    const topic = within(document.getElementById("method-not-modelled"));
    expect(topic.getByText(policy.name).closest("li").textContent).toContain(policy.reason);
    expect(within(screen.getByTestId("not-computable-links")).getByText(policy.name)).toBeTruthy();
  });
});
