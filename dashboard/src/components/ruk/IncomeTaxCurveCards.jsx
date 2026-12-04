import { useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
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
import { curveCsv, curveOf, curveRows, hasNet, histogramOf, rowsInYear } from "./curveData";
import "./IncomeTaxCurveCards.css";

const pounds = (value) => `£${Math.round(Math.abs(value)).toLocaleString("en-GB")}`;
const earnings = (value) => (value >= 1000 ? `£${Math.round(value / 1000)}k` : `£${value}`);
const percent = (value) => `${Math.abs(value)}%`;
const thousands = (value) => (value >= 1000 ? `${Math.round(value / 1000)}k` : `${value}`);
const count = (value) => Math.round(value).toLocaleString("en-GB");

const GAP_SERIES = [
  { key: "gap_now", label: "Current law", colour: CHART_COLOURS.before, dash: BEFORE_DASH },
  { key: "gap_after", label: "With the measures", colour: CHART_COLOURS.after },
];

const RATE_NOW = { key: "rate_scotland_now", label: "Scotland, current law", colour: CHART_COLOURS.before, dash: BEFORE_DASH };
const RATE_SERIES = [
  { key: "rate_scotland", label: "Scotland, with the measures", colour: CHART_COLOURS.after },
  { key: "rate_ruk", label: "Rest of UK", colour: CHART_COLOURS.reference, dash: REFERENCE_DASH },
];

/**
 * The marginal rate's lines for a household type: Scotland with the
 * measures and the rest of the UK, and Scotland under current law first
 * where the measures change the rate on this income (the landlord's
 * property income), so a line the same as another is not drawn twice.
 */
export function rateSeries(rows) {
  const differs = rows.some((row) => row.rate_scotland_now !== row.rate_scotland);
  return differs ? [RATE_NOW, ...RATE_SERIES] : RATE_SERIES;
}

// A marginal rate's axis stops at 100%: one £1,000 step where a benefit
// stops all at once can be several times that, and would flatten the rest.
// Its value is in the tooltip and in the card's note.
export const RATE_CAP = 100;

/** The rates above the axis, by line: "Scotland, current law: 360% at £37,000". */
export function offScale(rows, series) {
  return series.flatMap((s) =>
    rows.filter((row) => row[s.key] > RATE_CAP).map((row) => ({ key: `${s.key}-${row.gross}`, label: s.label, gross: row.gross, value: row[s.key] })),
  );
}

/** Hover in one card shows the same income in the other, and in each one's histogram (Recharts syncId, by income). */
const CURVE_SYNC = "income-tax-curves";

const lowerFirst = (text) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const LEFT_OUT =
  "Council tax and Council Tax Reduction are left out of both sides: the model has no Council Tax Reduction scheme for working-age households in most of England. So are England's funded childcare, student support and Healthy Start vouchers, whose Scottish counterparts it does not model.";
const BELOW =
  "Under the chart, How many people have each income: from the survey data, how many in Scotland have each income in £5,000 bands, on the same axis, so you can see how many sit where the household is better or worse off. Who is counted follows the household chosen: adults with earnings by their own earnings, couples with earnings by their joint earnings, pensioners with a private pension by it, or adults with rental profit by it.";

// What the histogram rests on (María Juaristi, 4 December 2026): the survey's
// Scottish sample, weighted to Scotland, so bands are lumpier than tax records
export const HISTOGRAM_CAVEAT =
  "The histogram comes from the survey behind every figure here: the Scottish households in the Family Resources Survey, weighted to Scotland's population and projected to each year. Its totals and broad shape follow official statistics (most people at lower incomes, few at the top), but each band rests on a limited number of survey households, so neighbouring bands can jump where figures from all tax records would be smooth. This is most marked at higher incomes, for couples' joint earnings, and for rental profit and private pensions, which few households in the sample have. Read it for the broad shape, not for any one band. A band on fewer than 3 survey households is withheld.";

/** The difference card's "About this chart", for the household drawn. */
const gapInfo = (who) => ({
  shows: `For the household chosen (${lowerFirst(who)}), how much more (above zero) or less (below zero) it has to live on in Scotland than under the rest of the UK's rules, at each £1,000 of income: net income after taxes and benefits.`,
  how: [
    "The same people and incomes under both: Scotland's income tax and benefits (the Scottish Child Payment, Carer Support Payment, the winter and energy payments), and England's, which most of the rest of the UK lives under.",
    LEFT_OUT,
    BELOW,
    "Options has the household types: one adult or two, children, earnings, a pension or rent.",
  ],
  caveats: [HISTOGRAM_CAVEAT],
});

/** The rate card's "About this chart", for the household drawn and what its income is. */
const rateInfo = (who, income) => ({
  shows: `For the household chosen (${lowerFirst(who)}), of each extra pound of ${lowerFirst(income)}, the share it does not keep: income tax, National Insurance and the benefits it loses, in Scotland with the measures and under the rest of the UK's rules, and in Scotland under current law where the measures change it.`,
  how: [
    `The change in the household's net income over each £1,000 step of ${lowerFirst(income)}. Above 100%, the household is worse off for the extra income: where a benefit stops all at once, as the Scottish Child Payment does when Universal Credit ends. The axis stops at 100%; the card's note gives the rate.`,
    LEFT_OUT,
    BELOW,
    "The household is the one chosen in the card beside it, Net income in Scotland minus the rest of the UK: the two cards show the same household and, on hover, the same income.",
  ],
  caveats: [HISTOGRAM_CAVEAT],
});

// A row's marginal rate is the rate on the £1,000 that ends at it (curveData.js curveRows), so its step is drawn back
// from the row ("stepBefore"), not on from it
const STEP = "stepBefore";

/** Ticks every £25,000 to the curve's end. */
function earningsTicks(rows) {
  const last = rows.length ? rows[rows.length - 1].gross : 0;
  const ticks = [];
  for (let g = 0; g <= last; g += 25000) ticks.push(g);
  return ticks;
}

/** One line chart of the curve: lines toggled by SeriesToggle, zero line, earnings axis. */
function CurveChart({ data, series, shown, hovered, yFormat, unit, xLabel, tipLabel, ticks, yWidth, yDomain, step = false, signed = false, syncId }) {
  const narrow = useNarrowViewport();
  const yTicksFormat = (value) => (signed && value < 0 ? `−${yFormat(value)}` : yFormat(value));
  return (
    <ResponsiveContainer width="100%" height={340} initialDimension={{ width: 600, height: 340 }}>
      <LineChart data={data} margin={chartMargin(narrow)} syncId={syncId} syncMethod="value">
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
          height={xLabel ? 44 : 24}
          label={xLabel ? { value: xLabel, position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE } : undefined}
        />
        <YAxis
          tickFormatter={yTicksFormat}
          tick={TICK_STYLE}
          width={yWidth}
          domain={yDomain}
          allowDataOverflow={Boolean(yDomain)}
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
              labelFormat={(gross) => `${tipLabel} ${pounds(gross)} a year`}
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

/**
 * The histogram's points at each £1,000 of the axis, so hover in a curve
 * finds its band. A withheld band is drawn at nothing, never left out: a
 * gap would cut the band before it short of its upper edge and clear the
 * tooltip (review of #74). `shade` marks it, the plot's height, so it is
 * seen to be withheld, not empty.
 */
export function histogramSteps(histogram, last) {
  const bands = histogram.points.filter((point) => !point.end);
  const top = Math.max(0, ...bands.map((band) => band.people ?? 0));
  const steps = [];
  for (let gross = 0; gross <= last; gross += 1000) {
    const band = bands.findLast((point) => point.gross <= gross) ?? bands[0];
    const withheld = band.withheld || band.people === null;
    steps.push({ gross, people: withheld ? 0 : band.people, shade: withheld ? top : 0, from: band.gross, to: band.band_to, withheld });
  }
  return steps;
}

function HistogramTip({ active, payload, histogram, tipLabel }) {
  const point = active && payload?.[0]?.payload;
  if (!point) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">
        {tipLabel} {pounds(point.from)} to {pounds(point.to)}
      </p>
      <p className="chart-tooltip-row">
        {point.withheld ? "Withheld: too few survey households" : `${count(point.people)} ${histogram.unit}`}
      </p>
    </div>
  );
}

/** The histogram's line under its title: who, by what, what a bar is, and what is left out. */
export function histogramLine(histogram) {
  const above = histogram.above;
  const more =
    above && above.people !== null && !above.withheld ? ` Another ${count(above.people)} have £${Math.round(above.from / 1000)},000 or more.` : "";
  const withheld =
    histogram.withheld > 0
      ? ` ${histogram.withheld === 1 ? "One band is" : `${histogram.withheld} bands are`} withheld, shaded: too few survey households.`
      : "";
  return `${histogram.who} in Scotland, by ${histogram.by}. Each bar counts those in a £5,000 band, to the nearest 100.${more}${withheld}`;
}

/** How many people have each income, on the curve's axis, under it: a bar for each £5,000 band, with its own title. */
function HistogramChart({ histogram, ticks, yWidth, tipLabel, xLabel, syncId }) {
  const narrow = useNarrowViewport();
  const data = histogramSteps(histogram, ticks[ticks.length - 1] ?? 150000);
  return (
    <div className="curve-histogram" data-testid="curve-histogram">
      <p className="curve-histogram-title">How many people have each income</p>
      <p className="curve-histogram-line">{histogramLine(histogram)}</p>
      <ResponsiveContainer width="100%" height={170} initialDimension={{ width: 600, height: 170 }}>
        <AreaChart data={data} margin={chartMargin(narrow, { top: 8 })} syncId={syncId} syncMethod="value">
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
            label={{ value: xLabel, position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
          />
          <YAxis tickFormatter={thousands} tick={TICK_STYLE} width={yWidth} axisLine={false} tickLine={false} tickCount={3} />
          <Tooltip {...TOOLTIP_PROPS} cursor={{ stroke: CHART_COLOURS.axis }} content={<HistogramTip histogram={histogram} tipLabel={tipLabel} />} />
          {/* The withheld bands, shaded the plot's height under the bars */}
          <Area
            type="stepAfter"
            dataKey="shade"
            stroke="none"
            fill={CHART_COLOURS.mutedFill}
            fillOpacity={1}
            isAnimationActive={false}
            activeDot={false}
            tooltipType="none"
          />
          <Area
            type="stepAfter"
            dataKey="people"
            name={histogram.who}
            stroke={CHART_COLOURS.reference}
            fill={CHART_COLOURS.noChange}
            fillOpacity={0.45}
            strokeWidth={1}
            connectNulls={false}
            {...chartMotion()}
          />
          <UnitLabel text={histogram.axis} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** A curve card: its lines' toggle as the key, the chart and the histogram under it, the CSV and image downloads. */
export function CurveCard({
  id,
  icon,
  title,
  imageTitle = title,
  description,
  data,
  series,
  yFormat,
  unit,
  xLabel = "Gross earnings (£ a year)",
  tipLabel = "Earnings",
  info,
  step,
  signed,
  cap = null,
  histogram = null,
  pending = false,
  csv,
  name,
  controls = null,
  testId,
  syncId,
}) {
  const chartRef = useRef(null);
  // The lines hidden: a line the series gains later (another household's) shows
  const [hiddenKeys, setHiddenKeys] = useState([]);
  const shown = series.map((s) => s.key).filter((key) => !hiddenKeys.includes(key));
  const setShown = (keys) => setHiddenKeys(series.map((s) => s.key).filter((key) => !keys.includes(key)));
  const [hovered, setHovered] = useState(null);
  const ready = !pending && data.length > 0;
  const ticks = earningsTicks(data);
  const values = data.flatMap((row) => series.filter((s) => shown.includes(s.key)).map((s) => row[s.key])).filter(Number.isFinite);
  const top = Math.max(0, ...values);
  const yDomain = cap !== null && top > cap ? [Math.min(0, ...values), cap] : undefined;
  const yTicksFormat = (value) => (signed && value < 0 ? `−${yFormat(value)}` : yFormat(value));
  const peopleTicks = histogram ? histogram.points.map((point) => point.people).filter(Number.isFinite) : [];
  // One width for the chart's axis and the histogram's, so their incomes line up
  const yWidth = Math.max(
    axisWidth([Math.min(0, ...values), yDomain ? cap : top], yTicksFormat),
    axisWidth([0, Math.max(0, ...peopleTicks)], thousands),
  );
  const over = cap !== null ? offScale(data.slice(1), series.filter((s) => shown.includes(s.key))) : [];
  const overText =
    over.length > 0
      ? `Off the scale, where the household keeps less than nothing of the extra income: ${over.map((point, i) => `${i ? "; " : ""}${point.label}, ${point.value}% at ${pounds(point.gross)}`).join("")}.`
      : null;
  // The rates past the axis, in a note under the key; the histogram says what it is above itself
  const notes =
    ready && overText ? <Note>{overText}</Note> : null;
  return (
    <ChartCard
      id={id}
      icon={icon}
      title={title}
      description={description}
      chartRef={chartRef}
      controls={controls}
      testId={testId}
      download={
        ready
          ? {
              chartRef,
              name,
              exportOptions: {
                title: imageTitle,
                logo: CHART_LOGO,
                legendItems: series.map((s) => ({ color: s.colour, label: s.label, type: "line" })),
                notes: overText ? [overText] : [],
              },
              csv,
            }
          : null
      }
      downloadDisabledReason="Nothing to download until the model has run"
      legend={ready ? <SeriesToggle series={series} shown={shown} onChange={setShown} onHover={setHovered} /> : null}
      notes={notes}
      info={ready ? { info } : null}
    >
      {ready ? (
        <>
          <CurveChart
            data={data}
            series={series}
            shown={shown}
            hovered={hovered}
            yFormat={yFormat}
            unit={unit}
            xLabel={xLabel}
            tipLabel={tipLabel}
            ticks={ticks}
            yWidth={yWidth}
            yDomain={yDomain}
            step={step}
            signed={signed}
            syncId={syncId}
          />
          {histogram ? (
            <HistogramChart histogram={histogram} ticks={ticks} yWidth={yWidth} tipLabel={tipLabel} xLabel={xLabel} syncId={syncId} />
          ) : (
            <NotAvailable kind="pending" height={170} />
          )}
        </>
      ) : (
        <NotAvailable kind="pending" height={540} />
      )}
    </ChartCard>
  );
}

/**
 * The household types by income, as two Autumn Budget dashboard line
 * cards, side by side in a charts grid: net income in Scotland minus the
 * rest of the UK (current law and with the measures), for the household
 * type chosen in its Options, and that household's marginal effective tax
 * rates by the same income; hover in one shows the same income in the
 * other. Under each, how many people in Scotland have each income
 * (results.json ruk_income_histogram). The year is the band's; a file with
 * no net income for it (made before the rerun of 4 December 2026) shows
 * them pending.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json income_tax_curve: a single adult's
 * @param {Array<Object>} [props.curves] - results.json income_tax_curves: one per household type
 * @param {Array<Object>} [props.histogram] - results.json ruk_income_histogram
 * @param {{year: number, label: string}} props.year - The band's year
 */
export default function IncomeTaxCurveCards({ rows = [], curves = [], histogram = [], year }) {
  const [chosen, setChosen] = useState(null);
  const types = curves.length ? curves : [curveOf(rows)];
  const curve = types.find((type) => type.id === chosen) ?? types[0];
  const who = curve.description.replace(/\.$/, "");
  const inYear = rowsInYear(curve.rows, year.year);
  const pending = !hasNet(inYear);
  const gap = pending ? [] : curveRows(inYear);
  const yearLabel = year.label;
  const csv = () => curveCsv(gap, yearLabel, curve);
  const gapTitle = `Net income in Scotland minus the rest of the UK, ${yearLabel}`;
  const rateTitle = `Marginal effective tax rate, ${yearLabel}`;
  // The rate on each £1,000 is drawn back from the row that ends it; the £0
  // row takes the first interval's rates so that interval is drawn too
  const rates =
    gap.length > 1
      ? [{ ...gap[0], rate_scotland_now: gap[1].rate_scotland_now, rate_scotland: gap[1].rate_scotland, rate_ruk: gap[1].rate_ruk }, ...gap.slice(1)]
      : [];
  const people = histogramOf(histogram, curve.id, year.year);
  return (
    <div className="charts-grid" data-testid="income-tax-curve">
      <CurveCard
        id="curve-gap"
        icon="scale"
        title={gapTitle}
        imageTitle={types.length > 1 ? `${gapTitle}: ${curve.label}` : gapTitle}
        description={`${who}: above zero, better off in Scotland than under the rest of the UK's rules.`}
        data={gap}
        series={GAP_SERIES}
        yFormat={pounds}
        unit="Difference (£ a year)"
        xLabel={`${curve.income_label} (£ a year)`}
        tipLabel={curve.income_label}
        info={gapInfo(who)}
        signed
        histogram={people}
        pending={pending}
        csv={csv}
        syncId={CURVE_SYNC}
        name={`net-income-gap-${curve.id.replace(/_/g, "-")}-${yearLabel}`}
        controls={
          types.length > 1 ? (
            <ControlBar
              name={gapTitle}
              options={[
                {
                  label: "Household",
                  value: curve.id,
                  onChange: setChosen,
                  stacked: types.length > 3,
                  options: types.map((type) => ({ value: type.id, label: type.label })),
                },
              ]}
            />
          ) : null
        }
        testId="curve-gap-card"
      />
      <CurveCard
        id="curve-rates"
        icon="percent"
        title={rateTitle}
        imageTitle={types.length > 1 ? `${rateTitle}: ${curve.label}` : rateTitle}
        description={`${who}: of each extra pound of ${lowerFirst(curve.income_label)}, the share lost to taxes and withdrawn benefits.`}
        data={rates}
        series={rateSeries(rates)}
        yFormat={percent}
        unit="Marginal effective tax rate (%)"
        xLabel={`${curve.income_label} (£ a year)`}
        tipLabel={curve.income_label}
        info={rateInfo(who, curve.income_label)}
        step
        cap={RATE_CAP}
        histogram={people}
        pending={pending}
        csv={csv}
        syncId={CURVE_SYNC}
        name={`marginal-rates-${curve.id.replace(/_/g, "-")}-${yearLabel}`}
        testId="curve-rates-card"
      />
    </div>
  );
}
