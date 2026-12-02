import { Fragment, useId, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { PlaceholderCard } from "../ChartCard";
import ChartDownloadMenu from "../ChartDownloadMenu";
import ChartMoreInfo from "../ChartMoreInfo";
import MeasureRowLabel from "../MeasureRowLabel";
import Tip from "../Tip";
import TitleIcon from "../TitleIcon";
import { METHOD_ANCHORS } from "../methodology/anchors";
import { formatValue } from "../policies/policyParameters";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_COLOURS, useNarrowViewport } from "../../utils/chartTheme";
import { HOUSEHOLD_SOURCE } from "./chartViews";
import { parameterChange, policyBridge, policyTabs } from "./policyBreakdown";
import { PROGRAMME_LABELS, groupTotals, money, programmeGroups, programmeNotes, roundProgrammeGroups, signedMoney } from "./singleYear";
import "./ProgrammeTable.css";

/** "+£60", "−£12", or a muted "—" for no change. */
const changeText = (value) => (Math.round(value) === 0 ? "—" : signedMoney(value));

const changeClass = (value) => {
  const rounded = Math.round(value);
  if (rounded > 0) return "is-gain";
  if (rounded < 0) return "is-loss";
  return "is-zero";
};

// The table's order within a group, as the Autumn Budget's (its names' list:
// income tax before council tax), whatever order the answer's rows come in;
// a row not in the list after them, and the remainders last
const NAMES = Object.keys(PROGRAMME_LABELS);
const place = ({ id }) => (id.startsWith("other_") ? NAMES.length + 1 : NAMES.includes(id) ? NAMES.indexOf(id) : NAMES.length);
const inOrder = (programmes) => [...programmes].sort((a, b) => place(a) - place(b));

// Each group in words: what "up" means for it (taxes are negative amounts,
// so a rise in the amount is a fall in what you pay). Market income, taxes
// and benefits are always named; pension contributions only when they move.
const GROUP_WORDS = [
  { id: "income", noun: "market income", up: "rises", down: "falls", always: true },
  { id: "tax", noun: "taxes", up: "fall", down: "rise", always: true },
  { id: "benefit", noun: "benefits", up: "rise", down: "fall", always: true },
  { id: "pension", noun: "pension contributions", up: "fall", down: "rise", always: false },
];

// "Income tax" -> "income tax"; "National Insurance" keeps its capitals
const inSentence = (label) => (/[A-Z]/.test(label.slice(1)) ? label : label.charAt(0).toLowerCase() + label.slice(1));

// The row behind most of a group's change: "from income tax" when it is the
// only row that moves, "mostly income tax" when it is more than half
const mainRow = (group, change) => {
  const moving = (group.rows ?? []).filter((row) => Math.round(row.shown?.change ?? 0) !== 0);
  if (!moving.length) return "";
  if (moving.length === 1) return `, all from ${inSentence(moving[0].label)}`;
  const top = moving.reduce((a, b) => (Math.abs(b.shown.change) > Math.abs(a.shown.change) ? b : a));
  const share = Math.round(top.shown.change) / change;
  return share > 0.5 ? `, mostly ${inSentence(top.label)}` : "";
};

/**
 * The card's one line, under its title: each group the policies change, by
 * how much a year and which row is most of it, then those they leave
 * alone: "Taxes fall by £9 a year, mostly income tax; market income and
 * benefits are unchanged." The net change is the result card's.
 */
export function breakdownSentence(groups) {
  const byId = new Map(groups.map((group) => [group.id, group]));
  const moved = [];
  const still = [];
  for (const words of GROUP_WORDS) {
    const group = byId.get(words.id);
    if (!group && !words.always) continue;
    const change = Math.round(group?.shown?.change ?? 0);
    if (change === 0) {
      if (words.always) still.push(words.noun);
    } else {
      moved.push(`${words.noun} ${change > 0 ? words.up : words.down} by ${money(Math.abs(change))} a year${mainRow(group, change)}`);
    }
  }
  if (!moved.length) return "No change to your taxes or benefits.";
  const list = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);
  const parts = [...moved];
  if (still.length) parts.push(`${list(still)} ${still.length === 1 && still[0] === "market income" ? "is" : "are"} unchanged`);
  const text = parts.join("; ");
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

/**
 * Breakdown of household net income, as the Autumn Budget 2026 dashboard's
 * household calculator lays it out (personal/ProgrammeTable.jsx there):
 * Current law | With the policies | Change for market income, taxes (as
 * negative amounts), benefits and pension contributions, then net income.
 * Each top row shows its taxes or benefits, open at first. Net income is
 * the total row, with its change (the rows add up to it). Beside this
 * Summary, a tab with every policy's change and the rows it moves, and one
 * for each policy that changes the household. On a phone the table is
 * Item | Change, with one switch to show the other two columns.
 *
 * Whole pounds that agree with the rest of the page (roundProgrammeGroups):
 * the rows add up to net income, each row's after is its before plus its
 * change, and a row whose change is one policy's step shows the step's
 * figure.
 *
 * @param {Object} props
 * @param {Object} props.answer - The page's shape of one answer (answer.js)
 * @param {Array} props.measures - The catalogue's measures
 * @param {{before: number, after: number, change: number}} props.totals - headlineTotals
 * @param {Object|null} [props.rows] - policyRows(...), once the split by policy is in
 * @param {"ready"|"loading"|"error"} [props.splitStatus]
 * @param {string} props.yearLabel - "2027-28"
 * @param {{id: string, label: string}|null} [props.example] - A chosen example; null for the visitor's own
 * @param {boolean} [props.pending] - The pre-release file: an answer with no breakdown gets one on the day
 */
export default function ProgrammeTable({ pending = false, ...props }) {
  // Each example opens on its own Summary
  if (props.answer?.programmes) return <Breakdown key={props.example?.id} {...props} />;
  // An answer with no breakdown (an older file): the card, which says so
  return (
    <div className="charts-grid">
      <PlaceholderCard
        icon="layers"
        kind={pending ? "pending" : "not-available"}
        title={titleFor(props.yearLabel)}
        description="Market income, taxes and benefits under current law and with the policies."
      />
    </div>
  );
}

const titleFor = (yearLabel) => `Your income, taxes and benefits, ${yearLabel}`;

function Breakdown({ answer, measures, totals, rows: split = null, splitStatus = "ready", yearLabel, example = null }) {
  const narrow = useNarrowViewport();
  const groups = groupTotals(roundProgrammeGroups(programmeGroups(inOrder(answer.programmes)), totals, split?.all));
  // One tab per policy that changes this household, from the split by
  // policy once it is in (policyBreakdown.js)
  const { tabs, noEffect } = policyTabs({ split, byPolicy: answer.byPolicy, groups, measures, year: answer.year });
  // The waterfall's split by policy, with the rows each policy moves: the
  // By policy tab, second once the split is in. The table opens on Summary
  // until a tab is chosen.
  const bridge = split ? policyBridge({ split, tabs, groups, totals }) : null;
  const [chosen, setTab] = useState(null);
  const activePolicy = tabs.find((item) => item.id === chosen) ?? null;
  const byPolicy = chosen === "by_policy" && bridge !== null;
  const tab = activePolicy ? activePolicy.id : byPolicy ? "by_policy" : "summary";
  // Until the split is in (or if it fails), Summary alone with a quiet note why
  const pendingNote =
    split || splitStatus === "ready"
      ? null
      : splitStatus === "error"
        ? "The breakdown by policy is unavailable"
        : "Breakdown by policy loading…";
  // The rows opened or closed by hand: a group starts open (its taxes or
  // benefits show), a tax or benefit closed. Kept as what was toggled, so
  // another household's table starts the same way
  const [toggled, setToggled] = useState(() => new Set());
  const toggle = (key) =>
    setToggled((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  // On a phone the table is Item | Change; Before and After open together
  // with one switch above it
  const [showBoth, setShowBoth] = useState(false);
  const wide = !narrow || showBoth;

  const title = titleFor(yearLabel);
  const tabName = activePolicy ? activePolicy.name : byPolicy ? "by policy" : null;
  const tabTitle = tabName ? `${title}: ${tabName}` : title;
  // The files name an example too
  const fileNames = [example?.label, tabName].filter(Boolean).join(", ");
  const fileTitle = fileNames ? `${title}: ${fileNames}` : title;
  const sentence = breakdownSentence(groups);

  // Two results (an example's and the visitor's own) can be on one page:
  // each table's tabs and panel have their own ids
  const baseId = useId();
  const tableRef = useRef(null);
  const csv = byPolicy
    ? () => bridgeCsv(bridge, fileTitle)
    : activePolicy
      ? () => policyCsv(activePolicy, fileTitle)
      : () => summaryCsv(groups, totals, fileTitle);
  const download = {
    // The table as an image, as every card's (chartDownloads)
    chartRef: tableRef,
    name: `${example?.id ?? "your-household"}-${tab === "summary" ? "income-taxes-and-benefits" : tab.replace(/_/g, "-")}-${yearLabel}`,
    exportOptions: { title: fileTitle },
    csv,
  };

  // One row: a group (depth 0, semibold on a tint), a programme (1) or a
  // programme's part (2). Every row keeps a chevron's width, so names at
  // one depth start at one indent whether or not they open.
  const renderRow = (row, depth, key) => {
    const parts = depth === 0 ? row.rows : row.children;
    const expandable = depth < 2 && (parts ?? []).length > 0;
    const isOpen = expandable && (depth === 0) !== toggled.has(key);
    const name = <span className="programme-name">{row.label}</span>;
    return (
      <Fragment key={key}>
        <tr className={`programme-row depth-${depth}${depth === 0 ? " is-group" : ""}`}>
          <th scope="row">
            {expandable ? (
              <button type="button" className="programme-toggle" aria-expanded={isOpen} onClick={() => toggle(key)}>
                <ChevronRight className={`programme-chevron${isOpen ? " is-open" : ""}`} size={14} strokeWidth={2} aria-hidden="true" />
                {name}
              </button>
            ) : (
              leaf(row.label)
            )}
          </th>
          {wide && <td className="num">{money(row.shown.before)}</td>}
          {wide && <td className="num">{money(row.shown.after)}</td>}
          <td className={`num change ${changeClass(row.shown.change)}`}>{changeText(row.shown.change)}</td>
        </tr>
        {isOpen && parts.map((part) => renderRow(part, depth + 1, `${key}/${part.id}`))}
      </Fragment>
    );
  };

  return (
    // Headed as every other card: icon, title with its year and the
    // download, then the tabs: Summary (this table), By policy and one per
    // policy that changes the household, each with its one sentence
    <div className="card single-year-card breakdown-card" data-testid="household-programmes">
      <div className="chart-header">
        <div>
          <h3>
            <TitleIcon name="layers" />
            <span className="title-text">{title}</span>
          </h3>
        </div>
        <ChartDownloadMenu download={download} chartTitle={tabTitle} ariaLabel={`Download table: ${tabTitle}`} />
      </div>
      <BreakdownTabs baseId={baseId} tabs={tabs} byPolicy={bridge !== null} value={tab} onChange={setTab} noEffect={noEffect} note={pendingNote} />
      {/* Each tab's one line: the Summary's sentence, or what the policy does */}
      {tab === "summary" && <p className="chart-description breakdown-tab-line">{sentence}</p>}
      {byPolicy && (
        <p className="chart-description breakdown-tab-line">
          {bridge.rows.some((step) => step.parts.length > 0)
            ? "Each policy's change, as in the chart above, and the taxes and benefits it moves. Summary adds up the same changes row by row."
            : "Each policy's change, as in the chart above."}
        </p>
      )}
      {activePolicy?.how && (
        <p className="chart-description breakdown-tab-line">
          <span className="breakdown-how">How it works:</span> {activePolicy.how}
        </p>
      )}
      {narrow && !byPolicy && (
        <button
          type="button"
          className="light-pill-button breakdown-columns-toggle"
          aria-pressed={showBoth}
          onClick={() => setShowBoth((value) => !value)}
        >
          {showBoth ? "Show change only" : "Show all columns"}
        </button>
      )}
      <div className="programme-table-wrap" role="tabpanel" id={`${baseId}-panel-${tab}`} aria-labelledby={`${baseId}-tab-${tab}`}>
        {byPolicy ? (
          <BridgeTable bridge={bridge} tableRef={tableRef} title={tabTitle} />
        ) : activePolicy ? (
          <PolicyTable tab={activePolicy} wide={wide} tableRef={tableRef} title={tabTitle} />
        ) : (
          <table ref={tableRef} className={`programme-table breakdown-table${wide ? "" : " is-change-only"}`} aria-label={title}>
            <TableHead wide={wide} before="Current law" after="With the policies" />
            <tbody>
              {groups.map((group) => renderRow(group, 0, group.id))}
              <tr className="breakdown-net-row">
                <th scope="row">{leaf("Net income")}</th>
                {wide && <td className="num">{money(totals.before)}</td>}
                {wide && <td className="num">{money(totals.after)}</td>}
                {/* The table's total: the rows above add up to it */}
                <td className={`num change ${changeClass(totals.change)}`}>{changeText(totals.change)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>
      <div className="chart-footer">
        <ChartMoreInfo
          info={{
            // Only how this table's own rows are estimated; the household
            // calculation's method is in Methodology
            how: programmeNotes(groups).map((item) => (
              <span key={item.id}>
                <strong>{item.label}</strong>: {item.note}
              </span>
            )),
            method: { anchor: METHOD_ANCHORS.householdCalc, label: "How the household calculation works" },
          }}
        />
      </div>
    </div>
  );
}

/** The table's header row: the item, the two sides where they fit, the change. */
function TableHead({ wide, before, after, item = "Item" }) {
  return (
    <thead>
      <tr>
        <th scope="col">
          <span className="visually-hidden">{item}</span>
        </th>
        {wide && (
          <th scope="col" className="num">
            {before}
          </th>
        )}
        {wide && (
          <th scope="col" className="num">
            {after}
          </th>
        )}
        <th scope="col" className="num">
          Change
        </th>
      </tr>
    </thead>
  );
}

const leaf = (label) => (
  <span className="programme-leaf">
    <span className="programme-chevron-space" aria-hidden="true" />
    <span className="programme-name">{label}</span>
  </span>
);

const sectionRow = (label, wide) => (
  <tr className="programme-row depth-0 is-group is-section">
    <th scope="rowgroup" colSpan={wide ? 4 : 2}>
      {leaf(label)}
    </th>
  </tr>
);

/** A moved row's before or after: "—" where the Summary does not show the row. */
const sideText = (value) => (value === null ? "—" : money(value));

/**
 * One policy's table, in the Summary's style: What changes (its parameters
 * for the year), For your household (the rows it alone moves) and the
 * highlighted effect on net income.
 */
function PolicyTable({ tab, wide, tableRef, title }) {
  return (
    <table ref={tableRef} className={`programme-table breakdown-table policy-table${wide ? "" : " is-change-only"}`} aria-label={title}>
      <TableHead wide={wide} before="Before" after="After" />
      <tbody>
        {tab.parameters.length > 0 && sectionRow("What changes", wide)}
        {tab.parameters.map((row) => (
          <tr key={`p-${row.id}`} className="programme-row depth-1">
            <th scope="row">{leaf(row.label)}</th>
            {wide && <td className="num">{formatValue(row.before, row.style)}</td>}
            {wide && <td className="num">{formatValue(row.after, row.style)}</td>}
            <td className="num change is-neutral">{parameterChange(row)}</td>
          </tr>
        ))}
        {tab.household.length > 0 && sectionRow("For your household", wide)}
        {tab.household.map((row) => (
          <tr key={`h-${row.id}`} className="programme-row depth-1">
            <th scope="row">{leaf(row.label)}</th>
            {wide && <td className={`num${row.before === null ? " is-none" : ""}`}>{sideText(row.before)}</td>}
            {wide && <td className={`num${row.after === null ? " is-none" : ""}`}>{sideText(row.after)}</td>}
            <td className={`num change ${changeClass(row.change)}`}>{changeText(row.change)}</td>
          </tr>
        ))}
        <tr className="breakdown-effect-row">
          <th scope="row">{leaf("Effect on your net income")}</th>
          {wide && <td className="num is-none">—</td>}
          {wide && <td className="num is-none">—</td>}
          <td className={`num change ${changeClass(tab.effect)}`}>{changeText(tab.effect)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/**
 * The By policy tab: each of the waterfall's steps with its change in net
 * income (the waterfall's whole pounds), the tax and benefit rows it moves
 * under it, then the total, the waterfall's end minus its start.
 */
function BridgeTable({ bridge, tableRef, title }) {
  return (
    <table ref={tableRef} className="programme-table breakdown-table bridge-table is-change-only" aria-label={title}>
      <TableHead wide={false} item="Policy" />
      <tbody>
        {bridge.rows.map((step) => (
          <Fragment key={step.id}>
            <tr className="programme-row depth-0 is-group" data-policy={step.id}>
              <th scope="row">{leaf(step.label ?? step.name)}</th>
              <td className={`num change ${changeClass(step.rounded)}`}>{step.rounded === 0 ? "£0" : changeText(step.rounded)}</td>
            </tr>
            {step.parts.map((part) => (
              <tr key={`${step.id}/${part.id}`} className="programme-row depth-1" data-part={part.id}>
                <th scope="row">{leaf(part.label)}</th>
                <td className={`num change ${changeClass(part.change)}`}>{changeText(part.change)}</td>
              </tr>
            ))}
          </Fragment>
        ))}
        <tr className="breakdown-net-row">
          <th scope="row">{leaf("Change in net income")}</th>
          <td className={`num change ${changeClass(bridge.total)}`}>{changeText(bridge.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** The Summary as CSV. */
function summaryCsv(groups, totals, title) {
  return buildChartCsv({
    title,
    units: "£ a year; taxes and pension contributions as negative amounts; the change is the effect on the household's net income",
    source: HOUSEHOLD_SOURCE,
    columns: [
      { key: "group", label: "Group" },
      { key: "item", label: "Item" },
      { key: "before", label: "Current law (£)", decimals: 0 },
      { key: "after", label: "With the policies (£)", decimals: 0 },
      { key: "change", label: "Change (£)", decimals: 0 },
    ],
    rows: [
      ...groups.flatMap((group) => [
        { group: group.label, item: "Total", ...group.shown },
        ...group.rows.flatMap((row) => [
          { group: group.label, item: row.label, ...row.shown },
          ...row.children.map((child) => ({ group: group.label, item: `${row.label}: ${child.label}`, ...child.shown })),
        ]),
      ]),
      { group: "Net income", item: "Total", ...totals },
    ],
  });
}

/** The By policy tab as CSV. */
function bridgeCsv(bridge, title) {
  return buildChartCsv({
    title,
    units: "£ a year; the change in the household's net income, by policy, and the tax and benefit rows each policy moves",
    source: HOUSEHOLD_SOURCE,
    columns: [
      { key: "policy", label: "Policy" },
      { key: "item", label: "Item" },
      { key: "change", label: "Change (£)", decimals: 0 },
    ],
    rows: [
      ...bridge.rows.flatMap((step) => [
        { policy: step.label ?? step.name, item: "Change in net income", change: step.rounded },
        ...step.parts.map((part) => ({ policy: step.label ?? step.name, item: part.label, change: part.change })),
      ]),
      { policy: "All the policies", item: "Change in net income", change: bridge.total },
    ],
  });
}

/**
 * A policy tab's rows as CSV rows, with each figure as the table shows it,
 * less a rise's "+": a spreadsheet would take it for a formula.
 */
export function policyCsvRows(tab) {
  const plain = (text) => (text === "—" ? "" : text.replace(/^\+/, ""));
  return [
    ...tab.parameters.map((row) => ({
      section: "What changes",
      item: row.label,
      before: formatValue(row.before, row.style),
      after: formatValue(row.after, row.style),
      change: plain(parameterChange(row)),
    })),
    ...tab.household.map((row) => ({
      section: "For your household",
      item: row.label,
      before: plain(sideText(row.before)),
      after: plain(sideText(row.after)),
      change: plain(changeText(row.change)),
    })),
    { section: "Effect on your net income", item: "Effect on your net income", before: "", after: "", change: plain(signedMoney(tab.effect)) },
  ];
}

/** A policy's tab as CSV. */
function policyCsv(tab, title) {
  return buildChartCsv({
    title,
    units:
      "As shown in each row (£ a year, the parameter's own unit or a rate); taxes as negative amounts; the effect is the change in the household's net income from this policy alone",
    source: `${HOUSEHOLD_SOURCE}, and the model's policy parameters`,
    columns: [
      { key: "section", label: "Section" },
      { key: "item", label: "Item" },
      { key: "before", label: "Before" },
      { key: "after", label: "After" },
      { key: "change", label: "Change" },
    ],
    rows: policyCsvRows(tab),
  });
}

/**
 * The Summary and By policy tabs' label in the policy tabs' badge style
 * (MeasureRowLabel, compact): an icon in a tinted circle of the same size,
 * then its name.
 */
function TabLabel({ label, icon }) {
  return (
    <span className="mrl mrl--compact breakdown-tab-summary" style={{ "--mrl-colour": CHART_COLOURS.highlight }}>
      <span className="mrl-icon mrl-icon--compact" aria-hidden="true">
        <TitleIcon name={icon} bare size={11} />
      </span>
      <span className="mrl-text">
        <span className="mrl-name breakdown-tab-text">{label}</span>
      </span>
    </span>
  );
}

/**
 * The card's tabs: Summary, By policy, then one per policy that changes the
 * household (the policy's badge label: its tinted icon and short name), and
 * the rest folded into a muted "+N with no effect for you". A WAI-ARIA
 * tablist with automatic activation: Left/Right (wrapping) and Home/End
 * move to a tab and show it; only the chosen tab is in the Tab order. On a
 * phone the row scrolls sideways.
 */
function BreakdownTabs({ baseId, tabs, value, onChange, noEffect, note = null, byPolicy = false }) {
  const refs = useRef({});
  const all = [
    { id: "summary", label: "Summary", icon: "list" },
    ...(byPolicy ? [{ id: "by_policy", label: "By policy", icon: "bars" }] : []),
    ...tabs,
  ];
  const onKeyDown = (event) => {
    const current = all.findIndex((tab) => tab.id === value);
    const last = all.length - 1;
    const next = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current <= 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tab = all[next];
    onChange(tab.id);
    refs.current[tab.id]?.focus();
  };
  return (
    <div className="breakdown-tabs-bar">
      <div className="breakdown-tabs" role="tablist" aria-label="Summary or one policy" onKeyDown={onKeyDown}>
        {all.map((tab) => {
          const selected = tab.id === value;
          return (
            <button
              key={tab.id}
              ref={(node) => {
                refs.current[tab.id] = node;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={selected ? `${baseId}-panel-${tab.id}` : undefined}
              tabIndex={selected ? 0 : -1}
              className={`breakdown-tab${selected ? " is-selected" : ""}`}
              onClick={() => onChange(tab.id)}
            >
              {tab.measure ? <MeasureRowLabel measure={tab.measure} compact tip={false} /> : <TabLabel label={tab.label} icon={tab.icon} />}
            </button>
          );
        })}
      </div>
      {note && (
        <span className="breakdown-no-effect" role="status">
          {note}
        </span>
      )}
      {noEffect.length > 0 && (
        <Tip content={`No effect for your household: ${noEffect.map((item) => item.name).join("; ")}`}>
          <span className="breakdown-no-effect" tabIndex={0}>
            +{noEffect.length} with no effect for you
          </span>
        </Tip>
      )}
    </div>
  );
}
