import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MeasureCatalogueProvider, buildMeasureCatalogue } from "../../utils/measureCatalogue";
import HouseholdCards, { EXAMPLE_ICONS, YearBars, householdIcon } from "./HouseholdCards";
import { NO_EFFECT } from "./exampleCards";

afterEach(cleanup);

// Synthetic measures and households only, never model output
const measure = (id, name, value_bn) => ({ id, name, calculator: true, status: "published", budgetary_impact: [{ year: 2027, value_bn }] });
const CATALOGUE = buildMeasureCatalogue([
  measure("alpha", "Alpha rate up", 1),
  measure("beta", "Beta payment raised", -2),
  measure("gamma", "Gamma freeze", -1),
]);
const colorOf = (id) => CATALOGUE.byId.get(id).color;
const years = (changes, byMeasure = {}) =>
  changes.map((change, i) => ({ year: 2027 + i, baseline: 20000, reform: 20000 + change, change, by_measure: byMeasure[2027 + i] ?? {} }));

const SINGLE = {
  id: "single_test",
  label: "Single adult, test",
  short: "Single",
  description: "Aged 35, working, home in council tax band C",
  icon: "briefcase",
  people: { adults: 1, child_ages: [] },
  earnings: 25000,
  year: 2027,
  baseline_net_income: 20000,
  reform_net_income: 19914,
  change: -86,
  rest_of_uk_net_income: 20300,
  scotland_minus_rest_of_uk: -386,
  measures: [],
  by_measure: [
    { id: "alpha", name: "Alpha rate up", change: -135.56 },
    { id: "beta", name: "Beta payment raised", change: 8.96 },
    { id: "gamma", name: "Gamma freeze", change: 41.06 },
  ],
  by_year: years([-86, -40, -12, 0, 25]),
};
const PENSIONER = {
  ...SINGLE,
  id: "pensioner_test",
  label: "Pensioner, test",
  short: "Pensioner",
  description: "Aged 70, full new State Pension",
  icon: "armchair",
  change: 0,
  reform_net_income: 20000,
  by_measure: [{ id: "alpha", name: "Alpha rate up", change: 0 }],
  by_year: years([0, 0, 12, 12, 12], { 2029: { beta: 12 } }),
};
const CARER = { ...PENSIONER, id: "carer_test", label: "Carer, test", short: "Carer", icon: "hand_heart", by_year: years([0, 0, 0, 0, 0]) };
// A straight curve: percentile p at £p,000 a year, adjusted
const DISTRIBUTION = ["baseline", "reform"].flatMap((side) =>
  Array.from({ length: 99 }, (_, i) => ({ year: 2027, side, percentile: i + 1, value: (i + 1) * 1000, survey_households: "30+" })),
);

const props = (overrides = {}) => ({
  households: [SINGLE, PENSIONER, CARER],
  distribution: DISTRIBUTION,
  placeholder: false,
  value: null,
  onChoose: () => {},
  formOpen: false,
  formId: "form",
  onYours: () => {},
  yearLabel: "2027-28",
  live: true,
  ...overrides,
});
const page = (overrides) => (
  <MeasureCatalogueProvider catalogue={CATALOGUE}>
    <HouseholdCards {...props(overrides)} />
  </MeasureCatalogueProvider>
);
/** Draw the cards; `redraw` draws the same ones with other props. */
const draw = (overrides) => {
  const { rerender } = render(page(overrides));
  return { redraw: (next) => rerender(page(next)) };
};
const cardOf = (label) => screen.getByRole("button", { name: label }).closest(".household-card");
const tagsOf = (card) => [...card.querySelectorAll(".household-card-tag")].map((tag) => [tag.textContent, tag.classList.contains("is-later")]);
/** The tip an element's hover opens. */
const tipOf = (element) => {
  fireEvent.mouseEnter(element);
  const id = element.getAttribute("aria-describedby")?.split(" ").pop();
  const text = id ? (document.getElementById(id)?.textContent ?? null) : null;
  fireEvent.mouseLeave(element);
  return text;
};

describe("a card's year bars", () => {
  const series = [
    { year: 2027, change: 88 },
    { year: 2028, change: 40 },
    { year: 2029, change: 12 },
    { year: 2030, change: 0 },
    { year: 2031, change: -25 },
  ];
  const bars = () => screen.getByRole("group", { name: /^Change in net income by year/ });

  it("are labelled with every year's figure and name the first and last years", () => {
    render(<YearBars series={series} year={2027} />);
    expect(bars().getAttribute("aria-label")).toBe(
      "Change in net income by year: 2027-28 +£88 a year, 2028-29 +£40 a year, 2029-30 +£12 a year, 2030-31 No change, 2031-32 −£25 a year",
    );
    expect(bars().getAttribute("tabindex")).toBe("0");
    expect(bars().querySelector(".household-card-spark-years").textContent).toBe("27–2831–32");
    // A bar a year, gains, losses and no change each in its colour; the
    // Budget year is highlighted; no tooltip until hovered or focused
    const drawn = [...bars().querySelectorAll("rect:not(.household-card-spark-hit)")].map((rect) => rect.getAttribute("class"));
    expect(drawn).toEqual(["is-gain is-current", "is-gain", "is-gain", "is-none", "is-loss"]);
    expect(bars().querySelector(".household-card-spark-tip").textContent).toBe("");
  });

  it("stand on a zero line at the foot when nothing falls or changes, at the top when nothing rises, and between otherwise", () => {
    const zeroOf = (...changes) => {
      const { container } = render(<YearBars series={changes.map((change, i) => ({ year: 2027 + i, change }))} year={2027} />);
      return Number(container.querySelector(".household-card-spark-zero").getAttribute("y1"));
    };
    expect(zeroOf(88, 0)).toBe(34);
    expect(zeroOf(0, 0)).toBe(34);
    expect(zeroOf(-88, 0)).toBe(0);
    expect(zeroOf(30, -10)).toBe(25.5);
  });

  it("show a year's figure when hovered or tapped, and move with the arrow keys once focused", () => {
    render(<YearBars series={series} year={2027} />);
    const tip = bars().querySelector(".household-card-spark-tip");
    const hits = bars().querySelectorAll("rect.household-card-spark-hit");
    fireEvent.pointerEnter(hits[2]);
    expect(tip.textContent).toBe("2029-30: +£12 a year");
    expect(tip.classList.contains("is-shown")).toBe(true);
    fireEvent.pointerLeave(bars(), { pointerType: "mouse" });
    expect(tip.classList.contains("is-shown")).toBe(false);
    fireEvent.click(hits[4]);
    expect(tip.textContent).toBe("2031-32: −£25 a year");
    fireEvent.keyDown(bars(), { key: "Escape" });
    expect(tip.classList.contains("is-shown")).toBe(false);
    fireEvent.focus(bars());
    expect(tip.textContent).toBe("2027-28: +£88 a year");
    fireEvent.keyDown(bars(), { key: "End" });
    expect(tip.textContent).toBe("2031-32: −£25 a year");
    fireEvent.keyDown(bars(), { key: "ArrowLeft" });
    expect(tip.textContent).toBe("2030-31: No change");
    fireEvent.keyDown(bars(), { key: "Home" });
    expect(tip.textContent).toBe("2027-28: +£88 a year");
    fireEvent.blur(bars());
    expect(tip.classList.contains("is-shown")).toBe(false);
  });
});

describe("an example's card", () => {
  it("has its icon, its name, the change a year with the bars, where it sits, one line and the chips", () => {
    draw();
    const card = cardOf("Single adult, test");
    expect(card.querySelector(".household-card-icon svg").classList.contains("lucide-briefcase-business")).toBe(true);
    const figure = card.querySelector(".household-card-figure");
    expect(figure.textContent).toBe("−£86 a year");
    expect(figure.classList.contains("is-loss")).toBe(true);
    expect(within(card).getByRole("group", { name: /^Change in net income by year: 2027-28 −£86 a year/ })).toBeTruthy();
    // £19,914 ÷ 0.67 is £29,722: the 30th percentile after the measures
    expect(card.querySelector(".household-card-position-label").textContent).toBe("30th percentile");
    expect(card.querySelector(".household-card-position-dot").style.left).toBe("30%");
    expect(card.querySelector(".household-card-description").textContent).toBe("Aged 35, working, home in council tax band C");
    // Each measure's part with its sign, the largest first
    expect(tagsOf(card)).toEqual([
      ["Alpha rate up−£136", false],
      ["Gamma freeze+£41", false],
    ]);
  });

  it("takes its largest measure's colour, and each chip its own", () => {
    draw();
    const card = cardOf("Single adult, test");
    expect(card.style.getPropertyValue("--card-accent")).toBe(colorOf("alpha"));
    const chips = [...card.querySelectorAll(".household-card-tag")].map((tag) => tag.style.getPropertyValue("--chip-accent"));
    expect(chips).toEqual([colorOf("alpha"), colorOf("gamma")]);
    expect(cardOf("Carer, test").style.getPropertyValue("--card-accent")).toBe("");
  });

  it("says a third measure in the chips' tip, and what the figure and the place are in theirs", () => {
    draw();
    const card = cardOf("Single adult, test");
    expect(tipOf(card.querySelector(".household-card-tags"))).toBe("Also in 2027-28: Beta payment raised (+£9).");
    expect(tipOf(card.querySelector(".household-card-figure"))).toBe("Change in net income in 2027-28 with the policies");
    expect(tipOf(card.querySelector(".household-card-position"))).toBe("Income percentile among people in Scotland, 2027-28, with the policies");
    // Two chips or fewer: nothing more to say
    expect(tipOf(cardOf("Pensioner, test").querySelector(".household-card-tags"))).toBeNull();
  });

  it("says, muted, when the first measure to change it starts, or that none does", () => {
    draw();
    expect(tagsOf(cardOf("Pensioner, test"))).toEqual([["Beta payment raisedfrom 2029-30", true]]);
    expect(tagsOf(cardOf("Carer, test"))).toEqual([[NO_EFFECT, true]]);
    expect(cardOf("Carer, test").querySelector(".household-card-figure").textContent).toBe("No change");
  });

  it("is chosen by a click anywhere on it but its bars, once", () => {
    const onChoose = vi.fn();
    draw({ onChoose });
    const card = cardOf("Single adult, test");
    fireEvent.click(within(card).getByRole("button"));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith("single_test", 2027);
    for (const part of [".household-card-figure", ".household-card-tag", ".household-card-position", ".household-card-description"]) fireEvent.click(card.querySelector(part));
    expect(onChoose).toHaveBeenCalledTimes(5);
    for (const part of [".household-card-spark", ".household-card-spark-hit"]) fireEvent.click(card.querySelector(part));
    expect(onChoose).toHaveBeenCalledTimes(5);
  });

  it("shows it is chosen by its fill and aria-pressed, and no line against the rest of the UK", () => {
    draw({ value: "single_test" });
    expect(screen.getByRole("button", { name: "Single adult, test" }).getAttribute("aria-pressed")).toBe("true");
    expect(cardOf("Single adult, test").classList.contains("is-selected")).toBe(true);
    expect(screen.getByRole("button", { name: "Pensioner, test" }).getAttribute("aria-pressed")).toBe("false");
    expect(document.body.textContent).not.toContain("rest-of-UK");
  });

  it("keeps the file's order", () => {
    draw({ households: [CARER, SINGLE, PENSIONER] });
    const names = screen.getAllByTestId("household-card").map((card) => card.querySelector(".household-card-name").textContent);
    expect(names).toEqual(["Carer, test", "Single adult, test", "Pensioner, test"]);
  });

  it("on the pre-release file reads Placeholder, with its line and no bars, place or chips", () => {
    const waiting = { ...SINGLE, baseline_net_income: null, reform_net_income: null, change: null, by_measure: null, by_year: null };
    draw({ households: [waiting], placeholder: true, distribution: [] });
    const card = cardOf("Single adult, test");
    expect(card.querySelector(".household-card-figure").textContent).toBe("Placeholder");
    expect(card.querySelector(".household-card-description").textContent).toBe("Aged 35, working, home in council tax band C");
    for (const part of [".household-card-spark", ".household-card-position", ".household-card-tag"]) expect(card.querySelector(part)).toBeNull();
  });

  it("leaves a row empty, and in its place, where an older file has nothing for it", () => {
    const old = {
      id: "single_old",
      label: "Single adult, older file",
      year: 2027,
      baseline_net_income: 20000,
      reform_net_income: 20120,
      change: 120,
      rest_of_uk_net_income: 20300,
      scotland_minus_rest_of_uk: -180,
    };
    draw({ households: [old], distribution: undefined });
    const card = cardOf("Single adult, older file");
    expect(card.querySelector(".household-card-figure").textContent).toBe("+£120 a year");
    for (const row of [".household-card-position-row", ".household-card-description", ".household-card-tags"]) {
      expect(card.querySelector(row).textContent).toBe("");
    }
    expect(card.querySelector(".household-card-spark")).toBeNull();
    // Its icon goes by its id
    expect(card.querySelector(".household-card-icon svg").classList.contains("lucide-briefcase-business")).toBe(true);
  });

  it("has an icon for every name the file gives, and the house for another", () => {
    for (const [name, Icon] of Object.entries(EXAMPLE_ICONS)) expect(householdIcon("x", name)).toBe(Icon);
    expect(householdIcon("x", "rocket")).toBe(EXAMPLE_ICONS.house);
    expect(householdIcon("pensioner_full_state_pension")).toBe(EXAMPLE_ICONS.armchair);
  });
});

describe("the cards folded into a strip", () => {
  const strip = () => screen.queryByRole("listbox", { name: "Households" });
  const chip = (name) => screen.getByRole("option", { name });

  it("is hidden until a household is chosen, and then takes the cards' place", () => {
    const { redraw } = draw();
    expect(strip()).toBeNull();
    expect(screen.queryByRole("button", { name: "Show all households" })).toBeNull();
    redraw({ chosen: true, value: "single_test" });
    expect(strip()).toBeTruthy();
    // The grid is folded: out of the accessibility tree and the tab order
    expect(screen.queryByRole("button", { name: "Single adult, test" })).toBeNull();
    const grid = document.querySelector(".household-cards-fold");
    expect(grid.getAttribute("aria-hidden")).toBe("true");
    expect(grid.hasAttribute("inert")).toBe(true);
  });

  it("has Your household first, then a chip for each example with its icon, short name and change", () => {
    draw({ chosen: true, value: "single_test" });
    const chips = screen.getAllByRole("option");
    expect(chips.map((item) => item.textContent)).toEqual(["Your household · enter your own", "Single−£86", "PensionerNo change", "CarerNo change"]);
    expect(chips.map((item) => item.getAttribute("aria-label"))).toEqual([
      "Your household, enter your own",
      "Single, −£86 a year: Single adult, test",
      "Pensioner, No change: Pensioner, test",
      "Carer, No change: Carer, test",
    ]);
    expect(chips.map((item) => item.getAttribute("aria-selected"))).toEqual(["false", "true", "false", "false"]);
    expect(chips[1].querySelector(".lucide-briefcase-business")).toBeTruthy();
    expect(chips[1].querySelector(".household-chip-figure").classList.contains("is-loss")).toBe(true);
    // The chosen one is in its measure's colour
    expect(chips[1].style.getPropertyValue("--card-accent")).toBe(colorOf("alpha"));
  });

  it("shows no figure on a chip while the figures are placeholders", () => {
    draw({ chosen: true, value: "single_test", placeholder: true });
    expect(chip(/^Single/).textContent).toBe("Single");
    expect(chip(/^Single/).style.getPropertyValue("--card-accent")).toBe("");
  });

  it("names a chip in full on an older file, which gives no short name", () => {
    const { short: _short, ...old } = SINGLE;
    draw({ households: [old], chosen: true, value: "single_test" });
    expect(chip(/^Single adult, test/).getAttribute("aria-label")).toBe("Single adult, test, −£86 a year");
  });

  it("shows your household's change on its chip once calculated, and which is chosen", () => {
    draw({ chosen: true, yoursSelected: true, yoursChange: 88.2 });
    const yours = chip(/^Your household/);
    expect(yours.textContent).toBe("Your household+£88");
    expect(yours.getAttribute("aria-label")).toBe("Your household, +£88 a year");
    expect(yours.getAttribute("aria-selected")).toBe("true");
    expect(yours.getAttribute("aria-controls")).toBe("form");
  });

  it("offers the questions, not your own household, with no calculator", () => {
    draw({ chosen: true, value: "single_test", live: false });
    expect(chip(/^Your household/).textContent).toBe("Your household · see the questions");
  });

  it("is one tab stop: the arrow keys, Home and End move between chips, Enter or Space chooses, a click chooses at once", () => {
    const onChoose = vi.fn();
    const onYours = vi.fn();
    draw({ chosen: true, value: "single_test", onChoose, onYours });
    const stops = () => screen.getAllByRole("option").map((item) => item.tabIndex);
    expect(stops()).toEqual([-1, 0, -1, -1]);
    fireEvent.keyDown(strip(), { key: "ArrowRight" });
    expect(stops()).toEqual([-1, -1, 0, -1]);
    expect(document.activeElement).toBe(chip(/^Pensioner/));
    fireEvent.keyDown(strip(), { key: "End" });
    expect(document.activeElement).toBe(chip(/^Carer/));
    fireEvent.keyDown(strip(), { key: "Enter" });
    expect(onChoose).toHaveBeenLastCalledWith("carer_test", 2027);
    fireEvent.keyDown(strip(), { key: "Home" });
    expect(document.activeElement).toBe(chip(/^Your household/));
    fireEvent.keyDown(strip(), { key: " " });
    expect(onYours).toHaveBeenCalledTimes(1);
    fireEvent.click(chip(/^Pensioner/));
    expect(onChoose).toHaveBeenLastCalledWith("pensioner_test", 2027);
  });

  it("opens the full grid with Show all households, and a choice there folds it again", () => {
    const onChoose = vi.fn();
    draw({ chosen: true, value: "single_test", onChoose });
    const button = screen.getByRole("button", { name: "Show all households" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(button.getAttribute("aria-controls")).toBe("household-cards-grid");
    fireEvent.click(button);
    expect(screen.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded")).toBe("true");
    expect(strip()).toBeNull();
    expect(screen.getByRole("button", { name: "Single adult, test" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Pensioner, test" }));
    expect(onChoose).toHaveBeenCalledWith("pensioner_test", 2027);
    expect(screen.getByRole("button", { name: "Show all households" })).toBeTruthy();
    expect(strip()).toBeTruthy();
  });

  it("keeps the focus on the household when the part holding it folds away", () => {
    const { redraw } = draw();
    act(() => screen.getByRole("button", { name: "Pensioner, test" }).focus());
    redraw({ chosen: true, value: "pensioner_test" });
    expect(document.activeElement).toBe(chip(/^Pensioner/));
    // Back to the cards (the form closed with nothing chosen): the banner
    redraw();
    expect(document.activeElement).toBe(screen.getByTestId("household-yours"));
  });
});

describe("the Enter your own household banner", () => {
  const banner = () => screen.getByTestId("household-yours");
  const action = () => banner().querySelector(".household-yours-action").textContent;

  it("says what it does and how long the calculator takes", () => {
    draw();
    expect(banner().textContent).toContain("Enter your own household");
    expect(banner().querySelector(".household-yours-lead").textContent).toBe("See how the Budget changes your income, in about a minute.");
    expect(action()).toBe("Enter your household");
    expect(banner().getAttribute("aria-pressed")).toBe("false");
    expect(banner().getAttribute("aria-controls")).toBe("form");
  });

  it("names the policies, not the Budget, while the figures are not the final ones", () => {
    draw({ provisional: true });
    expect(banner().querySelector(".household-yours-lead").textContent).toBe("See how the policies change your income, in about a minute.");
  });

  it("offers to hide your answers while the form is open, and to change them once calculated, with the result", () => {
    const { redraw } = draw({ formOpen: true, yoursSelected: true, chosen: true });
    expect(action()).toBe("Hide your answers");
    expect(banner().getAttribute("aria-pressed")).toBe("true");
    expect(banner().querySelector(".household-yours-result")).toBeNull();
    redraw({ yoursSelected: true, chosen: true, yoursChange: -12.4 });
    expect(action()).toBe("Change your answers");
    expect(banner().querySelector(".household-yours-result").textContent).toBe("Your result−£12 a year");
    redraw({ yoursSelected: true, chosen: true, yoursChange: 0.2 });
    expect(banner().querySelector(".household-yours-result").textContent).toBe("Your resultNo change");
  });

  it("says the calculator is not available yet, and offers the questions, in a build without one", () => {
    const { redraw } = draw({ live: false });
    expect(banner().querySelector(".household-yours-lead").textContent).toBe(
      "Not available for this analysis yet. The example households below are computed for this analysis.",
    );
    expect(action()).toBe("See the questions");
    redraw({ live: false, formOpen: true });
    expect(action()).toBe("Hide the questions");
  });
});
