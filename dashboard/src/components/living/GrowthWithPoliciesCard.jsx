import { useRef, useState } from "react";
import ChartCard, { PlaceholderCard } from "../ChartCard";
import ControlBar from "../ControlBar";
import Note from "../Note";
import ViewToggle from "../ViewToggle";
import { GrowthChart, GrowthTable, PENSION_AGE_YEAR, RampKey, STATE_PENSION_AGE_CAVEAT, pensionAgeNote, samplingNote } from "../outlook/OutlookCards";
import { growthSentence as currentLawSentence, withheldDeciles } from "../outlook/outlookData";
import { BASES } from "./housingCosts";
import { tickDecimals } from "../../utils/chartTheme";
import { CHART_LOGO } from "../../utils/chartLogo";
import { MethodLink } from "../../utils/methodLink";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { selectionRun } from "../../utils/selectionRun";
import { basisWords, changesNothing, chartRows, formatEffect, formatGrowth, growthByYear, growthCsv, growthSentence, yearsIn } from "./growthData";
import { groupingsIn, useGrowthGroups } from "./growthGroups";
import { runSubject } from "./runSubject";

export const GROWTH_TITLE = "Growth across the distribution, with the policies";
export const GROWTH_FALLBACK =
  "Real change in household income on the year before across the income distribution, with the selected policies, for each policy year.";

// What the bars are, as on the Autumn Budget 2026 dashboard (its
// GrowthWithMeasuresCard's SHOWS): the policies' effect first. Each
// description is behind the ⓘ beside "Show".
export const SHOWS = [
  {
    value: "effect",
    label: "Effect (pp)",
    description: "How much the selected policies change each group's real income growth, in percentage points.",
  },
  {
    value: "growth",
    label: "Growth with the policies (%)",
    summary: "Growth (%)",
    description: "Each group's real income growth with the selected policies in place: growth under current law plus the policies' effect.",
  },
];

const MINUS = "−";
const HEIGHT = 320;

// Growth in per cent: to two decimals with trailing zeros dropped, so ticks 0.25 apart read 0.25%, 0.5%, 0.75%
const growthTick = () => (value) => `${value < 0 ? MINUS : ""}${parseFloat(Math.abs(value).toFixed(2))}%`;

// An effect in percentage points: the decimals at which every tick is exact, a sign on all but zero
function effectTick(ticks) {
  const decimals = tickDecimals(ticks, 1, 3);
  return (value) => {
    const text = Math.abs(value).toFixed(decimals);
    return `${Number(text) === 0 ? "" : value < 0 ? MINUS : "+"}${text}`;
  };
}

// An effect in a list headed "in percentage points": the figure alone
const effectText = (value) => formatEffect(value, "");

function growthInfo({ mode, withBaseline, subject, groups }) {
  return {
    shows:
      mode === "growth"
        ? `For each policy year, the real change on the year before in the median household income of each ${groups.share} of people in Scotland, with the selected policies in place.`
        : `For each policy year, the difference the selected policies make to the real change on the year before in the median household income of each ${groups.share} of people in Scotland, in percentage points.`,
    how: [
      "The effect comes from one run of the model: one policy on its own against current law, or every policy together.",
      withBaseline && "Growth with the policies is the Pre-measures forecast's growth under current law with the effect applied to it.",
      groups.about,
    ],
    definitions: [groups.definition, { ref: "housingCosts" }, { ref: "real" }, { ref: "points" }, { ref: "withheld" }],
    caveats: [
      samplingNote(groups),
      `A figure resting on too few survey households is withheld. Growth ${subject.withLabel.toLowerCase()} is withheld wherever growth under current law or the effect is.`,
      "These figures do not add up across policies, so the chart shows one policy on its own or all of them together.",
      withBaseline && STATE_PENSION_AGE_CAVEAT,
    ],
  };
}

const SELECTION_INFO = {
  shows: "The real change in household income on the year before across the income distribution, with and without the selected policies.",
  caveats: ["These figures do not add up across policies, so the chart shows one policy on its own or all of them together."],
};

/**
 * Growth across the distribution with the policies, as on the Autumn
 * Budget 2026 dashboard (its GrowthWithMeasuresCard): every policy year
 * side by side, a bar per income group (fifths or tenths), as its twin on
 * the Pre-measures forecast draws current law. "Show" picks what the bars
 * are: the policies' effect on each group's real growth on the year
 * before, in percentage points, or growth with the policies, before or
 * after housing costs. From results.json's growth_effect and, for growth
 * under current law, the outlook file. Every year is drawn, so the card
 * does not follow the page's Year pill. The table does not add up across
 * policies, so the card shows one policy or all of them
 * (utils/selectionRun.js).
 *
 * @param {Object} props
 * @param {Array<Object>|undefined} props.rows - results.json growth_effect: absent in an older file, empty before the model has run
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {Array<{year: number, label: string}>} [props.years] - The policy years (meta.years); the rows' own years without them
 * @param {Object|null} [props.outlook] - outlook.json, or null when it is not loaded
 * @param {boolean} [props.outlookPending] - The outlook file is still being fetched: no note yet that it is missing
 * @param {"ahc"|"bhc"} props.basis
 * @param {(basis: string) => void} props.onBasisChange
 * @param {React.ReactNode} [props.twin] - The link to the chart without the policies
 */
export default function GrowthWithPoliciesCard(props) {
  const { rows, twin = null } = props;
  if (!Array.isArray(rows) || rows.length === 0) {
    return (
      <PlaceholderCard
        icon="bars"
        title={GROWTH_TITLE}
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
  return <GrowthCard {...props} />;
}

function GrowthCard({ rows, selected = [], years = [], outlook = null, outlookPending = false, basis = "ahc", onBasisChange = () => {}, twin = null }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  // Opens on growth with the policies, as the Autumn Budget card does; the effect is one choice away
  const [show, setShow] = useState("growth");
  const [view, setView] = useState("chart");

  const run = selectionRun(
    rows,
    selected.map((m) => m.id),
    { offered: catalogue.displayable.map((m) => m.id) },
  );
  const subject = runSubject(run, catalogue);
  // Fifths or tenths: the groupings the selection's rows have; the choice is shared with the twin
  const [groups, groupsOption] = useGrowthGroups(groupingsIn(run.rows));
  const byYear = run.notice ? [] : growthByYear(run.rows, years.length ? years : yearsIn(run.rows), basis, outlook, groups);
  const hasFigures = byYear.length > 0;
  // Growth with the policies needs growth under current law: offered once the outlook has it for a year
  const withBaseline = byYear.some((y) => y.hasBaseline);
  const mode = withBaseline ? show : "effect";
  const chart = chartRows(byYear, mode, groups);
  const period = chart.length > 1 ? `${chart[0].label} to ${chart.at(-1).label}` : chart[0]?.label;
  // Every effect exactly zero: a line in the plot's place, never an empty axis
  const noEffect = changesNothing(byYear);
  const drawn = hasFigures && !noEffect;

  const held = withheldDeciles(chart, groups);
  const heldCount = chart.reduce((sum, row) => sum + row.withheld.length, 0);
  const heldNote = held.length ? `Withheld: ${held.join("; ")}.` : null;
  const undrawn = byYear.filter((y) => !y.hasBaseline).map((y) => y.label);
  const baselineNote = !drawn
    ? null
    : !withBaseline
      ? outlookPending
        ? null
        : `Growth under current law is not available, so this shows ${subject.owner} effect on growth alone.`
      : mode === "growth" && undrawn.length
        ? `Growth under current law is not available for ${undrawn.join(", ")}, so ${undrawn.length > 1 ? "those years are" : "that year is"} not drawn. Effect (pp) shows ${undrawn.length > 1 ? "them" : "it"}.`
        : null;
  // The State Pension age note, where growth itself is drawn for 2028-29 or later
  const pensionAge = drawn && mode === "growth" && chart.some((row) => row.year >= PENSION_AGE_YEAR);

  const what = mode === "growth" ? `real change on the year before, ${subject.withLabel.toLowerCase()}` : "effect on real income growth, in percentage points";
  const format = mode === "growth" ? formatGrowth : effectText;
  const sentence = !hasFigures
    ? null
    : mode === "growth"
      ? currentLawSentence(chart, basisWords(basis), { groups, lead: subject.withLabel, format: formatGrowth })
      : growthSentence(chart, { basis, plural: subject.plural, groups });
  const controls = run.notice ? null : (
    <ControlBar
      name="Growth across the distribution"
      options={[
        {
          label: "Show",
          value: mode,
          onChange: setShow,
          options: SHOWS.map((option) =>
            option.value === "growth" ? { ...option, disabled: !withBaseline, title: "growth under current law is not available" } : option,
          ),
        },
        groupsOption,
        { label: "Housing costs", value: basis, onChange: onBasisChange, options: BASES },
      ]}
    />
  );
  const imageNotes = [heldNote, baselineNote, samplingNote(groups), pensionAge && pensionAgeNote(groups, { alone: true })].filter(Boolean);
  const download = hasFigures
    ? {
        chartRef,
        name: `growth-with-policies-${mode}-by-${groups.noun}-${basis}`,
        exportOptions: { title: GROWTH_TITLE, logo: CHART_LOGO, legendItems: groups.legend, notes: imageNotes },
        csv: () =>
          growthCsv(byYear, {
            title: `${GROWTH_TITLE}${period ? `, ${period}` : ""}: ${subject.name}, ${basisWords(basis)}`,
            withBaseline,
            withLabel: subject.withLabel,
            groups,
            notes: [
              samplingNote(groups),
              withBaseline && byYear.some((y) => y.hasBaseline && y.year >= PENSION_AGE_YEAR) && pensionAgeNote(groups, { alone: true }),
            ].filter(Boolean),
          }),
        image: !noEffect,
      }
    : null;
  const legend = drawn ? (
    <>
      {view !== "table" && <RampKey groups={groups} testId="growth-ramp-key" />}
      {heldNote && (
        <p className="chart-withheld-note" data-testid="growth-withheld-note">
          {heldNote} {heldCount === 1 ? "It rests" : "Each rests"} on too few survey households (<MethodLink anchor="disclosure">disclosure</MethodLink>).
        </p>
      )}
      <div data-testid="growth-sampling">
        <Note>{samplingNote(groups)}</Note>
      </div>
      {baselineNote && (
        <div data-testid="growth-current-law-note">
          <Note>{baselineNote}</Note>
        </div>
      )}
      {pensionAge && (
        <div data-testid="growth-pension-age">
          <Note>{pensionAgeNote(groups)}</Note>
        </div>
      )}
    </>
  ) : null;

  return (
    <ChartCard
      id="growth-with-policies"
      icon="bars"
      title={GROWTH_TITLE}
      description={
        <>
          {sentence ?? GROWTH_FALLBACK} {twin}
        </>
      }
      period={period}
      controls={controls}
      actions={drawn ? <ViewToggle value={view} onChange={setView} name={GROWTH_TITLE} /> : null}
      download={download}
      downloadDisabledReason={run.notice ? "Select one policy, or all of them" : "Nothing to download for this selection"}
      chartRef={chartRef}
      testId="growth-with-policies-card"
      legend={legend}
      info={{ info: run.notice ? SELECTION_INFO : growthInfo({ mode, withBaseline, subject, groups }) }}
    >
      {run.notice ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status" data-testid="selection-notice">
          <p>{run.notice}</p>
        </div>
      ) : !hasFigures ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status">
          <p>No figures {basisWords(basis)} for this selection.</p>
        </div>
      ) : noEffect ? (
        <div className="plot-empty" style={{ minHeight: HEIGHT }} role="status" data-testid="growth-no-effect">
          <p>
            {subject.plural ? "The policies do" : "This policy does"} not change real income growth {basisWords(basis)} in{" "}
            {byYear.length > 1 ? `any year from ${byYear[0].label} to ${byYear.at(-1).label}` : byYear[0].label}.
          </p>
        </div>
      ) : view === "table" ? (
        <GrowthTable rows={chart} groups={groups} what={what} format={format} testId="growth-with-policies-table" />
      ) : (
        <GrowthChart
          rows={chart}
          groups={groups}
          unit={mode === "growth" ? "Real change on the year before (%)" : "Effect on growth (percentage points)"}
          what={what}
          format={format}
          tickFormat={mode === "growth" ? growthTick : effectTick}
          testId="growth-with-policies"
        />
      )}
    </ChartCard>
  );
}
