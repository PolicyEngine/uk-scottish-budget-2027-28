import { useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import ControlBar from "../ControlBar";
import MeasureRowLabel from "../MeasureRowLabel";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import useElementWidth from "../../hooks/useElementWidth";
import { AGE_UNIT } from "./AgeChangeChart";
import {
  AGE_GROUPS,
  AGE_POLICIES_INFO,
  WITHHELD,
  figureText,
  groupLabel,
  hasAgeFigures,
  noAgeFiguresNote,
  policyCsv,
  policyRows,
  policySentence,
  poundTickFormat,
  withoutAgeFigures,
} from "./ageData";
import { CHART_LOGO } from "../../utils/chartLogo";
import { CHART_COLOURS, divergingAxis, fitTicks } from "../../utils/chartTheme";
import { MethodLink } from "../../utils/methodLink";
import "./AgeCards.css";

const DESCRIPTION = "Average change in household income from each policy, for two age groups side by side.";
export const DEFAULT_POLICY_BANDS = ["16-24", "65+"];
// The first group in the page's teal, the second in the reference grey, as Change by year's bars
const COLOURS = { a: CHART_COLOURS.gain, b: CHART_COLOURS.reference };
// A group's options: every band and all ages, less the group the other control holds
const optionsWithout = (other) => AGE_GROUPS.filter((group) => group.key !== other).map((group) => ({ value: group.key, label: group.label }));

/**
 * The rows: a policy's name, a bar for each of the two groups from one zero
 * line, and its two figures at the right, where a withheld figure reads
 * "withheld" and has no bar. Drawn in HTML, so the image downloads redraw
 * it from the page (utils/exportDomAsSvg.js).
 */
function PolicyRows({ rows, bandA, bandB, yearLabel }) {
  const [plotRef, plotWidth] = useElementWidth();
  const groups = [
    { key: "a", label: groupLabel(bandA) },
    { key: "b", label: groupLabel(bandB) },
  ];
  const values = rows.flatMap((row) => [row.a.value, row.b.value]).filter((value) => typeof value === "number");
  // With no figure to plot (every one withheld), the zero line alone: never an axis of pennies under empty rows
  const { domain, ticks: allTicks } = values.some((value) => value !== 0) ? divergingAxis([0, ...values]) : { domain: [-1, 1], ticks: [0] };
  const format = poundTickFormat(allTicks);
  const ticks = fitTicks(allTicks, domain, plotWidth, format);
  const [lo, hi] = domain;
  const pos = (value) => ((value - lo) / (hi - lo || 1)) * 100;
  const grid = ticks.map((tick) => <span key={tick} className={`age-row-grid${tick === 0 ? " is-zero" : ""}`} style={{ left: `${pos(tick)}%` }} />);
  return (
    <div className="age-rows" role="table" aria-label={`Effect of each policy, ${yearLabel}`} data-testid="age-policy-rows">
      <div className="age-row age-row-head" role="row">
        <span className="age-row-name" role="columnheader">
          <span className="policy-sr-only">Policy</span>
        </span>
        <span className="age-row-plot" aria-hidden="true" />
        {groups.map((group) => (
          <span key={group.key} className="age-row-value" role="columnheader">
            <span className="age-key-swatch" style={{ "--age-key-colour": COLOURS[group.key] }} aria-hidden="true" />
            {group.label}
          </span>
        ))}
      </div>
      {rows.map((row, index) => (
        <div
          key={row.id}
          className={`age-row row-band${index % 2 === 0 ? " is-banded" : ""}`}
          role="row"
          data-measure={row.id}
          aria-label={`${row.name}: ${groups.map((group) => `${group.label} ${figureText(row[group.key])}`).join(", ")}`}
        >
          <span className="age-row-name" role="rowheader">
            <MeasureRowLabel measure={row.measure} />
          </span>
          <span className="age-row-plot" aria-hidden="true">
            {grid}
            {groups.map((group) => {
              const { value } = row[group.key];
              if (typeof value !== "number" || value === 0) return null;
              return (
                <span
                  key={group.key}
                  className={`age-row-bar is-${group.key}`}
                  style={{ left: `${pos(Math.min(0, value))}%`, width: `${Math.abs(pos(value) - pos(0))}%`, background: COLOURS[group.key] }}
                />
              );
            })}
          </span>
          {groups.map((group) => (
            <span key={group.key} className={`age-row-value row-band-value${row[group.key].withheld ? " withheld" : ""}`} role="cell">
              {figureText(row[group.key])}
            </span>
          ))}
        </div>
      ))}
      <div className="age-row age-row-axis" aria-hidden="true">
        <span className="age-row-name" />
        <span className="age-row-plot" ref={plotRef}>
          {ticks.map((tick) => (
            <span key={tick} className="age-row-tick" style={{ left: `${pos(tick)}%` }}>
              {format(tick)}
            </span>
          ))}
        </span>
        <span className="age-row-value" />
        <span className="age-row-value" />
      </div>
      <p className="age-rows-unit">{AGE_UNIT}</p>
    </div>
  );
}

/**
 * Effect of each policy, as on the Autumn Budget 2026 dashboard (its
 * MeasuresCard): each selected policy's own average change for two age
 * groups side by side, chosen in the card's Options (16 to 24 and 65 and
 * over at first), in the band's year, largest effect first. From
 * results.json's age_impact; nothing is added across policies. A withheld
 * figure reads "withheld"; a selected policy with no rows by age for the
 * year is named, not listed.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json age_impact
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 */
export default function AgePoliciesCard({ rows = [], selected, year }) {
  const chartRef = useRef(null);
  const [bandA, setBandA] = useState(DEFAULT_POLICY_BANDS[0]);
  const [bandB, setBandB] = useState(DEFAULT_POLICY_BANDS[1]);
  const published = hasAgeFigures(rows, year.year);
  const shown = useMemo(() => policyRows(rows, selected, year.year, bandA, bandB), [rows, selected, year.year, bandA, bandB]);
  const noFigures = noAgeFiguresNote(withoutAgeFigures(rows, selected, year.year), year.label);
  const title = `Effect of each policy, ${year.label}`;
  const sentence = published ? [policySentence(shown, bandA, bandB) ?? DESCRIPTION, noFigures].filter(Boolean).join(" ") : DESCRIPTION;
  const anyHeld = shown.some((row) => row.a.withheld || row.b.withheld);
  const controls = (
    <ControlBar
      name="Effect of each policy"
      options={[
        { label: "Age group", value: bandA, onChange: setBandA, options: optionsWithout(bandB) },
        { label: "Beside", value: bandB, onChange: setBandB, options: optionsWithout(bandA) },
      ]}
    />
  );
  const download =
    published && shown.length > 0
      ? {
          chartRef,
          name: `effect-of-each-policy-by-age-${year.year}`,
          exportOptions: {
            title: `${title}: ${groupLabel(bandA)} and ${groupLabel(bandB).toLowerCase()}`,
            description: AGE_POLICIES_INFO.shows,
            legendItems: [
              { color: COLOURS.a, label: groupLabel(bandA), type: "rect" },
              { color: COLOURS.b, label: groupLabel(bandB), type: "rect" },
            ],
            logo: CHART_LOGO,
            notes: [anyHeld && `A figure that rests on too few survey households reads ${WITHHELD}.`, noFigures].filter(Boolean),
          },
          csv: () => policyCsv(shown, { year: year.year, bandA, bandB, notes: [noFigures].filter(Boolean) }),
        }
      : null;
  return (
    <ChartCard
      icon="hbars"
      title={title}
      description={sentence}
      controls={controls}
      download={download}
      downloadDisabledReason={published ? "Nothing to download for this selection" : "Nothing to download until the model has run"}
      chartRef={chartRef}
      testId="age-policies-card"
      info={published ? { info: AGE_POLICIES_INFO } : null}
    >
      {!published ? (
        <NotAvailable kind="pending" height={260} />
      ) : shown.length === 0 ? (
        <div className="plot-empty" style={{ minHeight: 260 }} role="status">
          <p>No figures by age for the selected policies in {year.label}.</p>
        </div>
      ) : (
        <PolicyRows rows={shown} bandA={bandA} bandB={bandB} yearLabel={year.label} />
      )}
      {published && anyHeld && (
        <div data-testid="age-policies-withheld-note">
          <Note>
            Withheld: the figure rests on too few survey households to show (<MethodLink anchor="disclosure">disclosure</MethodLink>
            ).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
