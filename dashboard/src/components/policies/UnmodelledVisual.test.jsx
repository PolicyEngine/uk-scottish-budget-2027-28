import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import UnmodelledVisual, { UNMODELLED_ICONS, UNMODELLED_KINDS, UNMODELLED_TONES } from "./UnmodelledVisual";
import { UNMODELLED_DETAILS } from "../../utils/unmodelledDetails";

afterEach(cleanup);

const entries = Object.entries(UNMODELLED_DETAILS);

/** Every icon and tone a spec names, wherever it names one. */
function named(spec) {
  const parts = [spec, ...(spec.rows ?? []), ...(spec.tiles ?? []), ...(spec.chips ?? []), ...(spec.marks ?? []), ...(spec.rows ?? []).flatMap((row) => row.icons ?? [])];
  return {
    icons: parts.map((part) => part.icon).filter(Boolean),
    tones: parts.map((part) => part.tone).filter(Boolean),
  };
}

describe("the pictures on the cards we do not model", () => {
  it("gives every card a known kind, an icon, known icons and tones, and words for a screen reader", () => {
    for (const [id, detail] of entries) {
      const spec = detail.visual;
      expect(Object.keys(UNMODELLED_KINDS), id).toContain(spec.kind);
      expect(spec.icon, id).toBeTruthy();
      const { icons, tones } = named(spec);
      for (const icon of icons) expect(Object.keys(UNMODELLED_ICONS), `${id}: ${icon}`).toContain(icon);
      for (const tone of tones) expect(UNMODELLED_TONES, `${id}: ${tone}`).toContain(tone);
      expect(spec.alt?.length, id).toBeGreaterThan(20);
    }
  });

  it("draws each one as one image named by its words, with its icon on the caption", () => {
    for (const [id, detail] of entries) {
      const spec = detail.visual;
      render(<UnmodelledVisual spec={spec} name={id} />);
      const image = screen.getByRole("img", { name: spec.alt });
      expect(image.dataset.kind).toBe(spec.kind);
      // A figure carries its icon beside the figure; every other kind on its caption
      expect(image.querySelector(spec.kind === "figure" ? ".umv-figure-icon svg" : ".umv-caption-icon svg"), id).toBeTruthy();
      cleanup();
    }
  });

  it("draws the two-child limit as children: the third left out before April 2026, paid from it", () => {
    const spec = UNMODELLED_DETAILS.uk_two_child_limit_removed.visual;
    render(<UnmodelledVisual spec={spec} name="Two-child limit" />);
    const rows = [...document.querySelectorAll(".umv-people-row")];
    expect(rows.map((row) => row.querySelector(".umv-people-label").textContent)).toEqual(["To Mar 2026", "From Apr 2026"]);
    const tones = rows.map((row) => [...row.querySelectorAll(".umv-person")].map((p) => p.className.match(/is-(\w+)/)[1]));
    expect(tones).toEqual([
      ["before", "before", "off"],
      ["before", "before", "gain"],
    ]);
    expect(rows[0].textContent).toContain("Not paid");
    expect(rows[1].textContent).toContain("Paid, and every child after");
    expect(rows[1].querySelector(".umv-person.is-gain .umv-person-badge")).toBeTruthy();
  });

  it("puts each run's words under its own chips, the new bands wider", () => {
    const spec = UNMODELLED_DETAILS.council_tax_new_bands.visual;
    render(<UnmodelledVisual spec={spec} name="New bands" />);
    const chips = [...document.querySelectorAll(".umv-chip-row .umv-chip")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"]);
    expect(chips.map((chip) => chip.style.gridColumn).slice(7)).toEqual(["8 / 9", "9 / 12", "12 / 15"]);
    const marks = [...document.querySelectorAll(".umv-chip-mark")].map((mark) => [mark.textContent, mark.style.gridColumn]);
    expect(marks).toEqual([
      ["As now", "1 / 9"],
      ["£1m to £2m", "9 / 12"],
      ["Over £2m", "12 / 15"],
    ]);
  });

  it("keeps a bar that does not change grey, whatever the card's tone", () => {
    const spec = UNMODELLED_DETAILS.ndr_basic_property_rate.visual;
    render(<UnmodelledVisual spec={spec} name="Rates" />);
    const values = [...document.querySelectorAll(".umv-value")].map((value) => [value.textContent, value.className.match(/is-(\w+)/)[1]]);
    expect(values).toEqual([
      ["48.1p, frozen", "before"],
      ["53.5p → 55.4p", "loss"],
      ["54.8p → 56.7p", "loss"],
    ]);
  });

  it("leads one tile to the next with an arrow where the spec asks", () => {
    const spec = UNMODELLED_DETAILS.scp_uprating.visual;
    render(<UnmodelledVisual spec={spec} name="Scottish Child Payment" />);
    const tiles = [...document.querySelectorAll(".umv-tile")];
    expect(tiles.map((tile) => tile.querySelector(".umv-tile-value").textContent)).toEqual(["£28.20", "£29.20"]);
    expect(document.querySelectorAll(".umv-tile-arrow")).toHaveLength(1);
    expect(tiles[1].className).toContain("is-gain");
  });
});
