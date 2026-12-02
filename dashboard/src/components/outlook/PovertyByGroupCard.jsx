// Change in poverty by group, as on the Autumn Budget 2026 dashboard (its
// livingStandards/sections/WhoIsInPovertySection.jsx, ported with this
// dashboard's helpers): a dumbbell per group, a filled dot for the end year,
// a hollow ring for the start year, a thin line between them, each value
// beside its mark, the change as a chip on the right, every second row on a
// faint band, and a dashed line for the reference group (all people, or all
// children), named once above the rows. The reader chooses the two years,
// the breakdown and the housing costs. It reads the current-law outlook
// (public/data/outlook.json): povertyByGroupData.js says which tables.
// Relative poverty only: the outlook has no absolute measure.
import { useRef, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar, { Segmented } from "../ControlBar";
import NotAvailable from "../NotAvailable";
import ViewToggle from "../ViewToggle";
import { FloatingTooltip, TooltipRows, useFloatingTooltip } from "../finances/FloatingTooltip";
import useElementWidth from "../../hooks/useElementWidth";
import { CHART_COLOURS, fitTicks, zeroBasedAxis } from "../../utils/chartTheme";
import { CHART_LOGO } from "../../utils/chartLogo";
import { WITHHELD, formatPeople, formatShare } from "./outlookData";
import {
  POVERTY_MEASURES,
  REFERENCE_GROUPS,
  breakdownMeasures,
  formatPointChange,
  povertyBreakdowns,
  povertyGroupCsv,
  povertyGroupRows,
  povertyGroupSentence,
  povertyYears,
  withheldGroupPoints,
} from "./povertyByGroupData";
import "./PovertyByGroupCard.css";

export const POVERTY_GROUPS_TITLE = "Change in poverty by group";
export const POVERTY_GROUPS_FALLBACK = "The share of each group in relative poverty in two years, under current law.";
export const SMALL_GROUPS_CAVEAT =
  "Small groups in Scotland rest on few survey households, so their rates move by points when one or two households cross the poverty line. Read a small group's change as a direction, not as a precise figure.";
export const SPLIT_FLOOR_CAVEAT =
  "A detailed breakdown is shown only when every one of its groups rests on 30 or more survey households in every year. One that does not is left out whole.";

const TEST_ID = "outlook-poverty-groups";
const PLOT_HEIGHT = 300;

// Value labels: their width without a canvas (12px tabular figures), and
// their distance from a mark's centre (the ring's radius and a gap)
const labelWidth = (text) => text.length * 6.8;
const LABEL_GAP = 11;
// A label may run this far past the plot, into the column gap
const LABEL_SPILL = 8;

/**
 * A row's value labels, placed as the Autumn Budget dashboard places them:
 * each on the outer side of its mark (the lower value to the left, the
 * higher to the right), one label where the two read the same, and both on
 * one side ("21.4% → 21.9%") where an outer side has no room. `scale` maps
 * a rate to % of the plot; `width` is the plot's width in px (0 until
 * measured: everything fits). A withheld or absent year has no label.
 */
export function valueLabels(r, scale, width) {
  const px = (v) => (scale(v) / 100) * width;
  const fitsRight = (v, text) => !width || px(v) + LABEL_GAP + labelWidth(text) <= width + LABEL_SPILL;
  const fitsLeft = (v, text) => !width || px(v) - LABEL_GAP - labelWidth(text) >= -LABEL_SPILL;
  const one = (v, text, kind) => ({ key: kind, at: v, side: fitsRight(v, text) ? "right" : "left", kind, text });
  if (r.a === null && r.z === null) return [];
  if (r.a === null) return [one(r.z, formatShare(r.z), "to")];
  if (r.z === null) return [one(r.a, formatShare(r.a), "from")];
  const from = formatShare(r.a);
  const to = formatShare(r.z);
  if (from === to) return [one(r.z, to, "to")];
  const rise = r.z > r.a;
  const [lo, hi] = rise ? [r.a, r.z] : [r.z, r.a];
  const [loText, hiText] = rise ? [from, to] : [to, from];
  if (fitsLeft(lo, loText) && fitsRight(hi, hiText)) {
    return [
      { key: "lo", at: lo, side: "left", kind: rise ? "from" : "to", text: loText },
      { key: "hi", at: hi, side: "right", kind: rise ? "to" : "from", text: hiText },
    ];
  }
  const both = `${from} → ${to}`;
  return [fitsRight(hi, both) ? { key: "both", at: hi, side: "right", kind: "both", text: both } : { key: "both", at: lo, side: "left", kind: "both", text: both }];
}

/** "2027-28", or "27-28" on a phone (ControlBar.css swaps them). */
function YearLabel({ label }) {
  return (
    <>
      <span className="control-bar-year-full">{label}</span>
      <span className="control-bar-year-short">{label.slice(2)}</span>
    </>
  );
}

/**
 * The two years compared, inside the Options popover, as two segmented rows
 * (the Autumn Budget dashboard's YearRangeFields): From and To. The start
 * year has to come before the end year, so the other row's years are off.
 */
function YearRangeFields({ years, from, to, onChange }) {
  const yearOf = (label) => years.find((y) => y.label === label).year;
  const labelOf = (year) => years.find((y) => y.year === year).label;
  const option = (y, disabled, title) => ({
    value: y.label,
    label: <YearLabel label={y.label} />,
    ariaLabel: y.label,
    disabled,
    title: disabled ? title : undefined,
  });
  return (
    <div className="control-bar-years">
      <Segmented
        group={{
          label: "From",
          // Choosing From keeps the popover open for the To year
          keepOpen: true,
          value: labelOf(from),
          onChange: (label) => onChange([yearOf(label), to]),
          options: years.slice(0, -1).map((y) => option(y, y.year >= to, "Choose a year before the end year")),
        }}
      />
      <Segmented
        group={{
          label: "To",
          value: labelOf(to),
          onChange: (label) => onChange([from, yearOf(label)]),
          options: years.slice(1).map((y) => option(y, y.year <= from, "Choose a year after the start year")),
        }}
      />
    </div>
  );
}

const rateText = (value, held) => (held ? WITHHELD : formatShare(value));
const peopleText = (value, held) => (held ? WITHHELD : formatPeople(value));

/** The card's table: a row per group and the reference group, a column per year, the change, and the people where the file counts them. */
function GroupTable({ breakdown, rows, reference, fromLabel, toLabel }) {
  const compared = fromLabel !== null;
  const cell = (key, text, held) => (
    <td key={key} className={`value-cell${held ? " withheld" : ""}`}>
      {text}
    </td>
  );
  return (
    <div className="comparison-table-wrapper">
      <table className="comparison-table pbg-table" data-testid={`${TEST_ID}-table`}>
        <thead>
          <tr>
            <th scope="col">{breakdown.label}</th>
            {compared && (
              <th scope="col" className="num">
                {fromLabel}
              </th>
            )}
            <th scope="col" className="num">
              {toLabel}
            </th>
            {compared && (
              <th scope="col" className="num">
                Change
              </th>
            )}
            {breakdown.people && compared && (
              <th scope="col" className="num">
                People in poverty, {fromLabel}
              </th>
            )}
            {breakdown.people && (
              <th scope="col" className="num">
                People in poverty, {toLabel}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {[...rows, reference].map((r) => (
            <tr key={r.id} className={r === reference ? "pbg-table-reference" : undefined}>
              <th scope="row">{r.label}</th>
              {compared && cell("a", rateText(r.a, r.aHeld), r.aHeld)}
              {cell("z", rateText(r.z, r.zHeld), r.zHeld)}
              {compared && cell("d", r.aHeld || r.zHeld ? WITHHELD : formatPointChange(r.d), r.aHeld || r.zHeld)}
              {r.people && compared && cell("pa", peopleText(r.people.a, r.people.aHeld), r.people.aHeld)}
              {r.people && cell("pz", peopleText(r.people.z, r.people.zHeld), r.people.zHeld)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * @param {Object} props
 * @param {Object} props.doc - outlook.json
 * @param {{caveats: string[], sources: Object[], method: Object}} [props.shared] - What every
 *   outlook card's "About this chart" shares (OutlookCards' sharedInfo)
 */
export default function PovertyByGroupCard({ doc, shared = {} }) {
  const chartRef = useRef(null);
  const plotRef = useRef(null);
  // The plot's width, so a value label that would run out of it moves
  const [plotWidthRef, plotWidth] = useElementWidth();
  const [view, setView] = useState("chart");
  const [breakdownChoice, setBreakdown] = useState(null);
  const [measureChoice, setMeasure] = useState(POVERTY_MEASURES[0].value);
  const [rangeChoice, setRange] = useState(null);

  const years = povertyYears(doc);
  const breakdowns = povertyBreakdowns(doc);
  const breakdown = breakdowns.find((b) => b.id === breakdownChoice) ?? breakdowns[0];
  // The two years compared: the file's first and last until the reader chooses
  const known = (year) => years.some((y) => y.year === year);
  const [from, to] =
    rangeChoice && known(rangeChoice[0]) && known(rangeChoice[1]) && rangeChoice[0] < rangeChoice[1]
      ? rangeChoice
      : [years.length > 1 ? years[0].year : null, years.at(-1)?.year];
  const measures = breakdown ? breakdownMeasures(doc, breakdown) : [];
  // A measure the breakdown lacks falls back to its first; the Options pill shows the one drawn
  const measure = measures.includes(measureChoice) ? measureChoice : measures[0];
  // Cleared when the breakdown, the measure or the years change, so it never shows a row that has gone
  const { tip, handlers } = useFloatingTooltip(plotRef, `${breakdown?.id}-${measure}-${from}-${to}`);

  const read = breakdown && measure && to !== undefined ? povertyGroupRows(doc, breakdown, measure, from, to) : { rows: [], reference: null };
  const { rows, reference } = read;
  if (!rows.length) {
    return (
      <ChartCard id={TEST_ID} icon="users" title={POVERTY_GROUPS_TITLE} description={POVERTY_GROUPS_FALLBACK} testId={TEST_ID} info={{ info: aboutCard({ shared }) }}>
        <NotAvailable height={PLOT_HEIGHT} />
      </ChartCard>
    );
  }

  const labelOf = (year) => years.find((y) => y.year === year)?.label ?? null;
  const fromLabel = from === null ? null : labelOf(from);
  const toLabel = labelOf(to);
  const compared = fromLabel !== null;
  const period = compared ? `${fromLabel} to ${toLabel}` : toLabel;
  const words = POVERTY_MEASURES.find((m) => m.value === measure).words;
  const group = REFERENCE_GROUPS[breakdown.of];

  // The axis, in per cent from 0; with every figure withheld there is none
  const values = [...rows.flatMap((r) => [r.a, r.z]), reference.z].filter((v) => v !== null).map((v) => v * 100);
  const round = values.length ? zeroBasedAxis(values) : { domain: [0, 1], ticks: [] };
  const tickText = (tick) => `${tick}%`;
  // Only the ticks whose labels fit the measured plot (always 0%)
  const ticks = fitTicks(round.ticks, round.domain, plotWidth, tickText);
  const [x0, x1] = round.domain;
  const scale = (rate) => ((rate * 100 - x0) / (x1 - x0)) * 100;
  const pos = (rate) => `${scale(rate)}%`;

  const held = withheldGroupPoints(rows, reference, fromLabel, toLabel);
  const heldNote = held.length ? `Withheld: ${held.join("; ")}.` : null;
  const title = POVERTY_GROUPS_TITLE;
  const sentence = povertyGroupSentence(rows, { of: breakdown.of, words, fromLabel, toLabel });
  const what = `relative poverty ${words}`;

  const controls = (
    // The card's one Options pill, as on the Autumn Budget dashboard: the years compared, the breakdown, then housing costs
    <ControlBar
      name={title}
      options={[
        years.length > 2 && {
          label: "Years compared",
          summary: `${fromLabel} → ${toLabel}`,
          control: <YearRangeFields years={years} from={from} to={to} onChange={setRange} />,
        },
        breakdowns.length > 1 && {
          label: "Breakdown",
          value: breakdown.id,
          onChange: setBreakdown,
          stacked: breakdowns.length > 3,
          options: breakdowns.map((b) => ({ value: b.id, label: b.label })),
        },
        {
          label: "Housing costs",
          value: measure,
          onChange: setMeasure,
          options: POVERTY_MEASURES.map((m) => ({
            value: m.value,
            label: m.label,
            disabled: !measures.includes(m.value),
            title: measures.includes(m.value) ? undefined : "Not available for this breakdown",
          })),
        },
      ]}
    />
  );

  const legend = (
    <>
      {view !== "table" && (
        <span className="pbg-key" data-testid={`${TEST_ID}-key`}>
          <span>
            <i className="dot" /> {toLabel}
          </span>
          {compared && (
            <span>
              <i className="ring" /> {fromLabel}
            </span>
          )}
          {reference.z !== null && (
            <span>
              <i className="line" /> {reference.label}, {toLabel}
            </span>
          )}
        </span>
      )}
      {heldNote && (
        <p className="chart-withheld-note" data-testid={`${TEST_ID}-withheld`}>
          {heldNote}
        </p>
      )}
    </>
  );

  return (
    <ChartCard
      id={TEST_ID}
      icon="users"
      title={title}
      description={sentence ?? POVERTY_GROUPS_FALLBACK}
      period={period}
      chartRef={chartRef}
      testId={TEST_ID}
      controls={controls}
      actions={<ViewToggle value={view} onChange={setView} name={title} />}
      download={{
        chartRef,
        name: `poverty-by-group-${breakdown.id}-${measure}`.replace(/_/g, "-"),
        // The image is the plot and its key as the page draws them (a chart in HTML): the withheld note is in the key
        exportOptions: { title: `${title}: ${breakdown.label.toLowerCase()} (${what})`, logo: CHART_LOGO },
        csv: () =>
          povertyGroupCsv({ title: `${title}: ${breakdown.label.toLowerCase()}, ${what}, ${period}`, breakdown, rows, reference, words, fromLabel, toLabel }),
      }}
      legend={legend}
      info={{ info: aboutCard({ shared, breakdown, group, what, fromLabel, toLabel, reference }) }}
    >
      {view === "table" ? (
        <GroupTable breakdown={breakdown} rows={rows} reference={reference} fromLabel={fromLabel} toLabel={toLabel} />
      ) : (
        <div
          ref={plotRef}
          className="pbg"
          role="table"
          aria-label={`${breakdown.label}: ${what}, ${compared ? `${toLabel} beside ${fromLabel}` : toLabel}`}
          data-testid={`${TEST_ID}-rows`}
        >
          {/* The reference group's rate, said once above the rows, and the change column's heading */}
          <div className="pbg-row pbg-head" aria-hidden="true">
            <span className="pbg-name" />
            <span className="pbg-plot">
              {reference.z !== null && (
                <span className="pbg-all-label" style={{ left: pos(reference.z) }} data-testid={`${TEST_ID}-reference`}>
                  {reference.label} {formatShare(reference.z)}
                </span>
              )}
            </span>
            <span className="pbg-values">{compared ? "Change" : ""}</span>
          </div>
          {rows.map((r, index) => {
            const flat = r.d === null || r.d === 0;
            // A fall in poverty is good (the gain colour); a rise is the loss colour
            const tone = flat ? "" : r.d < 0 ? " more" : " less";
            // The word, and the year where only one of the two is withheld
            const heldText = r.aHeld && r.zHeld ? WITHHELD : r.zHeld ? `${toLabel} ${WITHHELD}` : r.aHeld ? `${fromLabel} ${WITHHELD}` : null;
            return (
              <div
                key={r.id}
                className={`pbg-row row-band has-tooltip${index % 2 === 0 ? " is-banded" : ""}`}
                role="row"
                tabIndex={0}
                data-testid={`poverty-group-${r.id}`}
                aria-label={`${r.label}: ${toLabel} ${rateText(r.z, r.zHeld)}${compared ? `, ${fromLabel} ${rateText(r.a, r.aHeld)}` : ""}`}
                {...handlers(
                  r.id,
                  <TooltipRows
                    label={`${r.label}: ${what}`}
                    rows={[
                      { key: "to", name: toLabel, text: rateText(r.z, r.zHeld), color: CHART_COLOURS.gain },
                      compared && { key: "from", name: fromLabel, text: rateText(r.a, r.aHeld), color: CHART_COLOURS.before },
                      r.d !== null && {
                        key: "change",
                        name: "Change",
                        text: r.d === 0 ? "No change" : formatPointChange(r.d),
                        color: r.d === 0 ? CHART_COLOURS.noChange : r.d < 0 ? CHART_COLOURS.gain : CHART_COLOURS.loss,
                      },
                      r.people &&
                        (r.people.z !== null || r.people.zHeld) && {
                          key: "people-to",
                          name: `People in poverty, ${toLabel}`,
                          text: peopleText(r.people.z, r.people.zHeld),
                          color: CHART_COLOURS.gain,
                        },
                      r.people &&
                        compared &&
                        (r.people.a !== null || r.people.aHeld) && {
                          key: "people-from",
                          name: `People in poverty, ${fromLabel}`,
                          text: peopleText(r.people.a, r.people.aHeld),
                          color: CHART_COLOURS.before,
                        },
                      (reference.z !== null || reference.zHeld) && {
                        key: "all",
                        name: `${reference.label}, ${toLabel}`,
                        text: rateText(reference.z, reference.zHeld),
                        color: CHART_COLOURS.reference,
                      },
                    ].filter(Boolean)}
                  />,
                )}
              >
                <span className="pbg-name" role="rowheader">
                  <span className="pbg-label">{r.label}</span>
                </span>
                <span className="pbg-plot" role="cell">
                  {ticks.map((t) => (
                    <span key={t} className={`pbg-grid${t === 0 ? " is-zero" : ""}`} style={{ left: `${((t - x0) / (x1 - x0)) * 100}%` }} />
                  ))}
                  {reference.z !== null && <span className="pbg-all" style={{ left: pos(reference.z) }} />}
                  {r.a !== null && r.z !== null && !flat && (
                    <span className="pbg-link" style={{ left: pos(Math.min(r.a, r.z)), width: `${scale(Math.max(r.a, r.z)) - scale(Math.min(r.a, r.z))}%` }} />
                  )}
                  {r.a !== null && <span className="pbg-ring" data-mark="from" style={{ left: pos(r.a) }} />}
                  {r.z !== null && <span className="pbg-dot" data-mark="to" style={{ left: pos(r.z) }} />}
                  {valueLabels(r, scale, plotWidth).map((l) => (
                    <span key={l.key} className={`pbg-value ${l.side} ${l.kind}`} style={{ left: pos(l.at) }}>
                      {l.text}
                    </span>
                  ))}
                </span>
                <span className="pbg-values" role="cell">
                  {heldText ? (
                    <span className="pbg-held withheld">{heldText}</span>
                  ) : (
                    r.d !== null && (
                      <span className={`pbg-chip${tone}`} data-testid={`poverty-group-change-${r.id}`}>
                        {formatPointChange(r.d)}
                      </span>
                    )
                  )}
                </span>
              </div>
            );
          })}
          {/* The ticks, then the unit, as the dumbbell's own axis */}
          <div className="pbg-axis" aria-hidden="true">
            <div className="pbg-row">
              <span className="pbg-name" />
              <span className="pbg-plot" ref={plotWidthRef}>
                {ticks.map((t) => (
                  <span key={t} className="pbg-tick" style={{ left: `${((t - x0) / (x1 - x0)) * 100}%` }}>
                    {tickText(t)}
                  </span>
                ))}
              </span>
              <span className="pbg-values" />
            </div>
            <p className="pbg-unit">Share of {group.members} in poverty</p>
          </div>
          <FloatingTooltip tip={tip} />
        </div>
      )}
    </ChartCard>
  );
}

/** The card's "About this chart": what it shows, how it is worked out, and what to keep in mind for small groups. */
function aboutCard({ shared, breakdown, group, what, fromLabel, toLabel, reference }) {
  const drawn = Boolean(breakdown);
  const compared = drawn && fromLabel !== null;
  return {
    shows: !drawn
      ? "For each group of people in Scotland, the share in relative poverty in two years, under current law, and the change between them."
      : compared
        ? `For each group, the share of its ${group.members} in Scotland in ${what} under current law, in two years: a ring for ${fromLabel}, a dot for ${toLabel}, and the change between them in percentage points. The dashed line is ${reference.label.toLowerCase()} in ${toLabel}.`
        : `For each group, the share of its ${group.members} in Scotland in ${what} under current law in ${toLabel}. The dashed line is ${reference.label.toLowerCase()}.`,
    how: [
      "Relative poverty as the Scottish Government measures it: equivalised household income below 60% of the UK median for the same year.",
      drawn &&
        (breakdown.people
          ? "Children, working-age adults and pensioners as Households Below Average Income defines them. Together they are all people."
          : `The groups divide ${reference.label.toLowerCase()} in Scotland${breakdown.of === "children" ? "" : ", children included"}.`),
      compared && "The change is worked out from the two rates as shown, to one decimal place. A fall in poverty is in the gain colour, a rise in the loss colour.",
      drawn && "The rows run from the highest rate in the end year to the lowest.",
    ],
    definitions: [{ ref: "relativePoverty" }, { ref: "housingCosts" }, { ref: "points" }, { ref: "withheld" }],
    caveats: [SMALL_GROUPS_CAVEAT, SPLIT_FLOOR_CAVEAT, ...(shared.caveats ?? [])],
    sources: shared.sources,
    method: shared.method,
  };
}
