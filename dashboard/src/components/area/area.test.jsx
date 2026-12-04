import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import CouncilMapCard from "./CouncilMapCard";
import {
  COUNCIL_NOTES,
  COUNCIL_SHAPES,
  SCALE_COLOURS,
  councilCsv,
  councilNotes,
  councilSentence,
  councilValues,
  formatCouncilValue,
  isPartialCouncil,
  rankCouncils,
  scaleColour,
} from "./councilData";

afterEach(cleanup);

const YEAR = { year: 2027, label: "2027-28" };
const CODES = COUNCIL_SHAPES.councils.map((c) => c.code);
const EDINBURGH = "S12000036";
const ORKNEY = "S12000023";

// Synthetic figures, not results: measure "a" gives each council its index
// in pounds and withholds Orkney; "b" adds £1 everywhere; the package row
// is never used
const rows = [
  ...CODES.map((code, i) => ({
    measure_id: "a",
    year: 2027,
    council_code: code,
    council_name: COUNCIL_SHAPES.councils[i].name,
    avg_change_gbp: code === ORKNEY ? null : i - 10,
    pct_change: code === ORKNEY ? null : (i - 10) / 1000,
    survey_households: code === ORKNEY ? null : "30+",
    ...(code === ORKNEY ? { withheld: "rests on too few survey households" } : {}),
  })),
  ...CODES.map((code, i) => ({
    measure_id: "b",
    year: 2027,
    council_code: code,
    council_name: COUNCIL_SHAPES.councils[i].name,
    avg_change_gbp: 1,
    pct_change: 0.001,
    survey_households: "30+",
  })),
  { measure_id: "package", year: 2027, council_code: EDINBURGH, council_name: "City of Edinburgh", avg_change_gbp: 999, pct_change: 9, survey_households: "30+" },
];
const BOTH = [{ id: "a" }, { id: "b" }];

describe("council shapes", () => {
  it("has Scotland's 32 council areas, each once, by ONS S12 code", () => {
    expect(CODES).toHaveLength(32);
    expect(new Set(CODES).size).toBe(32);
    for (const code of CODES) expect(code).toMatch(/^S12\d{6}$/);
    // Fife, Perth and Kinross, Glasgow and North Lanarkshire by their current codes
    for (const code of ["S12000047", "S12000048", "S12000049", "S12000050"]) expect(CODES).toContain(code);
  });

  it("draws every area as closed path data inside the map's box", () => {
    for (const { d, box } of COUNCIL_SHAPES.councils) {
      expect(d).toMatch(/^M[\d.,]+(L[\d.,]+)+Z(M[\d.,]+(L[\d.,]+)+Z)*$/);
      expect(box[0]).toBeGreaterThanOrEqual(0);
      expect(box[2]).toBeLessThanOrEqual(COUNCIL_SHAPES.width);
      expect(box[3]).toBeLessThanOrEqual(COUNCIL_SHAPES.height);
    }
  });
});

describe("council figures", () => {
  it("adds the selected policies' figures and leaves the package's out", () => {
    const values = councilValues(rows, ["a", "b"], 2027, "avg_change_gbp");
    expect(values).toHaveLength(32);
    const edinburgh = values.find((v) => v.code === EDINBURGH);
    expect(edinburgh.status).toBe("shown");
    expect(edinburgh.value).toBe(CODES.indexOf(EDINBURGH) - 10 + 1);
    expect(councilValues(rows, ["b"], 2027, "avg_change_gbp").every((v) => v.value === 1)).toBe(true);
  });

  it("leaves only a withheld policy out of a council's figure, and withholds the council when nothing is left", () => {
    const orkney = councilValues(rows, ["a", "b"], 2027, "avg_change_gbp").find((v) => v.code === ORKNEY);
    // b's £1 is shown; a's withheld figure is left out and named
    expect(orkney).toMatchObject({ status: "shown", value: 1, leftOut: ["a"], reason: null });
    expect(orkney.parts).toEqual([
      { id: "a", value: null, withheld: true },
      { id: "b", value: 1, withheld: false, band: "30+" },
    ]);
    expect(isPartialCouncil(orkney)).toBe(true);
    // The withheld policy alone: no figure at all
    const alone = councilValues(rows, ["a"], 2027, "avg_change_gbp").find((v) => v.code === ORKNEY);
    expect(alone).toMatchObject({ status: "withheld", value: null, reason: "rests on too few survey households", leftOut: [] });
    expect(councilValues(rows, ["b"], 2027, "avg_change_gbp").find((v) => v.code === ORKNEY)).toMatchObject({ status: "shown", leftOut: [] });
  });

  it("says no figure where a selected policy has none for a council, and nothing for another year", () => {
    const partial = rows.filter((r) => !(r.measure_id === "b" && r.council_code === EDINBURGH));
    expect(councilValues(partial, ["a", "b"], 2027, "avg_change_gbp").find((v) => v.code === EDINBURGH).status).toBe("none");
    expect(councilValues(rows, ["a", "b"], 2028, "avg_change_gbp").every((v) => v.status === "none")).toBe(true);
  });

  it("colours on a fixed scale: grey at zero, amber below, teal above, clamped", () => {
    expect(scaleColour(0, 50)).toBe(SCALE_COLOURS.neutral);
    expect(scaleColour(50, 50)).toBe(SCALE_COLOURS.gain.toLowerCase());
    expect(scaleColour(500, 50)).toBe(SCALE_COLOURS.gain.toLowerCase());
    expect(scaleColour(-50, 50)).toBe(SCALE_COLOURS.loss.toLowerCase());
    expect(scaleColour(-10, 50)).not.toBe(scaleColour(10, 50));
  });

  it("writes withheld in the CSV and sentence, never a number", () => {
    // The withheld policy alone: its council is withheld
    const values = councilValues(rows, ["a"], 2027, "avg_change_gbp");
    const csv = councilCsv(values, { metric: "avg_change_gbp", title: "T" });
    const orkney = csv.split("\r\n").find((line) => line.startsWith("Orkney Islands"));
    expect(orkney).toBe(`Orkney Islands,${ORKNEY},withheld`);
    expect(csv).toContain("withheld: the figure rests on too few survey households");
    const sentence = councilSentence(values, "avg_change_gbp", "2027-28");
    const ranked = rankCouncils(values);
    expect(sentence).toContain(`to ${formatCouncilValue(ranked[0].value, "avg_change_gbp")} in ${ranked[0].name}`);
    expect(sentence).toContain("1 of the 32 councils is withheld");
    // With another policy beside it: the council's figure adds what is shown, and the CSV names what is left out
    const both = councilValues(rows, ["a", "b"], 2027, "avg_change_gbp");
    const partial = councilCsv(both, { metric: "avg_change_gbp", title: "T", nameOf: (id) => `Policy ${id}` });
    expect(partial.split("\r\n").find((line) => line.startsWith("Orkney Islands"))).toBe(`Orkney Islands,${ORKNEY},1,Policy a`);
    expect(partial).toContain('figures shown","Left out, as withheld"');
    expect(councilSentence(both, "avg_change_gbp", "2027-28")).toContain("In 1 of the 32 councils a withheld figure is left out.");
  });

  it("never names a council on fewer than 30 survey households as an end of the range, and says how many there are", () => {
    const band = (i) => (i < 3 ? "<10" : i < 30 ? "10–29" : "30+");
    const thinRows = CODES.map((code, i) => ({ measure_id: "p", year: 2027, council_code: code, council_name: COUNCIL_SHAPES.councils[i].name, avg_change_gbp: -10 - i, pct_change: -0.01, survey_households: band(i) }));
    const values = councilValues(thinRows, ["p"], 2027, "avg_change_gbp");
    expect(values.filter((v) => v.thin)).toHaveLength(30);
    const sentence = councilSentence(values, "avg_change_gbp", "2027-28");
    expect(sentence).toContain("among the councils on 30 or more survey households");
    expect(sentence).toContain("30 of the 32 councils' figures rest on fewer than 30 survey households");
    for (const v of values.filter((v) => v.thin)) expect(sentence).not.toContain(` in ${v.name}`);
    // A 0 on few households is no figure to doubt
    const zero = councilValues(thinRows.map((r) => ({ ...r, avg_change_gbp: 0 })), ["p"], 2027, "avg_change_gbp");
    expect(zero.some((v) => v.thin)).toBe(false);
    expect(councilNotes(["p", "scottish_property_income_rates"])).toEqual([COUNCIL_NOTES.scottish_property_income_rates]);
  });
});

describe("the council map card", () => {
  it("says when it fills in while the table is empty", () => {
    render(<CouncilMapCard rows={[]} selected={BOTH} year={YEAR} />);
    expect(screen.getByTestId("pending-panel")).toBeTruthy();
  });

  it("draws a council that leaves a withheld policy out in colour, and lists each policy in its card", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    const orkney = document.querySelector(`path[data-code="${ORKNEY}"]`);
    expect(orkney.getAttribute("data-status")).toBe("shown");
    expect(orkney.getAttribute("fill")).not.toBe("url(#council-withheld-hatch)");
    expect(within(screen.getByTestId("council-key")).queryByText("Withheld")).toBeNull();
    expect(screen.getByTestId("council-map").textContent).toContain("Withheld, so left out of the council's figure: a in 1 council.");
    fireEvent.click(orkney);
    const card = screen.getByRole("dialog", { name: "Orkney Islands, 2027-28" });
    const parts = within(card).getByTestId("council-card-parts");
    expect([...parts.querySelectorAll(".council-card-part")].map((row) => row.textContent)).toEqual(["awithheld", `b${formatCouncilValue(1, "avg_change_gbp")}`]);
    expect(card.textContent).toContain("A withheld policy rests on too few survey households here and is left out.");
    // A council with every figure shown lists them too, with no such line
    fireEvent.click(document.querySelector(`path[data-code="${EDINBURGH}"]`));
    const full = screen.getByRole("dialog", { name: "City of Edinburgh, 2027-28" });
    expect(within(full).getByTestId("council-card-parts").querySelectorAll(".council-card-part")).toHaveLength(2);
    expect(full.textContent).not.toContain("is left out");
  });

  it("draws every council, hatching the one with no figure to show", () => {
    // The withheld policy alone: Orkney has nothing to show
    render(<CouncilMapCard rows={rows} selected={[{ id: "a" }]} year={YEAR} />);
    const paths = document.querySelectorAll("path.council-path");
    expect(paths).toHaveLength(32);
    const orkney = document.querySelector(`path[data-code="${ORKNEY}"]`);
    expect(orkney.getAttribute("data-status")).toBe("withheld");
    expect(orkney.getAttribute("fill")).toBe("url(#council-withheld-hatch)");
    expect(within(screen.getByTestId("council-key")).getByText("Withheld")).toBeTruthy();
    expect(document.querySelector("svg.council-map-svg").getAttribute("aria-label")).toContain("Orkney Islands withheld");
  });

  it("finds a council by name and opens its card", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    const search = screen.getByRole("searchbox", { name: "Search or select a council area" });
    fireEvent.change(search, { target: { value: "edinb" } });
    fireEvent.click(within(search.closest(".search-container")).getByRole("button", { name: /City of Edinburgh/ }));
    const card = screen.getByRole("dialog", { name: "City of Edinburgh, 2027-28" });
    expect(card.textContent).toContain(formatCouncilValue(CODES.indexOf(EDINBURGH) - 10 + 1, "avg_change_gbp"));
    expect(card.textContent).toContain(`ONS code ${EDINBURGH}`);
    fireEvent.click(within(card).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "City of Edinburgh, 2027-28" })).toBeNull();
    // Closing hands focus back to the search
    expect(document.activeElement).toBe(search);
  });

  it("opens a council's card from the keyboard, on the map itself", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    const path = document.querySelector(`path[data-code="${EDINBURGH}"]`);
    expect(path.getAttribute("tabindex")).toBe("0");
    expect(path.getAttribute("role")).toBe("button");
    fireEvent.keyDown(path, { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "City of Edinburgh, 2027-28" })).toBeTruthy();
    expect(document.querySelector("svg.council-map-svg").getAttribute("role")).toBe("group");
    // Escape closes it and hands focus back to the council that opened it
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "City of Edinburgh, 2027-28" })).toBeNull();
    expect(document.activeElement).toBe(path);
  });

  it("leaves Escape on another control to that control", () => {
    render(
      <>
        <button type="button">Year</button>
        <CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />
      </>,
    );
    fireEvent.keyDown(document.querySelector(`path[data-code="${EDINBURGH}"]`), { key: "Enter" });
    const other = screen.getByRole("button", { name: "Year" });
    other.focus();
    fireEvent.keyDown(other, { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "City of Edinburgh, 2027-28" })).toBeTruthy();
    expect(document.activeElement).toBe(other);
  });

  it("gives focus to the council when a tapped council's card closes from inside", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    const path = document.querySelector(`path[data-code="${EDINBURGH}"]`);
    fireEvent.click(path);
    const close = within(screen.getByRole("dialog", { name: "City of Edinburgh, 2027-28" })).getByRole("button", { name: "Close" });
    close.focus();
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(path);
  });

  it("keeps focus on a council whose own Enter closes the card a search opened", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    const search = screen.getByRole("searchbox", { name: "Search or select a council area" });
    fireEvent.change(search, { target: { value: "edinb" } });
    fireEvent.click(within(search.closest(".search-container")).getByRole("button", { name: /City of Edinburgh/ }));
    const path = document.querySelector(`path[data-code="${EDINBURGH}"]`);
    path.focus();
    fireEvent.keyDown(path, { key: "Enter" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(path);
  });

  it("shows every council as a table, withheld last and in words", () => {
    // The withheld policy alone: Orkney has no figure
    render(<CouncilMapCard rows={rows} selected={[{ id: "a" }]} year={YEAR} />);
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Table" }));
    const table = screen.getByTestId("council-table");
    const bodyRows = within(table).getAllByRole("row").slice(1);
    expect(bodyRows).toHaveLength(32);
    expect(bodyRows.at(-1).textContent).toBe("Orkney Islandswithheld");
  });

  it("marks a council in the table whose figure leaves a withheld policy out, and says which policy", () => {
    render(<CouncilMapCard rows={rows} selected={BOTH} year={YEAR} />);
    fireEvent.click(screen.getByRole("button", { name: /^Options:/ }));
    fireEvent.click(screen.getByRole("radio", { name: "Table" }));
    const table = screen.getByTestId("council-table");
    const orkney = within(table).getAllByRole("row").find((row) => row.textContent.startsWith("Orkney Islands"));
    expect(orkney.textContent).toBe(`Orkney Islands${formatCouncilValue(1, "avg_change_gbp")} *`);
    expect(screen.getByTestId("council-partial-note").textContent).toBe("* Withheld, so left out of the council's figure: a in 1 council.");
  });
});
