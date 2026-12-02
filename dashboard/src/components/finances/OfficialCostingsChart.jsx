import { useState } from "react";
import { approxTextWidth, CHART_COLOURS, fitTicks, ROW_RADIUS, TICK_STYLE, tickTextWidth, useNarrowViewport } from "../../utils/chartTheme";
import { CHART_LOGO } from "../../utils/chartLogo";
import useElementWidth from "../../hooks/useElementWidth";
import { SVG_LABEL_INDENT, SvgMeasureLabel } from "../MeasureRowLabel";
import { FloatingTooltip, TooltipRows, useFloatingTooltip } from "./FloatingTooltip";
import { formatBn, formatDifference, pctOfOfficial, rowDecimals, shownDifference, MIN_PCT_BASE } from "./officialCostings";
import { formatMillionsTick } from "./moneyFormat";
import { WITHHELD } from "./revenueData";
import "./OfficialCostingsChart.css";

/**
 * Our estimates beside the Scottish Fiscal Commission's costings for one
 * year, as the Autumn Budget 2026 dashboard's dumbbell chart
 * (OBRDumbbellChart.jsx, less its third mark for the official costing's
 * basis): one row per policy, a solid teal dot for ours, a hollow grey ring
 * for the official costing, a neutral line between them, and the
 * difference (ours minus official) at the right. Every second row sits on
 * a faint band; the hovered, focused or selected row's band is stronger.
 * Scale "bn" plots the amounts (held in £bn, axis in £ million); "pct" plots ours as a % of the official costing.
 *
 * A withheld estimate of ours has no dot and reads "Ours withheld", and
 * its difference reads "withheld": it is never differenced.
 *
 * `rows`: officialCostings.js comparisonRows().
 */

export const PE_COLOUR = CHART_COLOURS.gain;
export const OFFICIAL_COLOUR = CHART_COLOURS.obr;
// The line between the two marks: neutral, it carries no judgement
const GAP_COLOUR = CHART_COLOURS.axis;
const PE_LABEL_COLOUR = CHART_COLOURS.gainText;
const OFFICIAL_LABEL_COLOUR = CHART_COLOURS.obrText;
// Grey text on a hovered or selected row's band: gray-600, as gray-500 there is under 4.5:1
const OFFICIAL_LABEL_ON_BAND = CHART_COLOURS.axisTitle;
const PE_RADIUS = 5;
const OFFICIAL_RADIUS = 8;
const BAND_PAD = 8;
const MINUS = "−";
const isValue = (value) => typeof value === "number" && Number.isFinite(value);

const halo = (background) => ({ stroke: background, strokeWidth: 4, strokeLinejoin: "round", paintOrder: "stroke" });

function formatTick(value, scale) {
  const rounded = Math.round(value * 1000) / 1000;
  if (scale === "pct") return `${rounded < 0 ? MINUS : ""}${Math.abs(rounded)}%`;
  return formatMillionsTick(value);
}

/** Ticks with a 1/2/5 step, always including zero. */
function niceScale(lo, hi, targetTicks) {
  const span = Math.max(hi - lo, 0.01);
  const raw = span / Math.max(targetTicks - 1, 1);
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= raw) ?? 10 * magnitude;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let t = min; t <= max + step / 1e6; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
  return { min, max, ticks };
}

/** The chart's legend entries, for the image downloads too. */
export function dumbbellLegendItems(kind) {
  return [
    { color: PE_COLOUR, label: "Ours (static)", type: "dot" },
    { color: OFFICIAL_COLOUR, label: kind ? `Official costing (${kind})` : "Official costing", type: "ring" },
  ];
}

/**
 * A policy's name cut to `room` px with an ellipsis: on a phone the name
 * shares its line with the difference. The row's label, its tooltip and the
 * table keep the whole name.
 */
export function fitName(name, room, fontSize, measure = tickTextWidth) {
  if (measure(name, fontSize) <= room) return name;
  let cut = name;
  while (cut.length > 1 && measure(`${cut.trimEnd()}…`, fontSize) > room) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** A row's spoken summary. */
function summary(row, decimals) {
  const ours = row.peWithheld ? WITHHELD : isValue(row.pe) ? formatBn(row.pe, decimals) : "no estimate";
  const official = isValue(row.official) ? formatBn(row.official, decimals) : "none";
  const after = isValue(row.afterBehaviour) ? `, ${formatBn(row.afterBehaviour, decimals)} after behaviour` : "";
  return `${row.name}: ours ${ours}, official ${official}${after}`;
}

export default function OfficialCostingsChart({ rows, yearLabel, kind = null, scale = "bn", chartRef, tooltipKey, selectedId = null, onSelect, showLogo = true }) {
  const [wrapperRef, measuredWidth] = useElementWidth();
  const narrow = useNarrowViewport();
  const width = measuredWidth > 0 ? measuredWidth : narrow ? 358 : 800;
  const { tip, handlers } = useFloatingTooltip(wrapperRef, `${tooltipKey}-${scale}`);
  const [active, setActive] = useState(null);
  const rowHandlers = (id, content) => {
    const base = handlers(id, content);
    return {
      ...base,
      onMouseEnter: (event) => {
        setActive(id);
        base.onMouseEnter(event);
      },
      onMouseLeave: () => {
        setActive(null);
        base.onMouseLeave();
      },
      onFocus: (event) => {
        setActive(id);
        onSelect?.(id);
        base.onFocus(event);
      },
      onClick: () => onSelect?.(id),
      onKeyDown: (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onSelect?.(id);
          return;
        }
        if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
        event.preventDefault();
        const all = [...(event.currentTarget.ownerSVGElement?.querySelectorAll(".obr-dumbbell-row") ?? [])];
        all[all.indexOf(event.currentTarget) + (event.key === "ArrowDown" ? 1 : -1)]?.focus();
      },
      onBlur: () => {
        setActive(null);
        base.onBlur();
      },
    };
  };
  const rowBackground = (row, index) =>
    selectedId === row.id
      ? CHART_COLOURS.highlightBand
      : active === row.id
        ? CHART_COLOURS.hover
        : index % 2 === 0
          ? CHART_COLOURS.rowBand
          : CHART_COLOURS.surface;
  const pct = scale === "pct";

  const plotted = rows.map((row) => {
    if (!pct) return { ...row, xPe: row.pe, xOfficial: row.official, extent: [row.pe, row.official].filter(isValue) };
    const share = pctOfOfficial(row.pe, row.official);
    const noBase = isValue(row.official) && Math.abs(row.official) < MIN_PCT_BASE;
    return { ...row, noBase, xPe: share, xOfficial: share === null ? null : 100, extent: share === null ? [] : [share, 100] };
  });
  const hasData = rows.some((row) => row.pe !== null || row.official !== null);

  const fontSize = narrow ? 12 : 13;
  const labelGap = OFFICIAL_RADIUS + 5;
  const labelRoom = narrow ? 54 : 62;
  const chevron = onSelect && !narrow ? 14 : 0;
  const diffWidth = narrow ? 0 : 84 + BAND_PAD + chevron;
  const nameWidth = narrow
    ? 0
    : Math.min(Math.max(...rows.map((row) => approxTextWidth(row.name, fontSize)), 80) + 16 + BAND_PAD + SVG_LABEL_INDENT.full, width * 0.38);
  const rowHeight = narrow ? 50 : 36;
  const top = 24;
  const axisHeight = 26;
  const height = top + rows.length * rowHeight + axisHeight;
  const plotLeft = nameWidth + labelRoom;
  const plotRight = Math.max(width - diffWidth - labelRoom, plotLeft + 40);
  const values = plotted.flatMap((row) => row.extent);
  const roundAxis = niceScale(pct ? Math.min(100, ...values) : Math.min(0, ...values), Math.max(pct ? 100 : 0, ...values), narrow ? 4 : 6);
  const axis = {
    ...roundAxis,
    ticks: fitTicks(roundAxis.ticks, [roundAxis.min, roundAxis.max], plotRight - plotLeft, (tick) => formatTick(tick, scale), {
      fontSize: narrow ? 11 : TICK_STYLE.fontSize,
      keep: pct ? 100 : 0,
    }),
  };
  const x = (value) => plotLeft + ((value - axis.min) / (axis.max - axis.min || 1)) * (plotRight - plotLeft);
  const dotY = (index) => top + index * rowHeight + (narrow ? 35 : rowHeight / 2);
  const backing = (left, cy, w, background) => <rect x={left - 2} y={cy - 8} width={w + 4} height={16} fill={background} />;
  const fits = (text, side, cx) => {
    const w = approxTextWidth(text, 12);
    return side === "left" ? cx - labelGap - w >= nameWidth : cx + labelGap + w <= width - diffWidth;
  };
  const valueLabel = (text, side, cx, cy, colour, key, background) => {
    if (!fits(text, side, cx)) return null;
    const w = approxTextWidth(text, 12);
    const tx = side === "left" ? cx - labelGap : cx + labelGap;
    return (
      <g key={key} className="obr-dumbbell-move" style={{ transform: `translate(${tx}px, ${cy}px)` }}>
        {backing(side === "left" ? -w : 0, 0, w, background)}
        <text
          className="obr-dumbbell-value"
          x={0}
          y={0}
          dy="0.35em"
          {...halo(background)}
          textAnchor={side === "left" ? "end" : "start"}
          fill={colour}
          fontSize={12}
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {text}
        </text>
      </g>
    );
  };
  const missingLabel = (text, side, cx, cy, key, colour = OFFICIAL_LABEL_COLOUR) => (
    <text
      key={key}
      className="obr-dumbbell-missing"
      x={side === "left" ? cx - labelGap : cx + labelGap}
      y={cy}
      dy="0.35em"
      textAnchor={side === "left" ? "end" : "start"}
      fill={colour}
      fontSize={12}
      fontStyle="italic"
    >
      {text}
    </text>
  );

  const renderRow = (row, index) => {
    const cy = dotY(index);
    const nameY = narrow ? top + index * rowHeight + 14 : cy;
    const parts = [];
    const pePart = isValue(row.xPe);
    const officialPart = isValue(row.xOfficial);
    const decimals = rowDecimals(row.pe, row.official);
    const difference = shownDifference(row.pe, row.official, decimals);
    const background = rowBackground(row, index);
    const greyText = background === CHART_COLOURS.hover || background === CHART_COLOURS.highlightBand ? OFFICIAL_LABEL_ON_BAND : OFFICIAL_LABEL_COLOUR;
    const bn = (value) => formatBn(value, decimals);
    const differenceText = row.peWithheld ? WITHHELD : difference === null ? "—" : formatDifference(difference, decimals);
    const centre = (plotLeft + plotRight) / 2;
    // On a phone the name and the difference share a line: the name gives way
    const nameText = narrow
      ? fitName(row.name, width - 2 * BAND_PAD - SVG_LABEL_INDENT.full - chevron - tickTextWidth(differenceText, 12) - 12, fontSize)
      : row.name;

    if (pePart && officialPart) {
      const xPe = x(row.xPe);
      const xOfficial = x(row.xOfficial);
      parts.push(
        <line
          key="gap"
          className="obr-dumbbell-gap obr-dumbbell-move"
          x1={0}
          x2={1}
          y1={0}
          y2={0}
          style={{ transform: `translate(${Math.min(xPe, xOfficial)}px, ${cy}px) scaleX(${Math.max(Math.abs(xOfficial - xPe), 0.001)})` }}
          vectorEffect="non-scaling-stroke"
          stroke={GAP_COLOUR}
          strokeWidth={3}
          strokeLinecap="round"
        />,
      );
      const peLeft = row.xPe < row.xOfficial || (row.xPe === row.xOfficial && row.xPe < 0);
      if (difference === 0) {
        const text = `${formatBn(row.pe)}, same`;
        // Each side tested at the dot its label starts from, as valueLabel draws it
        const from = (side) => (side === "left" ? Math.min(xPe, xOfficial) : Math.max(xPe, xOfficial));
        const outer = row.xPe < 0 ? "left" : "right";
        const side = fits(text, outer, from(outer)) ? outer : outer === "left" ? "right" : "left";
        parts.push(valueLabel(text, side, from(side), cy, CHART_COLOURS.zeroLine, "same", background));
      } else {
        parts.push(
          valueLabel(bn(row.pe), peLeft ? "left" : "right", xPe, cy, PE_LABEL_COLOUR, "pe-label", background),
          valueLabel(bn(row.official), peLeft ? "right" : "left", xOfficial, cy, greyText, "official-label", background),
        );
      }
    } else if (pct && row.noBase) {
      parts.push(missingLabel(`Official costing ${formatBn(row.official)}: no % to show`, "right", plotLeft - labelGap, cy, "missing", greyText));
    } else if (pePart || officialPart) {
      const value = pePart ? row.xPe : row.xOfficial;
      const cx = x(value);
      const valueText = formatBn(pePart ? row.pe : row.official);
      const missingText = pePart ? "Not in the official costings" : row.peWithheld ? "Ours withheld" : "No estimate of ours";
      let labelSide = cx > centre ? "left" : "right";
      let otherSide = labelSide === "left" ? "right" : "left";
      const room = (side, text) =>
        side === "right" ? cx + labelGap + approxTextWidth(text, 12) <= width - BAND_PAD - diffWidth : cx - labelGap - approxTextWidth(text, 12) >= 0;
      if (!room(otherSide, missingText) && room(labelSide, missingText) && room(otherSide, valueText)) [labelSide, otherSide] = [otherSide, labelSide];
      parts.push(
        valueLabel(valueText, labelSide, cx, cy, pePart ? PE_LABEL_COLOUR : greyText, "label", background),
        missingLabel(missingText, otherSide, cx + (otherSide === "right" ? 2 : -2), cy, "missing", greyText),
      );
    } else {
      parts.push(missingLabel(row.peWithheld ? "Ours withheld" : "No figures", "right", plotLeft - labelGap, cy, "missing", greyText));
    }

    if (officialPart) parts.push(<circle key="official-backing" className="obr-dumbbell-dot-move" cx={x(row.xOfficial)} cy={cy} r={OFFICIAL_RADIUS} fill={background} />);
    if (pePart) parts.push(<circle key="pe" className="obr-dumbbell-dot pe obr-dumbbell-dot-move" cx={x(row.xPe)} cy={cy} r={PE_RADIUS} fill={PE_COLOUR} />);
    if (officialPart) {
      parts.push(
        <circle
          key="official"
          className="obr-dumbbell-dot obr obr-dumbbell-dot-move"
          cx={x(row.xOfficial)}
          cy={cy}
          r={OFFICIAL_RADIUS - 1}
          fill="none"
          stroke={OFFICIAL_COLOUR}
          strokeWidth={2}
        />,
      );
    }

    const share = pctOfOfficial(row.pe, row.official);
    const tooltip = (
      <TooltipRows
        label={`${row.name}, ${yearLabel}`}
        note={onSelect ? "Click for the detail" : undefined}
        rows={[
          { key: "pe", name: "Ours (static)", text: row.peWithheld ? WITHHELD : isValue(row.pe) ? bn(row.pe) : "No estimate", color: PE_COLOUR },
          {
            key: "official",
            name: kind ? `Official costing (${kind})` : "Official costing",
            text: isValue(row.official) ? bn(row.official) : "Not in the official costings",
            color: OFFICIAL_COLOUR,
          },
          // Beside the comparison, not drawn: no swatch
          ...(isValue(row.afterBehaviour)
            ? [{ key: "after", name: "Official, after behaviour", text: bn(row.afterBehaviour), color: "transparent" }]
            : []),
          ...(row.peWithheld
            ? [{ key: "difference", name: "Difference (ours − official)", text: WITHHELD, color: GAP_COLOUR }]
            : difference !== null
              ? [{ key: "difference", name: "Difference (ours − official)", text: formatDifference(difference, decimals), color: GAP_COLOUR }]
              : []),
          ...(share !== null ? [{ key: "share", name: "Ours as % of official", text: `${Math.round(share)}%`, color: GAP_COLOUR }] : []),
        ]}
      />
    );
    return (
      <g
        key={row.id}
        className={`obr-dumbbell-row has-tooltip${active === row.id ? " is-active" : ""}${selectedId === row.id ? " is-selected" : ""}`}
        data-policy={row.id}
        tabIndex={0}
        role="button"
        aria-pressed={selectedId === row.id}
        aria-label={`${summary(row, decimals)}, ${yearLabel}`}
        {...rowHandlers(row.id, tooltip)}
      >
        <rect className="obr-dumbbell-hit" x={1} y={top + index * rowHeight + 1} width={width - 2} height={rowHeight - 2} rx={ROW_RADIUS} fill="transparent" />
        {narrow && backing(BAND_PAD, nameY, tickTextWidth(nameText, fontSize) + SVG_LABEL_INDENT.full, background)}
        <g className="obr-dumbbell-name">
          <SvgMeasureLabel
            measure={row.measure ?? { id: row.id, name: row.name }}
            name={nameText}
            x={BAND_PAD}
            y={nameY}
            fontSize={fontSize}
            textProps={halo(background)}
            nameColour={CHART_COLOURS.zeroLine}
            captionColour={TICK_STYLE.fill}
          />
        </g>
        {parts}
        {narrow && backing(width - BAND_PAD - chevron - approxTextWidth(differenceText, 12) - 2, nameY, approxTextWidth(differenceText, 12) + 2, background)}
        {chevron > 0 && (
          <text
            className={`obr-dumbbell-chevron${selectedId === row.id ? " is-selected" : ""}`}
            x={width - BAND_PAD - 3}
            y={narrow ? nameY : cy}
            dy="0.35em"
            textAnchor="middle"
            fill={selectedId === row.id ? PE_COLOUR : TICK_STYLE.fill}
            fontSize={16}
            fontWeight={selectedId === row.id ? 700 : 400}
            aria-hidden="true"
            data-export="skip"
          >
            ›
          </text>
        )}
        <text
          className={`obr-dumbbell-difference${row.peWithheld ? " withheld" : ""}`}
          x={width - BAND_PAD - chevron}
          y={narrow ? nameY : cy}
          dy="0.35em"
          textAnchor="end"
          fill={CHART_COLOURS.text}
          fontSize={12}
          fontStyle={row.peWithheld ? "italic" : undefined}
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {differenceText}
        </text>
      </g>
    );
  };

  const plotBottom = top + rows.length * rowHeight;

  return (
    <div className="obr-dumbbell" data-testid="official-chart">
      <div ref={wrapperRef} className="obr-dumbbell-plot" style={{ position: "relative" }}>
        {hasData ? (
          <div ref={chartRef}>
            <svg
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              // A group, not an image: its rows are buttons a screen reader must reach
              role="group"
              aria-label={`${rows.map((row) => summary(row, rowDecimals(row.pe, row.official))).join("; ")}.`}
              style={{ fontFamily: "inherit", display: "block" }}
            >
              <text className="obr-dumbbell-column-head" x={width - BAND_PAD - chevron} y={10} textAnchor="end" fill={TICK_STYLE.fill} fontSize={11}>
                Difference
              </text>
              {onSelect && (
                <text className="obr-dumbbell-hint" data-export="skip" x={BAND_PAD} y={10} fill={TICK_STYLE.fill} fontSize={11}>
                  Select a policy for the detail
                </text>
              )}
              {pct && (
                <text x={x(100)} y={10} textAnchor="middle" fill={TICK_STYLE.fill} fontSize={11}>
                  Official costing = 100%
                </text>
              )}
              <g className="obr-dumbbell-bands" aria-hidden="true">
                {plotted.map((row, index) => {
                  const selected = selectedId === row.id;
                  return (
                    <rect
                      key={row.id}
                      className={`obr-dumbbell-band${active === row.id || selected ? " is-active" : ""}${selected ? " is-selected" : ""}`}
                      x={0}
                      y={top + index * rowHeight + 1}
                      width={width}
                      height={rowHeight - 2}
                      rx={ROW_RADIUS}
                      fill={rowBackground(row, index)}
                    />
                  );
                })}
                {(() => {
                  const index = plotted.findIndex((row) => row.id === selectedId);
                  return index < 0 ? null : (
                    <rect
                      className="obr-dumbbell-accent"
                      data-export="skip"
                      x={0}
                      y={0}
                      width={3}
                      height={rowHeight - 2}
                      fill={PE_COLOUR}
                      style={{ transform: `translateY(${top + index * rowHeight + 1}px)` }}
                    />
                  );
                })()}
              </g>
              {axis.ticks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={x(tick)}
                    x2={x(tick)}
                    y1={top}
                    y2={plotBottom}
                    stroke={tick === 0 || (pct && tick === 100) ? CHART_COLOURS.zeroLine : CHART_COLOURS.grid}
                    strokeWidth={1}
                    strokeDasharray={pct && tick === 100 ? "3 3" : undefined}
                  />
                  <text
                    x={x(tick)}
                    y={plotBottom + 17}
                    textAnchor="middle"
                    fill={TICK_STYLE.fill}
                    fontSize={narrow ? 11 : TICK_STYLE.fontSize}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatTick(tick, scale)}
                  </text>
                </g>
              ))}
              {plotted.map(renderRow)}
            </svg>
          </div>
        ) : (
          <p className="obr-dumbbell-empty">No figures to compare</p>
        )}
        {hasData && <FloatingTooltip tip={tip} />}
      </div>
      {hasData && (
        <div className="obr-dumbbell-footer">
          <ul className="obr-dumbbell-legend" aria-label="Legend">
            <li>
              <span className="obr-dumbbell-key-dot" style={{ background: PE_COLOUR }} />
              Ours (static)
            </li>
            <li>
              <span className="obr-dumbbell-key-ring" style={{ borderColor: OFFICIAL_COLOUR }} />
              {kind ? `Official costing (${kind})` : "Official costing"}
            </li>
          </ul>
          {showLogo && (
            <svg className="obr-dumbbell-logo" width={CHART_LOGO.width} height={CHART_LOGO.height} role="img" aria-label="PolicyEngine">
              <image href={CHART_LOGO.href} width={CHART_LOGO.width} height={CHART_LOGO.height} />
            </svg>
          )}
        </div>
      )}
    </div>
  );
}
