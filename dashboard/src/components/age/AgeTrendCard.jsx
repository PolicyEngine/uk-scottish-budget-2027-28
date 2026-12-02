import { useMemo, useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import UnitLabel from "../households/UnitLabel";
import { SelectedYearShade } from "../finances/chartParts";
import { AGE_UNIT } from "./AgeChangeChart";
import {
  AGE_BANDS,
  AGE_TREND_INFO,
  WITHHELD,
  groupLabel,
  isPartialYear,
  poundTickFormat,
  signedPounds,
  trendCsv,
  trendLeftOutText,
  trendNoFiguresNote,
  trendPoints,
  trendSentence,
  trendSeries,
  trendWithheldText,
} from "./ageData";
import { CHART_LOGO } from "../../utils/chartLogo";
import {
  AXIS_LINE,
  CHART_COLOURS,
  GRID_PROPS,
  HOVER_CURSOR,
  TICK_STYLE,
  axisWidth,
  barShape,
  chartMargin,
  divergingAxis,
  noFigures as noFiguresLine,
  noHouseholdChange,
  shortFiscalYearTick,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { shortNameOf } from "../../utils/policyDetails";
import { MethodLink } from "../../utils/methodLink";
import "./AgeCards.css";

const DESCRIPTION = "The average change for one age group in each year, beside all ages.";
export const DEFAULT_TREND_BAND = "16-24";
const BAND_OPTIONS = AGE_BANDS.map((band) => ({ value: band.key, label: band.label }));
// The chosen band in the page's teal, all ages in the reference grey, as on the Autumn Budget dashboard
const COLOURS = { group: CHART_COLOURS.gain, all: CHART_COLOURS.reference };

// On a phone, more years than this take the short label ("27–28")
const FULL_LABELS_ON_A_PHONE = 3;

/**
 * A year's tick: its label, an asterisk where a bar leaves a withheld
 * policy's figure out, and under it which bar has no figure to show
 * ("withheld" for both, else the group's name), so a missing bar is never
 * read as no change. On a phone a short mark, which the card's note
 * explains, and with many years the short year ("27–28").
 */
export function TrendTick({ x, y, payload, points, series, narrow = false }) {
  const point = points.find((candidate) => candidate.year === payload?.value);
  if (!point) return null;
  const held = series.filter((s) => point[s.withheld]);
  const mark = held.length === series.length ? WITHHELD : held.length ? `${held[0].short} ${WITHHELD}` : null;
  return (
    <g transform={`translate(${x},${y})`} className={held.length ? "age-year-tick is-withheld" : "age-year-tick"} data-year={point.year}>
      {held.length > 0 && <title>{`${point.label}: ${held.map((s) => s.label).join(" and ")} withheld, as it rests on too few survey households`}</title>}
      {isPartialYear(point) && <title>{`${point.label}: a withheld figure is left out of a bar`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {narrow && points.length > FULL_LABELS_ON_A_PHONE ? shortFiscalYearTick(point.year) : point.label}
        {isPartialYear(point) ? "*" : ""}
      </text>
      {mark && (
        <text dy={26} textAnchor="middle" fontSize={11} fontStyle="italic" fill={CHART_COLOURS.tick}>
          {narrow ? "–" : mark}
        </text>
      )}
    </g>
  );
}

/** A year's two figures: each group's net change, "withheld" where it has none to show, and the policies a net leaves out. */
export function TrendTooltip({ active, label, payload, points, series, nameOf }) {
  if (!active) return null;
  const point = payload?.[0]?.payload ?? points.find((candidate) => candidate.year === label);
  if (!point) return null;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{point.label}</p>
      {series.map((s) => (
        <div key={s.key} className="chart-tooltip-row">
          <span className="chart-tooltip-swatch" style={{ background: COLOURS[s.key] }} />
          <span className="chart-tooltip-name">
            {s.label}
            {point[s.leftOut].length > 0 ? ", figures shown" : ""}
          </span>
          <span className={point[s.withheld] ? "chart-tooltip-value withheld" : "chart-tooltip-value"}>
            {point[s.withheld] ? WITHHELD : typeof point[s.key] === "number" ? signedPounds(point[s.key]) : "no figure"}
          </span>
        </div>
      ))}
      {series
        .filter((s) => point[s.leftOut].length > 0)
        .map((s) => (
          <p key={s.key} className="chart-tooltip-note">
            {s.label} leaves out {point[s.leftOut].map(nameOf).join(", ")}: {WITHHELD}.
          </p>
        ))}
    </div>
  );
}

/**
 * Change by year, as on the Autumn Budget 2026 dashboard (its TrendCard):
 * for one age band, chosen in the card's Options, the selected policies'
 * net change in each policy year beside the same for everyone in Scotland.
 * From results.json's age_impact; the years are meta.years. A bar with no
 * figure to show is not drawn and its year says so; a net that leaves a
 * withheld policy out is marked and the policy named.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json age_impact
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year - The band's year (shaded)
 * @param {Array<{year: number, label: string}>} props.years - meta.years
 */
export default function AgeTrendCard({ rows = [], selected, year, years }) {
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const [band, setBand] = useState(DEFAULT_TREND_BAND);
  const points = useMemo(() => trendPoints(rows, selected, years, band), [rows, selected, years, band]);
  const shown = points.filter((point) => !point.missing);
  const published = shown.length > 0;
  const series = trendSeries(band);
  const nameOf = (seriesKey) => shortNameOf(selected.find((measure) => measure.seriesKey === seriesKey)) || seriesKey;
  const drawn = shown.some((point) => series.some((s) => typeof point[s.key] === "number"));
  // Whether any bar has a height: with none, and nothing withheld, the selection changes no household's income
  const moved = shown.some((point) => series.some((s) => Math.abs(point[s.key] ?? 0) > 0));
  const leftOutText = trendLeftOutText(shown, selected, band);
  const withheldText = trendWithheldText(shown, band);
  const noFigures = trendNoFiguresNote(rows, selected, years);
  const { domain, ticks } = divergingAxis([0, ...shown.flatMap((point) => series.map((s) => point[s.key]))]);
  const format = poundTickFormat(ticks);
  const span = shown.length > 1 ? `${shown[0].label} to ${shown.at(-1).label}` : shown[0]?.label ?? `${years[0].label} to ${years.at(-1).label}`;
  const title = `Change by year, ${span}`;
  const sentence = published ? [trendSentence(points, band) ?? DESCRIPTION, noFigures].filter(Boolean).join(" ") : DESCRIPTION;
  const height = narrow ? 340 : 360;
  const controls = (
    <ControlBar name="Change by year" options={[{ label: "Age group", value: band, onChange: setBand, options: BAND_OPTIONS }]} />
  );
  const download = published
    ? {
        chartRef,
        name: `change-by-year-age-${band.replace("+", "-plus")}`,
        exportOptions: {
          title: `Change by year, ${groupLabel(band)} and all ages`,
          description: AGE_TREND_INFO.shows,
          legendItems: series.map((s) => ({ color: COLOURS[s.key], label: s.label, type: "rect" })),
          logo: CHART_LOGO,
          notes: [
            withheldText && `Withheld, so no bar: ${withheldText}.`,
            leftOutText && `Withheld, so left out of the bar (marked *): ${leftOutText}.`,
            noFigures,
          ].filter(Boolean),
        },
        csv: () => trendCsv(points, selected, { band, notes: [noFigures].filter(Boolean) }),
        image: drawn && (moved || Boolean(withheldText) || Boolean(leftOutText)),
      }
    : null;
  return (
    <ChartCard
      icon="trend"
      title={title}
      description={sentence}
      controls={controls}
      download={download}
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      testId="age-trend-card"
      legend={
        published && drawn && moved ? (
          <ul className="age-key" aria-label="Key" data-testid="age-trend-key">
            {series.map((s) => (
              <li key={s.key} className="age-key-item">
                <span className="age-key-swatch" style={{ "--age-key-colour": COLOURS[s.key] }} aria-hidden="true" />
                {s.label}
              </li>
            ))}
          </ul>
        ) : null
      }
      info={published ? { info: AGE_TREND_INFO } : null}
    >
      {!published ? (
        <NotAvailable kind="pending" height={height} />
      ) : !drawn ? (
        // Nothing to draw: no rows for these policies, or every figure withheld (the note below says which)
        <div className="plot-empty" style={{ minHeight: height }} role="status">
          <p>{withheldText ? noFiguresLine(span) : "No figures by age for the selected policies."}</p>
        </div>
      ) : !moved && !withheldText && !leftOutText ? (
        <div className="plot-empty" style={{ minHeight: height }} role="status">
          <p>{noHouseholdChange(span)}</p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 900, height }}>
          <BarChart data={shown} margin={chartMargin(narrow)} barGap={3} barCategoryGap="28%">
            <CartesianGrid {...GRID_PROPS} />
            <SelectedYearShade value={year.year} />
            <XAxis
              dataKey="year"
              tick={<TrendTick points={shown} series={series} narrow={narrow} />}
              axisLine={AXIS_LINE}
              tickLine={false}
              interval={0}
              height={withheldText ? 48 : 32}
            />
            <YAxis domain={domain} ticks={ticks} tickFormatter={format} tick={TICK_STYLE} width={axisWidth(ticks, format)} axisLine={false} tickLine={false} />
            <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
            <Tooltip {...TOOLTIP_PROPS} cursor={HOVER_CURSOR} content={<TrendTooltip points={shown} series={series} nameOf={nameOf} />} />
            {series.map((s) => (
              <Bar key={s.key} dataKey={s.key} name={s.label} fill={COLOURS[s.key]} maxBarSize={64} shape={barShape([s.key])} {...chartMotion()} />
            ))}
            <UnitLabel text={AGE_UNIT} />
          </BarChart>
        </ResponsiveContainer>
      )}
      {published && leftOutText && (
        <div data-testid="age-trend-left-out-note">
          <Note>
            Withheld, so left out of the bar (marked *): {leftOutText}. Each rests on too few survey households (
            <MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
      {published && withheldText && (
        <div data-testid="age-trend-withheld-note">
          <Note>
            Withheld{narrow && drawn ? " (marked –)" : ""}, so no bar: {withheldText}. No selected policy has a figure there that rests on
            enough survey households (<MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
