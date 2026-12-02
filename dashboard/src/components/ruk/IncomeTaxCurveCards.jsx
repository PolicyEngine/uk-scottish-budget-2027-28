import { useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import SeriesToggle from "../SeriesToggle";
import ChartTooltip, { TOOLTIP_PROPS } from "../ChartTooltip";
import UnitLabel from "../households/UnitLabel";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  BEFORE_DASH,
  CHART_COLOURS,
  GRID_PROPS,
  REFERENCE_DASH,
  TICK_STYLE,
  axisWidth,
  chartMargin,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { CHART_LOGO } from "../../utils/chartLogo";
import { curveCsv, curveRows } from "./curveData";

const pounds = (value) => `£${Math.round(Math.abs(value)).toLocaleString("en-GB")}`;
const earnings = (value) => (value >= 1000 ? `£${Math.round(value / 1000)}k` : `£${value}`);

const GAP_SERIES = [
  { key: "gap_now", label: "Current law", colour: CHART_COLOURS.before, dash: BEFORE_DASH },
  { key: "gap_after", label: "With the measures", colour: CHART_COLOURS.after },
];

const RATE_SERIES = [
  { key: "rate_scotland", label: "Scotland, with the measures", colour: CHART_COLOURS.after },
  { key: "rate_ruk", label: "Rest of UK", colour: CHART_COLOURS.reference, dash: REFERENCE_DASH },
];

const GAP_INFO = {
  shows:
    "For a single adult with earnings only, how much more (above zero) or less (below zero) income tax they pay in Scotland than on the rest-of-UK schedule, at each £1,000 of earnings.",
  how: ["Income tax worked out on both schedules for the same person; National Insurance is the same in both and is left out."],
};

const RATE_INFO = {
  shows: "The income tax rate on each extra pound of earnings for a single adult, in Scotland with the measures and on the rest-of-UK schedule.",
  how: ["The change in income tax over each £1,000 step of earnings."],
};

/** Ticks every £25,000 to the curve's end. */
// A row's marginal rate is the rate on the £1,000 that ends at it (curveData.js curveRows), so its step is drawn back
// from the row ("stepBefore"), not on from it
const STEP = "stepBefore";

function earningsTicks(rows) {
  const last = rows.length ? rows[rows.length - 1].gross : 0;
  const ticks = [];
  for (let g = 0; g <= last; g += 25000) ticks.push(g);
  return ticks;
}

/** One line chart of the curve: lines toggled by SeriesToggle, zero line, earnings axis. */
function CurveChart({ data, series, shown, hovered, yFormat, unit, step = false, signed = false }) {
  const narrow = useNarrowViewport();
  const values = data.flatMap((row) => series.filter((s) => shown.includes(s.key)).map((s) => row[s.key])).filter(Number.isFinite);
  const yTicksFormat = (value) => (signed && value < 0 ? `−${yFormat(value)}` : yFormat(value));
  const ticks = earningsTicks(data);
  return (
    <ResponsiveContainer width="100%" height={340} initialDimension={{ width: 600, height: 340 }}>
      <LineChart data={data} margin={chartMargin(narrow)}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="gross"
          type="number"
          domain={[0, ticks[ticks.length - 1] ?? "dataMax"]}
          ticks={ticks}
          tickFormatter={earnings}
          tick={TICK_STYLE}
          axisLine={AXIS_LINE}
          tickLine={false}
          height={44}
          label={{ value: "Gross earnings (£ a year)", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
        />
        <YAxis
          tickFormatter={yTicksFormat}
          tick={TICK_STYLE}
          width={axisWidth([Math.min(0, ...values), Math.max(0, ...values)], yTicksFormat)}
          axisLine={false}
          tickLine={false}
        />
        <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
        <Tooltip
          {...TOOLTIP_PROPS}
          cursor={{ stroke: CHART_COLOURS.axis }}
          content={
            <ChartTooltip
              grouped={false}
              showZero
              showPlus={signed}
              format={(value) => yFormat(value)}
              labelFormat={(gross) => `Earnings ${pounds(gross)} a year`}
            />
          }
        />
        {series.map((s) => (
          <Line
            key={s.key}
            dataKey={s.key}
            name={s.label}
            stroke={s.colour}
            strokeDasharray={s.dash}
            strokeWidth={hovered === s.key ? 3 : 2}
            strokeOpacity={hovered && hovered !== s.key ? 0.35 : 1}
            dot={false}
            type={step ? STEP : "linear"}
            hide={!shown.includes(s.key)}
            {...chartMotion()}
          />
        ))}
        <UnitLabel text={unit} />
      </LineChart>
    </ResponsiveContainer>
  );
}

/** A curve card: its lines' toggle as the key, the chart, the CSV and image downloads. Also drawn by the Household calculator (household/ExampleEarningsCards.jsx). */
export function CurveCard({ id, icon, title, description, data, series, yFormat, unit, info, step, signed, csv, name, testId }) {
  const chartRef = useRef(null);
  const [shown, setShown] = useState(series.map((s) => s.key));
  const [hovered, setHovered] = useState(null);
  return (
    <ChartCard
      id={id}
      icon={icon}
      title={title}
      description={description}
      chartRef={chartRef}
      testId={testId}
      download={
        data.length
          ? { chartRef, name, exportOptions: { title, logo: CHART_LOGO, legendItems: series.map((s) => ({ color: s.colour, label: s.label, type: "line" })) }, csv }
          : null
      }
      downloadDisabledReason="Nothing to download until the model has run"
      legend={data.length ? <SeriesToggle series={series} shown={shown} onChange={setShown} onHover={setHovered} /> : null}
      info={data.length ? { info } : null}
    >
      {data.length ? (
        <CurveChart data={data} series={series} shown={shown} hovered={hovered} yFormat={yFormat} unit={unit} step={step} signed={signed} />
      ) : (
        <NotAvailable kind="pending" height={340} />
      )}
    </ChartCard>
  );
}

/**
 * The Scottish template's income tax curve as two Autumn Budget dashboard
 * line cards, side by side in a charts grid: Scotland minus the rest of the
 * UK by earnings (current law and with the measures), and the marginal
 * rates. A single adult in the Budget year; shown once the model has run.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json income_tax_curve
 * @param {string} props.yearLabel - The Budget year's label
 */
export default function IncomeTaxCurveCards({ rows = [], yearLabel }) {
  const data = curveRows(rows);
  const csv = () => curveCsv(data, yearLabel);
  return (
    <div className="charts-grid" data-testid="income-tax-curve">
      <CurveCard
        id="curve-gap"
        icon="scale"
        title={`Income tax in Scotland minus the rest of the UK, ${yearLabel}`}
        description="A single adult with earnings only: above zero, they pay more income tax in Scotland than on the rest-of-UK schedule."
        data={data}
        series={GAP_SERIES}
        yFormat={pounds}
        unit="Difference (£ a year)"
        info={GAP_INFO}
        signed
        csv={csv}
        name={`income-tax-gap-${yearLabel}`}
        testId="curve-gap-card"
      />
      <CurveCard
        id="curve-rates"
        icon="percent"
        title={`Marginal income tax rate by earnings, ${yearLabel}`}
        description="The income tax rate on each extra pound of earnings for a single adult."
        data={data.slice(1)}
        series={RATE_SERIES}
        yFormat={(value) => `${Math.abs(value)}%`}
        unit="Marginal rate (%)"
        info={RATE_INFO}
        step
        csv={csv}
        name={`marginal-rates-${yearLabel}`}
        testId="curve-rates-card"
      />
    </div>
  );
}
