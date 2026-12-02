import { useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import ViewToggle from "../ViewToggle";
import HouseholdScatterChart, { DOT_COLOURS } from "./HouseholdScatterChart";
import {
  LEFT_OUT_NOTE,
  LEFT_OUT_TABLE_NOTE,
  changeBandLabel,
  changeBands,
  householdsText,
  incomeBandLabel,
  isNoChange,
  pounds,
  readBins,
  scatterCsv,
  scatterSentence,
  scatterView,
  sortedCells,
} from "./scatterData";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { CHART_LOGO } from "../../utils/chartLogo";
import { MethodLink } from "../../utils/methodLink";
import "../finances/OfficialCostingsCard.css";
import "./scatter.css";

const PLOT_HEIGHT = 400;
const LEAD = "Each dot is a group of households with similar incomes and changes.";
const KEY = [
  { kind: "gain", label: "Gain" },
  { kind: "loss", label: "Loss" },
  { kind: "none", label: "No change" },
];
const SIZE_KEY = "A bigger dot is more households";

/** What "no change" covers, from the no-change band's own edges. */
function noChangeMeaning(bins) {
  const band = bins ? changeBands(bins).find(isNoChange) : null;
  if (!band) return null;
  return band.upper === -band.lower
    ? `No change is a change of under ${pounds(band.upper)} a year either way.`
    : `No change is a fall of under ${pounds(band.lower)} or a rise of under ${pounds(band.upper)} a year.`;
}

/** The card's "About this chart", with the bands' sizes read from the file. */
export function scatterInfo(bins) {
  return {
    shows:
      "Households in Scotland, grouped by their net income under current law and by how much it changes, for one policy on its own or for every policy together. Each dot is one group; a bigger dot is more households.",
    how: [
      bins
        ? `Households are put in bands of net income under current law, each ${pounds(bins.incomeWidth)} wide, with one open-ended band from ${pounds(bins.incomeMax)}, and in bands of change in net income.`
        : "Households are put in bands of net income under current law and in bands of change in net income.",
      "The change bands are not all as wide, so each has one row of the same height: the labels between the rows are the bands' edges, in £ a year. An open-ended band has its own row or column past the last edge.",
      "A dot's area is in proportion to the number of households its group stands for, rounded to the nearest 100. The smallest dots are drawn a little larger than that, so they can be seen.",
      "One policy shows its own run against current law; all the policies show one run of them together. The groups do not add up across policies, so there is no chart for some of the policies but not all.",
      noChangeMeaning(bins),
    ],
    definitions: [{ ref: "netIncome" }, { ref: "ownRuns" }, { ref: "surveyHouseholds" }],
    caveats: [
      `${LEFT_OUT_NOTE}. The shares in the sentence above the chart are of the households shown.`,
      "A place on the chart with no dot is not a group with no households: its group may be one of those left out.",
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

function ScatterKey() {
  return (
    <ul className="scatter-key" aria-label="Key" data-testid="scatter-key">
      {KEY.map((item) => (
        <li key={item.kind}>
          <span className="scatter-key-dot" style={{ background: DOT_COLOURS[item.kind] }} aria-hidden="true" />
          {item.label}
        </li>
      ))}
      <li className="scatter-key-size">{SIZE_KEY}</li>
    </ul>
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
 * Household income impacts, as on the Autumn Budget 2026 dashboard
 * (HouseholdScatter.jsx there), from results.json's household_scatter:
 * groups of households by their net income under current law and the
 * change in it, one dot each. The band's selection picks the rows: one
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
  const sentence = drawn ? scatterSentence(result.cells) : null;
  const onChart = view === "chart";

  const description = (
    <>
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
          notes: [`${SIZE_KEY}.`, `${LEFT_OUT_NOTE}.`],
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
      legend={drawn && onChart ? <ScatterKey /> : null}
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
              cells={result.cells}
              bands={result.bands}
              bins={result.bins}
              axis={result.axis}
              maxHouseholds={result.maxHouseholds}
              yearLabel={year.label}
              tooltipKey={`${year.year}-${result.measureId}`}
              summary={`${title}. ${sentence} ${LEFT_OUT_NOTE}. The table view lists every group shown.`}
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
