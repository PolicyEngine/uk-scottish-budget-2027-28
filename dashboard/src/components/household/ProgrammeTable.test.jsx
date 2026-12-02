import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ProgrammeTable, { breakdownSentence, policyCsvRows } from "./ProgrammeTable";
import { NOT_AVAILABLE, PENDING } from "../NotAvailable";
import { METHOD_ANCHORS } from "../methodology/anchors";
import { headlineTotals, policyRows } from "./singleYear";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Made-up measures and a made-up family: no figure here is a model's
const point = (year, before, after) => ({ key: String(year), label: "2027-28", year, before, after });
const measures = [
  {
    id: "starter_basic_thresholds",
    name: "Starter and basic rate thresholds raised",
    label: "Starter and basic rate thresholds raised",
    description: "Both thresholds rise.",
    topic: "income_tax",
    color: "var(--x)",
    what_changes: {
      display: "path",
      rows: [
        { label: "Top of the starter rate band, £ of income a year", unit: "currency-GBP", primary: true, points: [point(2027, 16600, 17116)], source: null },
        { label: "Starter rate of Scottish income tax", unit: "/1", primary: false, points: [point(2027, 0.2, 0.19)], source: null },
      ],
    },
  },
  { id: "scp_increase", name: "Scottish Child Payment raised", label: "Scottish Child Payment raised", description: "To £30.00 a week.", topic: "social_security", color: "var(--y)", what_changes: null },
  { id: "council_tax_freeze", name: "Council tax freeze", label: "Council tax freeze", description: "Bills held flat.", topic: "council_tax", color: "var(--z)", what_changes: null },
];
const programme = (id, group, before, after, children = [], label = id) => ({ id, group, label, note: null, before, after, change: after - before, children });
const programmes = [
  programme("employment_income", "income", 32000, 32000),
  programme("income_tax", "tax", 3900, 3879.8, [
    programme("earned_income_tax", "tax", 3800, 3779.8),
    programme("savings_income_tax", "tax", 100, 100),
  ]),
  programme("national_insurance", "tax", 1554, 1554),
  programme("council_tax", "tax", 1380, 1380),
  programme("universal_credit", "benefit", 4200, 4200, [programme("uc_standard_allowance", "benefit", 5200, 5200), programme("uc_child_element", "benefit", 3600, 3600)]),
  programme("scottish_child_payment", "benefit", 3037, 3120.2),
  programme("pension_contributions", "pension", 960, 960),
];
const net = { before: 31443, after: 31546.4, change: 103.4 };
const byPolicy = {
  measures: [
    { id: "starter_basic_thresholds", name: "Thresholds", change: 20.2, status: "affected", note: null, noteKind: null, programmes: [{ id: "income_tax", label: "Income Tax", group: "tax", change: -20.2 }] },
    { id: "scp_increase", name: "SCP", change: 83.2, status: "affected", note: null, noteKind: null, programmes: [{ id: "scottish_child_payment", label: "Scottish Child Payment", group: "benefit", change: 83.2 }] },
    { id: "council_tax_freeze", name: "Freeze", change: 0, status: "not_affected", note: null, noteKind: null, programmes: [] },
  ],
  residual: 0,
  combined: 103.4,
};
const answerOf = (over = {}) => ({ year: 2027, yearLabel: "2027-28", net, programmes, byPolicy, sweep: null, salaryUsed: 32000, ...over });

const totals = headlineTotals(net);
const splitOf = (answer) => (answer.byPolicy ? policyRows(answer.byPolicy, headlineTotals(answer.net).change, measures, answer.year) : null);
const propsFor = (answer = answerOf(), over = {}) => ({
  answer,
  measures,
  totals: headlineTotals(answer.net),
  rows: splitOf(answer),
  splitStatus: "ready",
  yearLabel: "2027-28",
  example: null,
  ...over,
});
const show = (answer, over) => render(<ProgrammeTable {...propsFor(answer, over)} />);
const tabs = () => within(screen.getByRole("tablist")).getAllByRole("tab");
const cells = (row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent);
const rowOf = (name) => within(screen.getByRole("table")).getByRole("rowheader", { name }).closest("tr");
const number = (text) => (text === "—" ? 0 : Number(text.replace("−", "-").replace(/[£,+]/g, "")));
const phone = () =>
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));

describe("the household table's Summary", () => {
  it("groups market income, taxes, benefits and pension contributions, then net income, on both sides", () => {
    show();
    expect(screen.getByRole("heading", { name: "Your income, taxes and benefits, 2027-28" })).toBeTruthy();
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Item", "Current law", "With the policies", "Change"]);
    const top = [...table.querySelectorAll(".programme-row.depth-0 th, .breakdown-net-row th")].map((th) => th.textContent);
    expect(top).toEqual(["Market income", "Taxes", "Benefits", "Pension contributions", "Net income"]);
    // Taxes as negative amounts, the change as the effect on the household
    expect(cells(rowOf("Income tax"))).toEqual(["−£3,900", "−£3,880", "+£20"]);
    expect(cells(rowOf("Scottish Child Payment"))).toEqual(["£3,037", "£3,120", "+£83"]);
    expect(cells(rowOf("Council tax"))).toEqual(["−£1,380", "−£1,380", "—"]);
    expect(cells(rowOf("Net income"))).toEqual(["£31,443", "£31,546", "+£103"]);
    expect(rowOf("Income tax").querySelector(".change").classList.contains("is-gain")).toBe(true);
    expect(rowOf("Net income").classList.contains("breakdown-net-row")).toBe(true);
  });

  it("orders each group as the Autumn Budget's, whatever order the answer's rows come in, the remainder last", () => {
    const jumbled = [
      programme("other_taxes", "tax", 10, 10),
      programme("council_tax", "tax", 1380, 1380),
      programme("tv_licence", "tax", 180, 180),
      programme("a_new_tax", "tax", 20, 20, [], "A new tax"),
      programme("income_tax", "tax", 3900, 3879.8),
      programme("national_insurance", "tax", 1554, 1554),
      programme("employment_income", "income", 32000, 32000),
    ];
    show(answerOf({ programmes: jumbled, byPolicy: null, net: { before: 24956, after: 24976.2, change: 20.2 } }), { splitStatus: "error" });
    expect([...document.querySelectorAll(".programme-row.depth-1 th")].map((th) => th.textContent)).toEqual([
      "Employment income",
      "Income tax",
      "National Insurance",
      "Council tax",
      "TV licence",
      "A new tax",
      "Other taxes",
    ]);
  });

  it("adds up in whole pounds, in every column", () => {
    show();
    const table = screen.getByRole("table");
    for (const column of [0, 1, 2]) {
      const top = [...table.querySelectorAll(".programme-row.depth-0")].map((row) => number(cells(row)[column]));
      expect(top.reduce((sum, value) => sum + value, 0)).toBe(number(cells(rowOf("Net income"))[column]));
    }
    expect(number(cells(rowOf("Net income"))[2])).toBe(totals.change);
  });

  it("says in one sentence which groups the policies change, and which they leave", () => {
    show();
    expect(document.querySelector(".breakdown-tab-line").textContent).toBe(
      "Taxes fall by £20 a year, all from income tax; benefits rise by £83 a year, all from Scottish Child Payment; market income is unchanged.",
    );
  });

  it("opens and closes: groups open at first, a tax's parts behind it", () => {
    show();
    const table = screen.getByRole("table");
    const taxes = within(table).getByRole("button", { name: "Taxes" });
    expect(taxes.getAttribute("aria-expanded")).toBe("true");
    const tax = within(table).getByRole("button", { name: "Income tax" });
    expect(tax.getAttribute("aria-expanded")).toBe("false");
    expect(within(table).queryByText("On earnings")).toBeNull();
    fireEvent.click(tax);
    expect(tax.getAttribute("aria-expanded")).toBe("true");
    expect(cells(rowOf("On earnings"))).toEqual(["−£3,800", "−£3,780", "+£20"]);
    expect(rowOf("On earnings").classList.contains("depth-2")).toBe(true);
    fireEvent.click(taxes);
    expect(taxes.getAttribute("aria-expanded")).toBe("false");
    expect(within(table).queryByText("Income tax")).toBeNull();
    expect(within(table).queryByText("On earnings")).toBeNull();
    // A tax with no parts does not open
    expect(within(table).queryByRole("button", { name: "Scottish Child Payment" })).toBeNull();
  });

  it("starts another household's table the same way, on its Summary", () => {
    const { rerender } = show();
    fireEvent.click(screen.getByRole("button", { name: "Taxes" }));
    fireEvent.click(screen.getByRole("tab", { name: /Scottish Child Payment/ }));
    // A household the payment does not move, with benefits where the first had them
    const other = answerOf({ byPolicy: { ...byPolicy, measures: [byPolicy.measures[0]], combined: 20.2 }, net: { before: 31443, after: 31463.2, change: 20.2 } });
    rerender(<ProgrammeTable {...propsFor(other)} />);
    expect(screen.getByRole("tab", { name: "Summary" }).getAttribute("aria-selected")).toBe("true");
    expect(rowOf("Net income")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Benefits" }).getAttribute("aria-expanded")).toBe("true");
  });

  it("opens each example on its own Summary", () => {
    const example = (id) => ({ example: { id, label: id } });
    const { rerender } = show(answerOf(), example("one"));
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    rerender(<ProgrammeTable {...propsFor(answerOf(), example("two"))} />);
    expect(screen.getByRole("tab", { name: "Summary" }).getAttribute("aria-selected")).toBe("true");
  });

  it("says how its own rows are estimated in About this chart, and links the method", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "About this chart" }));
    const about = document.querySelector(".chart-more-info");
    expect(about.textContent).toContain("Universal Credit: Elements are before the earnings taper");
    expect(within(about).getByRole("link", { name: "How the household calculation works" }).getAttribute("href")).toBe(
      `?tab=methodology#${METHOD_ANCHORS.householdCalc}`,
    );
  });

  it("shows an older answer's rows, with no parts, and its Summary alone", () => {
    const older = answerOf({ byPolicy: null, programmes: programmes.map((row) => ({ ...row, children: undefined, note: undefined })) });
    show(older, { splitStatus: "error" });
    expect(cells(rowOf("Income tax"))).toEqual(["−£3,900", "−£3,880", "+£20"]);
    expect(screen.queryByRole("button", { name: "Income tax" })).toBeNull();
    expect(tabs().map((tab) => tab.textContent)).toEqual(["Summary"]);
  });

  it("keeps the card, not available, for an answer with no breakdown", () => {
    show(answerOf({ programmes: null }));
    expect(screen.getByRole("heading", { name: "Your income, taxes and benefits, 2027-28" })).toBeTruthy();
    expect(screen.getByTestId("not-available").textContent).toBe(NOT_AVAILABLE);
    expect(screen.queryByRole("table")).toBeNull();
    cleanup();
    // On the pre-release file it comes on the day
    show(answerOf({ programmes: null }), { pending: true });
    expect(screen.getByTestId("pending-panel").textContent).toBe(PENDING);
  });

  it("names nothing of the UK Budget's own rows", () => {
    show();
    expect(document.body.textContent).not.toMatch(/VAT|fuel duty|employer/i);
  });
});

describe("the household table's policy tabs", () => {
  it("opens on the Summary, with By policy, a tab per policy that changes the household and the rest folded", () => {
    show();
    expect(tabs().map((tab) => tab.textContent)).toEqual(["Summary", "By policy", "Starter and basic rate thresholds raised", "Scottish Child Payment raised"]);
    expect(tabs()[0].getAttribute("aria-selected")).toBe("true");
    const folded = screen.getByText("+1 with no effect for you");
    fireEvent.mouseEnter(folded);
    expect(document.querySelector(".tip[role='tooltip']").textContent).toBe("No effect for your household: Council tax freeze");
    // Every tab has the policies' round icon, the same compact size
    const icons = tabs().map((tab) => tab.querySelector(".mrl-icon.mrl-icon--compact"));
    expect(icons.every((icon) => icon?.querySelector("svg") && icon.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(tabs()[0].id);
  });

  it("walks through a policy's parameters, the rows it moves and its effect, reconciled with the split", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: /Starter and basic/ }));
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Item", "Before", "After", "Change"]);
    const sections = [...table.querySelectorAll(".is-section")].map((row) => row.textContent);
    expect(sections).toEqual(["What changes", "For your household"]);
    expect(cells(rowOf("Top of the starter rate band, £ of income a year"))).toEqual(["£16,600", "£17,116", "+£516"]);
    expect(cells(rowOf("Starter rate of Scottish income tax"))).toEqual(["20%", "19%", "20% → 19%"]);
    expect(cells(rowOf("Income tax"))).toEqual(["−£3,900", "−£3,880", "+£20"]);
    const effect = rowOf("Effect on your net income");
    expect(effect.classList.contains("breakdown-effect-row")).toBe(true);
    expect(cells(effect)).toEqual(["—", "—", `+£${splitOf(answerOf()).all[0].rounded}`]);
    expect(document.querySelector(".breakdown-tab-line").textContent).toBe("How it works: Both thresholds rise.");
  });

  it("gives a policy without parameters the rows it moves and its effect", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: /Scottish Child Payment/ }));
    const table = screen.getByRole("table");
    expect(within(table).queryByText("What changes")).toBeNull();
    expect(cells(rowOf("Scottish Child Payment"))).toEqual(["£3,037", "£3,120", "+£83"]);
    expect(cells(rowOf("Effect on your net income"))).toEqual(["—", "—", "+£83"]);
  });

  it("lists every policy's change and the rows it moves in By policy, then the change in net income", () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Policy", "Change"]);
    const rows = [...table.querySelectorAll("tbody tr")].map((row) => [row.querySelector("th").textContent, ...cells(row)]);
    expect(rows).toEqual([
      ["Scottish Child Payment raised", "+£83"],
      ["Scottish Child Payment", "+£83"],
      ["Starter and basic rate thresholds raised", "+£20"],
      ["Income tax", "+£20"],
      ["Change in net income", "+£103"],
    ]);
    expect(document.querySelector(".breakdown-tab-line").textContent).toMatch(/^Each policy's change, as in the chart above, and the taxes and benefits it moves\./);
  });

  it("says in By policy what the policies do together beyond their sum, from £1", () => {
    const together = answerOf({ byPolicy: { ...byPolicy, residual: -12 }, net: { ...net, after: net.after - 12, change: net.change - 12 } });
    together.programmes = programmes.map((row) => (row.id === "universal_credit" ? { ...row, after: row.after - 12, change: -12 } : row));
    show(together);
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    const row = document.querySelector('[data-policy="interaction"]');
    expect(row.textContent).toBe("Together, beyond their sum−£12");
    expect(row.nextElementSibling.textContent).toBe("Universal Credit−£12");
    // It has no tab of its own
    expect(tabs().map((tab) => tab.textContent)).not.toContain("Together, beyond their sum");
  });

  it("gives an older answer's policies their change without the rows", () => {
    const older = answerOf({ byPolicy: { ...byPolicy, measures: byPolicy.measures.map((row) => ({ id: row.id, name: row.name, change: row.change, status: row.status })) } });
    show(older);
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    const rows = [...screen.getByRole("table").querySelectorAll("tbody tr")].map((row) => row.textContent);
    expect(rows).toEqual(["Scottish Child Payment raised+£83", "Starter and basic rate thresholds raised+£20", "Change in net income+£103"]);
    expect(document.querySelector(".breakdown-tab-line").textContent).toBe("Each policy's change, as in the chart above.");
    fireEvent.click(screen.getByRole("tab", { name: /Starter and basic/ }));
    expect([...screen.getByRole("table").querySelectorAll(".is-section")].map((row) => row.textContent)).toEqual(["What changes"]);
  });

  it("moves between tabs with the arrow keys, wrapping, and only the chosen tab in the Tab order", () => {
    show();
    const summary = screen.getByRole("tab", { name: "Summary" });
    fireEvent.keyDown(summary, { key: "ArrowLeft" });
    const last = screen.getByRole("tab", { name: /Scottish Child Payment/ });
    expect(last.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(last);
    expect(last.getAttribute("tabindex")).toBe("0");
    expect(summary.getAttribute("tabindex")).toBe("-1");
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(summary.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(summary, { key: "End" });
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(last.id);
    expect(last.getAttribute("aria-controls")).toBe(screen.getByRole("tabpanel").id);
    expect(summary.hasAttribute("aria-controls")).toBe(false);
    fireEvent.keyDown(last, { key: "Home" });
    expect(screen.getByRole("tabpanel").getAttribute("aria-labelledby")).toBe(summary.id);
  });

  it("gives each of two tables on one page its own ids", () => {
    render(
      <>
        <ProgrammeTable {...propsFor()} />
        <ProgrammeTable {...propsFor(answerOf(), { example: { id: "x", label: "Example" } })} />
      </>,
    );
    const ids = [...document.querySelectorAll("[role='tab'], [role='tabpanel']")].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives a policy whose rows cancel out its tab and its £0 in By policy, never '+N with no effect'", () => {
    // Council Tax Reduction covers the bill: the freeze takes as much off it
    const covered = answerOf({
      programmes: [...programmes.map((row) => (row.id === "council_tax" ? { ...row, after: row.after - 48, change: -48 } : row)), programme("council_tax_reduction", "benefit", 500, 452)],
      net: { ...net, before: net.before + 500, after: net.after + 500 },
      byPolicy: {
        ...byPolicy,
        measures: byPolicy.measures.map((row) =>
          row.id === "council_tax_freeze"
            ? {
                ...row,
                programmes: [
                  { id: "council_tax", label: "Council tax", group: "tax", change: -48 },
                  { id: "council_tax_reduction", label: "Council Tax Reduction", group: "benefit", change: -48 },
                ],
              }
            : row,
        ),
      },
    });
    show(covered);
    expect(tabs().map((tab) => tab.textContent)).toContain("Council tax freeze");
    expect(screen.queryByText(/with no effect for you/)).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Council tax freeze" }));
    expect(cells(rowOf("Council tax"))).toEqual(["−£1,380", "−£1,332", "+£48"]);
    expect(cells(rowOf("Council Tax Reduction"))).toEqual(["£500", "£452", "−£48"]);
    expect(cells(rowOf("Effect on your net income"))).toEqual(["—", "—", "—"]);
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    const step = document.querySelector('[data-policy="council_tax_freeze"]');
    expect(step.textContent).toBe("Council tax freeze£0");
    expect([step.nextElementSibling.textContent, step.nextElementSibling.nextElementSibling.textContent]).toEqual(["Council tax+£48", "Council Tax Reduction−£48"]);
  });

  it("keeps the tab row while the split by policy loads, and says so quietly when it fails", () => {
    const waiting = answerOf({ byPolicy: null });
    const { rerender } = show(waiting, { splitStatus: "loading" });
    expect(tabs().map((tab) => tab.textContent)).toEqual(["Summary"]);
    expect(screen.getByRole("status").textContent).toBe("Breakdown by policy loading…");
    // The Summary table is there meanwhile
    expect(rowOf("Net income")).toBeTruthy();
    rerender(<ProgrammeTable {...propsFor(waiting, { splitStatus: "error" })} />);
    expect(screen.getByRole("status").textContent).toBe("The breakdown by policy is unavailable");
    // The split arrives: its tabs, and no note
    rerender(<ProgrammeTable {...propsFor()} />);
    expect(tabs()).toHaveLength(4);
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("on a phone", () => {
  it("is Item and Change, with one switch for the other columns", () => {
    phone();
    show();
    const heads = () => within(screen.getByRole("table")).getAllByRole("columnheader").map((th) => th.textContent);
    expect(heads()).toEqual(["Item", "Change"]);
    expect(cells(rowOf("Income tax"))).toEqual(["+£20"]);
    const toggle = screen.getByRole("button", { name: "Show all columns" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(heads()).toEqual(["Item", "Current law", "With the policies", "Change"]);
    expect(screen.getByRole("button", { name: "Show change only" }).getAttribute("aria-pressed")).toBe("true");
    // By policy has no other columns
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    expect(screen.queryByRole("button", { name: /Show (all columns|change only)/ })).toBeNull();
    // A policy's table keeps the choice
    fireEvent.click(screen.getByRole("tab", { name: /Starter and basic/ }));
    expect(heads()).toEqual(["Item", "Before", "After", "Change"]);
  });
});

describe("the table's downloads", () => {
  const csvOf = async (name) => {
    const blobs = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (blob) => (blobs.push(blob), "blob:x"), revokeObjectURL: () => {} }));
    fireEvent.click(screen.getByRole("button", { name }));
    const menu = document.querySelector(".chart-download-menu");
    expect([...menu.querySelectorAll(".chart-download-format")].map((format) => format.textContent)).toEqual(["CSV", "PNG", "SVG"]);
    fireEvent.click(within(menu).getByRole("button", { name: /CSV/ }));
    await vi.waitFor(() => expect(blobs).toHaveLength(1));
    return (await blobs[0].text()).replace("﻿", "").split("\r\n");
  };

  it("writes the Summary with every row and part, taxes negative, and names an example", async () => {
    show(answerOf(), { example: { id: "family_32k", label: "Family, £32,000" } });
    const lines = await csvOf("Download table: Your income, taxes and benefits, 2027-28");
    expect(lines[0]).toBe('"# Your income, taxes and benefits, 2027-28: Family, £32,000"');
    expect(lines.find((line) => line.startsWith("Group,"))).toBe("Group,Item,Current law (£),With the policies (£),Change (£)");
    expect(lines).toContain("Taxes,Income tax,-3900,-3880,20");
    expect(lines).toContain("Taxes,Income tax: On earnings,-3800,-3780,20");
    expect(lines).toContain("Benefits,Scottish Child Payment,3037,3120,83");
    expect(lines).toContain("Net income,Total,31443,31546,103");
    expect(lines[1]).toContain("Scottish Budget 2027-28 dashboard");
  });

  it("writes By policy as its table shows it", async () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: "By policy" }));
    const lines = await csvOf("Download table: Your income, taxes and benefits, 2027-28: by policy");
    expect(lines).toContain("Scottish Child Payment raised,Change in net income,83");
    expect(lines).toContain("Starter and basic rate thresholds raised,Income tax,20");
    expect(lines).toContain("All the policies,Change in net income,103");
  });

  it("writes a policy's tab as its table shows it, with no cell a spreadsheet would run", async () => {
    show();
    fireEvent.click(screen.getByRole("tab", { name: /Starter and basic/ }));
    const lines = await csvOf("Download table: Your income, taxes and benefits, 2027-28: Starter and basic rate thresholds raised");
    expect(lines).toContain('What changes,"Top of the starter rate band, £ of income a year","£16,600","£17,116",£516');
    expect(lines).toContain("What changes,Starter rate of Scottish income tax,20%,19%,20% → 19%");
    expect(lines).toContain('For your household,Income tax,"−£3,900","−£3,880",£20');
    expect(lines).toContain("Effect on your net income,Effect on your net income,,,£20");
    expect(lines.filter((line) => /(^|,)"?[=+@']/.test(line))).toEqual([]);
  });

  it("leaves out a side a moved row does not have", () => {
    const rows = policyCsvRows({ parameters: [], household: [{ id: "x", label: "Best Start Foods", before: null, after: null, change: -40 }], effect: -40 });
    expect(rows).toEqual([
      { section: "For your household", item: "Best Start Foods", before: "", after: "", change: "−£40" },
      { section: "Effect on your net income", item: "Effect on your net income", before: "", after: "", change: "−£40" },
    ]);
  });
});

describe("the breakdown's one line", () => {
  it("says which groups the policies change, and which they leave", () => {
    const row = (label, change) => ({ label, shown: { change } });
    const group = (id, change, rows) => ({ id, shown: { change }, rows });
    // Taxes only; a household with no benefits still hears benefits are unchanged
    expect(breakdownSentence([group("income", 0), group("tax", 60)])).toBe("Taxes fall by £60 a year; market income and benefits are unchanged.");
    // The row behind most of the change, by name
    expect(
      breakdownSentence([
        group("income", 0),
        group("tax", 9, [row("Income tax", 8), row("National Insurance", 1), row("Council tax", 0)]),
        group("benefit", 0),
      ]),
    ).toBe("Taxes fall by £9 a year, mostly income tax; market income and benefits are unchanged.");
    expect(breakdownSentence([group("income", 0), group("tax", -20, [row("Council tax", -20), row("Income tax", 0)]), group("benefit", 0)])).toBe(
      "Taxes rise by £20 a year, all from council tax; market income and benefits are unchanged.",
    );
    // Both, and no row named when none is more than half
    expect(
      breakdownSentence([
        group("income", 0),
        group("tax", -20, [row("Income tax", -10), row("National Insurance", -10)]),
        group("benefit", -15, [row("Universal Credit", -15)]),
      ]),
    ).toBe("Taxes rise by £20 a year; benefits fall by £15 a year, all from Universal Credit; market income is unchanged.");
    expect(breakdownSentence([group("income", 0), group("tax", 0), group("benefit", 30)])).toBe("Benefits rise by £30 a year; market income and taxes are unchanged.");
    expect(breakdownSentence([group("income", 120), group("tax", 0), group("benefit", 0)])).toBe("Market income rises by £120 a year; taxes and benefits are unchanged.");
    expect(breakdownSentence([group("income", 0), group("tax", 0), group("pension", 0)])).toBe("No change to your taxes or benefits.");
  });
});
