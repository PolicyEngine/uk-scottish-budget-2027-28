import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { SegmentTooltip, TOOLTIP_PROPS, useKeyboardFocus } from "../ChartTooltip";
import { measureOpacity, netOpacity } from "../MeasureKey";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  CHART_COLOURS,
  GRID_PROPS,
  TICK_STYLE,
  axisWidth,
  barShape,
  chartMargin,
  divergingAxis,
  tickDecimals,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion, netDotTitled } from "../../utils/chartMotion";
import { DECILE_METRICS, stackExtent } from "./decileData";
import UnitLabel from "./UnitLabel";

/** Tick text for the y axis: whole pounds (or the decimals the ticks need), or a percentage. */
export function decileTickFormat(kind, ticks) {
  if (kind === "relative") {
    const decimals = tickDecimals(ticks, 0, 3);
    return (value) => `${value < 0 && Number(Math.abs(value).toFixed(decimals)) !== 0 ? "−" : ""}${Math.abs(value).toFixed(decimals)}%`;
  }
  const decimals = tickDecimals(ticks, 0, 2);
  return (value) => {
    const text = Math.abs(value).toLocaleString("en-GB", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    return value < 0 && Number(text.replace(/,/g, "")) !== 0 ? `−£${text}` : `£${text}`;
  };
}

/** A tooltip's value text, without its sign (SegmentTooltip adds it). */
const tooltipFormat = (kind) =>
  kind === "relative" ? (value) => `${value.toFixed(2)}%` : (value) => `£${Math.round(value).toLocaleString("en-GB")}`;

/**
 * An income decile's tick: its number, and under a withheld decile the
 * word "withheld" (with a title saying why), so the empty column is never
 * read as no change.
 */
export function DecileTick({ x, y, payload, withheld, narrow = false }) {
  const decile = Number(payload?.value);
  const isWithheld = withheld.has(decile);
  // On a phone a decile is narrower than the word: an even decile's word
  // drops a line when its neighbour is withheld too, so the two never overlap
  const drop = narrow && decile % 2 === 0 && (withheld.has(decile - 1) || withheld.has(decile + 1)) ? 12 : 0;
  return (
    <g transform={`translate(${x},${y})`} className={isWithheld ? "decile-tick is-withheld" : "decile-tick"}>
      {isWithheld && <title>{`Income decile ${decile}: withheld, as it rests on too few survey households`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {decile}
      </text>
      {/* At either end of the axis the word keeps inside the plot (on a
          phone, "withheld" under decile 10 ran past the card's edge) */}
      {isWithheld && (
        <text
          dy={26 + drop}
          dx={decile === 10 ? 6 : decile === 1 ? -6 : 0}
          textAnchor={decile === 10 ? "end" : decile === 1 ? "start" : "middle"}
          fontSize={11}
          fontStyle="italic"
          fill={CHART_COLOURS.tick}
        >
          withheld
        </text>
      )}
    </g>
  );
}

/**
 * The decile chart, in the Autumn Budget dashboard's style (its
 * WaterfallChart and DistributionalChart): each decile's bar stacks the
 * selected measures' own effects in the catalogue's colours, gains above
 * zero and losses below, with the net change as a line and dots when two
 * or more measures move it. One segment's tooltip at a time; the others
 * dim. A withheld decile has no bar, no net and its tick reads "withheld".
 *
 * @param {Object} props
 * @param {Array<Object>} props.points - decileData.decilePoints
 * @param {"avg_change_gbp"|"pct_change"} props.metric
 * @param {number} props.activeCount - Measures with an effect this year (the net line needs two)
 * @param {string|string[]|null} [props.highlight] - The key's chosen chips (MeasureKey)
 * @param {string} props.yearLabel
 */
export default function DecileChart({ points, metric, activeCount, highlight = null, yearLabel }) {
  const narrow = useNarrowViewport();
  const { displayable, allPolicyNames, policyColors, bySeriesKey } = useMeasureCatalogue();
  const [hovered, setHovered] = useState(null);
  const [keyboard, focusHandlers] = useKeyboardFocus();
  const { kind, unit } = DECILE_METRICS[metric];
  const { domain, ticks } = divergingAxis(stackExtent(points, displayable));
  const format = decileTickFormat(kind, ticks);
  const withheld = new Set(points.filter((p) => p.withheld).map((p) => p.decile));
  const height = narrow ? 420 : 400;
  const showNet = activeCount > 1;
  return (
    <div {...focusHandlers}>
      <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 900, height }}>
        <ComposedChart data={points} margin={chartMargin(narrow)} stackOffset="sign">
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey="decile"
            tick={<DecileTick withheld={withheld} narrow={narrow} />}
            axisLine={AXIS_LINE}
            tickLine={false}
            interval={0}
            height={withheld.size ? (narrow ? 72 : 60) : 44}
            label={{ value: "Income decile", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
          />
          <YAxis
            domain={domain}
            ticks={ticks}
            tickFormatter={format}
            tick={TICK_STYLE}
            width={axisWidth(ticks, format)}
            axisLine={false}
            tickLine={false}
          />
          <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
          <Tooltip
            {...TOOLTIP_PROPS}
            shared={false}
            cursor={false}
            offset={16}
            content={
              <SegmentTooltip
                activeKey={hovered}
                focusAll={keyboard}
                labelOf={(row) => `Income decile ${row.decile}, ${yearLabel}`}
                format={tooltipFormat(kind)}
                netKey="netChange"
                netLabel="Net change"
              />
            }
          />
          {allPolicyNames.map((seriesKey) => (
            <Bar
              key={seriesKey}
              dataKey={seriesKey}
              fill={policyColors[seriesKey]}
              fillOpacity={hovered ? (hovered === seriesKey ? 1 : 0.3) : measureOpacity(highlight, seriesKey)}
              onMouseEnter={() => setHovered(seriesKey)}
              onMouseLeave={() => setHovered(null)}
              name={bySeriesKey.get(seriesKey)?.label ?? seriesKey}
              stackId="stack"
              shape={barShape(allPolicyNames)}
              {...chartMotion()}
            />
          ))}
          <Line
            type="monotone"
            strokeLinejoin="round"
            strokeLinecap="round"
            dataKey="netChange"
            strokeOpacity={netOpacity(highlight)}
            stroke={CHART_COLOURS.net}
            strokeWidth={2}
            dot={false}
            name="Net change"
            {...chartMotion()}
            hide={!showNet}
          />
          <Scatter
            dataKey="netChange"
            opacity={netOpacity(highlight)}
            shape={netDotTitled((row) => `Decile ${row.decile}: net change ${format(row.netChange ?? 0)}`)}
            legendType="none"
            tooltipType="none"
            {...chartMotion()}
            hide={!showNet}
          />
          <UnitLabel text={unit} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
