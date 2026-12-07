import { useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import ViewToggle from "../ViewToggle";
import HouseholdScatterChart, { DOT_COLOURS } from "./HouseholdScatterChart";
import {
  LEFT_OUT_NOTE,
  LEFT_OUT_TABLE_NOTE,
  SCATTER_DOTS,
  aboutHouseholds,
  changeBandLabel,
  changeBands,
  dotsSentence,
  householdsText,
  incomeBandLabel,
  isNoChange,
  pounds,
  readBins,
  scatterCsv,
  scatterView,
  sortedCells,
} from "./scatterData";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { CHART_LOGO } from "../../utils/chartLogo";
import { MethodLink } from "../../utils/methodLink";
import "../finances/OfficialCostingsCard.css";
import "./scatter.css";

const PLOT_HEIGHT = 400;
// With nothing drawn (not available, pending, a notice): what the card is
const LEAD = "How household net incomes change, by income under current law.";
export const SHARES_POINTER = "For the shares of people who gain and lose, see Who gains and who loses below.";
// The colours of an image download's key. On the page the key is in the
// card's sentence (DotsLine), as on the Autumn Budget dashboard
const KEY = [
  { kind: "gain", label: "Gain" },
  { kind: "loss", label: "Loss" },
  { kind: "none", label: "No change" },
];

/** What "no change" covers, from the no-change band's own edges. */
function noChangeMeaning(bins) {
  const band = bins ? changeBands(bins).find(isNoChange) : null;
  if (!band) return null;
  return band.upper === -band.lower
    ? `No change, a change of under ${pounds(band.upper)} a year either way, is an unfilled ring on £0.`
    : `No change, a fall of under ${pounds(band.lower)} or a rise of under ${pounds(band.upper)} a year, is an unfilled ring on £0.`;
}

/** The card's "About this chart", with the bands' sizes read from the file. */
export function scatterInfo(bins) {
  return {
    shows:
      "Households in Scotland by their net income under current law and by how much it changes, for one policy on its own or for every policy together. Every dot stands for about the same number of households.",
    how: [
      bins
        ? `Households are put in bands of net income under current law, each ${pounds(bins.incomeWidth)} wide, with one open-ended band from ${pounds(bins.incomeMax)}, and in bands of change in net income.`
        : "Households are put in bands of net income under current law and in bands of change in net income.",
      `The chart shares about ${SCATTER_DOTS} dots among these groups by their number of households, so each dot stands for about the same number. A dot sits within its group's two bands. Its exact place there has no meaning, and a dot is never one household.`,
      "Right of the £0 line households gain, and left of it they lose. A dot beyond the end of the axis, or in an open-ended band of change, is an arrow at its edge.",
      "The change axis is the same in every year. When the year changes, the dots move from their places in one year to their places in the next, but each year's dots are shared out afresh among that year's groups, so a dot is not one household followed over time and does not stand for the same households from one year to the next.",
      "One policy shows its own run against current law; all the policies show one run of them together. The groups do not add up across policies, so there is no chart for some of the policies but not all.",
      noChangeMeaning(bins),
    ],
    definitions: [{ ref: "netIncome" }, { ref: "ownRuns" }, { ref: "surveyHouseholds" }],
    caveats: [
      `${LEFT_OUT_NOTE}. The shares in the sentence above the chart are of the households shown.`,
      "A group much smaller than one dot may have no dot, so a place on the chart with no dot is not a place with no households. The table view lists every group shown.",
    ],
    method: { anchor: "disclosure", label: "Disclosure" },
  };
}

const NOTICES = {
  empty: () => "Select a policy to see this chart.",
  selection: () => "This chart is shown for one policy on its own, or for all of them together. Select one policy or all of them.",
  "no-rows": (result, yearLabel) =>
    `There are no groups of households to show for ${result.run === "package" ? "all the policies together" : "this policy"} in ${yearLabel}.`,
};

/** "gain" or "lose" in the card's sentence, with its dot before it: the chart's key. */
function KeyWord({ kind, children }) {
  return (
    <span className="scatter-key-word">
      <span className="scatter-key-dot" style={{ background: DOT_COLOURS[kind] }} aria-hidden="true" />
      {children}
    </span>
  );
}

/** The one line on how to read the dots (scatterData.dotsSentence), carrying the key. */
function DotsLine({ perDot }) {
  return (
    <span data-testid="scatter-dots-line">
      Each dot is about {householdsText(aboutHouseholds(perDot))} households: right of the line they{" "}
      <KeyWord kind="gain">gain</KeyWord>, left they <KeyWord kind="loss">lose</KeyWord>.
    </span>
  );
}

function ScatterTable({ cells, bins }) {
  return (
    <div className="comparison-table-wrapper scatter-table-wrapper" tabIndex={0} role="region" aria-label="Groups of households">
      <table className="comparison-table scatter-table" data-testid="scatter-table">
        <thead>
          <tr>
            <th scope="col">Net income under current law</th>
            <th scope="col">Change in net income a year</th>
            <th scope="col" className="num">
              Households
            </th>
          </tr>
        </thead>
        <tbody>
          {sortedCells(cells).map((cell) => (
            <tr key={cell.key}>
              <td>{incomeBandLabel(cell.income, bins)}</td>
              <td>{changeBandLabel(cell)}</td>
              <td className="value-cell">{householdsText(cell.households)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Household income impacts, drawn as on the Autumn Budget 2026 dashboard
 * (HouseholdScatter.jsx there), from results.json's household_scatter:
 * groups of households by their net income under current law and the
 * change in it, as a cloud of equal dots, each standing for about the same
 * number of households, with a table of every group as its other view.
 * The band's selection picks the rows: one
 * policy its own, every scored policy the run of them all together, and
 * any other selection a short notice, as the groups do not add up across
 * policies. A group resting on too few survey households is not in the
 * table: the card says so and never draws or counts it.
 *
 * @param {Object} props
 * @param {Array<Object>} [props.rows] - results.json household_scatter (absent in an older file)
 * @param {Object} [props.bins] - results.json meta.scatter_bins
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 * @param {(tab: string) => void} [props.onOpenTab] - Opens another view (the example households)
 */
export default function HouseholdScatterCard({ rows, bins, selected, year, onOpenTab }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  const [view, setView] = useState("chart");
  const selectedIds = useMemo(() => selected.map((measure) => measure.id), [selected]);
  const allIds = useMemo(() => catalogue.displayable.map((measure) => measure.id), [catalogue]);
  const result = useMemo(
    () => scatterView({ rows, bins, selectedIds, allIds, year: year.year }),
    [rows, bins, selectedIds, allIds, year.year],
  );
  const title = `Household income impacts, ${year.label}`;
  const drawn = result.kind === "cells";
  const published = drawn || result.kind === "notice";
  const info = useMemo(() => scatterInfo(readBins(bins)), [bins]);
  // No shares here: the groups left out for disclosure are not in the
  // chart, so its shares are not every household's (Vahid's review of #65).
  // The shares of people who gain and lose are Who gains and who loses's.
  const sentence = drawn ? SHARES_POINTER : null;
  const onChart = view === "chart";
  const dotsLine = drawn ? dotsSentence(result.perDot) : null;

  const description = (
    <>
      {drawn && onChart && (
        <>
          <DotsLine perDot={result.perDot} />{" "}
        </>
      )}
      {sentence ?? LEAD}{" "}
      <a
        className="twin-link"
        href="?tab=household"
        onClick={(event) => {
          event.preventDefault();
          onOpenTab?.("household");
        }}
      >
        See example households →
      </a>
    </>
  );

  const download = drawn
    ? {
        chartRef,
        name: `household-income-impacts-${year.year}`,
        exportOptions: {
          title,
          description: info.shows,
          legendItems: KEY.map((item) => ({ color: DOT_COLOURS[item.kind], label: item.label })),
          notes: [dotsLine, `${LEFT_OUT_NOTE}.`],
          logo: CHART_LOGO,
          svgSelector: "svg.scatter-svg",
          // No legend inside the SVG: the whole of it is the plot
          reservedLegendHeight: 0,
        },
        csv: () => scatterCsv(result.cells, { year: year.year, bins: result.bins, run: result.run }),
        image: onChart,
      }
    : null;

  return (
    <ChartCard
      icon="dots"
      title={title}
      description={description}
      download={download}
      downloadDisabledReason={
        result.kind === "pending"
          ? "Nothing to download until the model has run"
          : result.kind === "not-available"
            ? "Not available for this analysis yet"
            : "Nothing to download for this selection"
      }
      chartRef={chartRef}
      actions={drawn ? <ViewToggle value={view} onChange={setView} name="the household income impacts" /> : null}
      logo={published}
      info={published ? { info } : null}
      className="scatter-card"
      testId="scatter-card"
    >
      {result.kind === "not-available" ? (
        <NotAvailable height={PLOT_HEIGHT} />
      ) : result.kind === "pending" ? (
        <NotAvailable kind="pending" height={PLOT_HEIGHT} />
      ) : result.kind === "notice" ? (
        <div className="plot-empty" style={{ minHeight: PLOT_HEIGHT }} role="status" data-testid="scatter-notice">
          <p>{NOTICES[result.reason](result, year.label)}</p>
        </div>
      ) : (
        <>
          {onChart ? (
            <HouseholdScatterChart
              dots={result.dots}
              bins={result.bins}
              axis={result.axis}
              changeAxis={result.changeAxis}
              yearLabel={year.label}
              tooltipKey={`${year.year}-${result.measureId}`}
              summary={`${title}. ${dotsLine} ${sentence} ${LEFT_OUT_NOTE}. The table view lists every group shown.`}
              run={result.measureId}
            />
          ) : (
            <ScatterTable cells={result.cells} bins={result.bins} />
          )}
          <div data-testid="scatter-left-out-note">
            <Note>
              {onChart ? LEFT_OUT_NOTE : LEFT_OUT_TABLE_NOTE} (<MethodLink anchor="disclosure">disclosure</MethodLink>).
            </Note>
          </div>
        </>
      )}
    </ChartCard>
  );
}
