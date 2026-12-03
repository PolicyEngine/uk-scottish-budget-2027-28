import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import "./Outlook.css";
import PovertyByGroupCard from "./PovertyByGroupCard";
import SeriesToggle from "../SeriesToggle";
import ViewToggle from "../ViewToggle";
import UnitLabel from "../households/UnitLabel";
import { TENTHS, outlookGroupings, useGrowthGroups } from "../living/growthGroups";
import { METHOD_ANCHORS } from "../methodology/anchors";
import { housingWords, lineCaveat, lineDefinition, lineTerm, measureShown, measuresIn, medianWords, povertyMeasureOptions, povertyWords, usePovertyMeasure } from "./povertyMeasure";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  BEFORE_DASH,
  CHART_COLOURS,
  GRID_PROPS,
  HOVER_CURSOR,
  SERIES_COLOURS,
  TICK_STYLE,
  axisWidth,
  chartMargin,
  divergingAxis,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { CHART_LOGO } from "../../utils/chartLogo";
import {
  WITHHELD,
  comparisonClause,
  formatChange,
  formatGbp,
  formatGini,
  formatPeople,
  formatShare,
  growthCsv,
  growthRows,
  growthSentence,
  lineCsv,
  lineRows,
  outlookYears,
  trendSentence,
  withheldDeciles,
  withheldPoints,
} from "./outlookData";

const BASES = [
  { value: "ahc", label: "After housing costs", summary: "After housing costs" },
  { value: "bhc", label: "Before housing costs", summary: "Before housing costs" },
];
const basisWords = (basis) => (basis === "ahc" ? "after housing costs" : "before housing costs");

// Scotland's lines in the theme's teals, the UK's beside them in its reference grey; on both, after housing costs is
// solid and before is dashed
const AREA_LINES = (match, ukTable) => [
  { key: "ahc", label: "Scotland, after housing costs", colour: SERIES_COLOURS[0], match: { ...match, basis: "ahc" } },
  { key: "bhc", label: "Scotland, before housing costs", colour: SERIES_COLOURS[3], dash: BEFORE_DASH, match: { ...match, basis: "bhc" } },
  { key: "uk_ahc", label: "UK, after housing costs", colour: CHART_COLOURS.reference, table: ukTable, match: { ...match, basis: "ahc" } },
  { key: "uk_bhc", label: "UK, before housing costs", colour: CHART_COLOURS.reference, dash: BEFORE_DASH, table: ukTable, match: { ...match, basis: "bhc" } },
];

/** The lines a file has: Scotland's, and the UK's where the file has their table. */
const areaLines = (doc, match, ukTable) => AREA_LINES(match, ukTable).filter((line) => !line.table || (doc?.[line.table] ?? []).length > 0);

// The State Pension age rises from 66 to 67 between 2026 and 2028. The model's people keep the ages they have in
// the data, so in 2028-29 everyone aged 66 is under it at once: on the first data run of the baseline (2 December
// 2026) that was almost the whole fall in the lowest tenth's income that year.
export const STATE_PENSION_AGE_CAVEAT =
  "The State Pension age rises from 66 to 67 between 2026 and 2028. The model applies it to the people in its data as they are: someone aged 66 loses the State Pension, and their work and other claims stay the same. In practice the change comes in by date of birth and people respond, so the model overstates the fall in the lowest incomes, most of all in 2028-29.";
export const STATE_PENSION_AGE_NOTE =
  "From 2028-29 the State Pension age is 67 for everyone in the model, which overstates the fall in the lowest tenth's income (see Caveats).";

/** What every outlook card's "About this chart" shares: the baseline, the forecast, the floor. */
function sharedInfo(doc) {
  const forecast = doc?.meta?.forecast?.vintage;
  return {
    caveats: [
      "Current law, before any measure in the Scottish Budget 2027-28: the decisions made before 3 December are in it.",
      forecast ? `Projected on the ${forecast} forecast; a later forecast would move these figures.` : null,
      "A figure resting on too few survey households is withheld.",
      STATE_PENSION_AGE_CAVEAT,
    ].filter(Boolean),
    sources: [{ label: "PolicyEngine UK microsimulation", note: doc?.meta?.label }],
    method: { anchor: METHOD_ANCHORS.forecastFeed, label: "The pre-measures forecast" },
  };
}

/** A tooltip for the outlook's lines: each line's figure, or "withheld". */
function LineTooltip({ active, payload, lines, format }) {
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload ?? {};
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{row.label}</p>
      {lines.map((line) => {
        const held = row.withheld?.includes(line.key);
        if (!held && row[line.key] == null) return null;
        return (
          <div key={line.key} className="chart-tooltip-row">
            <span className="chart-tooltip-swatch" style={{ background: line.colour }} />
            <span className="chart-tooltip-name">{line.label}</span>
            <span className={`chart-tooltip-value${held ? " withheld" : ""}`}>
              {held ? WITHHELD : format(row[line.key])}
              {!held && line.extra
                ? row.withheld?.includes(`${line.key}__extra`)
                  ? ` · ${line.extra.label} withheld`
                  : row[`${line.key}__extra`] != null
                    ? ` · ${line.extra.format(row[`${line.key}__extra`])}`
                    : ""
                : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** A level's axis (incomes, Gini): round steps round the figures, not from zero. */
function levelAxis(values, step) {
  if (!values.length) return { domain: [0, step], ticks: [0, step] };
  const low = Math.floor(Math.min(...values) / step) * step;
  const high = Math.ceil(Math.max(...values) / step) * step;
  const ticks = [];
  for (let t = low; t <= high + step / 1e6; t += step) ticks.push(Number(t.toFixed(6)));
  return { domain: [ticks[0], ticks.at(-1)], ticks };
}

function OutlookLineChart({ rows, lines, hovered, yTick, format, unit, axis }) {
  const narrow = useNarrowViewport();
  return (
    <ResponsiveContainer width="100%" height={300} initialDimension={{ width: 520, height: 300 }}>
      <LineChart data={rows} margin={chartMargin(narrow)}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="label"
          tick={TICK_STYLE}
          axisLine={AXIS_LINE}
          tickLine={false}
          interval={narrow ? 1 : 0}
          padding={{ left: 16, right: 16 }}
          height={44}
          label={{ value: "Financial year", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
        />
        <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={yTick} tick={TICK_STYLE} width={axisWidth(axis.ticks, yTick)} axisLine={false} tickLine={false} />
        {axis.ticks[0] < 0 && <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />}
        <Tooltip {...TOOLTIP_PROPS} cursor={{ stroke: CHART_COLOURS.axis }} content={<LineTooltip lines={lines} format={format} />} />
        {lines.map((line) => (
          <Line
            key={line.key}
            dataKey={line.key}
            name={line.label}
            stroke={line.colour}
            strokeDasharray={line.dash}
            strokeWidth={hovered === line.key ? 3 : 2}
            strokeOpacity={hovered && hovered !== line.key ? 0.35 : 1}
            dot={{ r: 2.5, fill: line.colour, strokeWidth: 0 }}
            activeDot={{ r: 4 }}
            connectNulls={false}
            {...chartMotion()}
          />
        ))}
        <UnitLabel text={unit} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function OutlookTable({ rows, lines, format, testId }) {
  return (
    <div className="comparison-table-wrapper">
      <table className="comparison-table" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">Financial year</th>
            {lines.map((line) => (
              <th key={line.key} scope="col">
                {line.label}
              </th>
            ))}
            {lines
              .filter((line) => line.extra)
              .map((line) => (
                <th key={`${line.key}-extra`} scope="col">
                  {`${line.label}: ${line.extra.label}`}
                </th>
              ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <th scope="row">{row.label}</th>
              {lines.map((line) => (
                <td key={line.key} className={`value-cell${row.withheld.includes(line.key) ? " withheld" : ""}`}>
                  {row.withheld.includes(line.key) ? WITHHELD : format(row[line.key])}
                </td>
              ))}
              {lines
                .filter((line) => line.extra)
                .map((line) => (
                  <td key={`${line.key}-extra`} className={`value-cell${row.withheld.includes(`${line.key}__extra`) ? " withheld" : ""}`}>
                    {row.withheld.includes(`${line.key}__extra`) ? WITHHELD : line.extra.format(row[`${line.key}__extra`])}
                  </td>
                ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * One line card of the outlook: its lines by financial year as a chart or a
 * table (ViewToggle), a key of the lines, the withheld points named under
 * it, and the CSV and image downloads.
 */
function OutlookLineCard({ id, icon, title, subject = null, description, doc, rows, lines, format, yTick, unit, axis, info, csvSpec, controls, testId }) {
  const chartRef = useRef(null);
  const [view, setView] = useState("chart");
  const [hovered, setHovered] = useState(null);
  const [shown, setShown] = useState(lines.map((l) => l.key));
  const drawn = lines.filter((l) => shown.includes(l.key));
  const held = withheldPoints(rows, lines);
  const shared = sharedInfo(doc);
  const legend =
    rows.length > 0 ? (
      <>
        {lines.length > 1 && view !== "table" && <SeriesToggle series={lines} shown={shown} onChange={setShown} onHover={setHovered} />}
        {held.length > 0 && (
          <p className="chart-withheld-note" data-testid={`${testId}-withheld`}>
            Withheld: {held.join("; ")}.
          </p>
        )}
      </>
    ) : null;
  return (
    <ChartCard
      id={id}
      icon={icon}
      title={title}
      description={description}
      chartRef={chartRef}
      testId={testId}
      controls={controls}
      actions={rows.length ? <ViewToggle value={view} onChange={setView} name={title} /> : null}
      download={
        rows.length
          ? {
              chartRef,
              name: subject ? `${id}-${subject}`.replace(/[^a-z0-9]+/gi, "-").toLowerCase() : id,
              exportOptions: {
                // What the card's Options choose is not in the plot: off the page, the title says it
                title: subject ? `${title} (${subject})` : title,
                logo: CHART_LOGO,
                legendItems: lines.map((l) => ({ color: l.colour, label: l.label, type: "line" })),
                notes: held.length ? [`Withheld: ${held.join("; ")}.`] : [],
              },
              csv: () => lineCsv(rows, lines, { title: subject ? `${title} (${subject})` : title, ...csvSpec }),
            }
          : null
      }
      legend={legend}
      info={{ info: { ...info, caveats: [...(info.caveats ?? []), ...shared.caveats], sources: shared.sources, method: shared.method } }}
    >
      {!rows.length ? (
        <NotAvailable height={300} />
      ) : view === "table" ? (
        <OutlookTable rows={rows} lines={lines} format={format} testId={`${testId}-table`} />
      ) : (
        <OutlookLineChart rows={rows} lines={drawn} hovered={hovered} yTick={yTick} format={format} unit={unit} axis={axis} />
      )}
    </ChartCard>
  );
}

const MINUS = "−";
// To two decimals with trailing zeros dropped, so ticks 0.25 apart read 0.25%, 0.5%, 0.75%, not 0.3%, 0.5%, 0.8%
const pctTick = (v) => `${v < 0 ? MINUS : ""}${parseFloat(Math.abs(v * 100).toFixed(2))}%`;

// Growth across the distribution: the income groups (fifths or tenths, living/growthGroups.js), each a bar
// in every year's cluster, on the theme's income ramp (amber for the lowest group through grey to teal
// for the highest). The card with the policies (living/GrowthWithPoliciesCard.jsx) draws its years with
// the same chart, table and key.
// The State Pension age note names the lowest incomes' fall from 2028-29: shown once the years reach it
export const PENSION_AGE_YEAR = 2028;
/** The State Pension age note for a growth chart's groups; `alone`: off the page, where there is no Caveats list to point to. */
export function pensionAgeNote(groups, { alone = false } = {}) {
  const note = groups.id === "tenths" ? STATE_PENSION_AGE_NOTE : STATE_PENSION_AGE_NOTE.replace("the lowest tenth's income", "the lowest incomes");
  return alone ? note.replace(" (see Caveats)", "") : note;
}
/** The sampling note for a growth chart's groups: Scotland's survey sample is small. */
export function samplingNote(groups) {
  return `Scotland's survey sample is small, so small differences between ${groups.plural}, or from year to year, may be sampling error, most of all for the lowest ${groups.share}.`;
}
const GROWTH_HEIGHT = 320;
const GROWTH_WHAT = "real change on the year before";

/** The key of the growth chart's bars: the ramp from the lowest group to the highest. */
export function RampKey({ groups = TENTHS, testId = "outlook-ramp-key" }) {
  return (
    <div
      className="outlook-ramp-key"
      role="img"
      aria-label={`Bar colours run from the lowest ${groups.share} of incomes (1) to the highest (${groups.count})`}
      data-testid={testId}
    >
      <span>Lowest {groups.share}</span>
      <span className="outlook-ramp-swatches" aria-hidden="true">
        {groups.numbers.map((group) => (
          <span key={group} style={{ background: groups.colours[group - 1] }} />
        ))}
      </span>
      <span>Highest {groups.share}</span>
    </div>
  );
}

/**
 * On hovering (or tapping) a year: every group's figure for it, or "withheld"; the hovered bar's row in
 * bold. Beside the pointer as every chart's tooltip, except where the chart scrolls sideways (a phone):
 * there the card's edge would cut a floating tooltip off, so the list is drawn in `host`, a place under
 * the plot that does not scroll, in two columns under one line that says what the numbers are.
 */
function GrowthTooltip({ active, payload, label, rows, hovered, host = null, groups, what, format }) {
  const row = payload?.[0]?.payload ?? rows.find((r) => r.label === label);
  if (!active || !row) return null;
  const list = (
    <div className={`chart-tooltip${host ? " outlook-growth-year-panel" : ""}`}>
      <p className="chart-tooltip-label">
        {row.label}, {what}
        {host ? `, by income ${groups.share} (1 is the lowest)` : ""}
      </p>
      <div className="outlook-growth-year-rows">
        {row.points.map((p) => (
          <div key={p.group} className={`chart-tooltip-row${hovered === p.group ? " outlook-growth-hovered" : ""}`}>
            <span className="chart-tooltip-swatch" style={{ background: groups.colours[p.group - 1] }} />
            <span className="chart-tooltip-name">{host ? p.group : groups.name(p.group)}</span>
            <span className={`chart-tooltip-value${p.withheld ? " withheld" : ""}`}>{p.withheld ? WITHHELD : format(p.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
  return host ? createPortal(list, host) : list;
}

/** Whether an element's content is wider than the element, so it scrolls sideways; false before it is laid out. */
function useScrollsSideways() {
  const ref = useRef(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const update = () => setScrolls(element.scrollWidth > element.clientWidth + 1);
    update();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, scrolls];
}

/**
 * The growth chart: one cluster of bars per year, one bar per income group (`groups`: fifths or tenths).
 * A withheld cell has no bar. Hovering a bar keeps its group at full strength in every year and dims the
 * rest. On a phone each cluster keeps the grouping's least width, so the chart is wider than its card
 * and scrolls sideways inside it (Outlook.css), with a line saying so, and the chosen year's figures are
 * listed under the plot.
 *
 * Each row is a year: {label, points: [{group, value, withheld}], g1 to gN}. The bars are drawn from the
 * g keys with `tickFormat` (given the axis ticks, a tick's text); `format` words a point's value in the
 * tooltip, and `what` and `unit` say what the figures are.
 */
export function GrowthChart({ rows, groups = TENTHS, unit = "Real change on the year before (%)", what = GROWTH_WHAT, format = formatChange, tickFormat = () => pctTick, testId = "outlook-decile" }) {
  const narrow = useNarrowViewport();
  const [hovered, setHovered] = useState(null);
  const [scrollRef, scrolls] = useScrollsSideways();
  // Where the chart scrolls sideways: the place under the plot for the chosen year's figures
  const [panel, setPanel] = useState(null);
  const axis = divergingAxis([0, ...rows.flatMap((row) => groups.numbers.map((group) => row[groups.dataKey(group)])).filter((v) => v != null)]);
  const tick = tickFormat(axis.ticks);
  const margin = chartMargin(narrow);
  const yWidth = axisWidth(axis.ticks, tick);
  const minWidth = yWidth + rows.length * groups.clusterMinWidth + margin.right;
  return (
    <>
      <div
        className="outlook-growth-scroll"
        ref={scrollRef}
        data-testid={`${testId}-scroll`}
        {...(scrolls ? { tabIndex: 0, role: "group", "aria-label": "Growth across the distribution: the chart scrolls sideways" } : {})}
      >
        <div className="outlook-growth-plot" style={{ "--growth-min-width": `${minWidth}px` }}>
          <ResponsiveContainer width="100%" height={GROWTH_HEIGHT} initialDimension={{ width: 900, height: GROWTH_HEIGHT }}>
            <BarChart data={rows} margin={margin} barGap={1} barCategoryGap="14%">
              <CartesianGrid {...GRID_PROPS} />
              <XAxis
                dataKey="label"
                tick={TICK_STYLE}
                axisLine={AXIS_LINE}
                tickLine={false}
                interval={0}
                height={44}
                label={{ value: "Financial year", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
              />
              <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={tick} tick={TICK_STYLE} width={yWidth} axisLine={false} tickLine={false} />
              <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
              <Tooltip
                {...TOOLTIP_PROPS}
                cursor={HOVER_CURSOR}
                content={<GrowthTooltip rows={rows} hovered={hovered} host={scrolls ? panel : null} groups={groups} what={what} format={format} />}
              />
              {groups.numbers.map((group) => (
                <Bar
                  key={group}
                  dataKey={groups.dataKey(group)}
                  name={groups.name(group)}
                  fill={groups.colours[group - 1]}
                  fillOpacity={hovered && hovered !== group ? 0.35 : 1}
                  onMouseEnter={() => setHovered(group)}
                  onMouseLeave={() => setHovered(null)}
                  shape={groups.shapes[group - 1]}
                  maxBarSize={groups.maxBarSize}
                  {...chartMotion()}
                />
              ))}
              <UnitLabel text={unit} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      {scrolls && (
        <>
          <p className="chart-note" data-testid={`${testId}-scroll-hint`}>
            Scroll sideways to see every year. Tap a year for each {groups.share}&apos;s figure.
          </p>
          <div ref={setPanel} data-testid={`${testId}-year-panel`} />
        </>
      )}
    </>
  );
}

/**
 * The growth card's table: a row per year, a column per income group. The columns are headed by the
 * group's number alone, so ten of them fit; the line above says what the numbers are. On a phone the
 * table scrolls sideways with the year kept in view (Outlook.css).
 */
export function GrowthTable({ rows, groups = TENTHS, what = GROWTH_WHAT, format = formatChange, testId = "outlook-decile-table" }) {
  const lead = `${what.charAt(0).toUpperCase()}${what.slice(1)}, by income ${groups.share}: 1 is the lowest ${groups.share}, ${groups.count} the highest.`;
  return (
    <>
      <p className="outlook-growth-table-lead">{lead}</p>
      <div className="comparison-table-wrapper">
        <table className="comparison-table outlook-growth-table" data-testid={testId} aria-label={lead}>
          <thead>
            <tr>
              <th scope="col">Financial year</th>
              {groups.numbers.map((group) => (
                <th key={group} scope="col" className="num">
                  <span className="visually-hidden">Income {groups.share} </span>
                  {group}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.year}>
                <th scope="row">{row.label}</th>
                {row.points.map((p) => (
                  <td key={p.group} className={`value-cell${p.withheld ? " withheld" : ""}`}>
                    {p.withheld ? WITHHELD : format(p.value)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/**
 * Growth across the distribution: each income group's real change on the year before, the years side by
 * side as on the Autumn Budget dashboard (its DecileGrowthSection, "Year by year"). Every year the file
 * has growth for is drawn, so the card does not follow the page's Year pill and marks no year. The groups
 * are fifths or tenths, the choice shared with the card with the policies; a file without growth by
 * fifths (income_growth_by_quintile) draws tenths and offers no choice.
 */
function DecileGrowthCard({ doc }) {
  const chartRef = useRef(null);
  const [basis, setBasis] = useState("ahc");
  const [view, setView] = useState("chart");
  const [groups, groupsOption] = useGrowthGroups(outlookGroupings(doc));
  const rows = growthRows(doc, basis, groups);
  const title = "Growth across the distribution";
  const period = rows.length > 1 ? `${rows[0].label} to ${rows.at(-1).label}` : rows[0]?.label;
  const held = withheldDeciles(rows, groups);
  const heldNote = held.length ? `Withheld: ${held.join("; ")}.` : null;
  const pensionAge = rows.some((row) => row.year >= PENSION_AGE_YEAR);
  const firstYear = outlookYears(doc)[0];
  const shared = sharedInfo(doc);
  const controls = <ControlBar name={title} options={[groupsOption, { label: "Housing costs", value: basis, onChange: setBasis, options: BASES }]} />;
  const legend = rows.length ? (
    <>
      {view !== "table" && <RampKey groups={groups} />}
      {heldNote && (
        <p className="chart-withheld-note" data-testid="outlook-decile-growth-withheld">
          {heldNote}
        </p>
      )}
      <div data-testid="outlook-decile-growth-sampling">
        <Note>{samplingNote(groups)}</Note>
      </div>
      {pensionAge && (
        <div data-testid="outlook-decile-growth-pension-age">
          <Note>{pensionAgeNote(groups)}</Note>
        </div>
      )}
    </>
  ) : null;
  return (
    <ChartCard
      id="outlook-decile-growth"
      icon="bars"
      title={title}
      description={growthSentence(rows, basisWords(basis), { groups })}
      period={period}
      chartRef={chartRef}
      testId="outlook-decile-growth"
      controls={controls}
      actions={rows.length ? <ViewToggle value={view} onChange={setView} name={title} /> : null}
      download={
        rows.length
          ? {
              chartRef,
              name: `outlook-${groups.noun}-growth`,
              exportOptions: {
                title,
                logo: CHART_LOGO,
                legendItems: groups.legend,
                notes: [heldNote, samplingNote(groups), pensionAge && pensionAgeNote(groups, { alone: true })].filter(Boolean),
              },
              csv: () =>
                growthCsv(rows, {
                  title: `${title}${period ? `, ${period}` : ""}, ${basisWords(basis)}`,
                  notes: [samplingNote(groups), pensionAge && pensionAgeNote(groups, { alone: true })].filter(Boolean),
                  groups,
                }),
            }
          : null
      }
      legend={legend}
      info={{
        info: {
          shows: `For each year, the real change on the year before in the median household income of each ${groups.share} of people in Scotland, ${basisWords(basis)}, under current law.`,
          how: [
            "Equivalised household net income, as in Households Below Average Income, deflated by the forecast's prices.",
            groups.about,
            firstYear && rows.length && firstYear.year < rows[0].year ? `${firstYear.label} has no bars: the forecast has no year before it to compare with.` : null,
          ],
          caveats: [samplingNote(groups), ...shared.caveats],
          sources: shared.sources,
          method: shared.method,
        },
      }}
    >
      {!rows.length ? <NotAvailable height={GROWTH_HEIGHT} /> : view === "table" ? <GrowthTable rows={rows} groups={groups} /> : <GrowthChart rows={rows} groups={groups} />}
    </ChartCard>
  );
}

/** Living standards under current law: growth across the distribution, then incomes and inequality over time. */
export function LivingCards({ doc }) {
  const incomeLines = areaLines(doc, {}, "median_income_uk");
  const incomeRows = lineRows(doc, "median_income", incomeLines);
  const incomeValues = incomeRows.flatMap((r) => incomeLines.map((l) => r[l.key])).filter((v) => v !== null);
  const priceBase = doc?.meta?.price_base ?? "the Budget year's";
  const giniLines = areaLines(doc, { measure: "gini" }, "inequality_uk");
  const giniRows = lineRows(doc, "inequality", giniLines);
  const giniValues = giniRows.flatMap((r) => giniLines.map((l) => r[l.key])).filter((v) => v !== null);
  return (
    <>
      <section className="report-section charts-grid">
        <DecileGrowthCard doc={doc} />
      </section>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-incomes"
          icon="trend"
          title="Incomes over time"
          description={trendSentence(incomeRows, incomeLines[0], formatGbp, {
            lead: "Median household income in Scotland after housing costs",
            tail: `, in ${priceBase} prices${comparisonClause(incomeRows, incomeLines[0], { key: "uk_ahc" }, formatGbp, "UK")}`,
          })}
          doc={doc}
          rows={incomeRows}
          lines={incomeLines}
          format={formatGbp}
          yTick={(v) => `£${Math.round(v / 1000)}k`}
          unit={`£ a year, ${priceBase} prices`}
          axis={levelAxis(incomeValues, 2000)}
          info={{
            shows: `Median equivalised household net income in Scotland and in the UK, £ a year in ${priceBase} prices, before and after housing costs, under current law.`,
            how: ["People, each household counted once per member, as Households Below Average Income does. The UK line is the median of everyone in the UK, Scotland included."],
          }}
          csvSpec={{ units: `£ a year in ${priceBase} prices`, decimals: 0 }}
          testId="outlook-incomes"
        />
        <OutlookLineCard
          id="outlook-inequality"
          icon="trend"
          title="Inequality over time"
          description={trendSentence(giniRows, giniLines[0], formatGini, {
            lead: "The Gini coefficient in Scotland after housing costs",
            tail: comparisonClause(giniRows, giniLines[0], { key: "uk_ahc" }, formatGini, "UK"),
          })}
          doc={doc}
          rows={giniRows}
          lines={giniLines}
          format={formatGini}
          yTick={(v) => v.toFixed(2)}
          unit="Gini coefficient"
          axis={levelAxis(giniValues, 0.02)}
          info={{
            shows: "The Gini coefficient of equivalised household net income in Scotland and in the UK, before and after housing costs, under current law: 0 is equal incomes, 1 is all income to one person.",
            how: ["People, each household counted once per member, as Households Below Average Income does. The UK line is everyone in the UK, Scotland included."],
          }}
          csvSpec={{ units: "Gini coefficient (0 to 1)", decimals: 4 }}
          testId="outlook-inequality"
        />
      </section>
    </>
  );
}

// How far below the line: the shares of people below 60%, 50% and 40% of the median the measure is drawn from
const depthLines = (measure) => [
  { key: "d60", label: "Below 60% of the median", colour: SERIES_COLOURS[0], match: { measure, line: 60 } },
  { key: "d50", label: "Below 50%", colour: SERIES_COLOURS[1], match: { measure, line: 50 } },
  { key: "d40", label: "Below 40%", colour: SERIES_COLOURS[3], match: { measure, line: 40 } },
];

const PEOPLE = { table: "people_in_poverty", label: "people in poverty", format: (v) => `${formatPeople(v)} people` };

// All people and Households Below Average Income's three groups, which add up to them
const groupLines = (measure) => [
  { key: "all", label: "All people", colour: SERIES_COLOURS[0], match: { measure, group: "all" }, extra: PEOPLE },
  { key: "children", label: "Children", colour: SERIES_COLOURS[1], match: { measure, group: "children" }, extra: PEOPLE },
  { key: "working_age", label: "Working-age adults", colour: SERIES_COLOURS[4], match: { measure, group: "working_age" }, extra: PEOPLE },
  { key: "pensioners", label: "Pensioners", colour: SERIES_COLOURS[3], dash: BEFORE_DASH, match: { measure, group: "pensioners" }, extra: PEOPLE },
];

/**
 * Poverty under current law: over time, its depth, and its change by group
 * (PovertyByGroupCard), on one choice of measure: absolute or relative
 * poverty, before or after housing costs, in each card's Options. They open
 * on absolute poverty before housing costs, as the Autumn Budget
 * dashboard's do (povertyMeasure.js).
 */
export function PovertyCards({ doc }) {
  const [chosen, setMeasure] = usePovertyMeasure();
  const available = measuresIn(doc?.poverty);
  // A file with no poverty rows still titles its cards as they will be
  const measure = measureShown(chosen, available) ?? chosen;
  const lines = groupLines(measure);
  const rows = lineRows(doc, "poverty", lines);
  const depth = depthLines(measure);
  const depthRows = lineRows(doc, "poverty_depth", depth);
  const shareAxis = (points, of) => divergingAxis([0, ...points.flatMap((r) => of.map((l) => r[l.key])).filter((v) => v !== null)]);
  const words = povertyWords(measure);
  const controls = (title) => (available.length > 1 ? <ControlBar name={title} options={povertyMeasureOptions(measure, available, setMeasure)} /> : null);
  const definitions = [{ ref: lineTerm(measure) }, { ref: "housingCosts" }, { ref: "withheld" }];
  return (
    <>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-poverty"
          icon="users"
          title="Poverty over time"
          subject={words}
          description={trendSentence(rows, lines[0], formatShare, { lead: `People in Scotland in ${words}` })}
          doc={doc}
          rows={rows}
          lines={lines}
          format={formatShare}
          yTick={pctTick}
          unit="Share of the group (%)"
          axis={shareAxis(rows, lines)}
          controls={controls("Poverty over time")}
          info={{
            shows: `The share of people in Scotland in ${words}, under current law, for all people and for children, working-age adults and pensioners, with the number of people.`,
            how: [lineDefinition(measure)],
            definitions,
            caveats: [lineCaveat(measure)].filter(Boolean),
          }}
          csvSpec={{ units: "Share of the group (fraction); people in thousands", decimals: 4 }}
          testId="outlook-poverty"
        />
      </section>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-depth"
          icon="users"
          title="Depth of poverty"
          subject={words}
          description={trendSentence(depthRows, depth[1], formatShare, { lead: `People below half of ${medianWords(measure)}, ${housingWords(measure)}` })}
          doc={doc}
          rows={depthRows}
          lines={depth}
          format={formatShare}
          yTick={pctTick}
          unit="Share of people (%)"
          axis={shareAxis(depthRows, depth)}
          controls={controls("Depth of poverty")}
          info={{
            shows: `How far below the poverty line incomes fall: the share of people in Scotland below 60%, 50% and 40% of ${medianWords(measure)}, ${housingWords(measure)}, under current law.`,
            how: [lineDefinition(measure)],
            definitions,
            caveats: [lineCaveat(measure)].filter(Boolean),
          }}
          csvSpec={{ units: `Share of people (fraction) below 60%, 50% and 40% of ${medianWords(measure)}, ${housingWords(measure)}`, decimals: 4 }}
          testId="outlook-depth"
        />
        <PovertyByGroupCard doc={doc} shared={sharedInfo(doc)} measure={chosen} onMeasureChange={setMeasure} />
      </section>
    </>
  );
}
