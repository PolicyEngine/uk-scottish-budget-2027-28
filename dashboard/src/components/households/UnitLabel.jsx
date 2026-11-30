import { useMargin, usePlotArea } from "recharts";
import { CHART_COLOURS, Y_TITLE_GUTTER } from "../../utils/chartTheme";

/**
 * A chart's y-axis title, rotated and centred along the plot in the gutter
 * left of the tick labels (chartTheme axisWidth reserves it), drawn in the
 * chart's SVG so the image downloads carry it: the Autumn Budget
 * dashboard's ChartUnitLabel, on Recharts 3's hooks (the plot area and the
 * margin) in place of Recharts 2's Customized props. A direct child of the
 * chart.
 */
export default function UnitLabel({ text }) {
  const plot = usePlotArea();
  const margin = useMargin();
  if (!plot || !text) return null;
  const x = (margin?.left ?? 0) + Y_TITLE_GUTTER - 10;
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
