import { useRef } from "react";
import ChartCard, { PlaceholderCard } from "../ChartCard";
import ControlBar from "../ControlBar";
import MeasureRowLabel from "../MeasureRowLabel";
import Note from "../Note";
import { METHOD_ANCHORS } from "../methodology/anchors";
import useElementWidth from "../../hooks/useElementWidth";
import { CHART_COLOURS, MAGNITUDE_RAMPS, divergingAxis, fitTicks, tickDecimals } from "../../utils/chartTheme";
import { CHART_LOGO } from "../../utils/chartLogo";
import { MethodLink } from "../../utils/methodLink";
import { shortNameOf } from "../../utils/policyDetails";
import { BASES, basisLabel, formatPoints } from "./povertyData";
import { GROUPS_DEFINITION, groupOf, groupOption, offeredGroups, resolveGroup } from "./povertyGroup";
import {
  WITHHELD,
  hasPolicyRows,
  pointDecimals,
  policyPovertyCsv,
  policyPovertyName,
  policyPovertyRows,
  policyPovertySentence,
} from "./policyPovertyData";
import "./PolicyPovertyCard.css";

/** "Which policies move poverty" for all people (the Autumn Budget's title), "… among children" and so on for a group. */
export const policyPovertyTitle = (group) => `Which policies move poverty${groupOf(group).among}`;

/** The card's sentence when it has none of its own: what the card shows, for the group. */
export const policyPovertyFallback = (group) =>
  `The change in the poverty rate${groupOf(group).among} from each selected policy on its own, largest first.`;

const MINUS = "−";

const info = (group, grouped) => ({
  shows: `The change in the share of ${groupOf(group).who} in Scotland in relative poverty from each selected policy on its own, in the band's year, largest first; then from all the policies together.`,
  how: [
    "Each policy's bar is one run of the model: that policy on its own against current law. The last bar is one run of every policy together.",
    "A fall in poverty is drawn in the gain colour, a rise in the loss colour; the bar for all the policies together is darker.",
  ],
  definitions: [
    { ref: "relativePoverty" },
    { ref: "housingCosts" },
    { ref: "points" },
    grouped && GROUPS_DEFINITION,
    { ref: "ownRuns" },
    { ref: "withheld" },
  ],
  caveats: [
    "A figure resting on too few survey households is withheld. Where one policy's figure for a year is withheld and the figure for all the policies is shown, a second policy's is withheld with it, so the figure for all the policies cannot give it back.",
    "These figures do not add up across policies: policies interact, so their own changes need not sum to the change from all of them together.",
  ],
  method: { anchor: METHOD_ANCHORS.poverty, label: "Poverty" },
});

/**
 * The axis under the rows: the round ticks whose labels fit the track's
 * measured width (chartTheme.fitTicks: 0 always, fewer on a phone), the
 * first starting and the last ending at its tick, inside the track.
 */
function TrackTicks({ ticks, domain, format, pos }) {
  const [ref, width] = useElementWidth();
  const [lo, hi] = domain;
  const shown = fitTicks(ticks, domain, width, format, { inside: true });
  return (
    <span className="pp-track" ref={ref}>
      {shown.map((tick) => (
        <span key={tick} className={`pp-tick${tick === lo ? " is-start" : tick === hi ? " is-end" : ""}`} style={{ left: `${pos(tick)}%` }}>
          {format(tick)}
        </span>
      ))}
    </span>
  );
}

/**
 * Which policies move poverty, as on the Autumn Budget 2026 dashboard (its
 * MeasuresPovertyCard): each selected policy's own change in the poverty
 * rate of one group of people in the band's year as a bar from zero,
 * largest first, then all the policies together as a darker, taller bar
 * under a rule. Nothing is added up: each row reads one run. A withheld
 * row reads "withheld" and has no bar. Before or after housing costs and
 * the people follow the card above (PovertyView holds the choices).
 *
 * @param {Object} props
 * @param {Array<Object>|undefined} props.rows - results.json poverty: absent in an older file, empty before the model has run
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 * @param {"ahc"|"bhc"} props.basis
 * @param {(basis: string) => void} props.onBasisChange
 * @param {string} [props.group] - The group asked for; the file's default when it has no rows for it
 * @param {(group: string) => void} props.onGroupChange
 */
export default function PolicyPovertyCard(props) {
  const { rows, year } = props;
  const group = resolveGroup(rows, props.group);
  const title = `${policyPovertyTitle(group)}, ${year.label}`;
  // No table, or a table with the package's rows only for these people: an older file
  if (!Array.isArray(rows) || rows.length === 0 || !hasPolicyRows(rows, group)) {
    return (
      <PlaceholderCard
        icon="bars"
        title={title}
        description={policyPovertyFallback(group)}
        kind={Array.isArray(rows) && rows.length === 0 ? "pending" : "not-available"}
        testId="poverty-policies-card"
      />
    );
  }
  return <PolicyCard {...props} group={group} title={title} />;
}

function PolicyCard({ rows, selected = [], year, basis = "ahc", onBasisChange = () => {}, group, onGroupChange = () => {}, title }) {
  const chartRef = useRef(null);
  const { poverty, slug } = groupOf(group);
  const read = policyPovertyRows(rows, selected, year.year, basis, group);
  const steps = [...read.policies, ...(read.together ? [read.together] : [])];
  const changes = steps.filter((step) => !step.withheld).map((step) => step.change);
  const decimals = pointDecimals(changes);
  const { domain, ticks } = divergingAxis([0, ...changes]);
  const [lo, hi] = domain;
  const pos = (value) => (hi === lo ? 50 : ((value - lo) / (hi - lo)) * 100);
  // Enough decimals that no two ticks read the same, and no sign on zero
  const tickPlaces = tickDecimals(ticks, 1, 3);
  const tickFormat = (value) => {
    const text = Math.abs(value).toFixed(tickPlaces);
    return `${Number(text) === 0 ? "" : value < 0 ? MINUS : "+"}${text}`;
  };
  const valueText = (step) => (step.withheld ? WITHHELD : step.change === 0 ? "No change" : formatPoints(step.change, decimals));
  // A fall in poverty in the gain colour, a rise in the loss colour; all the policies together a darker step
  const fill = (step) =>
    step.kind === "package" ? MAGNITUDE_RAMPS[step.change <= 0 ? "gain" : "loss"][0] : step.change <= 0 ? CHART_COLOURS.gain : CHART_COLOURS.loss;
  const held = read.policies.filter((step) => step.withheld);
  const line = `relative poverty ${basisLabel(basis).toLowerCase()}`;
  const hasRows = read.policies.length > 0;
  const sentence = hasRows ? policyPovertySentence(read, { yearLabel: year.label, basis, decimals }) : null;
  const controls = (
    <ControlBar
      name={policyPovertyTitle(group)}
      options={[{ label: "Housing costs", value: basis, onChange: onBasisChange, options: BASES }, groupOption(rows, group, onGroupChange)]}
    />
  );
  return (
    <ChartCard
      icon="bars"
      title={title}
      description={sentence ?? policyPovertyFallback(group)}
      controls={controls}
      download={
        hasRows
          ? {
              chartRef,
              name: `poverty-by-policy-${slug}-${basis}-${year.year}`,
              exportOptions: { title: `${title} (${line})`, logo: CHART_LOGO },
              csv: () => policyPovertyCsv(read, { yearLabel: year.label, basis }),
            }
          : null
      }
      downloadDisabledReason={selected.length ? "Nothing to download for this year" : "Select a policy"}
      chartRef={chartRef}
      testId="poverty-policies-card"
      info={{ info: info(group, offeredGroups(rows).length > 1) }}
    >
      {!hasRows ? (
        <div className="plot-empty" style={{ minHeight: 220 }} role="status" data-testid="poverty-policies-empty">
          <p>
            {selected.length
              ? `None of the selected policies has a ${poverty} figure for ${year.label}.`
              : `Select one or more policies to see each one's own change in ${poverty}.`}
          </p>
        </div>
      ) : (
        <div className="pp-wrap">
          <div className="pp" role="table" aria-label={policyPovertyName(group, year.label)} data-testid="poverty-policies-rows">
            {steps.map((step, index) => {
              const left = Math.min(pos(0), pos(step.change ?? 0));
              const width = Math.max(Math.abs(pos(step.change ?? 0) - pos(0)), 0.6);
              return (
                <div
                  key={step.id}
                  className={`pp-row pp-${step.kind} row-band${index % 2 === 0 ? " is-banded" : ""}`}
                  role="row"
                  data-testid={`poverty-policy-${step.id}`}
                >
                  <span className="pp-label" role="rowheader">
                    {step.kind === "policy" ? <MeasureRowLabel measure={step.measure} name={step.name} /> : step.name}
                  </span>
                  {/* The bar repeats the value beside it, so it is hidden from screen readers */}
                  <span className="pp-track" aria-hidden="true">
                    {ticks.map((tick) => (
                      <span key={tick} className={`pp-grid${tick === 0 ? " pp-zero" : ""}`} style={{ left: `${pos(tick)}%` }} />
                    ))}
                    {!step.withheld && step.change !== 0 && (
                      <span className="pp-bar" data-testid={`poverty-bar-${step.id}`} style={{ left: `${left}%`, width: `${width}%`, background: fill(step) }} />
                    )}
                  </span>
                  <span className={`pp-value row-band-value${step.withheld ? " withheld" : ""}`} role="cell">
                    {valueText(step)}
                  </span>
                </div>
              );
            })}
            <div className="pp-row pp-axis" aria-hidden="true">
              <span className="pp-label" />
              <TrackTicks ticks={ticks} domain={domain} format={tickFormat} pos={pos} />
              <span className="pp-value" />
            </div>
            <div className="pp-row pp-caption" aria-hidden="true">
              <span className="pp-label" />
              <span className="pp-track">Change in the rate (points)</span>
              <span className="pp-value" />
            </div>
          </div>
        </div>
      )}
      {hasRows && read.together && (
        <div data-testid="poverty-not-additive-note">
          <Note>The last bar is one run of every policy together. The policies&apos; own changes do not add up to it.</Note>
        </div>
      )}
      {hasRows && held.length > 0 && (
        <div data-testid="poverty-withheld-note">
          <Note>
            Withheld: {held.length === read.policies.length ? "each selected policy's own change" : held.map((step) => step.name).join("; ")}. A
            figure resting on too few survey households is withheld. Where the figure for all the policies is shown, other
            policies&apos; figures are withheld with it, so that it cannot be worked out (
            <MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
      {hasRows && read.absent.length > 0 && (
        <div data-testid="poverty-absent-note">
          <Note>
            No {poverty} figure for {year.label}: {read.absent.map((measure) => shortNameOf(measure)).join("; ")}.
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
