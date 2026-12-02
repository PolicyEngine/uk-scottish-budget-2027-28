import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { SegmentTooltip, TOOLTIP_PROPS, useKeyboardFocus } from "../ChartTooltip";
import { measureOpacity, netOpacity } from "../MeasureKey";
import UnitLabel from "../households/UnitLabel";
import { stackExtent } from "../households/decileData";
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
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion, netDotTitled } from "../../utils/chartMotion";
import { WITHHELD, agedLabel, groupOf, isPartial, poundTickFormat, poundsText, signedPounds } from "./ageData";

export const AGE_UNIT = "Average change per person (£ a year)";

/**
 * An age band's tick: its label (the short one on a phone), and under a
 * withheld band the word "withheld" (with a title saying why), so the empty
 * column is never read as no change. A band that shows figures but leaves
 * a withheld policy's figure out has an asterisk after its label
 * (`partial`), which the card's note explains. As the decile chart's tick.
 */
export function AgeTick({ x, y, payload, withheld, partial, narrow = false }) {
  const band = groupOf(payload?.value);
  const isWithheld = withheld.has(band.key);
  const isPartialBand = partial.has(band.key);
  return (
    <g transform={`translate(${x},${y})`} className={isWithheld ? "age-tick is-withheld" : "age-tick"} data-band={band.key}>
      {isWithheld && <title>{`${agedLabel(band.key)}: withheld, as it rests on too few survey households`}</title>}
      {isPartialBand && <title>{`${agedLabel(band.key)}: a withheld figure is left out of this bar and its net change`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {narrow ? band.short : band.label}
        {isPartialBand ? "*" : ""}
      </text>
      {isWithheld && (
        <text dy={26} textAnchor="middle" fontSize={11} fontStyle="italic" fill={CHART_COLOURS.tick}>
          {narrow ? "–" : WITHHELD}
        </text>
      )}
    </g>
  );
}

/**
 * Average change by age, as the decile chart (households/DecileChart.jsx)
 * with age bands along the x axis: each band's bar stacks the selected
 * measures' own effects in the catalogue's colours, gains above zero and
 * losses below, with the net change as a line and dots when two or more
 * measures move it. One segment's tooltip at a time; the others dim. A
 * policy's withheld figure is left out of its band (the tick takes an
 * asterisk and the tooltip names it); a band with no figure at all has no
 * bar, no net and its tick reads "withheld".
 *
 * @param {Object} props
 * @param {Array<Object>} props.points - ageData.agePoints
 * @param {Array<{seriesKey: string, color: string, label: string}>} props.measures - The selected measures, in the catalogue's order
 * @param {number} props.activeCount - Measures with an effect this year (the net line needs two)
 * @param {string|string[]|null} [props.highlight] - The key's chosen chips (MeasureKey)
 * @param {string} props.yearLabel
 */
export default function AgeChangeChart({ points, measures, activeCount, highlight = null, yearLabel }) {
  const narrow = useNarrowViewport();
  const [hovered, setHovered] = useState(null);
  const [keyboard, focusHandlers] = useKeyboardFocus();
  const { domain, ticks } = divergingAxis(stackExtent(points, measures));
  const format = poundTickFormat(ticks);
  const keys = measures.map((measure) => measure.seriesKey);
  const withheld = new Set(points.filter((point) => point.withheld).map((point) => point.band));
  const partial = new Set(points.filter(isPartial).map((point) => point.band));
  const height = narrow ? 420 : 400;
  const showNet = activeCount > 1;
  return (
    <div {...focusHandlers}>
      <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 900, height }}>
        <ComposedChart data={points} margin={chartMargin(narrow)} stackOffset="sign">
          <CartesianGrid {...GRID_PROPS} />
          <XAxis
            dataKey="band"
            tick={<AgeTick withheld={withheld} partial={partial} narrow={narrow} />}
            axisLine={AXIS_LINE}
            tickLine={false}
            interval={0}
            height={withheld.size ? 60 : 44}
            label={{ value: "Age group", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
          />
          <YAxis domain={domain} ticks={ticks} tickFormatter={format} tick={TICK_STYLE} width={axisWidth(ticks, format)} axisLine={false} tickLine={false} />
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
                labelOf={(row) => `${agedLabel(row.band)}, ${yearLabel}`}
                format={poundsText}
                netKey="netChange"
                netLabel="Net change"
              />
            }
          />
          {measures.map((measure) => (
            <Bar
              key={measure.seriesKey}
              dataKey={measure.seriesKey}
              fill={measure.color}
              fillOpacity={hovered ? (hovered === measure.seriesKey ? 1 : 0.3) : measureOpacity(highlight, measure.seriesKey)}
              onMouseEnter={() => setHovered(measure.seriesKey)}
              onMouseLeave={() => setHovered(null)}
              name={measure.label ?? measure.name}
              stackId="stack"
              shape={barShape(keys)}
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
            shape={netDotTitled((row) => `${agedLabel(row.band)}: net change ${signedPounds(row.netChange ?? 0)}`)}
            legendType="none"
            tooltipType="none"
            {...chartMotion()}
            hide={!showNet}
          />
          <UnitLabel text={AGE_UNIT} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
