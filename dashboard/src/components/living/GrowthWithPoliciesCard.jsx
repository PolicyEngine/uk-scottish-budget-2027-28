import { useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import ChartCard, { PlaceholderCard } from "../ChartCard";
import ControlBar from "../ControlBar";
import Note from "../Note";
import SeriesToggle from "../SeriesToggle";
import { TOOLTIP_PROPS } from "../ChartTooltip";
import UnitLabel from "../households/UnitLabel";
import { STATE_PENSION_AGE_CAVEAT } from "../outlook/OutlookCards";
import { BASES } from "../poverty/povertyData";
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
  tickDecimals,
  useNarrowViewport,
} from "../../utils/chartTheme";
import { chartMotion } from "../../utils/chartMotion";
import { CHART_LOGO } from "../../utils/chartLogo";
import { MethodLink } from "../../utils/methodLink";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { selectionRun } from "../../utils/selectionRun";
import {
  WITHHELD,
  basisWords,
  currentLawGrowth,
  decileWords,
  formatEffect,
  formatGrowth,
  growthCsv,
  growthPoints,
  growthSentence,
} from "./growthData";
import { runSubject } from "./runSubject";

export const GROWTH_TITLE = "Growth across the distribution, with the policies";
export const GROWTH_FALLBACK =
  "Real change in household income on the year before, by income decile, with and without the selected policies.";

const MINUS = "−";
const HEIGHT = 340;

// Growth in per cent: to two decimals with trailing zeros dropped, so ticks 0.25 apart read 0.25%, 0.5%, 0.75%
const growthTick = (value) => `${value < 0 ? MINUS : ""}${parseFloat(Math.abs(value).toFixed(2))}%`;

// An effect in percentage points: the decimals at which every tick is exact, a sign on all but zero
function effectTick(ticks) {
  const decimals = tickDecimals(ticks, 1, 3);
  return (value) => {
    const text = Math.abs(value).toFixed(decimals);
    return `${Number(text) === 0 ? "" : value < 0 ? MINUS : "+"}${text}`;
  };
}

// A fraction as the chart's figure (per cent, or percentage points), without floating-point noise
const scaled = (value) => (value === null ? null : Math.round(value * 1e8) / 1e6);

/**
 * An income decile's tick: its number; under a decile with no bar because
 * its figures are withheld, the word "withheld" ("–" on a phone, where a
 * decile is narrower than the word); an asterisk after the number where
 * growth under current law is drawn and growth with the policies is
 * withheld. The card's notes name both.
 */
function GrowthTick({ x, y, payload, withheld, partial, narrow, withLabel }) {
  const decile = Number(payload?.value);
  const isWithheld = withheld.has(decile);
  const isPartial = partial.has(decile);
  return (
    <g transform={`translate(${x},${y})`}>
      {isWithheld && <title>{`Income decile ${decile}: withheld, as it rests on too few survey households`}</title>}
      {isPartial && <title>{`Income decile ${decile}: growth ${withLabel.toLowerCase()} is withheld`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {decile}
        {isPartial ? "*" : ""}
      </text>
      {isWithheld && (
        <text
          dy={26}
          dx={narrow ? 0 : decile === 10 ? 6 : decile === 1 ? -6 : 0}
          textAnchor={narrow ? "middle" : decile === 10 ? "end" : decile === 1 ? "start" : "middle"}
          fontSize={11}
          fontStyle="italic"
          fill={CHART_COLOURS.tick}
        >
          {narrow ? "–" : WITHHELD}
        </text>
      )}
    </g>
  );
}

/** One decile's figures: growth under current law and with the policies (when drawn) and the effect; "withheld" for a withheld one. */
function GrowthTooltip({ active, payload, yearLabel, mode, subject }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload?.point;
  if (!point) return null;
  const text = (value, withheld, format) => (withheld ? WITHHELD : value === null ? "–" : format(value));
  const rows = [
    mode === "growth" && {
      key: "baseline",
      name: "Current law",
      colour: CHART_COLOURS.before,
      withheld: point.baselineWithheld,
      text: text(point.baseline, point.baselineWithheld, formatGrowth),
    },
    mode === "growth" && {
      key: "reform",
      name: subject.withLabel,
      colour: CHART_COLOURS.after,
      withheld: point.reformWithheld,
      text: text(point.reform, point.reformWithheld, formatGrowth),
    },
    {
      key: "effect",
      name: subject.effectLabel,
      colour: null,
      withheld: point.effectWithheld,
      text: text(point.effect, point.effectWithheld, formatEffect),
    },
  ].filter(Boolean);
  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-label">
        Income decile {point.decile}, {yearLabel}
      </p>
      {rows.map((row) => (
        <div key={row.key} className="chart-tooltip-row">
          {row.colour && <span className="chart-tooltip-swatch" style={{ background: row.colour }} />}
          <span className="chart-tooltip-name">{row.name}</span>
          <span className={`chart-tooltip-value${row.withheld ? " withheld" : ""}`}>{row.text}</span>
        </div>
      ))}
    </div>
  );
}

function growthInfo({ withBaseline, subject }) {
  return {
    shows: withBaseline
      ? "The real change in each income decile's household income on the year before, under current law and with the selected policies, and the difference the policies make."
      : "The difference the selected policies make to the real change in each income decile's household income on the year before, in percentage points.",
    how: [
      "The effect comes from one run of the model: one policy on its own against current law, or every policy together.",
      withBaseline &&
        "Growth under current law is the Pre-measures forecast's. Growth with the policies is that growth with the effect applied to it.",
      !withBaseline && "A rise in growth is drawn in the gain colour, a fall in the loss colour.",
    ],
    definitions: [{ ref: "incomeGroups" }, { ref: "housingCosts" }, { ref: "real" }, { ref: "points" }, { ref: "withheld" }],
    caveats: [
      `A figure resting on too few survey households is withheld. Growth ${subject.withLabel.toLowerCase()} is withheld wherever growth under current law or the effect is.`,
      "These figures do not add up across policies, so the chart shows one policy on its own or all of them together.",
      withBaseline && STATE_PENSION_AGE_CAVEAT,
    ],
  };
}

const SELECTION_INFO = {
  shows: "The real change in each income decile's household income on the year before, with and without the selected policies.",
  caveats: ["These figures do not add up across policies, so the chart shows one policy on its own or all of them together."],
};

/**
 * Growth across the distribution with the policies, as on the Autumn
 * Budget 2026 dashboard (its GrowthWithMeasuresCard): each income decile's
 * real growth on the year before under current law and with the policies,
 * or the policies' effect alone, for the band's year, before or after
 * housing costs. From results.json's growth_effect and, for current law,
 * the outlook file. The table does not add up across policies, so the card
 * shows one policy or all of them (utils/selectionRun.js).
 *
 * @param {Object} props
 * @param {Array<Object>|undefined} props.rows - results.json growth_effect: absent in an older file, empty before the model has run
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 * @param {Object|null} [props.outlook] - outlook.json, or null when it is not loaded
 * @param {boolean} [props.outlookPending] - The outlook file is still being fetched: no note yet that it is missing
 * @param {"ahc"|"bhc"} props.basis
 * @param {(basis: string) => void} props.onBasisChange
 * @param {React.ReactNode} [props.twin] - The link to the chart without the policies
 */
export default function GrowthWithPoliciesCard(props) {
  const { rows, year, twin = null } = props;
  const title = `${GROWTH_TITLE}, ${year.label}`;
  if (!Array.isArray(rows) || rows.length === 0) {
    return (
      <PlaceholderCard
        icon="bars"
        title={title}
        description={
          <>
            {GROWTH_FALLBACK} {twin}
          </>
        }
        kind={Array.isArray(rows) ? "pending" : "not-available"}
        testId="growth-with-policies-card"
      />
    );
  }
  return <GrowthCard {...props} title={title} />;
}

const BARS = ["baseline", "reform"];

function GrowthCard({ rows, selected = [], year, outlook = null, outlookPending = false, basis = "ahc", onBasisChange = () => {}, twin = null, title }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const [show, setShow] = useState("growth");
  const [bars, setBars] = useState(BARS);
  const [hovered, setHovered] = useState(null);

  const run = selectionRun(
    rows,
    selected.map((m) => m.id),
    { offered: catalogue.displayable.map((m) => m.id) },
  );
  const subject = runSubject(run, catalogue);
  const currentLaw = run.notice ? null : currentLawGrowth(outlook, year.year, basis);
  const points = run.notice ? [] : growthPoints(run.rows, year.year, basis, currentLaw);
  const hasFigures = points.some((p) => !p.missing);
  const withBaseline = currentLaw !== null;
  const mode = withBaseline ? show : "effect";

  const data = points.map((p) => ({
    decile: p.decile,
    point: p,
    baseline: scaled(p.baseline),
    reform: scaled(p.reform),
    effect: scaled(p.effect),
  }));
  const drawn = mode === "growth" ? BARS.filter((key) => bars.includes(key)) : ["effect"];
  const { domain, ticks } = divergingAxis([0, ...data.flatMap((d) => drawn.map((key) => d[key])).filter((v) => v !== null)]);
  const tickFormat = mode === "growth" ? growthTick : effectTick(ticks);

  // No bar at all for the decile; or current law drawn and growth with the policies withheld
  const withheld = new Set(
    points
      .filter((p) => (mode === "growth" ? p.baseline === null && (p.baselineWithheld || p.reformWithheld || p.effectWithheld) : p.effectWithheld))
      .map((p) => p.decile),
  );
  const partial = new Set(mode === "growth" ? points.filter((p) => p.baseline !== null && p.reformWithheld).map((p) => p.decile) : []);
  const withheldNote = withheld.size ? `Withheld: income decile ${decileWords([...withheld])}.` : null;
  const heldCount = withheld.size + partial.size;
  const partialNote = partial.size
    ? `Withheld (marked *): growth ${subject.withLabel.toLowerCase()} in income decile ${decileWords([...partial])}.`
    : null;
  // The effect alone, and every decile's is exactly zero: a line in the plot's place, never an empty axis
  const noEffect = mode === "effect" && hasFigures && points.every((p) => p.missing || (!p.effectWithheld && p.effect === 0));
  const effectOnlyNote =
    hasFigures && !withBaseline && !outlookPending && !noEffect
      ? `Growth under current law is not available for ${year.label}, so this shows ${subject.owner} effect on growth alone.`
      : null;

  const sentence = hasFigures ? growthSentence(points, { yearLabel: year.label, basis, plural: subject.plural }) : null;
  const series = [
    { key: "baseline", label: "Current law", colour: CHART_COLOURS.before, shape: "block" },
    { key: "reform", label: subject.withLabel, colour: CHART_COLOURS.after, shape: "block" },
  ];
  const controls = run.notice ? null : (
    <ControlBar
      name="Growth across the distribution"
      options={[
        {
          label: "Show",
          value: mode,
          onChange: setShow,
          options: [
            {
              value: "growth",
              label: "Growth, with and without",
              summary: "Growth",
              disabled: !withBaseline,
              title: "growth under current law is not available for this year",
            },
            { value: "effect", label: "The effect alone", summary: "Effect alone" },
          ],
        },
        { label: "Housing costs", value: basis, onChange: onBasisChange, options: BASES },
      ]}
    />
  );
  const download = hasFigures
    ? {
        chartRef,
        name: `growth-with-policies-${mode}-${basis}-${year.year}`,
        exportOptions: {
          title,
          logo: CHART_LOGO,
          legendItems:
            mode === "growth" ? series.filter((s) => bars.includes(s.key)).map((s) => ({ color: s.colour, label: s.label, type: "rect" })) : [],
          notes: [withheldNote, partialNote, effectOnlyNote].filter(Boolean),
        },
        csv: () =>
          growthCsv(points, {
            title: `${title}: ${subject.name}, ${basisWords(basis)}`,
            withBaseline,
            withLabel: subject.withLabel,
          }),
        image: !noEffect,
      }
    : null;

  return (
    <ChartCard
      id="growth-with-policies"
      icon="bars"
      title={title}
      description={
        <>
          {sentence ?? GROWTH_FALLBACK} {twin}
        </>
      }
      controls={controls}
      download={download}
      downloadDisabledReason={run.notice ? "Select one policy, or all of them" : "Nothing to download for this year"}
      chartRef={chartRef}
      testId="growth-with-policies-card"
      legend={
        hasFigures && mode === "growth" ? (
          <SeriesToggle series={series} shown={bars} onChange={setBars} onHover={setHovered} label="Bars" lead="Show:" narrow={narrow} />
        ) : null
      }
      info={{ info: run.notice ? SELECTION_INFO : growthInfo({ withBaseline, subject }) }}
    >
      {run.notice ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status" data-testid="selection-notice">
          <p>{run.notice}</p>
        </div>
      ) : !hasFigures ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status">
          <p>
            No figures {basisWords(basis)} for {year.label}.
          </p>
        </div>
      ) : noEffect ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status" data-testid="growth-no-effect">
          <p>
            {subject.plural ? "The policies do" : "This policy does"} not change real income growth {basisWords(basis)} in {year.label}.
          </p>
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={HEIGHT} initialDimension={{ width: 900, height: HEIGHT }}>
          <BarChart data={data} margin={chartMargin(narrow)} barGap={2}>
            <CartesianGrid {...GRID_PROPS} />
            <XAxis
              dataKey="decile"
              tick={<GrowthTick withheld={withheld} partial={partial} narrow={narrow} withLabel={subject.withLabel} />}
              axisLine={AXIS_LINE}
              tickLine={false}
              interval={0}
              height={withheld.size ? 60 : 44}
              label={{ value: "Income decile", position: "insideBottom", offset: 2, style: AXIS_TITLE_STYLE }}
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
            <Tooltip
              {...TOOLTIP_PROPS}
              // A decile whose bars are withheld still has its tooltip, which says so
              filterNull={false}
              cursor={{ fill: CHART_COLOURS.hover }}
              content={<GrowthTooltip yearLabel={year.label} mode={mode} subject={subject} />}
            />
            {mode === "growth" ? (
              series.map((s) => (
                <Bar
                  key={s.key}
                  dataKey={s.key}
                  name={s.label}
                  fill={s.colour}
                  fillOpacity={hovered && hovered !== s.key ? 0.35 : 1}
                  shape={barShape([s.key])}
                  hide={!bars.includes(s.key)}
                  {...chartMotion()}
                />
              ))
            ) : (
              <Bar dataKey="effect" name={subject.effectLabel} shape={barShape(["effect"])} {...chartMotion()}>
                {data.map((d) => (
                  <Cell key={d.decile} fill={(d.effect ?? 0) < 0 ? CHART_COLOURS.loss : CHART_COLOURS.gain} />
                ))}
              </Bar>
            )}
            <UnitLabel text={mode === "growth" ? "Real change on the year before (%)" : "Effect on growth (percentage points)"} />
          </BarChart>
        </ResponsiveContainer>
      )}
      {effectOnlyNote && (
        <div data-testid="growth-effect-only-note">
          <Note>{effectOnlyNote}</Note>
        </div>
      )}
      {hasFigures && (withheldNote || partialNote) && (
        <div data-testid="growth-withheld-note">
          <Note>
            {[withheldNote && narrow ? withheldNote.replace("Withheld:", "Withheld (marked –):") : withheldNote, partialNote]
              .filter(Boolean)
              .join(" ")}{" "}
            {heldCount === 1 ? "It rests" : "Each rests"} on too few survey households (
            <MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
