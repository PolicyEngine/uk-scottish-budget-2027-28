// The two "Where you sit" cards, ported from the Autumn Budget 2026
// dashboard's personal/IncomePositionChart.jsx: the same drawing, options,
// keys and downloads, on people in Scotland. What differs is said where it
// does: the curves and the tenths come from results.json, a withheld tenth
// says so, and nothing is drawn of who moves percentile or of an average
// household, which this analysis does not publish. (Its RankPanels.jsx is
// not ported: nothing there uses it.)
import { useEffect, useMemo, useRef, useState } from "react";
import ChartDownloadMenu from "../ChartDownloadMenu";
import ChartMoreInfo from "../ChartMoreInfo";
import ControlBar from "../ControlBar";
import Note from "../Note";
import SeriesToggle from "../SeriesToggle";
import Tip from "../Tip";
import TitleIcon from "../TitleIcon";
import { decileList } from "../households/decileData";
import { METHOD_ANCHORS } from "../methodology/anchors";
import useElementWidth from "../../hooks/useElementWidth";
import { buildChartCsv } from "../../utils/chartCsv";
import { CHART_LOGO } from "../../utils/chartLogo";
import { prefersReducedMotion } from "../../utils/chartMotion";
import {
  AXIS_TITLE_STYLE,
  BEFORE_DASH,
  CHART_COLOURS,
  GRID_PROPS,
  REFERENCE_DASH,
  TICK_STYLE,
  UNSELECTED_OPACITY,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { MethodLink } from "../../utils/methodLink";
import { shortNameOf } from "../../utils/policyDetails";
import {
  HIGHEST_PERCENTILE,
  LOWEST_PERCENTILE,
  bandShares,
  decileOf,
  describePosition,
  incomeAt,
  ordinal,
  percentileOn,
} from "./incomePosition";
import { money, signedMoney } from "./singleYear";
import { logEdges, percentileWords, positionSummary, signedPct, tenthTotals, tenthsLeftOut } from "./incomePlace";
import "./IncomePosition.css";

const BEFORE = CHART_COLOURS.before;
const AFTER = CHART_COLOURS.after;
const TEXT = CHART_COLOURS.text;
const GAIN = CHART_COLOURS.gain;
const LOSS = CHART_COLOURS.loss;

/** "£40k", "£500", "−£2k" */
function poundsShort(value) {
  const sign = value < 0 ? "−" : "";
  const abs = Math.abs(value);
  return abs >= 1000 ? `${sign}£${Number((abs / 1000).toFixed(1))}k` : `${sign}£${abs.toFixed(0)}`;
}

/**
 * A value eased out towards `target` over `ms` whenever `target` or `key`
 * changes (from `from` when `key` changes). With reduced motion it is the
 * target at once.
 */
function useEased(target, { ms = 1200, key = null, from = null } = {}) {
  const still = prefersReducedMotion();
  const [value, setValue] = useState(from !== null ? from : target);
  const frame = useRef(null);
  const current = useRef(target);
  useEffect(() => {
    cancelAnimationFrame(frame.current);
    if (still) {
      current.current = target;
      return undefined;
    }
    const start = performance.now();
    const origin = from !== null ? from : current.current;
    const step = (now) => {
      const x = Math.min(1, Math.max(0, (now - start) / ms));
      const v = origin + (target - origin) * (1 - (1 - x) ** 3);
      current.current = v;
      setValue(v);
      if (x < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
    // `from` only matters when `key` changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, key, ms, still]);
  return still ? target : value;
}

/** A label with a white halo, so it reads over gridlines and areas. */
function Label({ x, y, children, anchor = "start", weight = 600, size = 12, color = TEXT }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fontSize={size} fontWeight={weight} fill={color} stroke={CHART_COLOURS.surface} strokeWidth={4} paintOrder="stroke">
      {children}
    </text>
  );
}

/**
 * A few round ticks from `min` to `max`. Where the step leaves fewer than
 * two besides zero, which say nothing of the scale (the Autumn Budget's
 * could leave none), the next one down.
 */
export function niceTicks(min, max) {
  const raw = (max - min || 1) / 3;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const steps = [0.5, 1, 2, 2.5, 5, 10].map((m) => m * magnitude);
  const ticksBy = (step) => {
    const ticks = [];
    for (let t = Math.ceil(min / step) * step; t <= max + step / 1e6; t += step) ticks.push(Math.round(t / step) * step);
    return ticks;
  };
  let i = steps.findIndex((step) => step >= raw);
  let ticks = ticksBy(steps[i]);
  while (i > 0 && ticks.filter((tick) => tick !== 0).length < 2) ticks = ticksBy(steps[(i -= 1)]);
  return ticks;
}

/* ------------------------------------------------------------------ */
/* Hover: a cursor over a chart, by pointer, tap or the arrow keys     */
/* ------------------------------------------------------------------ */

/**
 * A chart's hover: a cursor `index` from 0 to `count` - 1, set by the
 * pointer (`indexAt(px)` from its x in the plot), a tap, or the arrow keys
 * (Home, End) once the chart is focused; cleared on leaving. The chart
 * draws its own guide and passes the tooltip's text and place to
 * PositionTip.
 */
function useCursor(count, indexAt) {
  const [index, setIndex] = useState(null);
  const handlers = {
    tabIndex: 0,
    onPointerMove: (event) => {
      const box = event.currentTarget.getBoundingClientRect();
      setIndex(indexAt(event.clientX - box.left));
    },
    onPointerDown: (event) => {
      const box = event.currentTarget.getBoundingClientRect();
      setIndex(indexAt(event.clientX - box.left));
    },
    onPointerLeave: (event) => {
      if (event.pointerType === "mouse") setIndex(null);
    },
    onBlur: () => setIndex(null),
    onKeyDown: (event) => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        setIndex((i) => Math.min(count - 1, Math.max(0, (i ?? Math.floor(count / 2)) + step)));
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault();
        setIndex(event.key === "Home" ? 0 : count - 1);
      } else if (event.key === "Escape") {
        setIndex(null);
      }
    },
  };
  return [index, handlers];
}

/** The tooltip over a chart, at (x, y) in its box, kept inside `width`. */
function PositionTip({ x, y, width, children }) {
  const onRight = x > width * 0.55;
  return (
    <div
      className="position-tip"
      role="status"
      style={{ top: y, left: onRight ? undefined : x + 12, right: onRight ? width - x + 12 : undefined }}
    >
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Where you sit: one distribution, on a log income axis              */
/* ------------------------------------------------------------------ */

/**
 * What a hover on the distribution says: at you, your income and place; at
 * a reference line, its £; else the income, how many live in households
 * with less, and (with `edges` and `mix`, the spread) how many are near it.
 */
function spreadTip({ income, x, youIncome, curve, position, side, anchors, edges = null, mix = null }) {
  const pos = side === "after" ? position.after : position.before;
  if (Math.abs(x(income) - x(youIncome)) < 8) {
    return { income: youIncome, text: `You: ${money(youIncome)}, ${percentileWords(pos) ?? "percentile not available"}.` };
  }
  const anchor = anchors.find((a) => Math.abs(x(income) - x(a.value)) < 6);
  if (anchor) return { income: anchor.value, text: `${anchor.full}: ${money(anchor.value)}` };
  const at = percentileOn(curve, income);
  const words = percentileWords(at) ?? "percentile not available";
  let near = "";
  if (edges && mix) {
    const i = edges.findIndex((edge) => edge > income) - 1;
    if (i >= 0 && i < mix.length) {
      near = `; ${(mix[i] * 100).toFixed(1)}% have between ${money(Math.round(edges[i] / 100) * 100)} and ${money(Math.round(edges[i + 1] / 100) * 100)}`;
    }
  }
  return { income, text: `${money(Math.round(income / 100) * 100)}: ${words}${near}.` };
}

/** The Spread view's key items, each shown or hidden by its chip. */
const WHERE_KEYS = ["tenth", "curve", "you", "median"];
/** The tenths view's key items, each shown or hidden by its chip. */
const GAINS_KEYS = ["tenth", "bars", "you"];

/**
 * The dashed lines at half, once and twice the median, labelled in full
 * where a doubling spans room for "Twice the median", else "Half" and
 * "Twice" (the legend names them).
 */
function medianAnchors(median, x) {
  const roomy = x(median) - x(median / 2) >= 88;
  return [
    { value: median / 2, label: roomy ? "Half the median" : "Half", full: "Half the median income" },
    { value: median, label: "Median", full: "Median income" },
    { value: median * 2, label: roomy ? "Twice the median" : "Twice", full: "Twice the median income" },
  ];
}

/**
 * The income axis's ticks, at half, once and twice the median: a dashed
 * line, the £ and the name. The last one's name ends at the plot's edge
 * where it would run past it (the top percentiles can be left out).
 */
function MedianTicks({ anchors, x, top, plotH, width, lines = true }) {
  return anchors.map((a) => {
    // About 3px either side of the line for each letter of an 11px name
    const atEdge = x(a.value) + a.label.length * 3 > width;
    const label = { x: atEdge ? width : x(a.value), textAnchor: atEdge ? "end" : "middle" };
    return (
      <g key={a.label}>
        {/* Off, the dashed line goes; its £ and name stay as the axis */}
        {lines && (
          <line x1={x(a.value)} x2={x(a.value)} y1={top} y2={top + plotH} stroke={CHART_COLOURS.reference} strokeWidth={1} strokeDasharray={REFERENCE_DASH} opacity={0.7} />
        )}
        <text {...TICK_STYLE} {...label} y={top + plotH + 16}>
          {poundsShort(Math.round(a.value / 1000) * 1000)}
        </text>
        <text {...label} y={top + plotH + 32} fontSize={11} fill={CHART_COLOURS.tick}>
          {a.label}
        </text>
      </g>
    );
  });
}

/**
 * The log income axis: the incomes both curves publish, twice the median
 * either way, and you. A household whose council tax is more than its
 * income has an income no log axis holds, so one far below the curves sits
 * at the axis's left end (the Autumn Budget's axis runs down to it).
 */
function incomeAxis({ lowest, highest, youIncome, median, left, plotW }) {
  const lo = Math.min(lowest, Math.max(youIncome, lowest / 4), median / 2) * 0.92;
  const hi = Math.max(highest, youIncome, median * 2) * 1.08;
  const span = Math.log(hi) - Math.log(lo);
  return { lo, hi, span, x: (v) => left + ((Math.log(Math.max(v, lo)) - Math.log(lo)) / span) * plotW };
}

/** Lightly smoothed (1-2-1 over neighbouring bands). */
const smooth = (shares) => shares.map((s, i) => (2 * s + (shares[i - 1] ?? s) + (shares[i + 1] ?? s)) / 4);

const published = (curves) => ({
  lowest: Math.max(curves.before[0].income, curves.after[0].income),
  highest: Math.min(curves.before[curves.before.length - 1].income, curves.after[curves.after.length - 1].income),
});

const axisText = (side, narrow) =>
  narrow
    ? `Adjusted income, ${side === "after" ? "with the policies" : "current law"}`
    : `Adjusted income ${side === "after" ? "with the policies" : "under current law"} (log scale)`;

function AxisTitle({ x, y, anchor = "middle", children }) {
  return (
    <text x={x} y={y} textAnchor={anchor} fill={AXIS_TITLE_STYLE.fill} fontSize={AXIS_TITLE_STYLE.fontSize} fontWeight={AXIS_TITLE_STYLE.fontWeight}>
      {children}
    </text>
  );
}

// Steps of the hover's cursor along the income axis
const STEPS = 80;

function WhereView({ width, narrow, curves, position, side, decile, shown = WHERE_KEYS }) {
  const on = (key) => shown.includes(key);
  const left = narrow ? 34 : 44;
  const right = 14;
  const plotW = Math.max(width - left - right, 80);
  // A row above the plot for the You label, clear of the curve and lines
  const top = 46;
  const plotH = narrow ? 190 : 230;
  const height = top + plotH + 58;

  // Log bands across the range both curves publish
  const bandsN = narrow ? 16 : 26;
  const edges = useMemo(() => {
    const { lowest, highest } = published(curves);
    return logEdges(lowest, highest, bandsN);
  }, [curves, bandsN]);
  // 0 = before, 1 = after: the curve and you glide between them
  const t = useEased(side === "after" ? 1 : 0, { ms: 700 });
  // The same smoothing for both sides
  const smoothBefore = useMemo(() => smooth(bandShares(curves.before, edges)), [curves.before, edges]);
  const smoothAfter = useMemo(() => smooth(bandShares(curves.after, edges)), [curves.after, edges]);
  const mix = smoothBefore.map((b, i) => b + (smoothAfter[i] - b) * t);

  const median = incomeAt(curves.before, 50) + (incomeAt(curves.after, 50) - incomeAt(curves.before, 50)) * t;
  const youIncome = position.incomeBefore + (position.incomeAfter - position.incomeBefore) * t;
  const { lo, hi, span, x } = incomeAxis({ lowest: edges[0], highest: edges[edges.length - 1], youIncome, median, left, plotW });
  const yMax = Math.max(...smoothBefore, ...smoothAfter) * 1.18;
  const y = (s) => top + plotH - (s / yMax) * plotH;
  const outline = mix
    .map((s, i) => {
      const xm = (x(edges[i]) + x(edges[i + 1])) / 2;
      return `${i ? "L" : "M"}${xm.toFixed(1)},${y(s).toFixed(1)}`;
    })
    .join("");
  const first = (x(edges[0]) + x(edges[1])) / 2;
  const last = (x(edges[edges.length - 2]) + x(edges[edges.length - 1])) / 2;
  const area = `${outline}L${last.toFixed(1)},${y(0)}L${first.toFixed(1)},${y(0)}Z`;

  const anchors = medianAnchors(median, x);
  const curve = side === "after" ? curves.after : curves.before;
  const bounds = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((p) => (p === 0 ? lo : p === 100 ? hi : incomeAt(curve, p)));
  const youX = x(youIncome);
  const inside = youIncome >= edges[0] && youIncome <= edges[edges.length - 1];
  const youShare = inside ? mix[Math.max(0, Math.min(mix.length - 1, edges.findIndex((e) => e > youIncome) - 1))] ?? 0 : 0;
  const onRight = youX > left + plotW * 0.6;
  const colour = side === "after" ? AFTER : BEFORE;
  // Hover: an income under the pointer, on the same log axis
  const incomeOf = (i) => Math.exp(Math.log(lo) + (span * (i + 0.5)) / STEPS);
  const [cursor, hover] = useCursor(STEPS, (px) => Math.min(STEPS - 1, Math.max(0, Math.floor(((px - left) / plotW) * STEPS))));
  const tip = cursor === null ? null : spreadTip({ income: incomeOf(cursor), x, youIncome, curve, position, side, anchors, edges, mix });

  return (
    <div className="position-hover" role="group" {...hover} aria-label="Hover or use the arrow keys for each income">
      <svg className="position-where" width={width} height={height} aria-hidden="true">
        {decile && on("tenth") && (
          <rect
            x={x(bounds[decile - 1])}
            y={top}
            width={Math.max(0, x(bounds[decile]) - x(bounds[decile - 1]))}
            height={plotH}
            fill={CHART_COLOURS.tenthBand}
          />
        )}
        <MedianTicks anchors={anchors} x={x} top={top} plotH={plotH} width={width} lines={on("median")} />
        {on("curve") && (
          <>
            <path d={area} fill={colour} fillOpacity={0.22} stroke="none" />
            <path d={outline} fill="none" stroke={colour} strokeWidth={2.25} strokeDasharray={side === "after" ? undefined : BEFORE_DASH} />
          </>
        )}
        <line x1={left} x2={left + plotW} y1={y(0)} y2={y(0)} stroke={CHART_COLOURS.axis} />
        <AxisTitle x={left + plotW / 2} y={height - 4}>
          {axisText(side, narrow)}
        </AxisTitle>

        {on("you") && (
          <>
            <line x1={youX} x2={youX} y1={36} y2={y(0)} stroke={TEXT} strokeWidth={1.75} />
            {/* The dot sits on the curve, so it goes with it */}
            {on("curve") && (
              <circle cx={youX} cy={y(youShare)} r={6} fill={side === "after" ? AFTER : CHART_COLOURS.surface} stroke={side === "after" ? CHART_COLOURS.surface : BEFORE} strokeWidth={2.5} />
            )}
            {/* In the row above the plot, on the side with room, the line its leader */}
            <Label x={youX + (onRight ? -6 : 6)} y={32} anchor={onRight ? "end" : "start"} size={13}>
              {`You, ${money(youIncome)}`}
            </Label>
          </>
        )}
        {tip && <line className="position-guide" x1={x(tip.income)} x2={x(tip.income)} y1={top} y2={y(0)} />}
      </svg>
      {tip && (
        <PositionTip x={x(tip.income)} y={top + 6} width={width}>
          {tip.text}
        </PositionTip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Who gains: the average change in each tenth                         */
/* ------------------------------------------------------------------ */

// The room the word "withheld" takes along a tenth's column (px)
const WITHHELD_LENGTH = 52;

/** A tenth's place: "lowest 10%", "20th–30th percentile", "highest 10%". */
const tenthRange = (i) => (i === 1 ? "lowest 10%" : i === 10 ? "highest 10%" : `${ordinal((i - 1) * 10)}–${ordinal(i * 10)} percentile`);

function GainsView({ width, narrow, unit, percents, averages, held, partial = [], decile, ownPct, ownChange, grow, shown = GAINS_KEYS }) {
  const on = (key) => shown.includes(key);
  const left = narrow ? 44 : 56;
  const right = 12;
  const plotW = Math.max(width - left - right, 80);
  // No axis title: the card's sentence and Options say what it shows; the
  // ticks carry the unit
  const top = 14;
  const plotH = narrow ? 200 : 240;
  // "Bottom 10%", the axis title and "Top 10%" share a row only where the
  // plot is wide enough; on a phone the title drops to a row of its own
  const titleRow = plotW < 320 ? 16 : 0;
  const height = top + plotH + 52 + titleRow;
  const values = Array.from({ length: 10 }, (_, i) => (unit === "pct" ? percents?.[i + 1] : averages?.[i + 1]) ?? null);
  const own = unit === "pct" ? ownPct : ownChange;
  const all = [...values, own].filter(Number.isFinite);
  const max = Math.max(...all.map((v) => Math.max(v, 0)), 0);
  const min = Math.min(...all.map((v) => Math.min(v, 0)), 0);
  const span = max - min || 1;
  const pad = span * 0.18;
  const y = (v) => top + plotH - ((v - (min - (min < 0 ? pad : 0))) / (span + pad * (min < 0 ? 2 : 1))) * plotH;
  const zeroY = y(0);
  const slot = plotW / 10;
  const barW = Math.min(slot * 0.66, 56);
  const fmt = (v) => (unit === "pct" ? signedPct(v) : signedMoney(v));
  const gridTicks = niceTicks(min, max).filter((tick) => tick !== 0);
  // The word starts at the axis and runs up, or down where the bars hang
  const heldAbove = zeroY - top >= WITHHELD_LENGTH;
  const heldY = zeroY + (heldAbove ? -6 : 6);
  // Hover, tap or the arrow keys: a tenth, its figures in the tooltip
  const [cursor, hover] = useCursor(10, (px) => Math.min(9, Math.max(0, Math.floor((px - left) / slot))));
  const tipText = (i) => {
    const pct = percents?.[i];
    const pounds = averages?.[i];
    const parts = [
      typeof pct === "number" ? `${signedPct(pct)} of net income` : null,
      typeof pounds === "number" ? `${signedMoney(pounds)} a year` : null,
    ].filter(Boolean);
    const leaves = partial.includes(i) ? " (leaves out a withheld figure)" : "";
    return `Tenth ${i} (${tenthRange(i)}): ${parts.join(", ") || (held.includes(i) ? "withheld" : "not published")}${leaves}`;
  };

  return (
    <div className="position-hover" role="group" {...hover} aria-label="Hover or use the arrow keys for each tenth">
      <svg className="position-gains" width={width} height={height} aria-hidden="true">
        {gridTicks.map((tick) => (
          <g key={`g-${tick}`}>
            <line x1={left} x2={left + plotW} y1={y(tick)} y2={y(tick)} stroke={GRID_PROPS.stroke} />
            <text x={left - 6} y={y(tick)} dy="0.35em" textAnchor="end" {...TICK_STYLE}>
              {unit === "pct" ? `${tick < 0 ? "−" : ""}${Math.abs(Number(tick.toFixed(2)))}%` : poundsShort(tick)}
            </text>
          </g>
        ))}
        {values.map((v, i) => {
          const cx = left + slot * (i + 0.5);
          const missing = v === null;
          const withheld = held.includes(i + 1);
          const drawn = missing ? null : v * grow;
          const y0 = missing ? null : Math.min(y(drawn), zeroY);
          const h = missing ? null : Math.max(Math.abs(y(drawn) - zeroY), 0.5);
          // Your tenth's column and darker bar only while its key item is on
          const mine = i + 1 === decile && on("tenth");
          const hovered = cursor === i;
          return (
            <g key={i} data-tenth={i + 1}>
              {mine && <rect x={left + slot * i + 1} y={top} width={slot - 2} height={plotH} fill={CHART_COLOURS.highlightBand} />}
              {hovered && !mine && <rect x={left + slot * i + 1} y={top} width={slot - 2} height={plotH} fill={CHART_COLOURS.hover} />}
              {/* The figures are in the tooltip, on hover, tap or the arrow keys */}
              {on("bars") && !missing && (
                <rect x={cx - barW / 2} y={y0} width={barW} height={h} rx={2} fill={v >= 0 ? GAIN : LOSS} fillOpacity={mine || hovered ? 1 : UNSELECTED_OPACITY} />
              )}
              <text x={cx} y={top + plotH + 16} textAnchor="middle" fontSize={11} fontWeight={mine ? 700 : 400} fill={mine ? CHART_COLOURS.highlight : CHART_COLOURS.tick}>
                {i + 1}
                {partial.includes(i + 1) ? "*" : ""}
                {missing && !withheld ? " *" : ""}
                {missing && !withheld && <title>{tipText(i + 1)}</title>}
              </text>
              {/* A withheld tenth has no bar and says so, along its column (a
                  half-width card's columns are narrower than the word), so it
                  is never read as no change (the Autumn Budget's is blank) */}
              {withheld && (
                <text
                  x={cx}
                  y={heldY}
                  dy="0.35em"
                  textAnchor={heldAbove ? "start" : "end"}
                  transform={`rotate(-90 ${cx} ${heldY})`}
                  fontSize={11}
                  fontStyle="italic"
                  fill={CHART_COLOURS.tick}
                >
                  withheld
                </text>
              )}
            </g>
          );
        })}
        {/* Over your tenth's column, so the axis runs unbroken */}
        <line x1={left} x2={left + plotW} y1={zeroY} y2={zeroY} stroke={CHART_COLOURS.zeroLine} />
        <text x={left - 6} y={zeroY} dy="0.35em" textAnchor="end" {...TICK_STYLE}>
          {unit === "pct" ? "0%" : "£0"}
        </text>
        <text x={left} y={top + plotH + 34} fontSize={11} fill={CHART_COLOURS.tick}>
          Bottom 10%
        </text>
        <text x={left + plotW / 2} y={top + plotH + 34 + titleRow} textAnchor="middle" fontSize={11} fill={CHART_COLOURS.tick}>
          Tenths of people by income
        </text>
        <text x={left + plotW} y={top + plotH + 34} textAnchor="end" fontSize={11} fill={CHART_COLOURS.tick}>
          Top 10%
        </text>
        {decile && on("you") && (
          <g>
            <line
              x1={left + slot * (decile - 1) + 4}
              x2={left + slot * decile - 4}
              y1={y(own * grow)}
              y2={y(own * grow)}
              stroke={TEXT}
              strokeWidth={2.5}
            />
            {/* Its label beside the line's end, haloed; to its left near the
                right edge; "You" alone on a phone */}
            <Label
              x={decile >= 8 ? left + slot * (decile - 1) + 1 : left + slot * decile - 1}
              y={y(own * grow) + 4}
              anchor={decile >= 8 ? "end" : "start"}
              size={narrow ? 11 : 12}
            >
              {narrow ? "You" : `You ${fmt(own)}`}
            </Label>
          </g>
        )}
      </svg>
      {cursor !== null && (
        <PositionTip x={left + slot * (cursor + 0.5)} y={top + 4} width={width}>
          {tipText(cursor + 1)}
        </PositionTip>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* You vs others                                                       */
/* ------------------------------------------------------------------ */

const isNumber = (value) => typeof value === "number" && Number.isFinite(value);

/** A comparison row's figures in full, for its tooltip. */
const rowTip = (row) => {
  const parts = [
    isNumber(row.pct) ? `${signedPct(row.pct)} of net income` : null,
    isNumber(row.gbp) ? `${signedMoney(row.gbp)} a year` : null,
  ].filter(Boolean);
  return `${row.label}: ${parts.join(", ") || row.word}`;
};

function CompareView({ rows, unit, grow }) {
  const valueOf = (row) => (unit === "pct" ? row.pct : row.gbp);
  const max = Math.max(...rows.map(valueOf).filter(isNumber).map(Math.abs), 1e-9);
  return (
    <div className="position-compare" role="list">
      {rows.map((row) => {
        const v = valueOf(row);
        const missing = !isNumber(v);
        const share = missing ? 0 : (Math.abs(v) / max) * 100 * grow;
        const other = unit === "pct" ? row.gbp : row.pct;
        return (
          <Tip key={row.key} content={rowTip(row)}>
            <div className={`position-compare-row ${row.you ? "is-you" : ""}`.trim()} role="listitem" tabIndex={0}>
              <span className="position-compare-label">{row.label}</span>
              <span className="position-compare-track" aria-hidden="true">
                {!missing && <span className={`position-compare-bar ${v < 0 ? "is-loss" : "is-gain"}`} style={{ width: `${share}%` }} />}
              </span>
              <span className="position-compare-value">
                <strong>{missing ? row.word : unit === "pct" ? signedPct(v) : signedMoney(v)}</strong>
                {!missing && isNumber(other) && (
                  <span className="position-compare-other">{unit === "pct" ? signedMoney(other) : signedPct(other)}</span>
                )}
              </span>
            </div>
          </Tip>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rank: the same distribution as a cumulative curve                   */
/* ------------------------------------------------------------------ */

/**
 * The share of people with less income than each income, before or after,
 * on the same log income axis (and the same "You") as the spread: read up
 * from you to see how many have less.
 */
function RankView({ width, narrow, curves, position, side }) {
  const left = narrow ? 40 : 48;
  const right = 14;
  const plotW = Math.max(width - left - right, 80);
  const top = 26;
  const plotH = narrow ? 190 : 230;
  const height = top + plotH + 58;
  const t = useEased(side === "after" ? 1 : 0, { ms: 700 });
  // The same range as the spread: what both curves publish, and you
  const median = incomeAt(curves.before, 50) + (incomeAt(curves.after, 50) - incomeAt(curves.before, 50)) * t;
  const youIncome = position.incomeBefore + (position.incomeAfter - position.incomeBefore) * t;
  const { lo, span, x } = incomeAxis({ ...published(curves), youIncome, median, left, plotW });
  const y = (p) => top + plotH - (p / 100) * plotH;
  const points = curves.before.map((point) => {
    const after = incomeAt(curves.after, point.percentile);
    return { p: point.percentile, income: point.income + (after - point.income) * t };
  });
  const path = points.map((point, i) => `${i ? "L" : "M"}${x(point.income).toFixed(1)},${y(point.p).toFixed(1)}`).join("");
  const pos = side === "after" ? position.after : position.before;
  const youP = pos.percentile ?? (pos.below ? pos.edge ?? LOWEST_PERCENTILE : pos.edge ?? HIGHEST_PERCENTILE);
  const youX = x(youIncome);
  const onRight = youX > left + plotW * 0.6;
  const colour = side === "after" ? AFTER : BEFORE;
  const anchors = medianAnchors(median, x);
  // Hover: an income under the pointer, on the same log axis as the spread
  const incomeOf = (i) => Math.exp(Math.log(lo) + (span * (i + 0.5)) / STEPS);
  const [cursor, hover] = useCursor(STEPS, (px) => Math.min(STEPS - 1, Math.max(0, Math.floor(((px - left) / plotW) * STEPS))));
  const curve = side === "after" ? curves.after : curves.before;
  const tip = cursor === null ? null : spreadTip({ income: incomeOf(cursor), x, youIncome, curve, position, side, anchors });

  return (
    <div className="position-hover" role="group" {...hover} aria-label="Hover or use the arrow keys for each income">
      <svg className="position-rank" width={width} height={height} aria-hidden="true">
        <AxisTitle x={left} y={12} anchor="start">
          {narrow ? "People with less income" : "Share of people with less income, by income adjusted for household size"}
        </AxisTitle>
        {[0, 25, 50, 75, 100].map((p) => (
          <g key={p}>
            <line x1={left} x2={left + plotW} y1={y(p)} y2={y(p)} stroke={GRID_PROPS.stroke} />
            <text x={left - 6} y={y(p)} dy="0.35em" textAnchor="end" {...TICK_STYLE}>{`${p}%`}</text>
          </g>
        ))}
        <MedianTicks anchors={anchors} x={x} top={top} plotH={plotH} width={width} />
        <path d={path} fill="none" stroke={colour} strokeWidth={2.25} strokeDasharray={side === "after" ? undefined : BEFORE_DASH} />
        <AxisTitle x={left + plotW / 2} y={height - 4}>
          {axisText(side, narrow)}
        </AxisTitle>
        {/* You: across to the axis, up to the curve */}
        <line x1={youX} x2={youX} y1={y(0)} y2={y(youP)} stroke={TEXT} strokeWidth={1.75} />
        <line x1={left} x2={youX} y1={y(youP)} y2={y(youP)} stroke={TEXT} strokeWidth={1} strokeDasharray={REFERENCE_DASH} />
        <circle cx={youX} cy={y(youP)} r={6} fill={side === "after" ? AFTER : CHART_COLOURS.surface} stroke={side === "after" ? CHART_COLOURS.surface : BEFORE} strokeWidth={2.5} />
        {/* Short lines, so it fits a half-width card (three on a phone) */}
        {[`You: ${Math.round(youP)} in 100`, ...(narrow ? ["live in a household", "with a lower income"] : ["live in a lower-income household"])].map((line, i, lines) => (
          <Label
            key={line}
            x={youX + (onRight ? -8 : 8)}
            y={y(youP) - 10 - 16 * (lines.length - 1 - i)}
            anchor={onRight ? "end" : "start"}
            size={i === 0 ? 13 : 11.5}
            weight={i === 0 ? 600 : 500}
          >
            {line}
          </Label>
        ))}
        {tip && <line className="position-guide" x1={x(tip.income)} x2={x(tip.income)} y1={top} y2={y(0)} />}
      </svg>
      {tip && (
        <PositionTip x={x(tip.income)} y={top + 6} width={width}>
          {tip.text}
        </PositionTip>
      )}
    </div>
  );
}

/**
 * One line naming the policies behind your change, largest first (at most
 * two), from policyRows(...).rows; null with no split.
 */
export function changeFromLine(steps) {
  const moving = (steps ?? []).filter((step) => step.id !== "interaction" && Math.round(step.rounded ?? 0) !== 0);
  if (!moving.length) return null;
  const top = [...moving].sort((a, b) => Math.abs(b.rounded) - Math.abs(a.rounded)).slice(0, 2);
  // Each policy's short name exactly as published: no "the", no lower-casing
  const part = (step) => `${step.label ?? step.name} (${signedMoney(step.rounded)})`;
  if (top.length === 1) return `Largest effect: ${part(top[0])}.`;
  return `Largest effects: ${part(top[0])} and ${part(top[1])}.`;
}

/* ------------------------------------------------------------------ */
/* The cards                                                           */
/* ------------------------------------------------------------------ */

const SIDES = [
  { value: "before", label: "Current law" },
  { value: "after", label: "With the policies" },
];
const SHOW_AS = [
  { value: "spread", label: "Spread" },
  { value: "rank", label: "Rank" },
];
// The Autumn Budget's second choice adds the UK average household, which
// this analysis does not publish for Scotland
const COMPARE_BY = [
  { value: "tenths", label: "By income tenth" },
  { value: "like", label: "You, your tenth and the middle income" },
];
const UNIT_OPTIONS = [
  { value: "pct", label: "%" },
  { value: "gbp", label: "£" },
];
const TENTH_WORDS = ["", "Lowest", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Highest"];

/** A tenth in plain words: "Lowest tenth", "Third tenth", "Highest tenth". */
export const tenthName = (decile) => `${TENTH_WORDS[decile] ?? ordinal(decile)} tenth`;

const METHOD = { anchor: METHOD_ANCHORS.yourHousehold, label: "How the household calculation works" };

/** A card's plot, at the width its column gives it. */
function Measured({ narrow, children }) {
  const [ref, measured] = useElementWidth();
  const width = measured > 0 ? measured : narrow ? 326 : 520;
  return (
    <div ref={ref} className="chart-plot position-plot">
      {children(width)}
    </div>
  );
}

/** An exported image keys only what is drawn, naming the tenth in full. */
const asLegend = (chips, shown, decile) =>
  chips
    .filter((chip) => shown.includes(chip.key))
    .map((chip) => ({
      key: chip.key,
      label: chip.key === "tenth" ? `Your income tenth (${tenthName(decile).toLowerCase()})` : chip.label,
      color: chip.colour,
      type: chip.shape === "block" ? "rect" : "line",
      dash: chip.dash,
    }));

export const whereTitle = (yearLabel) => `Where your income sits, ${yearLabel}`;
export const compareTitle = (yearLabel) => `How your change compares, ${yearLabel}`;

/**
 * Where you sit among people in Scotland, before and after the policies, in
 * two cards side by side (stacked on a phone):
 *
 * - "Where your income sits": the distribution with you on it, as a spread
 *   (how many people at each income) or a rank (how many have less than
 *   each income), on the same log income axis, under current law or with
 *   the policies;
 * - "How your change compares": the average change in each tenth with yours
 *   marked, or you beside your tenth and the middle income.
 *
 * @param {Object} props
 * @param {Object} props.answer - answer.js's shape
 * @param {{curves, position}} props.place - incomePlace.js positionFor, ready
 * @param {Array<Object>} props.cells - results.json decile_impact
 * @param {string} props.yearLabel - "2027-28"
 * @param {Array<Object>|null} [props.policySteps] - policyRows(...).rows
 * @param {string} props.name - The downloads' file name stem
 */
export default function IncomePositionChart({ answer, place, cells, yearLabel, policySteps = null, name }) {
  const narrow = useNarrowViewport();
  const whereRef = useRef(null);
  const compareRef = useRef(null);
  const [side, setSide] = useState("after");
  const [showAs, setShowAs] = useState("spread");
  const [compareBy, setCompareBy] = useState("tenths");
  const [unit, setUnit] = useState("pct");
  // Which key items each card draws (its chips under the plot), all at first
  const [whereShown, setWhereShown] = useState(WHERE_KEYS);
  const [gainsShown, setGainsShown] = useState(GAINS_KEYS);
  // Bars grow from zero each time their view opens
  const grow = useEased(1, { key: compareBy, from: 0 });
  const { curves, position } = place;
  const { net, included, year } = answer;
  const percents = useMemo(() => tenthTotals(cells, included, year, "pct_change"), [cells, included, year]);
  const averages = useMemo(() => tenthTotals(cells, included, year, "avg_change_gbp"), [cells, included, year]);
  // The tenths with no figure at all, and those whose total leaves a withheld figure out
  const held = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((t) => percents?.[t] === null || averages?.[t] === null);
  const leftOut = useMemo(() => tenthsLeftOut(cells, included, year), [cells, included, year]);
  const partial = [...new Set(leftOut.flatMap(({ tenths }) => tenths))];
  const catalogue = useMeasureCatalogue();
  const nameOf = (id) => {
    const measure = catalogue?.byId?.get(id);
    return measure ? shortNameOf(measure) : (answer.byPolicy?.measures.find((m) => m.id === id)?.name ?? id);
  };
  const leftOutText = leftOut.map(({ id, tenths }) => `${nameOf(id)} in ${tenths.length === 1 ? "tenth" : "tenths"} ${decileList(tenths)}`).join("; ");

  const ownChange = net.change;
  const ownPct = net.before > 0 ? (ownChange / net.before) * 100 : 0;
  const text = positionSummary(position, ownChange, net.before, side);
  const textLine = `${text.headline}. ${text.chips.map((c) => `${c.label}: ${c.value}.`).join(" ")}`;
  // Your tenth, ranked before the policies, as the population charts rank
  // them (the bars are each tenth's change, which has no before or after)
  const decile = decileOf(position.before) ?? decileOf(position.after);
  const tenthWord = TENTH_WORDS[decile]?.toLowerCase() ?? ordinal(decile);
  const medianBefore = incomeAt(curves.before, 50);
  const medianChange = incomeAt(curves.after, 50) - medianBefore;
  const compareRows = [
    { key: "you", label: "Your household", gbp: ownChange, pct: ownPct, you: true },
    {
      key: "tenth",
      label: `Average in your tenth (the ${tenthWord}${partial.includes(decile) ? "; figures shown" : ""})`,
      gbp: averages?.[decile] ?? null,
      pct: percents?.[decile] ?? null,
      word: held.includes(decile) ? "withheld" : "Not published",
    },
    { key: "median", label: "Middle income in Scotland, adjusted for household size", gbp: medianChange, pct: (medianChange / medianBefore) * 100 },
  ];

  // The policies behind your change, from the split by policy already on
  // the page: "Largest effects: Council tax freeze (+£62) and Starter and
  // basic rate thresholds raised (+£38)."
  const policyLine = changeFromLine(policySteps);

  const whereCsv = () => {
    if (showAs === "rank") {
      return buildChartCsv({
        title: `Income distribution in Scotland by percentile under current law and with the policies, ${yearLabel}`,
        units: "£ a year, income adjusted for household size (modified OECD scale)",
        columns: [
          { key: "percentile", label: "Percentile", decimals: 0 },
          { key: "before", label: "Current law (£)", decimals: 0 },
          { key: "after", label: "With the policies (£)", decimals: 0 },
        ],
        rows: curves.before.map((point) => ({ percentile: point.percentile, before: point.income, after: incomeAt(curves.after, point.percentile) })),
      });
    }
    const { lowest, highest } = published(curves);
    const edges = logEdges(lowest, highest, 36);
    const b = bandShares(curves.before, edges);
    const a = bandShares(curves.after, edges);
    return buildChartCsv({
      title: `Income distribution in Scotland under current law and with the policies, ${yearLabel}`,
      units: "% of people in each income band; income in £ a year adjusted for household size (modified OECD scale)",
      columns: [
        { key: "from", label: "Income from (£)", decimals: 0 },
        { key: "to", label: "Income to (£)", decimals: 0 },
        { key: "before", label: "Share of people, current law (%)", decimals: 2 },
        { key: "after", label: "Share of people, with the policies (%)", decimals: 2 },
      ],
      rows: b.map((s, i) => ({ from: edges[i], to: edges[i + 1], before: s * 100, after: a[i] * 100 })),
      notes: [
        `Your household: ${money(position.incomeBefore)} before (${describePosition(position.before)}), ${money(position.incomeAfter)} after (${describePosition(position.after)}), adjusted for household size`,
        "A percentile that rests on too few survey households is left out",
      ],
    });
  };
  const cellText = (totals, tenth) => (totals?.[tenth] === null ? "withheld" : totals?.[tenth]);
  const compareCsv = () =>
    compareBy === "tenths"
      ? buildChartCsv({
          title: `Average change by tenth of people in Scotland by income, ${yearLabel}`,
          units: "% of net income and £ a year per household",
          columns: [
            { key: "tenth", label: "Tenth (1 = bottom 10%)", decimals: 0 },
            { key: "pct", label: "Average change (% of net income)", decimals: 3 },
            { key: "gbp", label: "Average change (£ a year)", decimals: 2 },
          ],
          rows: Array.from({ length: 10 }, (_, i) => ({ tenth: i + 1, pct: cellText(percents, i + 1), gbp: cellText(averages, i + 1) })),
          notes: [
            `Your household: tenth ${decile}, ${signedPct(ownPct)}, ${signedMoney(ownChange)} a year`,
            leftOutText && `Withheld, so left out of the average: ${leftOutText}`,
          ].filter(Boolean),
        })
      : buildChartCsv({
          title: `You, your tenth and the middle income in Scotland, ${yearLabel}`,
          units: "£ a year and % of net income",
          columns: [
            { key: "label", label: "Who" },
            { key: "gbp", label: "Change (£ a year)", decimals: 2 },
            { key: "pct", label: "Change (% of net income)", decimals: 3 },
          ],
          rows: compareRows.map((row) => ({ ...row, gbp: row.gbp ?? row.word, pct: row.pct ?? row.word })),
        });

  const whereName = whereTitle(yearLabel);
  const compareName = compareTitle(yearLabel);
  const youPlace = side === "after" ? position.after : position.before;
  const whereAlt =
    showAs === "rank"
      ? `The share of people in Scotland with less income than each income ${side === "after" ? "with the policies" : "under current law"}, on a log scale: ${describePosition(youPlace)} for you.`
      : `The income distribution in Scotland ${side === "after" ? "with the policies" : "under current law"}, on a log scale, with you at ${describePosition(youPlace)} and in the ${tenthName(decile).toLowerCase()}.`;
  const tenthText = (tenth) => {
    const value = unit === "pct" ? percents?.[tenth] : averages?.[tenth];
    if (held.includes(tenth)) return "withheld";
    if (!isNumber(value)) return "n/a";
    return unit === "pct" ? signedPct(value) : signedMoney(value);
  };
  const compareAlt =
    compareBy === "tenths"
      ? `Average change by tenth of people by income, ${unit === "pct" ? "% of net income" : "£ a year"}: ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
          .map((t) => `${t}: ${tenthText(t)}`)
          .join(", ")}. You, in the ${tenthName(decile).toLowerCase()}: ${unit === "pct" ? signedPct(ownPct) : signedMoney(ownChange)}.`
      : compareRows
          .map((r) => `${r.label}: ${isNumber(r.gbp) ? signedMoney(r.gbp) : r.word}${isNumber(r.pct) ? ` (${signedPct(r.pct)})` : ""}`)
          .join("; ");

  // The Spread view's key: your tenth's band, the curve, you, the dashed
  // median lines (Rank draws no band and labels its own lines). Each is a
  // chip (SeriesToggle) that shows or hides it, as the other cards' keys.
  const whereChips =
    showAs === "rank"
      ? []
      : [
          ...(decile ? [{ key: "tenth", label: "Your income tenth", short: "Your tenth", colour: CHART_COLOURS.tenthBand, shape: "block" }] : []),
          { key: "curve", label: "Share of people at each income", short: "People at each income", colour: side === "after" ? AFTER : BEFORE, dash: side === "after" ? undefined : BEFORE_DASH },
          { key: "you", label: "You", colour: TEXT },
          { key: "median", label: "Median and its half/double", short: "Median, half, double", colour: CHART_COLOURS.reference, dash: REFERENCE_DASH },
        ];
  // The tenths view's key: your tenth (its column and darker bar), the
  // bars, and your change's marker
  const gainsChips =
    compareBy === "tenths" && (percents || averages)
      ? [
          ...(decile ? [{ key: "tenth", label: "Your income tenth", short: "Your tenth", colour: CHART_COLOURS.highlight, shape: "block" }] : []),
          { key: "bars", label: "Change for each tenth", short: "Each tenth", colour: GAIN, shape: "block" },
          ...(decile ? [{ key: "you", label: "You", colour: TEXT }] : []),
        ]
      : [];

  const exportOptions = (cardTitle, svgSelector, legendItems = []) => ({
    title: cardTitle,
    description: textLine,
    legendItems,
    logo: CHART_LOGO,
    svgSelector,
    reservedLegendHeight: 0,
  });

  return (
    <div className="charts-grid position-pair">
      <div className="card single-year-card position-card" data-view={showAs} data-testid="position-where">
        <div className="chart-header">
          <div>
            <h3>
              <TitleIcon name="users" />
              <span className="title-text">{whereName}</span>
            </h3>
            <p className="chart-description">
              {showAs === "rank"
                ? "The share of people in Scotland living in a household with a lower income than each point (adjusted for household size), and where yours falls."
                : "How many people in Scotland live at each household income (adjusted for household size), and where yours falls."}
            </p>
          </div>
          <ChartDownloadMenu
            download={{
              chartRef: whereRef,
              name: `${name}-income-position-${showAs}-${yearLabel}`,
              exportOptions: exportOptions(whereName, `svg.position-${showAs === "rank" ? "rank" : "where"}`, asLegend(whereChips, whereShown, decile)),
              csv: whereCsv,
            }}
            chartTitle={whereName}
          />
        </div>
        <div className="chart-controls position-segment">
          {/* Every choice in the Options pill */}
          <ControlBar
            name={whereName}
            options={[
              { label: "Income", value: side, onChange: setSide, options: SIDES },
              { label: "Show as", value: showAs, onChange: setShowAs, options: SHOW_AS },
            ]}
          />
        </div>
        <Measured narrow={narrow}>
          {(width) => (
            <div ref={whereRef} role="img" aria-label={whereAlt}>
              {showAs === "rank" ? (
                <RankView width={width} narrow={narrow} curves={curves} position={position} side={side} />
              ) : (
                <WhereView width={width} narrow={narrow} curves={curves} position={position} side={side} decile={decile} shown={whereShown} />
              )}
            </div>
          )}
        </Measured>
        {whereChips.length > 0 && (
          <div className="single-year-legend chart-legend">
            <SeriesToggle lead="Show:" label="Key" series={whereChips} shown={whereShown} onChange={setWhereShown} narrow={narrow} />
          </div>
        )}
        <div className="chart-footer">
          <ChartMoreInfo
            year={year}
            info={{
              how: [
                `We divide your household's net income by ${position.factor.toFixed(2)} for its size, and adjust everyone's the same way (the modified OECD scale, before housing costs).`,
                "Spread shows how many people have each household income; Rank shows how many have a lower one than each. Both are the same distribution, on the same axis.",
                "Your percentile ranks your income against everyone's in Scotland under the same policies: both under current law, or both with the policies.",
              ],
              caveats: [
                "Where the changes are small next to incomes, the curve barely moves between Current law and With the policies.",
                "A percentile that rests on too few survey households is left out, and the curve joins the ones either side.",
              ],
              method: METHOD,
            }}
          />
        </div>
      </div>

      <div className="card single-year-card position-card" data-view={compareBy} data-testid="position-compare">
        <div className="chart-header">
          <div>
            <h3>
              <TitleIcon name="bars" />
              <span className="title-text">{compareName}</span>
            </h3>
            <p className="chart-description">
              {compareBy === "tenths"
                ? `Average change in net income, ${unit === "pct" ? "as a % of income" : "in £ a year"}, for each tenth of people in Scotland by income; you're in the ${tenthWord} (${unit === "pct" ? signedPct(ownPct) : signedMoney(ownChange)}).`
                : "Your change next to the average for your tenth and the middle income in Scotland."}
              {compareBy === "like" && policyLine ? ` ${policyLine}` : ""}
            </p>
          </div>
          <ChartDownloadMenu
            download={{
              chartRef: compareRef,
              name: `${name}-income-position-${compareBy}-${yearLabel}`,
              exportOptions: exportOptions(compareName, "svg.position-gains", asLegend(gainsChips, gainsShown, decile)),
              csv: compareCsv,
            }}
            chartTitle={compareName}
          />
        </div>
        <div className="chart-controls position-segment">
          <ControlBar
            name={compareName}
            options={[
              { label: "Compare", value: compareBy, onChange: setCompareBy, options: COMPARE_BY },
              { label: "Units", value: unit, onChange: setUnit, options: UNIT_OPTIONS },
            ]}
          />
        </div>
        <Measured narrow={narrow}>
          {(width) => (
            <>
              <div ref={compareRef} role="img" aria-label={compareAlt}>
                {compareBy === "tenths" ? (
                  percents || averages ? (
                    <GainsView width={width} narrow={narrow} unit={unit} percents={percents} averages={averages} held={held} partial={partial} decile={decile} ownPct={ownPct} ownChange={ownChange} grow={grow} shown={gainsShown} />
                  ) : (
                    <p className="single-year-quiet">The changes by tenth are not available for this year.</p>
                  )
                ) : (
                  <CompareView rows={compareRows} unit={unit} grow={grow} />
                )}
              </div>
              {compareBy === "tenths" && held.length > 0 && (
                <div data-testid="tenths-withheld">
                  <Note>
                    Withheld: {held.length === 1 ? "tenth" : "tenths"} {decileList(held)}. Every policy&apos;s figure there rests on too few survey
                    households, so the tenth has no bar (<MethodLink anchor={METHOD_ANCHORS.disclosure}>disclosure</MethodLink>).
                  </Note>
                </div>
              )}
              {compareBy === "tenths" && leftOut.length > 0 && (
                <div data-testid="tenths-left-out">
                  <Note>
                    Withheld, so left out of the bar (marked *): {leftOutText}. {leftOut.length === 1 && leftOut[0].tenths.length === 1 ? "It rests" : "Each rests"} on too
                    few survey households (<MethodLink anchor={METHOD_ANCHORS.disclosure}>disclosure</MethodLink>).
                  </Note>
                </div>
              )}
            </>
          )}
        </Measured>
        {gainsChips.length > 0 && (
          <div className="single-year-legend chart-legend">
            <SeriesToggle lead="Show:" label="Key" series={gainsChips} shown={gainsShown} onChange={setGainsShown} narrow={narrow} />
          </div>
        )}
        <div className="chart-footer">
          <ChartMoreInfo
            year={year}
            info={{
              how: [
                "Tenths rank people in Scotland by household income under current law, adjusted for household size. Each bar is the average change in that tenth: each policy's own change there, added up.",
              ],
              definitions: [{ ref: "ownRuns" }, { ref: "withheld" }],
              caveats: ["The bars add up policies run one at a time, so they leave out how the policies interact. Your change has them all together."],
              method: METHOD,
            }}
          />
        </div>
      </div>
    </div>
  );
}
