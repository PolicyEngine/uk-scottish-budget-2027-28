import { useRef } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import ControlBar from "../ControlBar";
import UnitLabel from "../households/UnitLabel";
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
  shortFiscalYearTick,
  tickDecimals,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { CHART_LOGO } from "../../utils/chartLogo";
import { formatShare } from "../../utils/format";
import { BASES, basisLabel, formatPoints, povertyCsv, povertyPoints, povertySentence, shareInPoverty } from "./povertyData";
import { GROUPS_DEFINITION, groupOf, groupOption, offeredGroups, resolveGroup, usePovertyGroupParam } from "./povertyGroup";
import { useBasisParam } from "../../utils/basisParam";
import "./poverty.css";

// A change in the number of people, signed with a true minus, as the headline tile has it
const signedCount = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("en-GB")}`;

// The address keeps the choice when it is not the default (?poverty=bhc)
export const POVERTY_BASIS_PARAM = "poverty";

/** "Change in the poverty rate" for all people (the Autumn Budget's title), "… among children" and so on for a group. */
export const povertyRateTitle = (group) => `Change in the poverty rate${groupOf(group).among}`;

const info = (group, grouped) => ({
  shows: `The change in the share of ${groupOf(group).who} in Scotland in relative poverty, with every measure together, in each year; the band's year is the darker bar.`,
  how: [
    "One run of every measure together against current law: poverty changes do not add across measures, so they do not follow the policy selection.",
    "A fall in poverty is drawn in the gain colour, a rise in the loss colour.",
  ],
  definitions: [{ ref: "relativePoverty" }, { ref: "housingCosts" }, { ref: "points" }, grouped && GROUPS_DEFINITION, { ref: "withheld" }],
});

/**
 * The short year labels a phone needs when the full ones would touch: with
 * more than three years, "2027-28" is drawn as "27–28"; null otherwise.
 */
export function shortYearLabels(points, narrow) {
  return narrow && points.length > 3 ? new Map(points.map((p) => [p.label, shortFiscalYearTick(p.year)])) : null;
}

/**
 * A year's tick: its label (`short`: a Map of label to a shorter one, for a
 * phone), and under a withheld year the word "withheld" (with a title
 * saying why).
 */
export function YearTick({ x, y, payload, withheld, short = null }) {
  const isWithheld = withheld.has(payload?.value);
  return (
    <g transform={`translate(${x},${y})`}>
      {isWithheld && <title>{`${payload.value}: withheld, as it rests on too few survey households`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {short?.get(payload?.value) ?? payload?.value}
      </text>
      {isWithheld && (
        <text dy={26} textAnchor="middle" fontSize={11} fontStyle="italic" fill={CHART_COLOURS.tick}>
          withheld
        </text>
      )}
    </g>
  );
}

function PovertyTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">{point.label}</p>
      <div className="chart-tooltip-row">
        <span className="chart-tooltip-name">Change in the rate</span>
        <span className="chart-tooltip-value">{point.withheld ? "withheld" : formatPoints(point.change)}</span>
      </div>
    </div>
  );
}

/**
 * Poverty, every measure together, in the Autumn Budget dashboard's
 * poverty card style (its SummaryMetricChart): the change in the rate by
 * year, the band's year full strength and the others faded, with before or
 * after housing costs and the people (all people, children, working-age
 * adults, pensioners: the groups the file has rows for) in its Options;
 * under it the band's year's figures (current law, with the measures,
 * people of the group). The poverty line is relative poverty: the file
 * has no absolute poverty, so the Autumn Budget's choice of line is not
 * offered. Shown once the model has run.
 */
export default function PovertyRateCard({ rows = [], years, year, basis: givenBasis, onBasisChange, group: givenGroup, onGroupChange }) {
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  // The view may hold the choices, so the card under this one follows them (PovertyView); alone, the card holds its own
  const [ownBasis, setOwnBasis] = useBasisParam(POVERTY_BASIS_PARAM);
  const basis = givenBasis ?? ownBasis;
  const setBasis = onBasisChange ?? setOwnBasis;
  const [ownGroup, setOwnGroup] = usePovertyGroupParam();
  const group = resolveGroup(rows, givenGroup ?? ownGroup);
  const setGroup = onGroupChange ?? setOwnGroup;
  const { Who, slug } = groupOf(group);
  const points = povertyPoints(rows, years, basis, group);
  const published = points.some((p) => !p.missing);
  const current = points.find((p) => p.year === year.year);
  const withheld = new Set(points.filter((p) => p.withheld).map((p) => p.label));
  const plotted = points.filter((p) => !p.missing).map((p) => ({ ...p, bar: p.change }));
  const { domain, ticks } = divergingAxis([0, ...plotted.filter((p) => !p.withheld).map((p) => p.change)]);
  // Enough decimals that no two ticks read the same (a change of 0.1 points has ticks 0.02 apart), and no sign on a
  // tick that rounds to zero
  const decimals = tickDecimals(ticks, 1, 3);
  const tickFormat = (value) => {
    const text = Math.abs(value).toFixed(decimals);
    const zero = Number(text) === 0;
    return `${zero ? "" : value < 0 ? "−" : "+"}${text}`;
  };
  const title = povertyRateTitle(group);
  const controls = (
    <ControlBar
      name={title}
      options={[
        {
          label: "Housing costs",
          value: basis,
          onChange: setBasis,
          options: BASES,
        },
        groupOption(rows, group, setGroup),
      ]}
    />
  );
  const tiles = current && !current.missing && [
    { key: "baseline", label: `${Who} in poverty, current law`, value: current.withheld ? "withheld" : formatShare(current.baseline) },
    { key: "reform", label: `${Who} in poverty, with the measures`, value: current.withheld ? "withheld" : formatShare(current.reform) },
    { key: "count", label: `${Who} in poverty, change`, value: current.withheld ? "withheld" : signedCount(current.count) },
  ];
  return (
    <ChartCard
      icon="users"
      title={title}
      description={povertySentence(current, basis) ?? `The change in ${shareInPoverty(group, basis)}, every measure together.`}
      controls={controls}
      download={
        published
          ? {
              chartRef,
              name: `poverty-rate-${slug}-${basis}`,
              exportOptions: { title: `${title} (relative poverty), ${basisLabel(basis).toLowerCase()}`, logo: CHART_LOGO },
              csv: () => povertyCsv(points, basis),
            }
          : null
      }
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      info={published ? { info: info(group, offeredGroups(rows).length > 1) } : null}
      testId="poverty-rate-card"
    >
      {published ? (
        <>
          <ResponsiveContainer width="100%" height={300} initialDimension={{ width: 900, height: 300 }}>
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
              <Tooltip {...TOOLTIP_PROPS} cursor={{ fill: CHART_COLOURS.hover }} content={<PovertyTooltip />} />
              <Bar dataKey="bar" name="Change in the rate" shape={barShape(["bar"])} {...chartMotion()}>
                {plotted.map((p) => (
                  <Cell
                    key={p.year}
                    fill={(p.change ?? 0) <= 0 ? CHART_COLOURS.gain : CHART_COLOURS.loss}
                    fillOpacity={p.year === year.year ? 1 : UNSELECTED_OPACITY}
                  />
                ))}
              </Bar>
              <UnitLabel text="Change (points)" />
            </BarChart>
          </ResponsiveContainer>
          {tiles && (
            <div className="stat-tiles-row poverty-tiles" style={{ "--stat-count": tiles.length }} data-testid="poverty-tiles">
              {tiles.map((t) => (
                <div key={t.key} className="stat-tile">
                  <p className={`stat-value${t.value === "withheld" ? " withheld" : ""}`}>{t.value}</p>
                  <p className="stat-label">{t.label}</p>
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <NotAvailable kind="pending" height={300} />
      )}
    </ChartCard>
  );
}
