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
import { cellSentence, changeAxisLabels, dotRadius, incomeTick, isNoChange } from "./scatterData";

/** A dot's colour by what its group does: the theme's gain, loss and no-change colours. */
export const DOT_COLOURS = {
  gain: CHART_COLOURS.gain,
  loss: CHART_COLOURS.loss,
  none: CHART_COLOURS.noChange,
};

// Room round the plot: above for the top row's dots, right for the last
// column's, below for the income ticks and the axis title
const TOP = 14;
const RIGHT = 16;
const BOTTOM = 46;
const INCOME_TITLE = "Household net income under current law (£ a year)";
const INCOME_TITLE_SHORT = "Net income, current law (£ a year)";
const CHANGE_TITLE = "Change in net income (£ a year)";

/** A dot's tooltip: the year, its group in one sentence, and a line for an open-ended band. */
function CellTooltip({ cell, bins, yearLabel }) {
  const open = cell.open || cell.incomeOpen;
  return (
    <div className="chart-tooltip scatter-tooltip">
      <p className="chart-tooltip-label">{yearLabel}</p>
      <p className="scatter-tooltip-text">{cellSentence(cell, bins)}</p>
      {open && <p className="chart-tooltip-note">An open-ended band: its dot sits just past the last edge on the axis.</p>}
    </div>
  );
}

/**
 * The household scatter's plot, drawn by hand in one SVG (so the image
 * downloads carry it): one dot per cell of the table, at the middle of its
 * income band across (linear in £) and in the row of its change band up
 * and down. The change bands are not all as wide in £, so each takes one
 * row of the same height, with the bands' edges as the labels between rows
 * and the no-change row shaded and marked £0. An open-ended band has its
 * own row (or column) past the last edge. A dot's area is in proportion to
 * its households; its colour says gain, loss or no change. A cell the
 * table does not hold has no dot.
 *
 * @param {Object} props
 * @param {Array<Object>} props.cells - The year's cells (scatterData.scatterView)
 * @param {Array<Object>} props.bands - The change bands that take a row, lowest first
 * @param {{incomeWidth: number, incomeMax: number}} props.bins
 * @param {{domain: [number, number], ticks: number[]}} props.axis - The income axis
 * @param {number} props.maxHouseholds - The run's largest group, drawn at the largest radius
 * @param {string} props.yearLabel
 * @param {string} props.tooltipKey - Changes with the year and the selection, so no tooltip outlives them
 * @param {string} props.summary - The plot in words, for a screen reader
 */
export default function HouseholdScatterChart({ cells, bands, bins, axis, maxHouseholds, yearLabel, tooltipKey, summary }) {
  const [wrapperRef, measured] = useElementWidth();
  const narrow = useNarrowViewport();
  // Unmeasured (the server, a test): a phone's plot or a paired card's
  const width = measured > 0 ? measured : narrow ? 311 : 560;
  const height = narrow ? 420 : 400;
  const { tip, handlers } = useFloatingTooltip(wrapperRef, tooltipKey);

  const plotHeight = height - TOP - BOTTOM;
  const rowHeight = plotHeight / bands.length;
  const labels = changeAxisLabels(bands, rowHeight);
  const labelWidth = Math.max(16, ...labels.map((label) => tickTextWidth(label.text, TICK_STYLE.fontSize)));
  const left = Math.ceil(labelWidth) + 10 + Y_TITLE_GUTTER;
  const plotWidth = Math.max(40, width - left - RIGHT);
  const bottom = TOP + plotHeight;
  const [low, high] = axis.domain;
  const xOf = (income) => left + ((income - low) / (high - low)) * plotWidth;
  // Rows count from the foot of the plot: the largest loss lowest
  const yOf = (rows) => bottom - rows * rowHeight;
  const rowOf = new Map(bands.map((band, row) => [band.index, row]));
  const zeroRow = bands.findIndex(isNoChange);

  const cell = Math.min((bins.incomeWidth / (high - low)) * plotWidth, rowHeight);
  // The largest group a little wider than its cell, so the small ones can be seen
  const maxRadius = Math.max(4, Math.min(20, 0.6 * cell));
  const hitRadius = Math.max(6, Math.min(12, cell / 2));

  const tickText = (value) => incomeTick(value, bins);
  // Thinned to fit, counting back from the start of the open-ended band so
  // that its "+" label is the one always kept. A low end kept off that step
  // goes: uneven labels would make this linear axis look like the other one
  const fitted = fitTicks(axis.ticks, axis.domain, plotWidth, tickText, { keep: bins.incomeMax });
  const ticks = fitted.length >= 3 && fitted[1] - fitted[0] !== fitted[2] - fitted[1] ? fitted.slice(1) : fitted;
  const openFrom = xOf(bins.incomeMax);
  const incomeTitle = tickTextWidth(INCOME_TITLE, AXIS_TITLE_STYLE.fontSize) <= plotWidth ? INCOME_TITLE : INCOME_TITLE_SHORT;
  // Too wide for the plot alone (a phone): centred on the whole chart
  const incomeTitleX =
    tickTextWidth(incomeTitle, AXIS_TITLE_STYLE.fontSize) <= plotWidth ? left + plotWidth / 2 : width / 2;

  // Largest first, so a small group is drawn (and pointed at) over a large one
  const drawn = cells
    .filter((item) => rowOf.has(item.band))
    .sort((a, b) => b.households - a.households);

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
        {zeroRow >= 0 && (
          <rect
            className="scatter-zero-row"
            x={left}
            y={yOf(zeroRow + 1)}
            width={plotWidth}
            height={rowHeight}
            fill={CHART_COLOURS.mutedFill}
          />
        )}
        {bands.map((band, row) => {
          // The line above each row, its upper edge: an open-ended row has none.
          // The no-change row's two edges are solid
          if (band.upper === null) return null;
          const solid = row === zeroRow || row + 1 === zeroRow;
          return (
            <line
              key={band.index}
              className="scatter-row-line"
              x1={left}
              x2={left + plotWidth}
              y1={yOf(row + 1)}
              y2={yOf(row + 1)}
              stroke={solid ? CHART_COLOURS.axis : CHART_COLOURS.grid}
              strokeDasharray={solid ? undefined : GRID_PROPS.strokeDasharray}
            />
          );
        })}
        <line x1={left} x2={left + plotWidth} y1={bottom} y2={bottom} stroke={CHART_COLOURS.axis} />
        {/* The edge the open-ended income band starts at, as the rows have theirs */}
        <line
          className="scatter-open-income"
          x1={openFrom}
          x2={openFrom}
          y1={TOP}
          y2={bottom}
          stroke={CHART_COLOURS.grid}
          strokeDasharray={GRID_PROPS.strokeDasharray}
        />
        {labels.map((label) => (
          <text
            key={`${label.type}-${label.at}`}
            className={`scatter-change-label is-${label.type}`}
            x={left - 8}
            y={yOf(label.at)}
            dy="0.35em"
            textAnchor="end"
            fontSize={label.type === "open" ? 11 : TICK_STYLE.fontSize}
            fontStyle={label.type === "open" ? "italic" : undefined}
            fontWeight={label.type === "zero" ? 600 : undefined}
            fill={label.type === "zero" ? CHART_COLOURS.text : TICK_STYLE.fill}
          >
            {label.text}
          </text>
        ))}
        {ticks.map((tick) => (
          <g key={tick} className="scatter-income-tick">
            <line x1={xOf(tick)} x2={xOf(tick)} y1={bottom} y2={bottom + 4} stroke={CHART_COLOURS.axis} />
            <text x={xOf(tick)} y={bottom + 17} textAnchor="middle" fontSize={TICK_STYLE.fontSize} fill={TICK_STYLE.fill}>
              {tickText(tick)}
            </text>
          </g>
        ))}
        <text x={incomeTitleX} y={height - 6} {...AXIS_TITLE_STYLE}>
          {incomeTitle}
        </text>
        <text
          x={Y_TITLE_GUTTER - 10}
          y={TOP + plotHeight / 2}
          transform={`rotate(-90, ${Y_TITLE_GUTTER - 10}, ${TOP + plotHeight / 2})`}
          {...AXIS_TITLE_STYLE}
        >
          {CHANGE_TITLE}
        </text>
        {drawn.map((item) => {
          const cx = xOf(item.x);
          const cy = yOf(rowOf.get(item.band) + 0.5);
          const radius = dotRadius(item.households, maxHouseholds, maxRadius);
          return (
            <g key={item.key} className="scatter-cell">
              {/* What the pointer finds: no smaller than a fingertip can hit; not part of the image */}
              <circle
                className="scatter-dot-hit"
                data-export="skip"
                cx={cx}
                cy={cy}
                r={Math.max(radius, hitRadius)}
                fill="transparent"
                {...handlers(item.key, <CellTooltip cell={item} bins={bins} yearLabel={yearLabel} />)}
              />
              <circle
                className="scatter-dot"
                data-kind={item.kind}
                data-households={item.households}
                cx={cx}
                cy={cy}
                r={radius}
                fill={DOT_COLOURS[item.kind]}
                fillOpacity={0.8}
                stroke={CHART_COLOURS.surface}
                strokeWidth={1}
              />
            </g>
          );
        })}
      </svg>
      <FloatingTooltip tip={tip} />
    </div>
  );
}
