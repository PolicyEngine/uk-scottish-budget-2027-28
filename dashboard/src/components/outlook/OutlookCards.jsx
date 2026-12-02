import { useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import NotAvailable from "../NotAvailable";
import "./Outlook.css";
import SeriesToggle from "../SeriesToggle";
import ViewToggle from "../ViewToggle";
import UnitLabel from "../households/UnitLabel";
import { DecileTick } from "../households/DecileChart";
import { METHOD_ANCHORS } from "../methodology/anchors";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  BEFORE_DASH,
  CHART_COLOURS,
  GRID_PROPS,
  REFERENCE_DASH,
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
  decileCsv,
  decileRows,
  decileSentence,
  formatChange,
  formatGbp,
  formatGini,
  formatPeople,
  formatShare,
  growthYears,
  lineCsv,
  lineRows,
  pickYear,
  trendSentence,
  withheldPoints,
} from "./outlookData";

const BASES = [
  { value: "ahc", label: "After housing costs", summary: "After housing costs" },
  { value: "bhc", label: "Before housing costs", summary: "Before housing costs" },
];
const basisWords = (basis) => (basis === "ahc" ? "after housing costs" : "before housing costs");

// Before and after housing costs: one colour, AHC solid, BHC dashed
const BASIS_LINES = (match) => [
  { key: "ahc", label: "After housing costs", colour: SERIES_COLOURS[0], match: { ...match, basis: "ahc" } },
  { key: "bhc", label: "Before housing costs", colour: SERIES_COLOURS[3], dash: BEFORE_DASH, match: { ...match, basis: "bhc" } },
];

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
function OutlookLineCard({ id, icon, title, description, doc, rows, lines, format, yTick, unit, axis, info, csvSpec, controls, testId }) {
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
              name: id,
              exportOptions: {
                title,
                logo: CHART_LOGO,
                legendItems: lines.map((l) => ({ color: l.colour, label: l.label, type: "line" })),
                notes: held.length ? [`Withheld: ${held.join("; ")}.`] : [],
              },
              csv: () => lineCsv(rows, lines, { title, ...csvSpec }),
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

/** Growth across the distribution: each decile's real change on the year before, for one year. */
function DecileGrowthCard({ doc, yearLabel }) {
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const years = growthYears(doc);
  const [basis, setBasis] = useState("ahc");
  const [view, setView] = useState("chart");
  const year = pickYear(years, yearLabel);
  const points = year ? decileRows(doc, year.year, basis) : [];
  const shownValues = points.filter((p) => p.value !== null).map((p) => p.value);
  const axis = divergingAxis([0, ...shownValues]);
  const withheld = new Set(points.filter((p) => p.withheld).map((p) => p.decile));
  const title = `Growth across the distribution${year ? `, ${year.label}` : ""}`;
  const shared = sharedInfo(doc);
  const controls = (
    <ControlBar name="Growth across the distribution" options={[{ label: "Housing costs", value: basis, onChange: setBasis, options: BASES }]} />
  );
  return (
    <ChartCard
      id="outlook-decile-growth"
      icon="bars"
      title={title}
      description={year ? decileSentence(points, year.label, basisWords(basis)) : null}
      chartRef={chartRef}
      testId="outlook-decile-growth"
      controls={controls}
      actions={year ? <ViewToggle value={view} onChange={setView} name="Growth across the distribution" /> : null}
      download={
        year
          ? {
              chartRef,
              name: `outlook-decile-growth-${year.label}`,
              exportOptions: { title, logo: CHART_LOGO, legendItems: [], notes: withheld.size ? [`Withheld: income decile ${[...withheld].join(", ")}.`] : [] },
              csv: () => decileCsv(points, { title: `${title}, ${basisWords(basis)}` }),
            }
          : null
      }
      legend={withheld.size ? <p className="chart-withheld-note">Withheld: income decile {[...withheld].join(", ")}.</p> : null}
      info={{
        info: {
          shows: `The real change in each income decile's median household income on the year before, ${basisWords(basis)}, under current law. Deciles are of people in Scotland, re-ranked each year.`,
          how: ["Equivalised household net income, as in Households Below Average Income, deflated by the forecast's prices."],
          caveats: shared.caveats,
          sources: shared.sources,
          method: shared.method,
        },
      }}
    >
      {!year ? (
        <NotAvailable height={320} />
      ) : view === "table" ? (
        <div className="comparison-table-wrapper">
          <table className="comparison-table" data-testid="outlook-decile-table">
            <thead>
              <tr>
                <th scope="col">Income decile</th>
                <th scope="col">Real change</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.decile}>
                  <th scope="row">{p.decile}</th>
                  <td className={`value-cell${p.withheld ? " withheld" : ""}`}>{p.withheld ? WITHHELD : formatChange(p.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={320} initialDimension={{ width: 900, height: 320 }}>
          <BarChart data={points} margin={chartMargin(narrow)}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="decile"
              tick={<DecileTick withheld={withheld} narrow={narrow} />}
              axisLine={AXIS_LINE}
              tickLine={false}
              interval={0}
              height={withheld.size ? 60 : 44}
              label={{ value: "Income decile", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
            />
            <YAxis domain={axis.domain} ticks={axis.ticks} tickFormatter={pctTick} tick={TICK_STYLE} width={axisWidth(axis.ticks, pctTick)} axisLine={false} tickLine={false} />
            <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
            <Tooltip
              {...TOOLTIP_PROPS}
              cursor={{ fill: CHART_COLOURS.hover }}
              content={({ active, payload }) =>
                active && payload?.length ? (
                  <div className="chart-tooltip">
                    <p className="chart-tooltip-label">Income decile {payload[0].payload.decile}, {year.label}</p>
                    <div className="chart-tooltip-row">
                      <span className="chart-tooltip-name">Real change</span>
                      <span className="chart-tooltip-value">{payload[0].payload.withheld ? WITHHELD : formatChange(payload[0].payload.value)}</span>
                    </div>
                  </div>
                ) : null
              }
            />
            <Bar dataKey="value" name="Real change" {...chartMotion()}>
              {points.map((p) => (
                <Cell key={p.decile} fill={p.value !== null && p.value < 0 ? CHART_COLOURS.loss : CHART_COLOURS.gain} />
              ))}
            </Bar>
            <UnitLabel text="Real change on the year before (%)" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}

/** Living standards under current law: growth across the distribution, then incomes and inequality over time. */
export function LivingCards({ doc, yearLabel }) {
  const incomeLines = BASIS_LINES({});
  const incomeRows = lineRows(doc, "median_income", incomeLines);
  const incomeValues = incomeRows.flatMap((r) => incomeLines.map((l) => r[l.key])).filter((v) => v !== null);
  const priceBase = doc?.meta?.price_base ?? "the Budget year's";
  const giniLines = BASIS_LINES({ measure: "gini" });
  const giniRows = lineRows(doc, "inequality", giniLines);
  const giniValues = giniRows.flatMap((r) => giniLines.map((l) => r[l.key])).filter((v) => v !== null);
  return (
    <>
      <section className="report-section charts-grid">
        <DecileGrowthCard doc={doc} yearLabel={yearLabel} />
      </section>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-incomes"
          icon="trend"
          title="Incomes over time"
          description={trendSentence(incomeRows, incomeLines[0], formatGbp, { lead: "Median household income after housing costs", tail: `, in ${priceBase} prices` })}
          doc={doc}
          rows={incomeRows}
          lines={incomeLines}
          format={formatGbp}
          yTick={(v) => `£${Math.round(v / 1000)}k`}
          unit={`£ a year, ${priceBase} prices`}
          axis={levelAxis(incomeValues, 2000)}
          info={{
            shows: `Median equivalised household net income in Scotland, £ a year in ${priceBase} prices, before and after housing costs, under current law.`,
            how: ["People in Scotland, each household counted once per member, as Households Below Average Income does."],
          }}
          csvSpec={{ units: `£ a year in ${priceBase} prices`, decimals: 0 }}
          testId="outlook-incomes"
        />
        <OutlookLineCard
          id="outlook-inequality"
          icon="trend"
          title="Inequality over time"
          description={trendSentence(giniRows, giniLines[0], formatGini, { lead: "The Gini coefficient after housing costs" })}
          doc={doc}
          rows={giniRows}
          lines={giniLines}
          format={formatGini}
          yTick={(v) => v.toFixed(2)}
          unit="Gini coefficient"
          axis={levelAxis(giniValues, 0.01)}
          info={{
            shows: "The Gini coefficient of equivalised household net income in Scotland, before and after housing costs, under current law: 0 is equal incomes, 1 is all income to one person.",
          }}
          csvSpec={{ units: "Gini coefficient (0 to 1)", decimals: 4 }}
          testId="outlook-inequality"
        />
      </section>
    </>
  );
}

const GROUPS = [
  { value: "children", label: "Children", colour: SERIES_COLOURS[0] },
  { value: "working_age", label: "Working-age adults", colour: SERIES_COLOURS[1] },
  { value: "pensioners", label: "Pensioners", colour: SERIES_COLOURS[3] },
  { value: "all", label: "Everyone", colour: SERIES_COLOURS[4], dash: REFERENCE_DASH },
];

const DEPTH_LINES = [
  { key: "d60", label: "Below 60% of the UK median", colour: SERIES_COLOURS[0], match: { measure: "below_60_pc_of_uk_median" } },
  { key: "d50", label: "Below 50%", colour: SERIES_COLOURS[1], match: { measure: "below_50_pc_of_uk_median" } },
  { key: "d40", label: "Below 40%", colour: SERIES_COLOURS[3], match: { measure: "below_40_pc_of_uk_median" } },
];

const PEOPLE = { table: "people_in_poverty", label: "people in poverty", format: (v) => `${formatPeople(v)} people` };

/** Poverty under current law: over time, its depth after housing costs, and who is in it. */
export function PovertyCards({ doc }) {
  const [basis, setBasis] = useState("ahc");
  const povertyLines = [
    { key: "ahc", label: "After housing costs", colour: SERIES_COLOURS[0], match: { measure: "relative_ahc", group: "all" }, extra: PEOPLE },
    { key: "bhc", label: "Before housing costs", colour: SERIES_COLOURS[3], dash: BEFORE_DASH, match: { measure: "relative_bhc", group: "all" }, extra: PEOPLE },
  ];
  const povertyRows = lineRows(doc, "poverty", povertyLines);
  const depthRows = lineRows(doc, "poverty_depth_ahc", DEPTH_LINES);
  const groupLines = GROUPS.map((g) => ({ key: g.value, label: g.label, colour: g.colour, dash: g.dash, match: { measure: `relative_${basis}`, group: g.value }, extra: PEOPLE }));
  const groupRows = lineRows(doc, "poverty", groupLines);
  const shareAxis = (rows, lines) => divergingAxis([0, ...rows.flatMap((r) => lines.map((l) => r[l.key])).filter((v) => v !== null)]);
  const poverty = "relative poverty (below 60% of the UK median income)";
  return (
    <>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-poverty"
          icon="users"
          title="Poverty over time"
          description={trendSentence(povertyRows, povertyLines[0], formatShare, { lead: "People in Scotland in relative poverty after housing costs" })}
          doc={doc}
          rows={povertyRows}
          lines={povertyLines}
          format={formatShare}
          yTick={pctTick}
          unit="Share of people (%)"
          axis={shareAxis(povertyRows, povertyLines)}
          info={{
            shows: `The share of people in Scotland in ${poverty}, before and after housing costs, under current law, with the number of people.`,
            how: ["Relative poverty as the Scottish Government measures it: equivalised household income below 60% of the UK median for the same year."],
          }}
          csvSpec={{ units: "Share of people (fraction); people in thousands", decimals: 4 }}
          testId="outlook-poverty"
        />
      </section>
      <section className="report-section charts-grid">
        <OutlookLineCard
          id="outlook-depth"
          icon="users"
          title="Depth of poverty (AHC)"
          description={trendSentence(depthRows, DEPTH_LINES[1], formatShare, { lead: "People below half the UK median after housing costs" })}
          doc={doc}
          rows={depthRows}
          lines={DEPTH_LINES}
          format={formatShare}
          yTick={pctTick}
          unit="Share of people (%)"
          axis={shareAxis(depthRows, DEPTH_LINES)}
          info={{
            shows: "How far below the poverty line incomes fall: the share of people in Scotland below 60%, 50% and 40% of the UK median income after housing costs, under current law.",
          }}
          csvSpec={{ units: "Share of people (fraction)", decimals: 4 }}
          testId="outlook-depth"
        />
        <OutlookLineCard
          id="outlook-who"
          icon="users"
          title="Who is in poverty"
          description={trendSentence(groupRows, groupLines[0], formatShare, { lead: `Children in relative poverty ${basisWords(basis)}` })}
          doc={doc}
          rows={groupRows}
          lines={groupLines}
          format={formatShare}
          yTick={pctTick}
          unit="Share of the group (%)"
          axis={shareAxis(groupRows, groupLines)}
          controls={<ControlBar name="Who is in poverty" options={[{ label: "Housing costs", value: basis, onChange: setBasis, options: BASES }]} />}
          info={{
            shows: `Relative poverty ${basisWords(basis)} for children, working-age adults and pensioners in Scotland, under current law, with the number of people in each group.`,
            how: ["Groups as Households Below Average Income defines them."],
          }}
          csvSpec={{ units: "Share of the group (fraction); people in thousands", decimals: 4 }}
          testId="outlook-who"
        />
      </section>
    </>
  );
}
