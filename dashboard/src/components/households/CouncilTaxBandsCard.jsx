import { useRef } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import UnitLabel from "./UnitLabel";
import { decileTickFormat } from "./DecileChart";
import {
  AXIS_LINE,
  AXIS_TITLE_STYLE,
  CHART_COLOURS,
  GRID_PROPS,
  TICK_STYLE,
  axisWidth,
  barShape,
  chartMargin,
  divergingAxis,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { buildChartCsv, fiscalYear } from "../../utils/chartCsv";
import { CHART_LOGO } from "../../utils/chartLogo";
import { formatChangeGbp } from "../../utils/format";
import { MethodLink } from "../../utils/methodLink";

const INFO = {
  shows:
    "The average change in household net income in each council tax band in Scotland, with every measure together.",
  how: [
    "One run of every measure together against current law: band averages do not add across measures, so they do not follow the policy selection.",
  ],
  definitions: [{ ref: "netIncome" }, { ref: "withheld" }],
  caveats: ["A band with too few survey households is withheld: it has no bar."],
};

/** The package's band cells for one year: [{band, value, withheld}]. */
export function bandRows(cells, year) {
  return cells
    .filter((c) => c.year === year && (c.measure_id === undefined || c.measure_id === "package"))
    .map((c) => {
      const withheld = Boolean(c.withheld) || c.avg_change_gbp === null || c.avg_change_gbp === undefined;
      return { band: c.band, value: withheld ? null : c.avg_change_gbp, withheld };
    });
}

export function bandCsv(rows, year) {
  return buildChartCsv({
    title: `Average change by council tax band, ${fiscalYear(year)}`,
    units: "£ per household per year (average change in household net income)",
    columns: [
      { key: "band", label: "Council tax band" },
      { key: "value", label: "Average change", decimals: 2 },
    ],
    rows: rows.map((r) => ({ band: r.band, value: r.withheld ? "withheld" : r.value })),
  });
}

export function BandTick({ x, y, payload, withheld, index, visibleTicksCount, narrow = false }) {
  const isWithheld = withheld.has(payload?.value);
  // At either end of the axis the word keeps inside the plot; on a phone a
  // band is narrower than the word, so a short mark, which the note explains
  const first = !narrow && index === 0;
  const last = !narrow && visibleTicksCount !== undefined && index === visibleTicksCount - 1;
  return (
    <g transform={`translate(${x},${y})`}>
      {isWithheld && <title>{`Band ${payload.value}: withheld, as it rests on too few survey households`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {payload?.value}
      </text>
      {isWithheld && (
        <text
          dy={26}
          dx={last ? 6 : first ? -6 : 0}
          textAnchor={last ? "end" : first ? "start" : "middle"}
          fontSize={11}
          fontStyle="italic"
          fill={CHART_COLOURS.tick}
        >
          {narrow ? "–" : "withheld"}
        </text>
      )}
    </g>
  );
}

function BandTooltip({ active, payload, yearLabel }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{`Band ${row.band}, ${yearLabel}`}</p>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-name">Average change</span>
        <span className="chart-tooltip-value">{row.withheld ? "withheld" : formatChangeGbp(row.value)}</span>
      </div>
    </div>
  );
}

/**
 * Change in household net income by council tax band, every measure
 * together: one bar per band in the gain or loss colour, a withheld band
 * with no bar and "withheld" under its letter. The Scottish template's
 * band table, drawn as an Autumn Budget dashboard card. Shown once the
 * model has run.
 */
export default function CouncilTaxBandsCard({ cells = [], year }) {
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const rows = bandRows(cells, year.year);
  const title = `Average change by council tax band, ${year.label}`;
  const withheld = new Set(rows.filter((r) => r.withheld).map((r) => r.band));
  const values = rows.filter((r) => !r.withheld).map((r) => r.value);
  const { domain, ticks } = divergingAxis([0, ...values]);
  const format = decileTickFormat("absolute", ticks);
  const plotted = rows.map((r) => ({ ...r, bar: r.value }));
  return (
    <ChartCard
      icon="landmark"
      title={title}
      description="Average change in household net income in each council tax band, with every measure together."
      download={
        rows.length
          ? {
              chartRef,
              name: `council-tax-bands-${year.year}`,
              exportOptions: { title, logo: CHART_LOGO, notes: withheld.size ? [`Withheld: band ${[...withheld].join(", ")}, so no bar.`] : [] },
              csv: () => bandCsv(rows, year.year),
            }
          : null
      }
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      info={rows.length ? { info: INFO } : null}
      testId="bands-card"
    >
      {rows.length ? (
        <ResponsiveContainer width="100%" height={340} initialDimension={{ width: 900, height: 340 }}>
          <BarChart data={plotted} margin={chartMargin(narrow)}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="band"
              tick={<BandTick withheld={withheld} narrow={narrow} />}
              axisLine={AXIS_LINE}
              tickLine={false}
              interval={0}
              height={withheld.size ? 60 : 44}
              label={{ value: "Council tax band", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
            />
            <YAxis
              domain={domain}
              ticks={ticks}
              tickFormatter={format}
              tick={TICK_STYLE}
              width={axisWidth(ticks, format)}
              axisLine={false}
              tickLine={false}
            />
            <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
            <Tooltip {...TOOLTIP_PROPS} cursor={{ fill: CHART_COLOURS.hover }} content={<BandTooltip yearLabel={year.label} />} />
            <Bar dataKey="bar" name="Average change" shape={barShape(["bar"])} {...chartMotion()}>
              {plotted.map((r) => (
                <Cell key={r.band} fill={(r.value ?? 0) >= 0 ? CHART_COLOURS.gain : CHART_COLOURS.loss} />
              ))}
            </Bar>
            <UnitLabel text="Average change per household (£)" />
          </BarChart>
        </ResponsiveContainer>
      ) : (
        <NotAvailable kind="pending" height={200} />
      )}
      {withheld.size > 0 && (
        <div data-testid="bands-withheld-note">
          <Note>
            Withheld{narrow ? " (marked –)" : ""}: band {[...withheld].join(", ")}. A withheld band rests on too few
            survey households, so it has no bar (<MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
