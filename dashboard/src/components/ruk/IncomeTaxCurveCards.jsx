import { useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, Line, LineChart, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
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
import { crossover, curveCsv, curveOf, curveRows, hasNet, histogramOf, rateSpikes, rowsInYear, sameLines } from "./curveData";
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
// The one line drawn where the measures leave the difference as it is, with
// no toggle (María Juaristi, 7 December 2026): the two would sit on each other
const GAP_ONE = { key: "gap_after", label: "Current law and with the measures", colour: CHART_COLOURS.after };

const RATE_NOW = { key: "rate_scotland_now", label: "Scotland, current law", colour: CHART_COLOURS.before, dash: BEFORE_DASH };
const RATE_SERIES = [
  { key: "rate_scotland", label: "Scotland, with the measures", colour: CHART_COLOURS.after },
  { key: "rate_ruk", label: "England", colour: CHART_COLOURS.reference, dash: REFERENCE_DASH },
];

/**
 * The marginal rate's lines for a household type: Scotland with the
 * measures and England, and Scotland under current law first where the
 * measures change the rate on this income (the landlord's property
 * income), so a line the same as another is not drawn twice.
 */
export function rateSeries(rows) {
  const differs = rows.some((row) => row.rate_scotland_now !== row.rate_scotland);
  return differs ? [RATE_NOW, ...RATE_SERIES] : RATE_SERIES;
}

// A marginal rate's axis stops at 100%: one £1,000 step where a benefit
// stops all at once can be several times that, and would flatten the rest.
// Its value is in the tooltip and in the card's note.
export const RATE_CAP = 100;

/**
 * The rates above the axis, by line, each with the £1,000 it is over: a
 * row's rate is the rate up to its income from the row before
 * (curveData.js curveRows), so the first row, which has none of its own, is
 * not read. "Scotland, current law, 360% between £36,000 and £37,000".
 */
export function offScale(rows, series) {
  return series.flatMap((s) =>
    rows.flatMap((row, i) =>
      i > 0 && row[s.key] > RATE_CAP ? [{ key: `${s.key}-${row.gross}`, label: s.label, from: rows[i - 1].gross, gross: row.gross, value: row[s.key] }] : [],
    ),
  );
}

/**
 * The £1,000 a step chart's row stands for: its rate is over the £1,000 up
 * to it, and the first row's is the first £1,000's. [from, to], or null for
 * an income that is not a row.
 */
export function stepSpan(rows, gross) {
  const i = rows.findIndex((row) => row.gross === gross);
  if (i > 0) return [rows[i - 1].gross, gross];
  if (i === 0 && rows.length > 1) return [gross, rows[1].gross];
  return null;
}

// The difference chart's top (María Juaristi, 7 December 2026): +£500, or
// the largest gain rounded up to £500 where it is more, so a gain of tens of
// pounds is not pressed flat under an empty band up to +£2,000
export const GAP_TOP = 500;

/** A round step for about four intervals over a range: 1, 2, 2.5 or 5 times a power of ten. */
function roundStep(range) {
  const raw = Math.max(range, 1) / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].find((factor) => factor * power >= raw) * power;
}

/**
 * The difference chart's scale for the values drawn: its top at +£500, or
 * the largest gain rounded up to £500; its foot at the largest loss rounded
 * down to a round step. Ticks at those steps through zero, and the top; a
 * step too close under the top is dropped, never zero, and the top is left
 * unlabelled where it would crowd zero (within 5% of the scale).
 *
 * @returns {{domain: [number, number], ticks: number[]}}
 */
export function gapScale(values) {
  const top = Math.max(GAP_TOP, Math.ceil(Math.max(0, ...values) / 500) * 500);
  const low = Math.min(0, ...values);
  const step = roundStep(top - low);
  const bottom = Math.floor(low / step) * step;
  const ticks = [];
  for (let tick = bottom; tick < top; tick += step) {
    if (tick === 0 || top - tick >= 0.35 * step) ticks.push(tick);
  }
  if (top - ticks[ticks.length - 1] >= 0.05 * (top - bottom)) ticks.push(top);
  return { domain: [bottom, top], ticks };
}

// Where each marginal rate line's rules are, for the note on its spikes
const PLACE = { rate_scotland_now: "Scotland", rate_scotland: "Scotland", rate_ruk: "England" };

// What a household type's narrow spikes in the marginal rate are (María
// Juaristi, 7 December 2026), so they are read as tax law, not a fault
const SPIKE_CAUSES = {
  couple_one_earner: "the Marriage Allowance: the couple loses all of it at once when the earner starts to pay higher-rate tax",
};

/**
 * The note on a household type's narrow spikes in the marginal rate
 * (curveData.js rateSpikes), where their cause is known: "The narrow
 * spikes, between £43,000 and £44,000 in Scotland and between £50,000 and
 * £51,000 in England, are the Marriage Allowance: …". Null otherwise.
 */
export function spikeNote(curveId, spikes) {
  const cause = SPIKE_CAUSES[curveId];
  if (!cause || spikes.length === 0) return null;
  const places = [];
  for (const spike of spikes) {
    const place = PLACE[spike.key];
    let entry = places.find((p) => p.place === place);
    if (!entry) {
      entry = { place, steps: [] };
      places.push(entry);
    }
    if (!entry.steps.some((step) => step.gross === spike.gross)) entry.steps.push(spike);
  }
  const where = places
    .map(({ place, steps }) => `${steps.map((step) => `between ${pounds(step.from)} and ${pounds(step.gross)}`).join(" and ")} in ${place}`)
    .join(" and ");
  const one = places.reduce((total, entry) => total + entry.steps.length, 0) === 1;
  return `The narrow ${one ? "spike" : "spikes"}, ${where}, ${one ? "is" : "are"} ${cause}.`;
}

/** Hover in one card shows the same income in the other, and in each one's histogram (Recharts syncId, by income). */
const CURVE_SYNC = "income-tax-curves";

// The crossover, in the difference chart and its histogram: the £1,000
// between two runs of the model in which the household stops being better
// off (curveData.js crossover), shaded between dashed lines at its edges
const CROSSOVER_DASH = "5 4";
const CROSSOVER_BAND = { fill: CHART_COLOURS.zeroLine, fillOpacity: 0.12 };
// The histogram's two sides of the crossover: their colours, drawn at this opacity
const SIDES = [
  { key: "below", colour: CHART_COLOURS.gain, word: "below" },
  { key: "above", colour: CHART_COLOURS.loss, word: "above" },
];
const SIDE_OPACITY = 0.35;

/** A colour at an opacity over white, as one solid colour: a key's swatch for a translucent fill. */
const overWhite = (hex, opacity) =>
  `#${[1, 3, 5].map((i) => Math.round(opacity * parseInt(hex.slice(i, i + 2), 16) + (1 - opacity) * 255).toString(16).padStart(2, "0")).join("")}`;
const CROSSOVER_LABEL = { fontSize: 12, fontWeight: 600, fill: CHART_COLOURS.zeroLine };

const lowerFirst = (text) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

const LEFT_OUT =
  "Council tax and Council Tax Reduction are left out of both sides: the model has no Council Tax Reduction scheme for working-age households in most of England. So are England's funded childcare, student support and Healthy Start vouchers, whose Scottish counterparts it does not model.";
const BELOW =
  "Under the chart, How many people have each income: from the survey data, how many in Scotland have each income in £5,000 bands, on the same axis, so you can see how many sit where the household is better or worse off. Who is counted follows the household chosen: adults with earnings by their own earnings, couples with earnings by their joint earnings, pensioners with a private pension by it, or adults with rental profit by it.";
const CHOSEN =
  "The household is chosen above the two cards: one adult or two, children, earnings, a pension or rent. Both cards show the same household and, on hover, the same income.";

// What the histogram rests on (María Juaristi, 4 December 2026): the survey's
// Scottish sample, weighted to Scotland, so bands are lumpier than tax records
export const HISTOGRAM_CAVEAT =
  "The histogram comes from the survey behind every figure here: the Scottish households in the Family Resources Survey, weighted to Scotland's population and projected to each year. Its totals and broad shape follow official statistics (most people at lower incomes, few at the top), but each band rests on a limited number of survey households, so neighbouring bands can jump where figures from all tax records would be smooth. This is most marked at higher incomes, for couples' joint earnings, and for rental profit and private pensions, which few households in the sample have. Read it for the broad shape, not for any one band. A band on fewer than 3 survey households is withheld.";

/** The difference card's "About this chart", for the household drawn. */
const gapInfo = (who) => ({
  shows: `For the household chosen (${lowerFirst(who)}), how much more (above zero) or less (below zero) it has to live on in Scotland than under England's rules, at each £1,000 of income: net income after taxes and benefits.`,
  how: [
    "The same people and incomes under both: Scotland's income tax and benefits (the Scottish Child Payment, Carer Support Payment, the winter and energy payments), and England's. Wales and Northern Ireland share England's income tax on earnings and property income in 2027-28, but not all of its benefits, nor its £100 payment of 2026-27, so the comparison is with England.",
    "The dashed lines mark the crossover: the £1,000 of income in which the household stops being better off in Scotland, with the measures. The model works the household out at each £1,000 of income and the line joins those points, so it shows which £1,000 that is, not where in it. Where a payment stops all at once inside the £1,000, as the Scottish Child Payment does when a lone parent's Universal Credit ends, the line slopes across it and does not show the income at which the household stops being better off. In the histogram under the chart, the bars are teal below the crossover and amber above it, so you can see how many people have incomes on each side. The scale runs to +£500, or to the largest gain where it is more, so small gains are not pressed flat.",
    LEFT_OUT,
    BELOW,
    CHOSEN,
  ],
  caveats: [HISTOGRAM_CAVEAT],
});

/** The rate card's "About this chart", for the household drawn and what its income is. */
const rateInfo = (who, income) => ({
  shows: `For the household chosen (${lowerFirst(who)}), of each extra pound of ${lowerFirst(income)}, the share it does not keep: income tax, National Insurance and the benefits it loses, in Scotland with the measures and under England's rules, and in Scotland under current law where the measures change it.`,
  how: [
    `The change in the household's net income over each £1,000 step of ${lowerFirst(income)}, drawn across that £1,000; the tooltip and the card's notes name the £1,000. Above 100%, the household is worse off for the extra income: where a benefit stops all at once, as the Scottish Child Payment does when Universal Credit ends. The axis stops at 100%; the card's note gives the rate.`,
    "A narrow spike, one £1,000 step high, is an allowance or payment lost all at once, not a fault in the chart: for a couple with one earner, the Marriage Allowance, which the couple loses when the earner starts to pay higher-rate tax. The card's note says where.",
    LEFT_OUT,
    BELOW,
    CHOSEN,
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

/** The crossover's label on its band: right of it, or left of it in the axis' last part, so it stays in the plot. */
function crossoverLabel(marker, end) {
  return { value: marker.label, position: marker.to > 0.6 * end ? "insideTopRight" : "insideTopLeft", offset: 6, style: CROSSOVER_LABEL };
}

/** The crossover's £1,000 (`span`, {from, to}): shaded, between dashed lines, with its label where given. */
function crossoverMarks(span, label) {
  return [
    <ReferenceArea key="crossover" x1={span.from} x2={span.to} {...CROSSOVER_BAND} label={label} />,
    ...[span.from, span.to].map((x) => (
      <ReferenceLine key={`crossover-${x}`} x={x} stroke={CHART_COLOURS.zeroLine} strokeDasharray={CROSSOVER_DASH} strokeWidth={1} />
    )),
  ];
}

/**
 * One line chart of the curve: lines toggled by SeriesToggle, zero line,
 * earnings axis (its title under the histogram, where there is one), and
 * the crossover's £1,000 where given. A step chart's tooltip names the
 * £1,000 its rate is over.
 */
function CurveChart({ data, series, shown, hovered, yFormat, unit, xLabel, tipLabel, ticks, yWidth, yDomain, yTicks, marker = null, step = false, signed = false, syncId }) {
  const narrow = useNarrowViewport();
  const yTicksFormat = (value) => (signed && value < 0 ? `−${yFormat(value)}` : yFormat(value));
  const end = ticks[ticks.length - 1] ?? 0;
  const tipFormat = (gross) => {
    const span = step ? stepSpan(data, gross) : null;
    return span ? `${tipLabel} ${pounds(span[0])} to ${pounds(span[1])} a year` : `${tipLabel} ${pounds(gross)} a year`;
  };
  return (
    <ResponsiveContainer width="100%" height={340} initialDimension={{ width: 600, height: 340 }}>
      <LineChart data={data} margin={chartMargin(narrow)} syncId={syncId} syncMethod="value">
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="gross"
          type="number"
          domain={[0, end || "dataMax"]}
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
          ticks={yTicks}
          // Every tick given is drawn: zero is never dropped as too near the top
          interval={yTicks ? 0 : "preserveEnd"}
          allowDataOverflow={Boolean(yDomain)}
          axisLine={false}
          tickLine={false}
        />
        <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
        {marker && crossoverMarks(marker, crossoverLabel(marker, end))}
        <Tooltip
          {...TOOLTIP_PROPS}
          cursor={{ stroke: CHART_COLOURS.axis }}
          content={<ChartTooltip grouped={false} showZero showPlus={signed} format={(value) => yFormat(value)} labelFormat={tipFormat} />}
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
 * seen to be withheld, not empty. With a crossover inside the axis
 * (`split`, the £1,000 {from, to} in which the household stops being
 * better off), each point also has `below` and `above`, its people below
 * the crossover's £1,000 and above it, with points at its edges where they
 * are not already: the £1,000 itself is in neither, as the model cannot say
 * where in it the household stops being better off.
 */
export function histogramSteps(histogram, last, split = null) {
  const bands = histogram.points.filter((point) => !point.end);
  const top = Math.max(0, ...bands.map((band) => band.people ?? 0));
  const sides = split !== null && split.from > 0 && split.from < split.to && split.to < last;
  const incomes = [];
  for (let gross = 0; gross <= last; gross += 1000) incomes.push(gross);
  if (sides) {
    for (const edge of [split.from, split.to]) {
      if (incomes.includes(edge)) continue;
      const at = incomes.findIndex((gross) => gross > edge);
      if (at === -1) incomes.push(edge);
      else incomes.splice(at, 0, edge);
    }
  }
  return incomes.map((gross) => {
    const band = bands.findLast((point) => point.gross <= gross) ?? bands[0];
    const withheld = band.withheld || band.people === null;
    const people = withheld ? 0 : band.people;
    const point = { gross, people, shade: withheld ? top : 0, from: band.gross, to: band.band_to, withheld };
    if (sides) Object.assign(point, { below: gross < split.from ? people : 0, above: gross >= split.to ? people : 0 });
    return point;
  });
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

/**
 * The histogram's line under its title: who, by what, what a bar is, and
 * what is left out. The same under both cards, so their histograms line up;
 * the crossover's colours are in the difference card's key.
 */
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

/**
 * How many people have each income, on the curve's axis, under it: a bar
 * for each £5,000 band, with its own title and the axis' title; with a
 * crossover (`split`, its £1,000), teal below it and amber above, and the
 * £1,000 itself shaded between dashed lines as in the chart.
 */
function HistogramChart({ histogram, ticks, yWidth, tipLabel, xLabel, split = null, syncId }) {
  const narrow = useNarrowViewport();
  const last = ticks[ticks.length - 1] ?? 150000;
  const data = histogramSteps(histogram, last, split);
  const sides = data.some((point) => "below" in point);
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
            domain={[0, last]}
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
          {/* The crossover's £1,000, shaded behind the bars, as in the chart */}
          {sides && <ReferenceArea x1={split.from} x2={split.to} {...CROSSOVER_BAND} />}
          {/* Each side of the crossover in its own colour, under one outline */}
          {sides &&
            SIDES.map(({ key, colour }) => (
              <Area
                key={key}
                type="stepAfter"
                dataKey={key}
                stroke="none"
                fill={colour}
                fillOpacity={SIDE_OPACITY}
                activeDot={false}
                tooltipType="none"
                {...chartMotion()}
              />
            ))}
          <Area
            type="stepAfter"
            dataKey="people"
            name={histogram.who}
            stroke={CHART_COLOURS.reference}
            fill={sides ? "none" : CHART_COLOURS.noChange}
            fillOpacity={sides ? 0 : 0.45}
            strokeWidth={1}
            connectNulls={false}
            {...chartMotion()}
          />
          {sides &&
            [split.from, split.to].map((x) => (
              <ReferenceLine key={x} x={x} stroke={CHART_COLOURS.zeroLine} strokeDasharray={CROSSOVER_DASH} strokeWidth={1} />
            ))}
          <UnitLabel text={histogram.axis} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * The key of a chart with one line, which has nothing to toggle: the line
 * and any other items (the histogram's two sides), as plain items in the
 * toggle's row and look, so the card keeps its key row as its pair does.
 */
function PlainKey({ line, extras }) {
  return (
    <div className="series-toggle-wrap is-card" data-testid="curve-key">
      <ul className="series-toggle curve-key" aria-label="Key">
        <li className="series-toggle-extra">
          <svg className="series-toggle-swatch" width="18" height="10" viewBox="0 0 18 10" aria-hidden="true">
            <line x1="1" y1="5" x2="17" y2="5" stroke={line.colour} strokeWidth="3" strokeLinecap="round" strokeDasharray={line.dash} />
          </svg>
          {line.label}
        </li>
        {extras.map((item) => (
          <li key={item.key} className="series-toggle-extra">
            <span className="series-toggle-band" style={{ background: item.fill }} aria-hidden="true" />
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * A curve card: its lines' toggle as the key (none for a single line), the
 * chart and the histogram under it, the axis' title once at the foot, the
 * notes, the CSV and image downloads.
 */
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
  scale = null,
  marker = null,
  spikeCause = null,
  histogram = null,
  pending = false,
  csv,
  name,
  testId,
  syncId,
}) {
  const chartRef = useRef(null);
  // The lines hidden: a line the series gains later (another household's) shows
  const [hiddenKeys, setHiddenKeys] = useState([]);
  const keys = series.map((s) => s.key);
  const kept = keys.filter((key) => !hiddenKeys.includes(key));
  // One line, or none left on (another household's lines), is always drawn
  const shown = series.length === 1 || kept.length === 0 ? keys : kept;
  const setShown = (next) => setHiddenKeys(keys.filter((key) => !next.includes(key)));
  const [hovered, setHovered] = useState(null);
  const ready = !pending && data.length > 0;
  const ticks = earningsTicks(data);
  const values = data.flatMap((row) => series.filter((s) => shown.includes(s.key)).map((s) => row[s.key])).filter(Number.isFinite);
  const top = Math.max(0, ...values);
  const scaled = scale ? scale(values) : null;
  const yDomain = scaled ? scaled.domain : cap !== null && top > cap ? [Math.min(0, ...values), cap] : undefined;
  const yTicksFormat = (value) => (signed && value < 0 ? `−${yFormat(value)}` : yFormat(value));
  const peopleTicks = histogram ? histogram.points.map((point) => point.people).filter(Number.isFinite) : [];
  // One width for the chart's axis and the histogram's, so their incomes line up
  const yWidth = Math.max(
    axisWidth(scaled ? scaled.ticks : [Math.min(0, ...values), yDomain ? cap : top], yTicksFormat),
    axisWidth([0, Math.max(0, ...peopleTicks)], thousands),
  );
  const drawn = series.filter((s) => shown.includes(s.key));
  const over = cap !== null ? offScale(data, drawn) : [];
  const overText =
    over.length > 0
      ? `Off the scale, where the household keeps less than nothing of the extra income: ${over.map((point, i) => `${i ? "; " : ""}${point.label}, ${point.value}% between ${pounds(point.from)} and ${pounds(point.gross)}`).join("")}.`
      : null;
  const spikeText = spikeCause ? spikeCause(rateSpikes(data, drawn.map((s) => s.key), cap ?? Infinity)) : null;
  // The histogram's two sides of the crossover, in the key, where its £1,000 is inside the axis
  const end = ticks[ticks.length - 1] ?? 0;
  const extras =
    histogram && marker && marker.from > 0 && marker.to < end
      ? SIDES.map(({ key, colour, word }) => ({
          key,
          label: `${histogram.axis} ${word} ${pounds(key === "below" ? marker.from : marker.to)}`,
          fill: overWhite(colour, SIDE_OPACITY),
        }))
      : [];
  // The rates past the axis and the spikes' cause, in notes under the key; the histogram says what it is above itself
  const noteTexts = [overText, spikeText].filter(Boolean);
  const notes =
    ready && noteTexts.length > 0 ? noteTexts.map((text) => <Note key={text}>{text}</Note>) : null;
  return (
    <ChartCard
      id={id}
      icon={icon}
      title={title}
      description={description}
      chartRef={chartRef}
      testId={testId}
      download={
        ready
          ? {
              chartRef,
              name,
              exportOptions: {
                title: imageTitle,
                logo: CHART_LOGO,
                legendItems: [
                  ...series.map((s) => ({ color: s.colour, label: s.label, type: "line", dash: s.dash })),
                  ...extras.map((item) => ({ color: item.fill, label: item.label, type: "rect" })),
                ],
                notes: noteTexts,
              },
              csv,
            }
          : null
      }
      downloadDisabledReason="Nothing to download until the model has run"
      legend={
        !ready ? null : series.length > 1 ? (
          <SeriesToggle series={series} shown={shown} onChange={setShown} onHover={setHovered} extras={extras} />
        ) : (
          <PlainKey line={series[0]} extras={extras} />
        )
      }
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
            xLabel={histogram ? null : xLabel}
            tipLabel={tipLabel}
            ticks={ticks}
            yWidth={yWidth}
            yDomain={yDomain}
            yTicks={scaled ? scaled.ticks : undefined}
            marker={marker}
            step={step}
            signed={signed}
            syncId={syncId}
          />
          {histogram ? (
            <HistogramChart
              histogram={histogram}
              ticks={ticks}
              yWidth={yWidth}
              tipLabel={tipLabel}
              xLabel={xLabel}
              split={marker}
              syncId={syncId}
            />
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
 * The household types by income: one household picker above two Autumn
 * Budget dashboard line cards, side by side in a charts grid, so the cards
 * line up and the picker is seen to drive both (María Juaristi, 7 December
 * 2026). Net income in Scotland minus England (current law and with the
 * measures, one line where they are the same), with the crossover, the
 * £1,000 in which the household stops being better off in Scotland; and
 * that household's marginal effective tax rates by the same income. Hover
 * in one shows the same income in the other. Under each, how many people in Scotland have
 * each income (results.json ruk_income_histogram), with the income axis'
 * title once, under it. The year is the band's; a file with no net income
 * for it (made before the rerun of 4 December 2026) shows them pending.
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
  const gapTitle = `Net income in Scotland minus England, ${yearLabel}`;
  const rateTitle = `Marginal effective tax rate, ${yearLabel}`;
  const same = sameLines(gap);
  // The £1,000 between two runs in which the household stops being better
  // off, never a point read off the straight line between them: a benefit
  // that stops all at once inside it would put that point in the wrong
  // place (juaristi22's review of #74, 7 December 2026)
  const crossing = crossover(gap);
  const marker = crossing ? { ...crossing, label: `${earnings(crossing.from)}–${earnings(crossing.to)}` } : null;
  const gapDescription = [
    `${who}: above zero, better off in Scotland than under England's rules.`,
    crossing
      ? `${same ? "It" : "With the measures, it"} stops being better off somewhere from ${pounds(crossing.from)} to ${pounds(crossing.to)} of ${lowerFirst(curve.income_label)}, between the dashed lines.`
      : null,
    same ? "The measures do not change it, so current law and with the measures are one line." : null,
  ]
    .filter(Boolean)
    .join(" ");
  // The rate on each £1,000 is drawn back from the row that ends it; the £0
  // row takes the first interval's rates so that interval is drawn too
  const rates =
    gap.length > 1
      ? [{ ...gap[0], rate_scotland_now: gap[1].rate_scotland_now, rate_scotland: gap[1].rate_scotland, rate_ruk: gap[1].rate_ruk }, ...gap.slice(1)]
      : [];
  const people = histogramOf(histogram, curve.id, year.year);
  return (
    <div className="curve-cards" data-testid="income-tax-curve">
      {types.length > 1 && (
        <div className="curve-picker" data-testid="curve-picker">
          <span className="curve-picker-title">Household</span>
          <ControlBar
            name="Household types by income"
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
          <span className="curve-picker-line">Both charts show this household and, on hover, the same income.</span>
        </div>
      )}
      <div className="charts-grid">
        <CurveCard
          id="curve-gap"
          icon="scale"
          title={gapTitle}
          imageTitle={types.length > 1 ? `${gapTitle}: ${curve.label}` : gapTitle}
          description={gapDescription}
          data={gap}
          series={same ? [GAP_ONE] : GAP_SERIES}
          yFormat={pounds}
          unit="Difference (£ a year)"
          xLabel={`${curve.income_label} (£ a year)`}
          tipLabel={curve.income_label}
          info={gapInfo(who)}
          signed
          scale={gapScale}
          marker={marker}
          histogram={people}
          pending={pending}
          csv={csv}
          syncId={CURVE_SYNC}
          name={`net-income-gap-${curve.id.replace(/_/g, "-")}-${yearLabel}`}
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
          spikeCause={(spikes) => spikeNote(curve.id, spikes)}
          histogram={people}
          pending={pending}
          csv={csv}
          syncId={CURVE_SYNC}
          name={`marginal-rates-${curve.id.replace(/_/g, "-")}-${yearLabel}`}
          testId="curve-rates-card"
        />
      </div>
    </div>
  );
}
