import { useRef } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard, { PlaceholderCard } from "../ChartCard";
import ControlBar from "../ControlBar";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import UnitLabel from "../households/UnitLabel";
import { YearTick, shortYearLabels } from "../poverty/ChildPovertyCard";
import { BASES } from "../poverty/povertyData";
import {
  AXIS_LINE,
  CHART_COLOURS,
  GRID_PROPS,
  TICK_STYLE,
  UNSELECTED_OPACITY,
  axisWidth,
  barShape,
  chartMargin,
  divergingAxis,
  tickDecimals,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { CHART_LOGO } from "../../utils/chartLogo";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { selectionRun } from "../../utils/selectionRun";
import { basisWords } from "./growthData";
import { formatGiniChange, giniCsv, giniPoints, giniSentence } from "./giniData";
import { runSubject } from "./runSubject";

export const GINI_FALLBACK = "The change in the Gini coefficient of household income in Scotland from the selected policies.";

const HEIGHT = 300;

const GINI = {
  term: "Gini coefficient",
  meaning: "A measure of how unequal incomes are: 0 when everyone has the same income, 1 when one person has it all.",
};
const DOES_NOT_ADD = "These figures do not add up across policies, so the chart shows one policy on its own or all of them together.";

const INFO = {
  shows:
    "The change in the Gini coefficient of household income in Scotland with the selected policies, in each year; the band's year is the darker bar.",
  how: [
    "The Gini coefficient with the policies less the Gini coefficient under current law, for people in Scotland by equivalised household net income.",
    "Each figure comes from one run of the model: one policy on its own against current law, or every policy together.",
    "A fall and a rise are drawn in the same colour: a change in inequality is not a gain or a loss for any one household.",
  ],
  definitions: [GINI, { ref: "equivalised" }, { ref: "housingCosts" }, { ref: "withheld" }],
  caveats: ["A figure resting on too few survey households is withheld.", DOES_NOT_ADD],
};

const SELECTION_INFO = {
  shows: "The change in the Gini coefficient of household income in Scotland with the selected policies.",
  definitions: [GINI],
  caveats: [DOES_NOT_ADD],
};

function GiniTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{point.label}</p>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-name">Change in the Gini coefficient</span>
        <span className={`chart-tooltip-value${point.withheld ? " withheld" : ""}`}>{formatGiniChange(point.value)}</span>
      </div>
    </div>
  );
}

/**
 * The change in income inequality with the policies, in the Autumn Budget
 * dashboard's summary card style (its SummaryMetricChart): the change in
 * the Gini coefficient by year, the band's year full strength and the
 * others faded, before or after housing costs. From results.json's
 * gini_change. The table does not add up across policies, so the card shows
 * one policy or all of them (utils/selectionRun.js).
 *
 * @param {Object} props
 * @param {Array<Object>|undefined} props.rows - results.json gini_change: absent in an older file, empty before the model has run
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {Array<{year: number, label: string}>} props.years - meta.years
 * @param {{year: number, label: string}} props.year
 * @param {"ahc"|"bhc"} props.basis
 * @param {(basis: string) => void} props.onBasisChange
 */
export default function GiniChangeCard(props) {
  const { rows, year } = props;
  const title = `Change in income inequality, ${year.label}`;
  if (!Array.isArray(rows) || rows.length === 0) {
    return (
      <PlaceholderCard
        icon="scale"
        title={title}
        description={GINI_FALLBACK}
        kind={Array.isArray(rows) ? "pending" : "not-available"}
        testId="gini-change-card"
      />
    );
  }
  return <GiniCard {...props} title={title} />;
}

function GiniCard({ rows, selected = [], years, year, basis = "ahc", onBasisChange = () => {}, title }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const run = selectionRun(
    rows,
    selected.map((m) => m.id),
    { offered: catalogue.displayable.map((m) => m.id) },
  );
  const subject = runSubject(run, catalogue);
  const points = run.notice ? [] : giniPoints(run.rows, years, basis);
  const plotted = points.filter((p) => !p.missing);
  const hasFigures = plotted.length > 0;
  const current = points.find((p) => p.year === year.year);
  const withheld = new Set(plotted.filter((p) => p.withheld).map((p) => p.label));
  const { domain, ticks } = divergingAxis([0, ...plotted.filter((p) => !p.withheld).map((p) => p.value)]);
  // Enough decimals that every tick is exact (a change of 0.001 has ticks 0.0002 apart), and no sign on zero
  const decimals = tickDecimals(ticks, 3, 5);
  const tickFormat = (value) => formatGiniChange(value, decimals);
  const controls = run.notice ? null : (
    <ControlBar name="Change in income inequality" options={[{ label: "Housing costs", value: basis, onChange: onBasisChange, options: BASES }]} />
  );
  const withheldNote = withheld.size ? `Withheld: ${[...withheld].join(", ")}.` : null;
  return (
    <ChartCard
      id="gini-change"
      icon="scale"
      title={title}
      description={giniSentence(current, basis, { plural: subject.plural }) ?? GINI_FALLBACK}
      controls={controls}
      download={
        hasFigures
          ? {
              chartRef,
              name: `gini-change-${basis}`,
              exportOptions: { title: `${title}, ${basisWords(basis)}`, logo: CHART_LOGO, notes: [withheldNote].filter(Boolean) },
              csv: () => giniCsv(points, { title: `Change in income inequality (Gini coefficient): ${subject.name}, ${basisWords(basis)}` }),
            }
          : null
      }
      downloadDisabledReason={run.notice ? "Select one policy, or all of them" : "Nothing to download for this choice"}
      chartRef={chartRef}
      testId="gini-change-card"
      info={{ info: run.notice ? SELECTION_INFO : INFO }}
    >
      {run.notice ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status" data-testid="selection-notice">
          <p>{run.notice}</p>
        </div>
      ) : !hasFigures ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status">
          <p>No figures {basisWords(basis)}.</p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={HEIGHT} initialDimension={{ width: 900, height: HEIGHT }}>
          <BarChart data={plotted} margin={chartMargin(narrow)}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="label"
              tick={<YearTick withheld={withheld} short={shortYearLabels(plotted, narrow)} />}
              axisLine={AXIS_LINE}
              tickLine={false}
              interval={0}
              height={withheld.size ? 48 : 32}
            />
            <YAxis
              domain={domain}
              ticks={ticks}
              tickFormatter={tickFormat}
              tick={TICK_STYLE}
              width={axisWidth(ticks, tickFormat)}
              axisLine={false}
              tickLine={false}
            />
            <ReferenceLine y={0} stroke={CHART_COLOURS.zeroLine} strokeWidth={1} />
            {/* A withheld year has no bar and still has its tooltip, which says so */}
            <Tooltip {...TOOLTIP_PROPS} filterNull={false} cursor={{ fill: CHART_COLOURS.hover }} content={<GiniTooltip />} />
            <Bar dataKey="value" name="Change in the Gini coefficient" shape={barShape(["value"])} {...chartMotion()}>
              {plotted.map((p) => (
                <Cell key={p.year} fill={CHART_COLOURS.highlight} fillOpacity={p.year === year.year ? 1 : UNSELECTED_OPACITY} />
              ))}
            </Bar>
            <UnitLabel text="Change in the Gini coefficient" />
          </BarChart>
        </ResponsiveContainer>
      )}
    </ChartCard>
  );
}
