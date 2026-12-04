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
import { cellSentence, changeTick, drawingOrder, incomeTick } from "./scatterData";
import useDotMotion from "./useDotMotion";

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
 * One dot at (cx, cy), keyed by its identity across the years
 * (scatterData.identifyDots), so it can move there from its last place: a
 * circle, an unfilled ring on £0 for no change, or an arrow on the axis
 * edge for a dot beyond it, pointing the way it lies.
 */
function dotShape(dot, cx, cy, { className, ...props }) {
  const { kind } = dot.cell;
  const shared = {
    "data-dot": dot.id,
    "data-kind": kind,
    "data-cell": dot.cell.key,
    fillOpacity: DOT_OPACITY,
    opacity: DOT_OPACITY,
    ...props,
  };
  if (dot.clamped) {
    const out = dot.clamped === "low" ? -1 : 1;
    const r = DOT_RADIUS * 1.2;
    return (
      <path
        key={dot.id}
        className={`${className} is-clamped`}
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
      key={dot.id}
      className={className}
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
}

// A dot of the last year fading out where it was: out of reach of the
// pointer and of assistive technology, and left out of the image downloads
const LEAVING = {
  className: "scatter-dot-leaving",
  "data-leaving": "",
  "data-export": "skip",
  "aria-hidden": "true",
  pointerEvents: "none",
};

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
 * When the year changes (as the year pill plays through the years), each
 * dot moves from its place in one year to its place in the next
 * (useDotMotion), by its identity across the run's years; dots only one of
 * the years has fade in or out. The move is between groups' places, never
 * one household's. Another selection of policies, or prefers-reduced-motion,
 * redraws at once.
 *
 * @param {Object} props
 * @param {Array<Object>} props.dots - The year's dots, placed on the change axis, each with its identity (scatterData.scatterView)
 * @param {{incomeWidth: number, incomeMax: number}} props.bins
 * @param {{domain: [number, number], ticks: number[]}} props.axis - The income axis
 * @param {{domain: [number, number], ticks: number[]}} props.changeAxis - The change axis, the same in every year of the run
 * @param {string} props.yearLabel
 * @param {string} props.tooltipKey - Changes with the year and the selection, so no tooltip outlives them
 * @param {string} props.summary - The plot in words, for a screen reader
 * @param {string} props.run - The run drawn (one policy's id, or the package): the dots move between years within it
 */
export default function HouseholdScatterChart({ dots, bins, axis, changeAxis, yearLabel, tooltipKey, summary, run }) {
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
  const place = (dot) => ({ x: xOf(dot.change), y: yOf(dot.income) });
  const { groupRef, leaving } = useDotMotion(dots, run, place);
  // The last year's dots fading out, each among the others in drawing
  // order, so no dot is moved in the page while it moves on the plot
  const leavingIds = new Set(leaving.map((dot) => dot.id));
  const drawn = leaving.length ? [...dots, ...leaving].sort(drawingOrder) : dots;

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
        <g ref={groupRef} className="scatter-dots">
          {drawn.map((dot) => {
            const { x, y } = place(dot);
            return leavingIds.has(dot.id)
              ? dotShape(dot, x, y, LEAVING)
              : dotShape(dot, x, y, {
                  className: "scatter-dot",
                  ...handlers(dot.id, <DotTooltip dot={dot} bins={bins} yearLabel={yearLabel} />),
                });
          })}
        </g>
      </svg>
      <FloatingTooltip tip={tip} />
    </div>
  );
}
