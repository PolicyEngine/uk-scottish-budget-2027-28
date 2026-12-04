import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import results from "../test/templateResults.json";
import Dashboard, { POLICIES_INACTIVE, SUBS, VIEWS, YEAR_INACTIVE } from "./Dashboard";
import { NOT_AVAILABLE, PENDING } from "./NotAvailable";
import { SKELETON_SUB_TABS } from "./publication/ViewSkeleton";
import { OUTLOOK_SUB_TABS } from "../views/OutlookView";
import { BOOT_SUBS, bootView } from "../utils/bootView";

beforeEach(() => window.history.replaceState(null, "", "/"));
afterEach(cleanup);

const open = (search) => {
  window.history.replaceState(null, "", `/${search}`);
  return render(<Dashboard data={results} />);
};
const charted = results.measures.filter((m) => Array.isArray(m.budgetary_impact));
const policiesPill = () => screen.getByRole("button", { name: /^Policies/ });

describe("Dashboard", () => {
  it("states the pre-release notice once, in the banner, not again on the page", () => {
    open("?tab=dashboard");
    expect(document.body.textContent).not.toContain(results.meta.notice);
  });

  it("opens on the landing page at the bare address, its boxes opening the views", () => {
    open("");
    expect(screen.getByRole("heading", { name: /Scottish Budget 2027-28: fiscal and distributional analysis/ })).toBeTruthy();
    expect(document.querySelector(".view-tabs-bar").hidden).toBe(true);
    fireEvent.click(screen.getByText("The Budget and society"));
    expect(window.location.search).toContain("tab=dashboard");
    expect(document.querySelector(".view-tabs-bar").hidden).toBe(false);
  });

  it("offers one row per measure with figures in the Policies pill, read from the catalogue", () => {
    open("?tab=dashboard");
    expect(policiesPill().getAttribute("aria-label")).toContain(`All ${charted.length} policies`);
    fireEvent.click(policiesPill());
    const rows = document.querySelectorAll(".policy-item");
    expect(rows).toHaveLength(charted.length);
    expect(charted.length).toBeGreaterThan(0);
  });

  it("never offers a measure without figures in the Policies pill", () => {
    open("?tab=dashboard");
    fireEvent.click(policiesPill());
    const names = [...document.querySelectorAll(".policy-item")].map((row) => row.textContent);
    for (const m of results.measures.filter((x) => !Array.isArray(x.budgetary_impact))) {
      expect(names.some((name) => name.includes(m.name))).toBe(false);
    }
  });

  it("writes a chosen selection to the address and keeps it across views", () => {
    open("?tab=dashboard");
    fireEvent.click(policiesPill());
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(document.querySelector(".policy-item input"));
    expect(window.location.search).toMatch(/policies=[a-z_]+/);
    const chosen = new URLSearchParams(window.location.search).get("policies");
    fireEvent.click(screen.getByRole("tab", { name: "Methodology" }));
    expect(window.location.search).toContain("tab=methodology");
    expect(new URLSearchParams(window.location.search).get("policies")).toBe(chosen);
  });

  it("offers every policy back when none is selected", () => {
    open("?tab=dashboard");
    fireEvent.click(policiesPill());
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByText(/Select policies to analyse their impact/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "All policies" }));
    expect(policiesPill().getAttribute("aria-label")).toContain(`All ${charted.length} policies`);
  });

  it("has the five view tabs and writes ?tab= to the address", () => {
    open("?tab=dashboard");
    for (const v of VIEWS) expect(screen.getByRole("tab", { name: v.label })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Policies" }));
    expect(window.location.search).toContain("tab=policies");
    expect(screen.getAllByTestId("policy-card")).toHaveLength(results.measures.length);
  });

  it("wires every Population impact sub-tab to its panel", () => {
    open("?tab=dashboard");
    for (const s of SUBS) {
      const tab = screen.getByRole("tab", { name: s.label });
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-selected")).toBe("true");
      expect(document.getElementById(tab.getAttribute("aria-controls"))).toBeTruthy();
    }
  });

  it("opens the tab and sub-tab named in the address", () => {
    open("?tab=dashboard&sub=age");
    expect(screen.getByRole("tab", { name: "By age" }).getAttribute("aria-selected")).toBe("true");
    cleanup();
    open("?tab=methodology");
    expect(screen.getByTestId("replication").textContent).toContain(results.meta.engine_label);
    expect(screen.getByTestId("replication").textContent).toContain("certified in policyengine");
  });

  it("keeps the year in the address, and fades the pills on views they do not change", () => {
    open("?tab=dashboard");
    const yearPill = screen.getByRole("button", { name: /^Year 2027-28/ });
    fireEvent.click(yearPill);
    fireEvent.click(screen.getByRole("option", { name: /2028-29/ }));
    expect(window.location.search).toContain("year=2028");
    fireEvent.click(screen.getByRole("tab", { name: "Policies" }));
    expect(screen.getByRole("button", { name: new RegExp(YEAR_INACTIVE) }).getAttribute("aria-disabled")).toBe("true");
    expect(policiesPill().getAttribute("aria-label")).toContain(POLICIES_INACTIVE);
  });

  it("opens on the first year with an effect where the Budget year has none, and every tab follows it", () => {
    const years = [{ year: 2026, label: "2026-27" }, ...results.meta.years];
    const measures = results.measures.map((m) =>
      Array.isArray(m.budgetary_impact)
        ? { ...m, budgetary_impact: years.map(({ year }) => ({ year, value_bn: year === 2026 ? -0.2 : 0 })) }
        : m,
    );
    window.history.replaceState(null, "", "/?tab=dashboard");
    render(<Dashboard data={{ ...results, measures, meta: { ...results.meta, years, budget_year: 2027 } }} />);
    expect(screen.getByRole("button", { name: /^Year 2026-27/ })).toBeTruthy();
    // The default stays out of the address
    expect(window.location.search).not.toContain("year=");
    fireEvent.click(screen.getByRole("tab", { name: "Scotland and rest of UK" }));
    // The income lines are in every year: the band's
    expect(document.body.textContent).toContain("Net income at each level of income in 2026-27");
    // The calculator is in the band's year too, with no choice of its own
    fireEvent.click(screen.getByRole("tab", { name: "Household calculator" }));
    expect(screen.getByRole("button", { name: /^Year 2026-27/ }).getAttribute("aria-disabled")).not.toBe("true");
    expect(screen.queryByRole("radiogroup", { name: "Year" })).toBeNull();
  });

  it("names the policies under review over the population results, and does not offer them", () => {
    const held = charted[0];
    const measures = results.measures.map((m) =>
      m.id === held.id ? { ...m, status: "held", reason: "We are reviewing the data.", budgetary_impact: null } : m,
    );
    window.history.replaceState(null, "", "/?tab=dashboard");
    render(<Dashboard data={{ ...results, measures }} />);
    expect(screen.getByTestId("held-line").textContent).toContain(held.name);
    fireEvent.click(policiesPill());
    const names = [...document.querySelectorAll(".policy-item")].map((row) => row.textContent);
    expect(names).toHaveLength(charted.length - 1);
    expect(names.some((name) => name.includes(held.name))).toBe(false);
  });

  it("counts a single policy without calling it all of them", () => {
    const only = charted[0];
    const measures = results.measures.map((m) => (m.id === only.id ? m : { ...m, budgetary_impact: null }));
    window.history.replaceState(null, "", "/?tab=dashboard");
    render(<Dashboard data={{ ...results, measures }} />);
    expect(policiesPill().getAttribute("aria-label")).toMatch(/^Policies 1 policy, /);
    expect(policiesPill().textContent).toContain("1 policy");
    expect(policiesPill().textContent).not.toContain("All");
  });

  it("has no line about policies under review when there are none", () => {
    open("?tab=dashboard");
    expect(screen.queryByTestId("held-line")).toBeNull();
  });

  it("gives every example household a card with a placeholder stamp", () => {
    open("?tab=household");
    const cards = screen.getAllByTestId("household-card");
    expect(cards).toHaveLength(results.households.length);
    for (const card of cards) expect(within(card).getByText("Placeholder")).toBeTruthy();
  });

  it("says plainly where this analysis has no figures, never drawing an empty chart", () => {
    // By age draws from age_impact (ByAgeView.test.jsx): a file without the table says so, card by card
    const { age_impact: _age, ...withoutAge } = results;
    window.history.replaceState(null, "", "/?tab=dashboard&sub=age");
    render(<Dashboard data={withoutAge} />);
    expect(within(screen.getByTestId("by-age-view")).getAllByText(NOT_AVAILABLE)).toHaveLength(3);
    fireEvent.click(screen.getByRole("tab", { name: "Living standards" }));
    // Its two cards: not available while the file has no table for them, pending once it has empty ones
    const living = within(screen.getByTestId("living-standards-view"));
    expect(living.queryAllByText(NOT_AVAILABLE).length + living.queryAllByText(PENDING).length).toBe(2);
    fireEvent.click(screen.getByRole("tab", { name: "Pre-measures forecast" }));
    // The hidden Population impact panel's sub-tabs are out of the
    // accessibility tree, so these are the forecast's own
    expect(screen.getByRole("tab", { name: "Forecast changes" })).toBeTruthy();
    for (const label of ["Living standards", "Poverty"]) {
      const tab = screen.getByRole("tab", { name: label });
      fireEvent.click(tab);
      const panel = document.getElementById(tab.getAttribute("aria-controls"));
      expect(within(panel).getAllByText(NOT_AVAILABLE).length).toBeGreaterThan(0);
    }
  });

  it("never skips a heading level under the page's one h1", () => {
    for (const search of ["?tab=dashboard", "?tab=household", "?tab=policies", "?tab=methodology", "?tab=outlook"]) {
      cleanup();
      open(search);
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      let previous = 1;
      for (const heading of document.querySelectorAll("h1, h2, h3, h4")) {
        if (heading.closest("[hidden]")) continue;
        const level = Number(heading.tagName[1]);
        expect(level, `${search}: ${heading.textContent}`).toBeLessThanOrEqual(previous + 1);
        previous = level;
      }
    }
  });

  it("keeps the placeholders a link shows before the page's code runs in step with the views", () => {
    expect(SKELETON_SUB_TABS.outlook).toEqual(OUTLOOK_SUB_TABS);
    expect(BOOT_SUBS.dashboard).toEqual(SUBS.map((s) => s.value));
    expect(BOOT_SUBS.outlook).toEqual(OUTLOOK_SUB_TABS.map((s) => s.value));
    expect(bootView({ search: "?tab=dashboard&sub=ruk", hash: "" })).toBe("dashboard:ruk");
    expect(bootView({ search: "?tab=dashboard&sub=nope", hash: "" })).toBe("dashboard:finances");
    expect(bootView({ search: "?tab=policies", hash: "" })).toBe("policies");
    expect(bootView({ search: "", hash: "#deciles" })).toBe("dashboard:all");
  });

  it("opens the About drawer from the edge tab", () => {
    open("?tab=dashboard");
    fireEvent.click(screen.getByRole("button", { name: "About this dashboard" }));
    const drawer = screen.getByRole("dialog");
    expect(within(drawer).getByText("About this dashboard")).toBeTruthy();
    expect(within(drawer).getByText("In this dashboard")).toBeTruthy();
  });

  it("shows no internal ids, route slugs or code paths on the policy cards", () => {
    open("?tab=policies");
    for (const text of screen.getAllByTestId("policy-card-text").map((n) => n.textContent)) {
      expect(text).not.toMatch(/PLACEHOLDER|TRAP|measures\/|\b[a-z]+_[a-z_]+\b|dashboard-param|needs-pe-uk-first|not-computable/);
    }
  });

  it("marks a measure that starts after the Budget year", () => {
    // No measure in the template starts later, so one is made to.
    window.history.replaceState(null, "", "/?tab=policies");
    const measures = results.measures.map((m) => (m.status === "not-computable" ? { ...m, first_year: 2028 } : m));
    render(<Dashboard data={{ ...results, measures }} />);
    expect(screen.getAllByText(/^From 2028-29$/).length).toBeGreaterThan(0);
  });
});
