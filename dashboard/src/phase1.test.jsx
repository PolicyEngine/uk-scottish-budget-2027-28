import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The committed setting, not the tests' "everything" (test/everythingPublished.js)
vi.unmock("./lib/publishedViews.json");
// Whether the current-law outlook's file would be fetched
const asked = vi.hoisted(() => []);
vi.mock("./components/outlook/outlookData", async (importOriginal) => ({
  ...(await importOriginal()),
  useOutlook: (enabled = true) => {
    asked.push(enabled);
    return { status: "missing", doc: null };
  },
}));

import forecasts from "../public/data/sfc_forecasts.json";
import results from "../public/data/results.json";
import SETTING from "./lib/publishedViews.json";
import Dashboard, { VIEWS, viewFromLocation } from "./components/Dashboard";
import { BOOT_SUBS, BOOT_TABS, BOOT_VIEW_SCRIPT, bootView } from "./utils/bootView";
import { DEEP_LINK_HASHES, opensLanding } from "./utils/landing";
import { SKELETON_SUB_TABS, SKELETON_VIEWS } from "./components/publication/ViewSkeleton";
import { RELEASED_METADATA } from "./lib/release.mjs";
import { heldMeasures } from "./components/policies/policyStatus";

// The whole page is drawn, several times over: seconds on a busy machine, and
// a test that runs out of time leaves the next ones a page they cannot draw
vi.setConfig({ testTimeout: 30_000 });

// This phase's own tests: with every view published they have nothing to check
const phaseOne = SETTING.published === "phase-1" ? describe : describe.skip;

const open = (search = "") => {
  window.history.replaceState(null, "", `/${search}`);
  return render(<Dashboard data={results} forecasts={forecasts} />);
};
const shownText = () => document.body.textContent;
const links = () => [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
const tabs = () => screen.getAllByRole("tab").map((tab) => tab.textContent);
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));
const modelled = heldMeasures(results.measures);

beforeEach(() => {
  asked.length = 0;
  window.history.replaceState(null, "", "/");
});
afterEach(cleanup);

// Words for what the page does not show in this phase
const NOT_SHOWN = /population impact|distributional|income decile|who gains|losers|poverty|living standards|under review|reviewing|not yet published|not published yet/i;

phaseOne("what is published", () => {
  it("is the household calculator, the forecast changes and the policies", () => {
    expect(VIEWS.map((view) => view.value)).toEqual(["household", "outlook", "policies"]);
    expect(BOOT_TABS).toEqual(["household", "outlook", "policies"]);
    expect(BOOT_SUBS).toEqual({ outlook: ["forecast"] });
    expect(SKELETON_VIEWS).toEqual(["household", "outlook:forecast", "policies"]);
    // One sub-tab left: no row of them
    expect(SKELETON_SUB_TABS).toEqual({});
    open("?tab=household");
    expect(tabs()).toEqual(["Household calculator", "Pre-measures forecast", "Policies"]);
  });

  const hidden = [
    "?tab=dashboard",
    "?tab=dashboard&sub=finances",
    "?tab=dashboard&sub=ruk",
    "?tab=dashboard&sub=living",
    "?tab=methodology",
    "?tab=nonsense",
  ];
  it.each(hidden)("opens the calculator from the address of a hidden view: %s", (search) => {
    open(search);
    expect(viewFromLocation({ search })).toBe("household");
    expect(bootView({ search, hash: "" })).toBe("household");
    expect(screen.getByTestId("household-view")).toBeTruthy();
    expect(window.location.search).toBe("?tab=household");
  });

  it.each(["?tab=outlook", "?tab=outlook&sub=living", "?tab=outlook&sub=poverty", "?tab=outlook&sub=forecast"])(
    "opens Forecast changes, with no sub-tabs, from %s",
    (search) => {
      open(search);
      expect(bootView({ search, hash: "" })).toBe("outlook:forecast");
      expect(screen.getByTestId("forecast-changes")).toBeTruthy();
      expect(document.querySelector(".sub-tabs")).toBeNull();
      expect(document.querySelector(".app").hasAttribute("data-sub-band")).toBe(false);
      expect(window.location.search).toBe("?tab=outlook");
      // The current-law outlook's file is not read
      expect(asked).not.toContain(true);
    },
  );

  it("drops a year or a selection from the address, as no view has those pills", () => {
    open("?tab=policies&year=2029&policies=scottish_property_income_rates");
    expect(window.location.search).toBe("?tab=policies");
    expect(document.querySelector(".band-year")).toBeNull();
    expect(document.querySelector(".band-policy")).toBeNull();
    expect(document.querySelector(".app").dataset.band).toBe("compact");
  });

  it("reads the same rule before the page's code runs", () => {
    expect(BOOT_VIEW_SCRIPT).not.toMatch(/dashboard|methodology|living/);
    expect(DEEP_LINK_HASHES).toEqual([]);
    expect(opensLanding({ search: "", hash: "#deciles" })).toBe(true);
  });
});

phaseOne("the words and links", () => {
  it("land on the three published views, and say only what they show", () => {
    open("");
    const boxes = [...document.querySelectorAll(".landing-box")];
    expect(boxes.map((box) => new URLSearchParams(box.getAttribute("href")).get("tab"))).toEqual(["household", "outlook", "policies"]);
    expect(document.querySelector(".landing").textContent).not.toMatch(NOT_SHOWN);
    expect(document.querySelector(".landing").textContent).not.toMatch(/revenue|fiscal and distributional/i);
    fireEvent.click(screen.getByText("Economy forecasts"));
    expect(window.location.search).toBe("?tab=outlook");
  });

  it("are the same in the About drawer", () => {
    open("?tab=policies");
    fireEvent.click(screen.getByRole("button", { name: "About this dashboard" }));
    const drawer = screen.getByRole("dialog");
    const rows = [...drawer.querySelectorAll(".landing-row")].filter((row) => row.getAttribute("href")?.startsWith("?"));
    expect(rows.map((row) => new URLSearchParams(row.getAttribute("href")).get("tab"))).toEqual(["household", "outlook", "policies"]);
    expect(drawer.textContent).not.toMatch(NOT_SHOWN);
  });

  /** Every disclosure and group open: no link to a hidden view, and no words for one. */
  const leadsNowhereHidden = async () => {
    await settle();
    for (const button of document.querySelectorAll('button[aria-expanded="false"]')) fireEvent.click(button);
    await settle();
    expect(links().filter((href) => /tab=(dashboard|methodology)|sub=(living|poverty|ruk|finances|all|age)\b|#deciles/.test(href))).toEqual([]);
    expect(shownText()).not.toMatch(/More in Methodology|See its effect|See with the policies/);
  };

  it.each(["", "?tab=household", "?tab=outlook", "?tab=policies"])("never lead to a hidden view from %j, whatever is opened", async (search) => {
    open(search);
    await leadsNowhereHidden();
  });

  it.each([...new Set(results.households.map((row) => row.id))])("never lead to a hidden view from the result of %s", async (id) => {
    open("?tab=household");
    fireEvent.click(screen.getByRole("button", { name: results.households.find((row) => row.id === id).label }));
    await leadsNowhereHidden();
  });

  it("promise nothing the page does not show in a link's preview", () => {
    const texts = [RELEASED_METADATA.description, RELEASED_METADATA.openGraph.description, RELEASED_METADATA.twitter.description];
    for (const text of texts) {
      expect(text).toMatch(/household calculator/i);
      expect(text).not.toMatch(/costs|by income|by age|rest of the UK/i);
    }
    expect(RELEASED_METADATA.openGraph.images[0].url).toMatch(/og-phase-1\.png$/);
  });
});

phaseOne("the household calculator", () => {
  const year = (value) => fireEvent.click(document.querySelector(`[data-year="${value}"]`));
  const chosenYear = () => document.querySelector('[data-year][aria-checked="true"]').dataset.year;
  const card = (id) => {
    const { label } = results.households.find((row) => row.id === id);
    return screen.getByRole("button", { name: label }).closest("[data-testid=household-card]");
  };
  const figure = (id) => card(id).querySelector(".household-card-figure").textContent;

  it("opens on 2027-28 and offers 2026-27", () => {
    open("?tab=household");
    expect([...document.querySelectorAll("[data-year]")].map((b) => b.textContent)).toEqual(["2026-27", "2027-28"]);
    expect(chosenYear()).toBe("2027");
    expect(screen.getByTestId("household-year").textContent).toContain("In force in 2027-28: Scottish property income rates.");
    year(2026);
    expect(screen.getByTestId("household-year").textContent).toContain("In force in 2026-27: £100 Household Energy Payment.");
  });

  it("shows on each card the year its household changes in, whichever is chosen", () => {
    open("?tab=household");
    // The payment is in 2026-27, the property rates from 2027-28. Bands A to D get it, and Band F on Council Tax
    // Reduction; Band E that pays its bill in full does not
    for (const chosen of [2027, 2026]) {
      year(chosen);
      for (const id of ["single_25k", "single_45k", "pensioner_band_f", "lone_parent_under_one", "carer_part_time"]) {
        expect(figure(id), `${id} ${chosen}`).toBe("+£100 in 2026-27");
      }
      for (const id of ["single_60k", "single_100k"]) expect(figure(id), `${id} ${chosen}`).toBe("No change");
      // The landlord changes in both years: the year chosen, and a chip for the other
      expect(figure("landlord_45k"), chosen).toBe(chosen === 2027 ? "−£300 in 2027-28" : "+£100 in 2026-27");
      expect(card("landlord_45k").textContent, chosen).toContain(chosen === 2027 ? "in 2026-27" : "from 2027-28");
    }
  });

  it("draws each card's bars from 2026-27", () => {
    open("?tab=household");
    const label = (id) => within(card(id)).getByRole("group").getAttribute("aria-label");
    expect(label("landlord_45k")).toMatch(/^Change in net income by year: 2026-27 \+£100, 2027-28 −£300 a year, 2028-29 /);
    expect(label("pensioner_band_f")).toMatch(/^Change in net income by year: 2026-27 \+£100, 2027-28 No change, /);
  });

  it("has the payment as the Budget's in Bands A to D too", () => {
    open("?tab=household");
    fireEvent.click(screen.getByRole("button", { name: /^Single adult earning £25,000$/ }));
    const result = screen.getByTestId("household-result");
    expect(result.textContent).toContain("Your result, 2026-27");
    // The tile counts up from £0; the sentence says it at once
    expect(result.textContent).toContain("Benefits rise by £100 in 2026-27, all from Household Energy Payment");
    const row = results.households.find((h) => h.id === "single_25k" && h.year === 2026);
    const paid = row.programmes.find((p) => p.id === "household_energy_payment");
    expect(paid).toMatchObject({ label: "Household Energy Payment", baseline: 0, reform: 100, change: 100 });
  });

  it("opens an example's result in the year its card shows", () => {
    open("?tab=household");
    fireEvent.click(screen.getByRole("button", { name: /^Pensioner on a low income/ }));
    expect(chosenYear()).toBe("2026");
    expect(screen.getByTestId("household-result").textContent).toContain("Your result, 2026-27");
    // The year can still be changed: nothing from the payment after
    year(2027);
    expect(screen.getByTestId("household-result").textContent).toContain("Your result, 2027-28");
    expect(document.querySelector('[data-tile="change"]').textContent).toContain("No change");
  });

  it("has the payment as a row of its own, and no estimated council tax caveat", () => {
    open("?tab=household");
    fireEvent.click(screen.getByRole("button", { name: /^Pensioner on a low income/ }));
    const result = screen.getByTestId("household-result").textContent;
    expect(result).toContain("Household Energy Payment");
    expect(result).not.toContain("Discretionary Housing Payment");
    expect(result).not.toContain("estimated council tax bill");
    expect(document.querySelector('[data-tile="change"]').textContent).toContain("in 2026-27, with the policies");
    expect(result).toContain("Benefits rise by £100 in 2026-27");
  });

  it("leaves out what compares the household with other people in Scotland", () => {
    open("?tab=household");
    fireEvent.click(screen.getByRole("button", { name: /with £5,000 of rental profit$/ }));
    expect(screen.queryByTestId("where-you-sit")).toBeNull();
    expect([...document.querySelectorAll("[data-tile]")].map((tile) => tile.dataset.tile)).toEqual(["change", "share", "rest-of-uk"]);
    expect(shownText()).not.toMatch(/percentile|income tenth|Where you sit/i);
    expect(document.querySelector(".household-card-position-row")).toBeNull();
    // What uses no survey data stays
    for (const words of ["How each policy changes your income", "Your income, taxes and benefits", "Across earnings", "Against the rest of the UK"]) {
      expect(shownText()).toContain(words);
    }
  });
});

phaseOne("the Policies tab", () => {
  const cardOf = (id) => document.querySelector(`[data-measure="${id}"]`);
  const group = (title) => screen.getByRole("button", { name: title });

  it("models the two policies in the calculator, and says so plainly", () => {
    open("?tab=policies");
    expect(modelled.map((m) => m.id)).toEqual(["scottish_property_income_rates", "council_tax_energy_credit"]);
    const cards = document.querySelectorAll("#policy-details [data-testid=policy-card]");
    expect([...cards].map((card) => card.dataset.measure)).toEqual(modelled.map((m) => m.id));
    for (const { id } of modelled) {
      const text = cardOf(id).textContent;
      expect(text).toContain("In the household calculator");
      expect(text).not.toMatch(/Costed|review|Model notes|See its effect|Not published yet/i);
    }
    const payment = cardOf("council_tax_energy_credit").textContent;
    expect(payment).toContain("2026-27 only");
    // One measure, as the Government's analysis counts it among the Budget's decisions
    expect(payment).toContain("£100 Household Energy Payment");
    expect(payment).toContain("Payment to each home in council tax Bands A to D, and to homes on Council Tax Reduction in Bands E to H");
    // Chapter 1 does not name it or its month: Part Two of the distributional analysis does
    expect([...cardOf("council_tax_energy_credit").querySelectorAll("a[href^='https://']")].map((a) => a.getAttribute("href"))).toEqual([
      "https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/1/",
      "https://www.gov.scot/publications/scottish-budget-2027-2028-distributional-analysis/pages/4/",
    ]);
  });

  it("says nothing of a statement still to come", () => {
    open("?tab=policies");
    for (const title of [/^In the Budget, not modelled/, /^Decided before the Budget/]) fireEvent.click(group(title));
    expect(document.querySelector("main")?.textContent ?? shownText()).not.toMatch(/in the statement|not yet set|A statement/i);
  });

  it("puts what was decided before the Budget in the baseline, and nothing of the payment", () => {
    open("?tab=policies");
    fireEvent.click(group(/^Decided before the Budget/));
    const baseline = results.measures.filter((m) => m.in_baseline);
    expect(baseline.length).toBeGreaterThan(10);
    for (const measure of baseline) expect(cardOf(measure.id).textContent, measure.id).toContain("In our baseline");
    expect(baseline.some((m) => m.name.includes("Energy Payment"))).toBe(false);
  });

  it("keeps the Commission's costing where there is one, and says nothing of one where there is not", () => {
    open("?tab=policies");
    for (const title of [/^In the Budget, not modelled/, /^Decided before the Budget/]) fireEvent.click(group(title));
    expect(within(cardOf("scottish_property_income_rates")).getByText("Official costing")).toBeTruthy();
    const costed = new Set(results.official_costings.map((row) => row.measure_id));
    for (const measure of results.measures) {
      expect(Boolean(within(cardOf(measure.id)).queryByText("Official costing")), measure.id).toBe(costed.has(measure.id));
    }
    expect(shownText()).not.toContain("Not published yet");
  });

  it("gives every measure we do not model its picture and its lines", () => {
    open("?tab=policies");
    fireEvent.click(group(/^In the Budget, not modelled/));
    const notModelled = results.measures.filter((m) => !m.in_baseline && !modelled.includes(m));
    expect(notModelled.length).toBeGreaterThan(10);
    for (const measure of notModelled) {
      const card = within(cardOf(measure.id));
      for (const line of ["Starts", "Ends", "For a household", "Who it reaches", "Why we leave it out", "What changes"]) {
        expect(card.getByText(line), `${measure.id}: ${line}`).toBeTruthy();
      }
      expect(card.getByRole("img").getAttribute("aria-label").length, measure.id).toBeGreaterThan(20);
      expect(cardOf(measure.id).querySelector('a[href^="https://www.gov.scot/"]'), measure.id).toBeTruthy();
      expect(cardOf(measure.id).textContent, measure.id).toContain(measure.basis_note);
    }
    // Every business tax in the Budget
    for (const name of ["Non-domestic rates", "Air Departure Tax", "Landfill Tax", "Aggregates Tax", "Building Safety Levy"]) {
      expect(notModelled.some((m) => m.name.includes(name)), name).toBe(true);
    }
  });
});

phaseOne("the committed results.json", () => {
  it("holds no population result", () => {
    const tables = ["decile_impact", "winners_losers", "poverty", "council_tax_bands", "scotland_vs_rest_of_uk", "council_impact"];
    for (const table of [...tables, "age_impact", "gini_change", "growth_effect", "household_scatter", "income_distribution"]) {
      expect(results[table], table).toEqual([]);
    }
    for (const measure of results.measures) {
      expect(measure.budgetary_impact, measure.id).toBeNull();
      expect(measure.caveats, measure.id).toEqual([]);
    }
  });

  it("is the final file, with every example in both years", () => {
    expect(results.meta).toMatchObject({ status: "published", placeholder: false, budget_year: 2027 });
    const ids = [...new Set(results.households.map((row) => row.id))];
    for (const id of ids) {
      expect(results.households.filter((row) => row.id === id).map((row) => row.year).sort()).toEqual([2026, 2027]);
    }
  });
});
