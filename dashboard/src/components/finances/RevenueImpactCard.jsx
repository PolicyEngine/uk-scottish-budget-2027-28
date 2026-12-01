import { useRef, useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Line, ReferenceLine, XAxis, YAxis } from "recharts";
import { Tooltip } from "./ViewportTooltip";
import ChartDownloadMenu from "../ChartDownloadMenu";
import ChartMoreInfo from "../ChartMoreInfo";
import MeasureKey, { measureOpacity, netOpacity } from "../MeasureKey";
import MeasureRowLabel from "../MeasureRowLabel";
import Note from "../Note";
import TitleIcon from "../TitleIcon";
import { TOOLTIP_PROPS, signedChange, useKeyboardFocus } from "../ChartTooltip";
import { ChartUnitLabel, SelectedYearShade } from "./chartParts";
import { formatBnOrM } from "./moneyFormat";
import {
  laterRevenueNote,
  revenueChartData,
  revenueCsv,
  revenueInfo,
  revenueSentence,
  WITHHELD,
  withheldFigures,
} from "./revenueData";
import useElementWidth from "../../hooks/useElementWidth";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { shortNameOf } from "../../utils/policyDetails";
import { CHART_LOGO } from "../../utils/chartLogo";
import { chartMotion } from "../../utils/chartMotion";
import {
  AXIS_LINE,
  axisWidth,
  barShape,
  CHART_COLOURS,
  chartMargin,
  divergingAxis,
  fiscalYearTick,
  GRID_PROPS,
  shortFiscalYearTick,
  TICK_STYLE,
  useNarrowViewport,
} from "../../utils/chartTheme";

const CHART_TITLE = "Revenue impact";
// The net line's dot radius
const DOT_RADIUS = 4;
const NET_KEY = "netImpact";

// No sign on a change that reads as zero once rounded
const signed = (value) => signedChange(value, formatBnOrM);

/**
 * One segment's tooltip, or the net line's (the Autumn Budget dashboard's
 * SegmentTooltip), with the year's withheld figures under the net: each
 * named, its value the word "withheld", and a note that the net leaves
 * them out.
 */
export function RevenueTooltip({ active, payload, activeKey, focusAll = false }) {
  const { bySeriesKey } = useMeasureCatalogue();
  if (!active || !payload?.length) return null;
  const row = payload[0]?.payload ?? {};
  const withheld = row.withheld ?? [];
  // Keyboard focus, no segment under a pointer: the year's every figure
  const all = focusAll && activeKey == null;
  const entry = payload.find((item) => item.dataKey === activeKey);
  const onNet = all || activeKey === NET_KEY;
  if (!onNet && (!entry || entry.value == null)) return null;
  const measure = onNet ? null : bySeriesKey.get(String(entry.dataKey));
  const segments = all ? payload.filter((item) => item.dataKey !== NET_KEY && item.value != null && Number(item.value) !== 0) : [];
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{row.label ?? fiscalYearTick(row.year)}</p>
      {segments.map((item) => {
        const m = bySeriesKey.get(String(item.dataKey));
        return (
          <div key={String(item.dataKey)} className="chart-tooltip-row has-icon">
            <span className="chart-tooltip-name">
              <MeasureRowLabel tip={false} measure={m} colour={m?.color ?? item.color} name={shortNameOf(m)} />
            </span>
            <span className="chart-tooltip-value">{signed(Number(item.value))}</span>
          </div>
        );
      })}
      {!onNet && (
        <div className="chart-tooltip-row has-icon">
          <span className="chart-tooltip-name">
            <MeasureRowLabel tip={false} measure={measure} colour={measure?.color ?? entry.color} name={shortNameOf(measure)} />
          </span>
          <span className="chart-tooltip-value">{signed(Number(entry.value))}</span>
        </div>
      )}
      {row[NET_KEY] != null && (
        <div className="chart-tooltip-row chart-tooltip-net">
          <span className="chart-tooltip-swatch chart-tooltip-swatch-line" />
          <span className="chart-tooltip-name">Net change</span>
          <span className="chart-tooltip-value">{signed(Number(row[NET_KEY]))}</span>
        </div>
      )}
      {onNet &&
        withheld.map((key) => (
          <div key={key} className="chart-tooltip-row has-icon">
            <span className="chart-tooltip-name">
              <MeasureRowLabel tip={false} measure={bySeriesKey.get(key)} name={shortNameOf(bySeriesKey.get(key))} />
            </span>
            <span className="chart-tooltip-value withheld">{WITHHELD}</span>
          </div>
        ))}
      {withheld.length > 0 && (
        <p className="chart-tooltip-note">
          The net change leaves out {withheld.length} withheld figure{withheld.length === 1 ? "" : "s"}.
        </p>
      )}
    </div>
  );
}

/**
 * Revenue impact, as on the Autumn Budget 2026 dashboard
 * (BudgetaryImpactChart.jsx): each selected policy's effect on the
 * Scottish Government's revenue by year, stacked (raising revenue above
 * zero, costing it below), the net line with its dots, the year chosen in
 * the title band shaded, and the policies' key under the plot (click a chip
 * to highlight). A withheld figure has no bar, reads "withheld" in the
 * tooltip, the note under the key and the download, and is left out of the
 * net line and the sentence's total.
 *
 * @param {Object} props
 * @param {Array<Object>} props.measures - The selected catalogue measures
 * @param {Array<{year: number, label: string}>} props.years - meta.years
 * @param {number} props.selectedYear
 * @param {Object} [props.meta] - results.json meta (basis, headline_floor, placeholder)
 */
export default function RevenueImpactCard({ measures, years, selectedYear, meta = {} }) {
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  // The plot's width as laid out (a typical one until it is measured, so the
  // chart also draws where nothing is laid out: the tests' DOM)
  const [plotRef, measuredWidth] = useElementWidth();
  const plotWidth = measuredWidth > 0 ? measuredWidth : narrow ? 358 : 900;
  const plotHeight = narrow ? 420 : 460;
  const [highlight, setHighlight] = useState(null);
  const [hovered, setHovered] = useState(null);
  const [keyboard, focusHandlers] = useKeyboardFocus();
  const data = revenueChartData(measures, years);
  const withheld = withheldFigures(measures, years);
  // The measures with a figure in some year, in the catalogue's order (the
  // stack, the key and the tooltip all take it)
  const drawn = measures
    .filter((measure) => data.some((point) => Math.abs(point[measure.seriesKey] ?? 0) > 0))
    .sort((a, b) => a.order - b.order);
  const keys = drawn.map((measure) => measure.seriesKey);
  const point = data.find((p) => p.year === selectedYear) ?? data[0];
  const yearText = point?.label ?? fiscalYearTick(selectedYear);
  const sentence = revenueSentence(point?.netImpact ?? null, yearText, point?.withheld.length ?? 0);
  const later = laterRevenueNote(
    point?.netImpact ?? null,
    data.filter((p) => p.year > selectedYear).map((p) => ({ yearLabel: p.label, net: p.netImpact })),
  );
  const span = years.length > 1 ? `${years[0].label} to ${years[years.length - 1].label}` : years[0]?.label;
  const noRevenue = drawn.length === 0;

  // The y axis: fitted to each side of zero when the stacks go both ways
  const extent = (sign) =>
    Math.max(
      0,
      ...data.map((p) => keys.reduce((sum, key) => (sign * (p[key] ?? 0) > 0 ? sum + Math.abs(p[key]) : sum), 0)),
    );
  const { domain, ticks } = divergingAxis([extent(1), -extent(-1)]);
  const tickText = (value) => (value === 0 ? "£0bn" : `${value < 0 ? "−" : ""}£${Math.abs(value)}bn`);
  const yWidth = axisWidth(ticks, tickText);

  // The dashboard's bar style (rounded outer ends), and no shape at all for
  // a year with no figure or a withheld one: nothing is drawn there, not
  // even a bar of no height
  const styled = barShape(keys);
  const barOrNothing = (props) => (props.payload?.[props.dataKey] == null ? null : styled(props));

  const members = drawn.map((measure) => ({
    id: measure.id,
    key: measure.seriesKey,
    name: measure.label,
    description: measure.description,
    muted: false,
  }));
  const netShown = drawn.length > 1;
  const download = {
    chartRef,
    name: "scottish-budget-revenue-impact",
    csv: () => revenueCsv(data, measures, { placeholder: Boolean(meta.placeholder) }),
    exportOptions: {
      title: CHART_TITLE,
      // The withheld list sits under the plot on the page: the image keeps it
      notes: withheld.length
        ? [`Withheld, so not drawn and left out of the net change: ${withheld.map((e) => `${shortNameOf(e.measure)}, ${e.label}`).join("; ")}.`]
        : [],
      description: "Change in Scottish Government revenue each year, £bn. Above zero raises revenue; below zero is a cost.",
      legendItems: [
        ...drawn.map((measure) => ({
          color: measure.color,
          label: measure.label,
          type: "rect",
          group: measure.direction === "revenue" ? "raise" : measure.direction === "cost" ? "cost" : "other",
        })),
        ...(netShown ? [{ color: CHART_COLOURS.net, label: "Net change", type: "line" }] : []),
      ],
      logo: CHART_LOGO,
      reservedLegendHeight: 0,
    },
  };

  return (
    <div className="budgetary-impact-chart" data-testid="revenue-impact">
      <div className="chart-header">
        <div>
          <h3>
            <TitleIcon name="landmark" />
            <span className="title-text">{CHART_TITLE}</span>
          </h3>
          <p className="chart-description" data-testid="revenue-sentence">
            {sentence ?? "Change in Scottish Government revenue each year, £bn. Above zero raises revenue; below zero is a cost."}
            {later && <span className="later-years-note"> {later}</span>}
          </p>
        </div>
        <ChartDownloadMenu download={download} chartTitle={CHART_TITLE} period={span} />
      </div>

      <div ref={chartRef}>
        <div ref={plotRef} {...focusHandlers}>
          {noRevenue ? (
            <div className="plot-empty" style={{ minHeight: 240 }} role="status">
              <p>
                {withheld.length > 0
                  ? "Every figure for the selected policies is withheld."
                  : `None of the selected policies changes revenue in ${span}.`}
              </p>
            </div>
          ) : (
            <ComposedChart width={plotWidth} height={plotHeight} data={data} margin={chartMargin(narrow, { top: 24 })} stackOffset="sign">
              <CartesianGrid {...GRID_PROPS} />
              <SelectedYearShade value={selectedYear} />
              <XAxis
                dataKey="year"
                tick={TICK_STYLE}
                axisLine={AXIS_LINE}
                tickLine={false}
                interval={0}
                tickFormatter={narrow ? shortFiscalYearTick : fiscalYearTick}
              />
              <YAxis
                domain={domain}
                ticks={ticks}
                width={yWidth}
                axisLine={false}
                tickLine={false}
                tickFormatter={tickText}
                tick={TICK_STYLE}
                interval={0}
              />
              <Tooltip
                {...TOOLTIP_PROPS}
                shared={false}
                cursor={false}
                offset={16}
                content={<RevenueTooltip activeKey={hovered} focusAll={keyboard} />}
              />
              {keys.map((key) => {
                const measure = drawn.find((m) => m.seriesKey === key);
                return (
                  <Bar
                    key={key}
                    dataKey={key}
                    name={measure.label}
                    fill={measure.color}
                    fillOpacity={hovered && hovered !== NET_KEY ? (hovered === key ? 1 : 0.3) : measureOpacity(highlight, key)}
                    onMouseEnter={() => setHovered(key)}
                    onMouseLeave={() => setHovered(null)}
                    stackId="stack"
                    shape={barOrNothing}
                    {...chartMotion()}
                  />
                );
              })}
              <Line
                type="monotone"
                dataKey={NET_KEY}
                name="Net change"
                stroke={CHART_COLOURS.net}
                strokeOpacity={netOpacity(highlight)}
                strokeWidth={1.75}
                strokeLinejoin="round"
                strokeLinecap="round"
                dot={{ fill: CHART_COLOURS.net, stroke: CHART_COLOURS.surface, strokeWidth: 1.5, r: DOT_RADIUS }}
                activeDot={{
                  r: DOT_RADIUS + 2,
                  fill: CHART_COLOURS.net,
                  stroke: CHART_COLOURS.surface,
                  strokeWidth: 1.5,
                  onMouseEnter: () => setHovered(NET_KEY),
                  onMouseLeave: () => setHovered(null),
                }}
                onMouseEnter={() => setHovered(NET_KEY)}
                onMouseLeave={() => setHovered(null)}
                hide={!netShown}
                {...chartMotion()}
              />
              <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
              <ChartUnitLabel text="Impact (£bn)" />
            </ComposedChart>
          )}
        </div>
      </div>

      {!noRevenue && (
        <div className="revenue-key">
          <MeasureKey
            members={members}
            netLabel={netShown ? "Net change" : undefined}
            highlight={highlight}
            onHighlight={setHighlight}
            placement="section"
            label="Policies"
          />
        </div>
      )}
      {withheld.length > 0 && (
        <div data-testid="revenue-withheld">
          <Note>
            Withheld, so not drawn and left out of the net change:{" "}
            {withheld.map((entry, index) => (
              <span key={`${entry.measure.id}-${entry.year}`}>
                {index > 0 && "; "}
                {shortNameOf(entry.measure)}, {entry.label}: <span className="withheld">{WITHHELD}</span>
              </span>
            ))}
            .
          </Note>
        </div>
      )}
      <div className="chart-logo">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={CHART_LOGO.href} alt="PolicyEngine" />
      </div>
      <div className="chart-footer">
        <ChartMoreInfo
          year={selectedYear}
          info={revenueInfo(meta.basis, { headlineFloor: meta.headline_floor })}
        />
      </div>
    </div>
  );
}
