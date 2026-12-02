import useElementWidth from "../../hooks/useElementWidth";
import { FloatingTooltip, useFloatingTooltip } from "../finances/FloatingTooltip";
import {
  AXIS_TITLE_STYLE,
  CHART_COLOURS,
  GRID_PROPS,
  TICK_STYLE,
  Y_TITLE_GUTTER,
  fitTicks,
  tickTextWidth,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { cellSentence, changeTick, incomeTick } from "./scatterData";

/** A dot's colour by what its group does: the theme's gain, loss and no-change colours. */
export const DOT_COLOURS = {
  gain: CHART_COLOURS.gain,
  loss: CHART_COLOURS.loss,
  none: CHART_COLOURS.noChange,
};

// The Autumn Budget dashboard's dots (its HouseholdScatter.jsx): Recharts'
// default scatter symbol (area 64, so a radius of about 4.5) at one fixed
// opacity, set both as `opacity` and as `fill-opacity`, as that chart sets
// it. Every dot stands for the same number of households, so all look alike.
const DOT_RADIUS = Math.sqrt(64 / Math.PI);
const DOT_OPACITY = 0.51;

// Room round the plot: above for the top dots, right for the last change
// label and an arrow at the edge, below for the change ticks and the axis title
const TOP = 10;
const RIGHT = 20;
const BOTTOM = 46;
const CHANGE_TITLE = "Change in net income (£ a year)";
const INCOME_TITLE = "Household net income under current law (£k)";
const INCOME_TITLE_SHORT = "Net income, current law (£k)";

/** A dot's tooltip: the year, its group in one sentence, and a line for a dot at the edge of the axis. */
function DotTooltip({ dot, bins, yearLabel }) {
  return (
    <div className="chart-tooltip scatter-tooltip">
      <p className="chart-tooltip-label">{yearLabel}</p>
      <p className="scatter-tooltip-text">{cellSentence(dot.cell, bins)}</p>
      {dot.clamped && <p className="chart-tooltip-note">This is beyond the axis, so it is drawn as an arrow at its edge.</p>}
    </div>
  );
}

/**
 * The household scatter's plot, drawn as the Autumn Budget 2026 dashboard
 * draws its own (HouseholdScatter.jsx there), by hand in one SVG so that
 * the image downloads carry it: the change in net income across, linear in
 * £ with a line at £0 (right of it households gain, left they lose), and
 * household net income under current law up. Every dot is the same size
 * and stands for the same number of households; its colour says gain or
 * loss, and a dot of no change is an unfilled ring on £0. A dot past the
 * end of the change axis is an arrow at its edge, pointing the way it
 * lies. A dot's tooltip gives its group: a dot is never one household.
 *
 * @param {Object} props
 * @param {Array<Object>} props.dots - The year's dots, placed on the change axis (scatterData.scatterView)
 * @param {{incomeWidth: number, incomeMax: number}} props.bins
 * @param {{domain: [number, number], ticks: number[]}} props.axis - The income axis
 * @param {{domain: [number, number], ticks: number[]}} props.changeAxis - The change axis, the same in every year of the run
 * @param {string} props.yearLabel
 * @param {string} props.tooltipKey - Changes with the year and the selection, so no tooltip outlives them
 * @param {string} props.summary - The plot in words, for a screen reader
 */
export default function HouseholdScatterChart({ dots, bins, axis, changeAxis, yearLabel, tooltipKey, summary }) {
  const [wrapperRef, measured] = useElementWidth();
  const narrow = useNarrowViewport();
  // Unmeasured (the server, a test): a phone's plot or a paired card's
  const width = measured > 0 ? measured : narrow ? 311 : 560;
  // The decile chart's height, so the two cards' plots line up side by side
  const height = narrow ? 420 : 400;
  const { tip, handlers } = useFloatingTooltip(wrapperRef, tooltipKey);

  const incomeText = (value) => incomeTick(value, bins);
  const labelWidth = Math.max(16, ...axis.ticks.map((tick) => tickTextWidth(incomeText(tick), TICK_STYLE.fontSize)));
  const left = Math.ceil(labelWidth) + 10 + Y_TITLE_GUTTER;
  const plotWidth = Math.max(40, width - left - RIGHT);
  const plotHeight = height - TOP - BOTTOM;
  const bottom = TOP + plotHeight;
  const [changeLow, changeHigh] = changeAxis.domain;
  const [incomeLow, incomeHigh] = axis.domain;
  const xOf = (change) => left + ((change - changeLow) / (changeHigh - changeLow)) * plotWidth;
  const yOf = (income) => bottom - ((income - incomeLow) / (incomeHigh - incomeLow)) * plotHeight;

  // The change labels that fit, £0 always among them
  const changeTicks = fitTicks(changeAxis.ticks, changeAxis.domain, plotWidth, changeTick);
  const incomeTitle = tickTextWidth(INCOME_TITLE, AXIS_TITLE_STYLE.fontSize) <= plotHeight ? INCOME_TITLE : INCOME_TITLE_SHORT;
  const grid = { stroke: GRID_PROPS.stroke, strokeDasharray: GRID_PROPS.strokeDasharray };

  return (
    <div ref={wrapperRef} className="scatter-plot" data-testid="scatter-plot">
      <svg
        className="scatter-svg"
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={summary}
      >
        {axis.ticks.map((tick) => (
          <g key={tick} className="scatter-income-tick">
            <line x1={left} x2={left + plotWidth} y1={yOf(tick)} y2={yOf(tick)} {...grid} />
            <text x={left - 8} y={yOf(tick)} dy="0.35em" textAnchor="end" fontSize={TICK_STYLE.fontSize} fill={TICK_STYLE.fill}>
              {incomeText(tick)}
            </text>
          </g>
        ))}
        {changeTicks.map((tick) => (
          <g key={tick} className="scatter-change-tick">
            {tick !== 0 && <line x1={xOf(tick)} x2={xOf(tick)} y1={TOP} y2={bottom} {...grid} />}
            <text x={xOf(tick)} y={bottom + 17} textAnchor="middle" fontSize={TICK_STYLE.fontSize} fill={TICK_STYLE.fill}>
              {changeTick(tick)}
            </text>
          </g>
        ))}
        <line x1={left} x2={left + plotWidth} y1={bottom} y2={bottom} stroke={CHART_COLOURS.axis} />
        {/* Right of this line households gain, left of it they lose */}
        <line className="scatter-zero-line" x1={xOf(0)} x2={xOf(0)} y1={TOP} y2={bottom} stroke={CHART_COLOURS.zeroLine} strokeWidth={2} />
        <text x={left + plotWidth / 2} y={height - 6} {...AXIS_TITLE_STYLE}>
          {CHANGE_TITLE}
        </text>
        <text
          x={Y_TITLE_GUTTER - 10}
          y={TOP + plotHeight / 2}
          transform={`rotate(-90, ${Y_TITLE_GUTTER - 10}, ${TOP + plotHeight / 2})`}
          {...AXIS_TITLE_STYLE}
        >
          {incomeTitle}
        </text>
        <g className="scatter-dots">
          {dots.map((dot) => {
            const cx = xOf(dot.change);
            const cy = yOf(dot.income);
            const { kind } = dot.cell;
            const shared = {
              "data-dot": dot.key,
              "data-kind": kind,
              "data-cell": dot.cell.key,
              fillOpacity: DOT_OPACITY,
              opacity: DOT_OPACITY,
              ...handlers(dot.key, <DotTooltip dot={dot} bins={bins} yearLabel={yearLabel} />),
            };
            if (dot.clamped) {
              // Beyond the axis: an arrow on its edge, pointing the way the dot lies
              const out = dot.clamped === "low" ? -1 : 1;
              const r = DOT_RADIUS * 1.2;
              return (
                <path
                  key={dot.key}
                  className="scatter-dot is-clamped"
                  data-capped={dot.clamped}
                  d={`M${cx + out * r},${cy} L${cx - out * r * 0.6},${cy - r} L${cx - out * r * 0.6},${cy + r} Z`}
                  fill={DOT_COLOURS[kind]}
                  {...shared}
                />
              );
            }
            // No change: an unfilled ring on £0, its whole disc open to the pointer
            const ring = kind === "none";
            return (
              <circle
                key={dot.key}
                className="scatter-dot"
                cx={cx}
                cy={cy}
                r={DOT_RADIUS}
                fill={ring ? "none" : DOT_COLOURS[kind]}
                stroke={ring ? DOT_COLOURS.none : undefined}
                strokeWidth={ring ? 1 : 0}
                pointerEvents={ring ? "all" : undefined}
                {...shared}
              />
            );
          })}
        </g>
      </svg>
      <FloatingTooltip tip={tip} />
    </div>
  );
}
