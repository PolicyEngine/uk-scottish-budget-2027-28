// Two pieces the Autumn Budget 2026 dashboard draws inside its Recharts
// charts, rewritten for Recharts 3: there they were <Customized> components
// that read the chart's xAxisMap and yAxisMap, which Recharts 3 no longer
// passes; here they read the axes through Recharts 3's hooks. Rendered as
// plain children of the chart, they sit in Recharts' default layer: over
// the grid (its layer -100) and under the bars (300) and lines (400), where
// the year's shading belongs. Both are part of the chart's SVG, so the SVG
// and PNG downloads carry them.
import { usePlotArea, useXAxisScale } from "recharts";
import { CHART_COLOURS, Y_TITLE_GUTTER } from "../../utils/chartTheme";
import { chartTransition } from "../../utils/chartMotion";

/**
 * The header-selected year's light shading behind a chart's year category:
 * the only year background on the page, the same on every chart. One rect,
 * moved by a transform, so a year change slides it. Nothing when the year
 * is not on this chart's axis. As the Autumn Budget dashboard's
 * SelectedYearShade.jsx.
 *
 * @param {{value: number}} props - The x value of the selected year's category
 */
export function SelectedYearShade({ value }) {
  const scale = useXAxisScale();
  const plot = usePlotArea();
  if (value == null || !scale || !plot) return null;
  const start = scale(value, { position: "start" });
  const end = scale(value, { position: "end" });
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
  return (
    <rect
      className="selected-year-shade"
      x={0}
      y={plot.y}
      width={end - start}
      height={plot.height}
      fill={CHART_COLOURS.highlightBand}
      style={{ transform: `translateX(${start}px)`, transition: chartTransition("transform", "width") }}
    />
  );
}

/**
 * The chart's y-axis title, rotated −90° and centred along the plot, in the
 * gutter left of the tick labels (chartTheme.js axisWidth keeps it). As the
 * Autumn Budget dashboard's ChartUnitLabel.jsx.
 *
 * @param {{text: string, axisLeft?: number}} props - `axisLeft`: the plot's
 *   left edge less the YAxis width (0 with chartMargin's left of 0)
 */
export function ChartUnitLabel({ text, axisLeft = 0 }) {
  const plot = usePlotArea();
  if (!plot || !text) return null;
  const x = axisLeft + Y_TITLE_GUTTER - 10;
  const y = plot.y + plot.height / 2;
  return (
    <text
      className="chart-unit-label"
      x={x}
      y={y}
      transform={`rotate(-90, ${x}, ${y})`}
      fontSize={12}
      fontWeight={500}
      fill={CHART_COLOURS.axisTitle}
      textAnchor="middle"
    >
      {text}
    </text>
  );
}
