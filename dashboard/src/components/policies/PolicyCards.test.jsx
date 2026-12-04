import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import results from "../../test/templateResults.json";
import published from "../../../public/data/results.json";
import PoliciesView from "../../views/PoliciesView";
import { buildMeasureCatalogue } from "../../utils/measureCatalogue";
import { yearLabel } from "../../utils/displayYears";
import { OPEN_VIEW_EVENT } from "../../utils/methodLink";
import { isModelled, STATUS_LABEL, whyNotModelled } from "./policyStatus";
import { cardFacts, cardPills, IN_BASELINE, WHAT_CHANGES_PENDING } from "./PolicyCard";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { COSTING_PENDING, costingPreview, costingRows } from "./OfficialCosting";
import { BASELINE_TITLE, UNMODELLED_TITLE } from "./UnmodelledMeasures";

const REPO = "https://github.com/PolicyEngine/uk-scottish-budget-2027-28";
const catalogue = buildMeasureCatalogue(results.measures);
const budgetYear = results.meta.years[0].year;
const modelled = catalogue.measures.filter(isModelled);
// The Budget's measures we do not model; decisions made before it are a group of their own
const notModelled = catalogue.measures.filter((m) => !isModelled(m) && !m.in_baseline);

// Internal ids, route slugs and code paths, which no card may show
const INTERNAL = /PLACEHOLDER|TRAP|measures\/|\b[a-z]+_[a-z_]+\b|dashboard-param|dashboard-structural|needs-pe-uk-first|not-computable/;

function renderView(overrides = {}) {
  const onShowEffect = vi.fn();
  const view = render(
    <PoliciesView
      data={results}
      catalogue={catalogue}
      years={results.meta.years}
      repoUrl={REPO}
      onShowEffect={onShowEffect}
      {...overrides}
    />,
  );
  return { ...view, onShowEffect };
}

const cardOf = (id) => document.getElementById(`policy-${id}`);

/** The view on the template with these measures in place of its own (and any other changes to the file). */
function renderWith(measures, changes = {}, overrides = {}) {
  return renderView({ data: { ...results, ...changes, measures }, catalogue: buildMeasureCatalogue(measures), ...overrides });
}

beforeEach(() => window.history.replaceState(null, "", "/?tab=policies"));
afterEach(cleanup);

describe("Policies view", () => {
  it("gives every measure in results.json one card, with its anchor", () => {
    renderView();
    const cards = screen.getAllByTestId("policy-card");
    expect(cards).toHaveLength(results.measures.length);
    expect(screen.getAllByTestId("policy-card-text")).toHaveLength(results.measures.length);
    for (const m of results.measures) expect(cardOf(m.id)).toBeTruthy();
  });

  it("lists the modelled measures in the catalogue's order, then those it does not model, then the baseline", () => {
    renderView();
    const order = screen.getAllByTestId("policy-card").map((card) => card.dataset.measure);
    const baseline = catalogue.measures.filter((m) => m.in_baseline);
    expect(order).toEqual([...modelled, ...notModelled, ...baseline].map((m) => m.id));
    expect(modelled.length).toBeGreaterThan(0);
    expect(notModelled.length).toBeGreaterThan(0);
  });

  it("shows no internal ids, route slugs or code paths anywhere on a card", () => {
    renderView();
    for (const card of screen.getAllByTestId("policy-card")) {
      expect(card.textContent, card.dataset.measure).not.toMatch(INTERNAL);
    }
  });

  it("says each status in plain words, and the route only where it adds to it", () => {
    const placeholder = modelled[0];
    expect(cardFacts(placeholder, budgetYear).map((f) => f.value)).toEqual([
      yearLabel(budgetYear),
      STATUS_LABEL[placeholder.status],
      placeholder.route_label,
    ]);
    const ledger = { ...notModelled[0], status: "ledger", route_label: STATUS_LABEL.ledger };
    expect(cardFacts(ledger, budgetYear).map((f) => f.key)).toEqual(["starts", "status"]);
    expect(cardFacts({ status: "something-new" }, budgetYear)[1].value).toBe("Status not stated");
    // Pending is a model change only on that route; on another the measure has not been run
    const held = { ...notModelled[0], status: "pending", route: "needs-pe-uk-first" };
    expect(cardFacts(held, budgetYear)[1].value).toBe("Needs a model change first");
    const unrun = { ...notModelled[0], status: "pending", route: "dashboard-param" };
    expect(cardFacts(unrun, budgetYear)[1].value).toBe("Not run yet");
  });

  it("flags a measure that starts after the Budget year, and one already in current law", () => {
    // The file need not carry a measure that starts later, so one is made to
    const measures = results.measures.map((m) => (m.id === notModelled[0].id ? { ...m, first_year: budgetYear + 1 } : m));
    renderView({ data: { ...results, measures }, catalogue: buildMeasureCatalogue(measures) });
    const later = measures.filter((m) => m.first_year);
    expect(later.length).toBeGreaterThan(0);
    for (const m of later) {
      expect(within(cardOf(m.id)).getByText(`From ${yearLabel(m.first_year)}`)).toBeTruthy();
    }
    // A baseline decision's pill is its origin, where the file gives one
    expect(cardPills({ in_baseline: true, origin: "scottish_budget_2026_27" })).toEqual(["Scottish Budget 2026-27"]);
    expect(cardPills({ in_baseline: true, origin: "A label as written" })).toEqual(["A label as written"]);
    expect(cardPills({ in_baseline: true })).toEqual([]);
    // A modelled figure not final yet says why under its status
    const status = cardFacts({ status: "provisional", reason: "Awaiting sign-off after reconciliation." }, 2027).find((f) => f.key === "status");
    expect(status).toMatchObject({ value: STATUS_LABEL.provisional, detail: "Awaiting sign-off after reconciliation." });
    expect(cardFacts({ status: "ledger", reason: "Recorded." }, 2027).find((f) => f.key === "status").detail).toBeNull();
    expect(cardPills({})).toEqual([]);
  });

  it("says which year a measure with an effect in one year only has it in", () => {
    const figures = [2026, 2027, 2028].map((year) => ({ year, value_bn: year === 2026 ? -0.2 : 0 }));
    const oneOff = { ...modelled[0], id: "x_one_off", name: "A one-off payment", first_year: 2026, budgetary_impact: figures };
    renderWith([...results.measures, oneOff]);
    const card = cardOf("x_one_off");
    expect(within(card).getAllByText("2026-27 only").length).toBe(2);
    expect(card.textContent).not.toContain("From 2026-27");
    expect(cardFacts(oneOff, 2027)[0]).toMatchObject({ label: "When", value: "2026-27 only" });
    // Every year it has figures for: it starts, and goes on
    const lasting = { ...oneOff, budgetary_impact: figures.map((f) => ({ ...f, value_bn: -0.2 })) };
    expect(cardFacts(lasting, 2027)[0]).toMatchObject({ label: "Starts", value: "2026-27" });
    expect(cardPills(lasting)).toEqual(["From 2026-27"]);
  });

  it("shows a measure under review with its reason and the Commission's costing, and no effect to see", () => {
    const row = { ...modelled[0], id: "x_review", name: "A measure under review", status: "held", reason: "We are reviewing the data.", budgetary_impact: null };
    const costing = { measure_id: "x_review", year: 2027, official_value_bn: 0.083, official_post_behavioural_bn: 0.076, basis: "static", source: "The Commission" };
    renderWith([...results.measures, row], { official_costings: [costing] });
    const card = cardOf("x_review");
    expect(card.classList.contains("is-not-modelled")).toBe(false);
    expect(within(card).getByText(STATUS_LABEL.held)).toBeTruthy();
    expect(within(card).getByText("We are reviewing the data.")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: /Official costing/ }));
    expect(within(card).getByTestId("official-costing").textContent).toContain("£83m");
    expect(within(card).queryByRole("button", { name: /See its effect/ })).toBeNull();
    // A measure with figures has the costing beside its own on Public finances, not here
    expect(within(cardOf(modelled[0].id)).queryByRole("button", { name: /Official costing/ })).toBeNull();
  });

  it("says how a baseline decision sits in the figures, from its own note", () => {
    // A synthetic baseline row, as the registry writes them: an origin and a basis note, no reason
    const row = { id: "x_decided", name: "A decision", description: "D", topic: "other", status: "ledger", route: "ledger", in_baseline: true, origin: "existing_policy", basis_note: "In the baseline from 2027-28.", budgetary_impact: null };
    const measures = [...results.measures, row];
    renderView({ data: { ...results, measures }, catalogue: buildMeasureCatalogue(measures) });
    const card = cardOf("x_decided");
    expect(within(card).getByText(IN_BASELINE)).toBeTruthy();
    expect(within(card).getByText("In the baseline from 2027-28.")).toBeTruthy();
    expect(within(card).getByText("Existing policy")).toBeTruthy();
    expect(card.textContent).not.toMatch(/not modelled/i);
  });

  it("puts the decisions made before the Budget in a group of their own, below the Budget's", () => {
    const baseline = results.measures.filter((x) => x.in_baseline);
    expect(baseline.length).toBeGreaterThan(0);
    renderView();
    const group = screen.getByTestId("baseline-decisions");
    const budget = screen.getByTestId("unmodelled");
    // Below the Budget's measures we do not model
    expect(budget.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(group).getByRole("button", { name: BASELINE_TITLE })).toBeTruthy();
    for (const m of baseline) {
      expect(group.contains(cardOf(m.id))).toBe(true);
      expect(budget.contains(cardOf(m.id))).toBe(false);
      expect(within(cardOf(m.id)).getByText(IN_BASELINE)).toBeTruthy();
      expect(within(cardOf(m.id)).getByText("Current law")).toBeTruthy();
      // No Budget start and no "not modelled" route on a decision already in force
      expect(cardOf(m.id).textContent).not.toMatch(/not modelled/i);
      expect(cardOf(m.id).querySelector('[data-fact="starts"]')).toBeNull();
      expect(within(cardOf(m.id)).queryByText("Already in current law")).toBeNull();
      // No official costing: it is not a Budget measure
      expect(within(cardOf(m.id)).queryByTestId("official-costing")).toBeNull();
    }
  });

  it("offers See its effect for measures with figures only, and passes the measure", () => {
    const { onShowEffect } = renderView();
    const buttons = screen.getAllByRole("button", { name: /^See its effect:/ });
    expect(buttons).toHaveLength(catalogue.displayable.length);
    fireEvent.click(within(cardOf(catalogue.displayable[0].id)).getByRole("button", { name: /^See its effect:/ }));
    expect(onShowEffect).toHaveBeenCalledWith(catalogue.displayable[0].id);
  });

  it("says What changes is shown once the measures are run, on a file from before the run", () => {
    // The pre-run file carries the field with no values yet (null)
    renderWith(results.measures.map((m) => ({ ...m, what_changes: null })));
    for (const m of modelled) {
      const card = cardOf(m.id);
      expect(within(card).getByText("What changes")).toBeTruthy();
      expect(within(card).getByText(PENDING)).toBeTruthy();
      expect(within(card).getByText(WHAT_CHANGES_PENDING)).toBeTruthy();
      expect(within(card).queryByText(NOT_AVAILABLE)).toBeNull();
    }
    for (const m of notModelled) expect(within(cardOf(m.id)).queryByText("What changes")).toBeNull();
  });

  it("says What changes is not available on an older file, which has no such field", () => {
    renderWith(results.measures.map((m) => Object.fromEntries(Object.entries(m).filter(([key]) => key !== "what_changes"))));
    for (const m of modelled) {
      const card = cardOf(m.id);
      expect(within(card).getByText("What changes")).toBeTruthy();
      expect(within(card).getByText(NOT_AVAILABLE)).toBeTruthy();
      expect(within(card).getByText(WHAT_CHANGES_PENDING)).toBeTruthy();
      expect(within(card).queryByText(PENDING)).toBeNull();
    }
  });

  it("charts what each measure changes once the file has the values, and leaves the block out where there are none", () => {
    // Synthetic entries in the contract's shape, on a file from a run: a
    // threshold path, a rate, an amount that changes each year, and a null
    const point = (year, before, after) => ({ key: String(year), label: yearLabel(year), year, before, after });
    const entry = (display, label, unit, pairs) => ({
      display,
      rows: [{ label, unit, primary: true, points: results.meta.years.map(({ year }, i) => point(year, ...pairs[i % pairs.length])), source: null }],
    });
    const [threshold, rate, amount, nothing] = modelled.map((m) => m.id);
    const charts = {
      [threshold]: entry("path", "Top of the starter rate band, £ of income a year", "currency-GBP", [[14000, 14500], [14100, 14500]]),
      [rate]: entry("before-after", "Intermediate rate of Scottish income tax", "/1", [[0.21, 0.22]]),
      [amount]: entry("path", "Scottish Child Payment, £ a week for each child", "currency-GBP", [[20.3, 25], [21.05, 26.4]]),
    };
    renderWith(
      results.measures.map((m) => ({ ...m, status: isModelled(m) ? "provisional" : m.status, what_changes: charts[m.id] ?? null })),
      { meta: { ...results.meta, placeholder: false } },
    );
    const plotOf = (id) => within(cardOf(id)).getByRole("img");
    expect(plotOf(threshold).getAttribute("aria-label")).toContain("Top of the starter rate band, £ of income a year. ");
    expect(plotOf(threshold).getAttribute("aria-label")).toContain(`${yearLabel(budgetYear)}: £14,000 → £14,500 (+£500)`);
    expect(plotOf(rate).getAttribute("aria-label")).toContain(`${yearLabel(budgetYear)}: 21% → 22%`);
    expect(plotOf(amount).getAttribute("aria-label")).toContain(`${yearLabel(budgetYear)}: £20.30 → £25.00 (+£4.70)`);
    for (const id of [threshold, rate, amount]) {
      const card = cardOf(id);
      expect(within(card).getByRole("region", { name: /^What changes: / })).toBeTruthy();
      // One label for each policy year the file lists, however many
      expect([...card.querySelectorAll(".pchg-year")].map((node) => node.textContent)).toEqual(results.meta.years.map((y) => yearLabel(y.year)));
      expect(within(card).queryByTestId("pending-panel")).toBeNull();
      expect(within(card).queryByTestId("not-available")).toBeNull();
      expect(card.textContent, id).not.toMatch(INTERNAL);
    }
    // The run found nothing to chart: no block, and no line that would never come true
    const card = cardOf(nothing);
    expect(within(card).queryByText("What changes")).toBeNull();
    expect(within(card).queryByTestId("pending-panel")).toBeNull();
    expect(within(card).queryByTestId("not-available")).toBeNull();
    expect(card.querySelector(".policy-card-spec")).toBeNull();
  });

  it("keeps the pending line for a measure still on placeholder figures in a file from a run", () => {
    renderWith(
      results.measures.map((m) => ({ ...m, what_changes: null })),
      { meta: { ...results.meta, placeholder: false } },
    );
    const waiting = modelled.find((m) => m.status === "placeholder");
    expect(waiting).toBeTruthy();
    expect(within(cardOf(waiting.id)).getByText(PENDING)).toBeTruthy();
  });

  it("draws a point for each of five policy years when the file lists five", () => {
    const years = Array.from({ length: 5 }, (_, i) => ({ year: budgetYear + i, label: yearLabel(budgetYear + i) }));
    const what_changes = {
      display: "before-after",
      rows: [
        {
          label: "Intermediate rate of Scottish income tax",
          unit: "/1",
          primary: true,
          points: years.map(({ year, label }) => ({ key: String(year), label, year, before: 0.21, after: 0.22 })),
          source: null,
        },
      ],
    };
    renderWith(
      results.measures.map((m) => ({ ...m, what_changes: m.id === modelled[0].id ? what_changes : null })),
      { meta: { ...results.meta, years } },
      { years },
    );
    const labels = [...cardOf(modelled[0].id).querySelectorAll(".pchg-year")].map((node) => node.textContent);
    expect(labels).toEqual(years.map((y) => y.label));
  });

  it("says why each measure it does not model is left out, in the registry's words", () => {
    renderView();
    for (const m of notModelled) {
      const card = cardOf(m.id);
      expect(within(card).getByText("Why we don't model it")).toBeTruthy();
      expect(within(card).getByText(whyNotModelled(m))).toBeTruthy();
    }
  });

  it("keeps the not-modelled cards closed until asked, and opens them for a link to one", () => {
    renderView();
    const toggle = screen.getByRole("button", { name: UNMODELLED_TITLE });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(cardOf(notModelled[0].id).closest("[hidden]")).toBeTruthy();
    act(() => {
      window.dispatchEvent(
        new CustomEvent(OPEN_VIEW_EVENT, { detail: { tab: "policies", anchor: `policy-${notModelled[0].id}` } }),
      );
    });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(cardOf(notModelled[0].id).closest("[hidden]")).toBeNull();
  });

  it("opens the not-modelled section when the address links to one of its cards", () => {
    window.history.replaceState(null, "", `/?tab=policies#policy-${notModelled[0].id}`);
    renderView();
    expect(screen.getByRole("button", { name: UNMODELLED_TITLE }).getAttribute("aria-expanded")).toBe("true");
  });

  it("links each card's model notes to the repository's issues", () => {
    renderView();
    const withIssues = results.measures.filter((m) => m.issues.length);
    expect(withIssues.length).toBeGreaterThan(0);
    for (const m of withIssues) {
      // (a closed section's cards too)
      const links = within(cardOf(m.id)).getAllByRole("link", { name: /^issue \d+/, hidden: true });
      expect(links.map((a) => a.getAttribute("href"))).toEqual(m.issues.map((n) => `${REPO}/issues/${n}`));
    }
  });

  it("says when an official costing fills in, and shows one from results.json once there", () => {
    const m = notModelled[0];
    renderView();
    fireEvent.click(screen.getByRole("button", { name: UNMODELLED_TITLE }));
    fireEvent.click(within(cardOf(m.id)).getByRole("button", { name: /Official costing/ }));
    expect(within(cardOf(m.id)).getByText(COSTING_PENDING)).toBeTruthy();
    cleanup();

    // A synthetic costing row, not a published figure
    const costings = [{ measure_id: m.id, year: budgetYear, official_value_bn: 1.23, source: "Test source", basis: "Test basis" }];
    renderView({ data: { ...results, official_costings: costings } });
    fireEvent.click(screen.getByRole("button", { name: UNMODELLED_TITLE }));
    fireEvent.click(within(cardOf(m.id)).getByRole("button", { name: /Official costing/ }));
    const table = within(cardOf(m.id)).getByTestId("official-costing");
    // The comparison's money style: one decimal at £1bn and over, a plus on revenue
    expect(table.textContent).toContain("+£1.2bn");
    expect(table.textContent).toContain(yearLabel(budgetYear));
    expect(cardOf(m.id).textContent).toContain("Source: Test source");
    expect(cardOf(m.id).textContent).toContain("Basis: Test basis");
    expect(costingPreview(costingRows(costings, m.id))).toBe(`${yearLabel(budgetYear)} · Source`);
    expect(costingPreview([])).toBe("Not published yet");
  });

  it("shows the official figure after behaviour as a second line where the file gives one", () => {
    const m = notModelled[0];
    // Synthetic figures, not published costings
    const costings = [
      { measure_id: m.id, year: budgetYear, official_value_bn: 1.23, official_post_behavioural_bn: 1.11, source: "Test source", basis: "static" },
    ];
    renderView({ data: { ...results, official_costings: costings } });
    fireEvent.click(screen.getByRole("button", { name: UNMODELLED_TITLE }));
    fireEvent.click(within(cardOf(m.id)).getByRole("button", { name: /Official costing/ }));
    const table = within(cardOf(m.id)).getByTestId("official-costing");
    expect(within(table).getByRole("rowheader", { name: "Static" }).closest("tr").textContent).toContain("+£1.2bn");
    expect(within(table).getByRole("rowheader", { name: "After behaviour" }).closest("tr").textContent).toContain("+£1.1bn");
  });
});

describe("Pictures on the published file", () => {
  const publishedCatalogue = buildMeasureCatalogue(published.measures);
  const renderPublished = () => renderView({ data: published, catalogue: publishedCatalogue, years: published.meta.years });

  it("draws one What changes on every card: the run's chart for a modelled measure, a picture for every other, the baseline's included", () => {
    renderPublished();
    for (const m of publishedCatalogue.measures) {
      const card = cardOf(m.id);
      expect(card, m.id).toBeTruthy();
      // Closed cards are drawn too, in the hidden section, so count in the DOM
      expect(card.querySelectorAll("section.pchg").length, m.id).toBe(1);
      const picture = card.querySelector("figure.umv");
      if (isModelled(m)) expect(picture, m.id).toBeNull();
      else expect(picture?.getAttribute("aria-label"), m.id).toBeTruthy();
    }
  });

  it("says how a baseline decision sits in the figures under In our baseline, and why a Budget measure is left out under its own label", () => {
    renderPublished();
    const labelsOf = (id) => [...cardOf(id).querySelectorAll(".policy-card-point-label")].map((node) => node.textContent);
    for (const m of publishedCatalogue.measures.filter((x) => !isModelled(x))) {
      const labels = labelsOf(m.id);
      if (m.in_baseline) {
        expect(labels, m.id).toContain(IN_BASELINE);
        expect(labels, m.id).not.toContain("Why we leave it out");
      } else {
        expect(labels, m.id).toContain("Why we leave it out");
        expect(labels, m.id).not.toContain(IN_BASELINE);
      }
    }
  });
});
