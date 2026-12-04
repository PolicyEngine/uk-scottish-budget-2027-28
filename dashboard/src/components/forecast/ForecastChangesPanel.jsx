import { useRef, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import ChartTooltip, { TOOLTIP_PROPS } from "../ChartTooltip";
import NotAvailable from "../NotAvailable";
import SectionHeading from "../SectionHeading";
import SeriesToggle from "../SeriesToggle";
import ForecastLink, { forecastLabel } from "../ForecastLink";
import ViewToggle from "../ViewToggle";
import UnitLabel from "../households/UnitLabel";
import { METHOD_ANCHORS } from "../methodology/anchors";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  BEFORE_DASH,
  CHART_COLOURS,
  GRID_PROPS,
  TICK_STYLE,
  axisWidth,
  chartMargin,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { PublishedDownloads } from "../../utils/downloadContext";
import { CHART_LOGO } from "../../utils/chartLogo";
import {
  SERIES_INFO,
  forecastCsv,
  forecastPair,
  forecastRows,
  forecastSentence,
  formatPct,
  orderedSeries,
  outturnNotes,
} from "./forecastData";
import "./Forecast.css";

/** The forecast before, dashed and grey; the new one, solid in teal. */
const LINE_STYLE = {
  earlier: { colour: CHART_COLOURS.before, dash: BEFORE_DASH },
  latest: { colour: CHART_COLOURS.after },
};

/** Ticks at whole and half points, as the range needs. */
function percentTicks(values) {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const step = high - low > 3 ? 1 : 0.5;
  const ticks = [];
  for (let t = Math.floor(low / step) * step; t <= Math.ceil(high / step) * step + 1e-9; t += step) ticks.push(Number(t.toFixed(1)));
  return ticks;
}

function ForecastChart({ rows, lines, hovered, unit }) {
  const narrow = useNarrowViewport();
  const values = rows.flatMap((row) => lines.map((l) => row[l.key])).filter(Number.isFinite);
  const ticks = percentTicks(values);
  const tick = (v) => `${v < 0 ? "−" : ""}${Math.abs(v)}%`;
  return (
    <ResponsiveContainer width="100%" height={280} initialDimension={{ width: 520, height: 280 }}>
      <LineChart data={rows} margin={chartMargin(narrow)}>
        <CartesianGrid {...GRID_PROPS} />
        <XAxis
          dataKey="year"
          tick={TICK_STYLE}
          axisLine={AXIS_LINE}
          tickLine={false}
          // Room for the first and last years' labels inside the plot
          padding={{ left: 20, right: 20 }}
          interval={narrow ? 1 : 0}
          height={44}
          label={{ value: "Financial year", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
        />
        <YAxis
          domain={[ticks[0], ticks.at(-1)]}
          ticks={ticks}
          tickFormatter={tick}
          tick={TICK_STYLE}
          // Every tick's: "1.5%" is wider than the "0%" and "2%" at the ends
          width={axisWidth(ticks, tick)}
          axisLine={false}
          tickLine={false}
        />
        {ticks[0] < 0 && <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />}
        <Tooltip
          {...TOOLTIP_PROPS}
          cursor={{ stroke: CHART_COLOURS.axis }}
          content={<ChartTooltip grouped={false} showZero format={formatPct} labelFormat={(year) => year} />}
        />
        {lines.map((l) => (
          <Line
            key={l.key}
            dataKey={l.key}
            name={l.label}
            stroke={l.colour}
            strokeDasharray={l.dash}
            strokeWidth={hovered === l.key ? 3 : 2}
            strokeOpacity={hovered && hovered !== l.key ? 0.35 : 1}
            dot={{ r: 2.5, fill: l.colour, strokeWidth: 0 }}
            activeDot={{ r: 4 }}
            connectNulls={false}
            {...chartMotion()}
          />
        ))}
        <UnitLabel text={unit} />
      </LineChart>
    </ResponsiveContainer>
  );
}

function ForecastTable({ rows, lines }) {
  return (
    <div className="comparison-table-wrapper">
      <table className="comparison-table" data-testid="forecast-table">
        <thead>
          <tr>
            <th scope="col">Financial year</th>
            {lines.map((l) => (
              <th key={l.key} scope="col">
                {l.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.year}>
              <th scope="row">{row.year}</th>
              {lines.map((l) => (
                <td key={l.key} className="value-cell">
                  {formatPct(row[l.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One series: the forecast before and the new one, as a chart or a table. */
function ForecastCard({ data, series, yearLabel, view, onViewChange, meta }) {
  const chartRef = useRef(null);
  const [hovered, setHovered] = useState(null);
  const { earlier, latest, pending } = forecastPair(data);
  const info = SERIES_INFO[series.key] ?? { icon: "trend" };
  const rows = forecastRows(data, series.key);
  const lines = [
    earlier && { key: "earlier", label: `${earlier.label} forecast`, ...LINE_STYLE.earlier },
    latest && { key: "latest", label: `${latest.label} forecast`, ...LINE_STYLE.latest },
  ].filter(Boolean);
  const [shown, setShown] = useState(lines.map((l) => l.key));
  const drawn = lines.filter((l) => shown.includes(l.key));
  const unit = series.measure === "level" ? "Per cent" : "Annual growth (%)";
  const name = `sfc-forecast-${series.key}`;
  const title = series.label;
  const legend = (
    <>
      <SeriesToggle series={lines} shown={shown} onChange={setShown} onHover={setHovered} />
      {pending && <span className="forecast-pending-chip">{pending} forecast: added on 3 December</span>}
    </>
  );
  return (
    <ChartCard
      id={`forecast-${series.key}`}
      icon={info.icon}
      title={title}
      description={forecastSentence(data, series, yearLabel)}
      chartRef={chartRef}
      testId={`forecast-card-${series.key}`}
      actions={<ViewToggle value={view} onChange={onViewChange} name={title} />}
      download={
        rows.length
          ? {
              chartRef,
              name,
              exportOptions: { title: `${title}: Scottish Fiscal Commission forecasts`, logo: CHART_LOGO, legendItems: lines.map((l) => ({ color: l.colour, label: l.label, type: "line" })) },
              csv: () => forecastCsv(data, series),
            }
          : null
      }
      legend={rows.length && view !== "table" ? legend : null}
      info={{
        info: {
          shows: `${info.shows} As the Scottish Fiscal Commission publishes it; PolicyEngine does not model it.`,
          how: ["Read from the Commission's headline economy forecasts table, by financial year, to one decimal place."],
          caveats: [
            ...outturnNotes(data),
            info.caveat,
            `Our figures use the ${forecastLabel(meta?.forecast)}, not these.`,
          ].filter(Boolean),
          sources: (data.forecasts ?? []).map((f) => ({ label: `Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts – ${f.label}`, href: f.url ?? undefined })),
          method: { anchor: METHOD_ANCHORS.forecastFeed, label: "The forecast behind our figures" },
        },
      }}
    >
      {!rows.length ? (
        <NotAvailable kind="pending" height={280} />
      ) : view === "table" ? (
        <ForecastTable rows={rows} lines={lines} />
      ) : (
        <ForecastChart rows={rows} lines={drawn} hovered={hovered} unit={unit} />
      )}
    </ChartCard>
  );
}

/**
 * The Pre-measures forecast's Forecast changes sub-tab, in the Autumn Budget
 * 2026 dashboard's layout (its ForecastPanel compared two OBR forecasts):
 * the Scottish Fiscal Commission's headline economy forecasts, its new one
 * (December 2026, published with the Budget on 3 December) beside the one
 * before (January 2026), a card per series, two cards a row, each a chart
 * or a table (one choice for every card). Until the new forecast is in the
 * file, each card draws January's alone and says when December's comes.
 *
 * @param {Object} props
 * @param {Object} props.forecasts - public/data/sfc_forecasts.json
 * @param {Object} [props.meta] - results.json meta (the OBR forecast our figures use)
 * @param {string} [props.yearLabel] - The year chosen in the title band, for each card's sentence
 */
export default function ForecastChangesPanel({ forecasts, meta, yearLabel }) {
  const [view, setView] = useState("chart");
  const { earlier, latest, pending } = forecastPair(forecasts);
  const series = orderedSeries(forecasts);
  const obr = meta?.forecast?.vintage?.match(/^OBR (?:EFO )?(.+)$/)?.[1] ?? null;
  const ourForecast = (
    <>
      Our figures use the{" "}
      <ForecastLink forecast={meta?.forecast}>{obr ? `OBR's ${obr} forecast` : (meta?.forecast?.vintage ?? "OBR's forecast")}</ForecastLink>,
      not these.
    </>
  );
  const pairs = [];
  for (let i = 0; i < series.length; i += 2) pairs.push(series.slice(i, i + 2));
  // The Commission's figures as published: their downloads carry no
  // provisional label from our results, nor the policies selected
  return (
    <PublishedDownloads>
      <div className="results-container" data-testid="forecast-changes">
        <SectionHeading
          id="outlook-forecast"
          icon="trend"
          title={
            latest
              ? `The Scottish Fiscal Commission's ${earlier.label} and ${latest.label} forecasts`
              : "The Scottish Fiscal Commission's economy forecasts"
          }
          subtitle={
            latest ? (
              <>
                Growth by financial year (the unemployment rate as a level) in the Commission&apos;s headline economy forecasts, its {latest.label} forecast
                beside its {earlier.label} one. {ourForecast}
              </>
            ) : (
              <>
                Growth by financial year (the unemployment rate as a level) in the Commission&apos;s {earlier ? `${earlier.label} ` : ""}headline economy
                forecasts.{pending ? ` Its ${pending} forecast, published with the Budget on 3 December, goes beside it.` : ""}{" "}
                {ourForecast}
              </>
            )
          }
        />
        {series.length === 0 ? (
          <section className="report-section charts-grid">
            <NotAvailable kind="pending" height={280} />
          </section>
        ) : (
          pairs.map((pair) => (
            <section key={pair.map((s) => s.key).join("-")} className="report-section charts-grid">
              {pair.map((s) => (
                <ForecastCard key={s.key} data={forecasts} series={s} yearLabel={yearLabel} view={view} onViewChange={setView} meta={meta} />
              ))}
            </section>
          ))
        )}
      </div>
    </PublishedDownloads>
  );
}
