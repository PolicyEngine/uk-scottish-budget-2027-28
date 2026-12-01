import { useMemo, useRef, useState } from "react";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import { MeasureKey, useMeasureKey } from "../MeasureKey";
import ControlBar from "../ControlBar";
import DecileChart from "./DecileChart";
import { DECILE_METRICS, decileCsv, decileHasEffect, decilePoints, decileSentence, metricFor } from "./decileData";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { drawnNames, exportLegendItems, legendMembership, noFigureReason } from "../../utils/legendMembership";
import { CHART_LOGO } from "../../utils/chartLogo";
import { CHART_COLOURS, useNarrowViewport } from "../../utils/chartTheme";
import { MethodLink } from "../../utils/methodLink";

// The address keeps the choice when it is not the default (?decile=relative)
const PARAM = "decile";
const VIEWS = [
  { value: "absolute", label: DECILE_METRICS.avg_change_gbp.label, summary: DECILE_METRICS.avg_change_gbp.summary },
  { value: "relative", label: DECILE_METRICS.pct_change.label, summary: DECILE_METRICS.pct_change.summary },
];

export const DECILE_INFO = {
  shows: "The average change in household net income in each income decile in Scotland (households ranked by income, each decile holding a tenth of the people), with the selected policies.",
  how: [
    "Each bar stacks the selected policies' own effects; the line marks their total.",
    "As a % of net income: each decile's change over its net income under current law.",
  ],
  definitions: [{ ref: "incomeGroups" }, { ref: "netIncome" }, { ref: "ownRuns" }, { ref: "withheld" }],
  caveats: [
    "Deciles with too few survey households for a selected policy are withheld: they have no bar and no net change.",
  ],
};

function readView() {
  if (typeof window === "undefined") return "absolute";
  return new URLSearchParams(window.location.search).get(PARAM) === "relative" ? "relative" : "absolute";
}

function writeView(value) {
  if (typeof window === "undefined") return;
  const params = new URLSearchParams(window.location.search);
  if (value === "relative") params.set(PARAM, value);
  else params.delete(PARAM);
  const search = params.toString();
  window.history.replaceState(window.history.state, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

/**
 * Impact by income decile, as on the Autumn Budget dashboard
 * (DecileImpactCard.jsx): one card, the change in £ per household or as a
 * % of net income, chosen in its Options; the title, sentence, axis,
 * download and tooltips follow the choice. From results.json's
 * decile_impact for the selected measures and the band's year.
 *
 * @param {Object} props
 * @param {Array<Object>} props.cells - results.json decile_impact
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 */
export default function DecileImpactCard({ cells = [], selected, year }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  const [view, setView] = useState(readView);
  const metric = metricFor(view);
  const { kind } = DECILE_METRICS[metric];
  const selectedIds = useMemo(() => selected.map((m) => m.id), [selected]);
  const points = useMemo(() => decilePoints(cells, selected, year.year, metric), [cells, selected, year.year, metric]);
  const members = useMemo(
    () =>
      legendMembership(
        catalogue,
        selectedIds,
        (id) => decileHasEffect(cells, id, year.year, metric),
        (id) => noFigureReason(catalogue.byId.get(id), year.year) ?? "no change in household incomes",
      ),
    [catalogue, selectedIds, cells, year.year, metric],
  );
  const activeCount = drawnNames(members).length;
  const netLabel = activeCount > 1 ? "Net change" : undefined;
  const key = useMeasureKey(members, netLabel);
  const published = cells.some((c) => c.year === year.year);
  const withheldDeciles = points.filter((p) => p.withheld).map((p) => p.decile);
  const anyWithheld = withheldDeciles.length > 0;
  // On a phone the chart marks a withheld decile "–", not "withheld" (DecileTick)
  const narrow = useNarrowViewport();
  const title = `Impact by income decile, ${year.label}`;
  const sentence = published ? decileSentence(points, kind) : null;
  const controls = (
    <ControlBar
      name="Impact by income decile"
      options={[
        {
          label: "Show the change as",
          value: view,
          onChange: (value) => {
            setView(value);
            writeView(value);
          },
          options: VIEWS,
        },
      ]}
    />
  );
  const download = published
    ? {
        chartRef,
        name: `impact-by-decile-${kind}-${year.year}`,
        exportOptions: {
          title,
          description: DECILE_INFO.shows,
          legendItems: [
            ...exportLegendItems(members, catalogue),
            ...(activeCount > 1 ? [{ color: CHART_COLOURS.net, label: "Net change", type: "line" }] : []),
          ],
          logo: CHART_LOGO,
          notes: anyWithheld ? [`Withheld: income decile ${withheldDeciles.join(", ")}, so no bar and no net change.`] : [],
        },
        csv: () => decileCsv(points, selected, { metric, year: year.year }),
        image: activeCount > 0,
      }
    : null;
  return (
    <ChartCard
      icon="bars"
      title={title}
      description={sentence ?? "Average change in household net income by income decile."}
      controls={controls}
      download={download}
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      testId="decile-card"
      legend={
        published && members.length > 0 ? (
          <MeasureKey members={members} netLabel={netLabel} highlight={key.highlight} onHighlight={key.setHighlight} />
        ) : null
      }
      info={published ? { info: DECILE_INFO, members, year: year.year } : null}
    >
      {!published ? (
        <NotAvailable kind="pending" height={400} />
      ) : activeCount === 0 && !anyWithheld ? (
        <div className="plot-empty" style={{ minHeight: 400 }} role="status">
          <p>The selected policies do not change household incomes in {year.label}.</p>
        </div>
      ) : (
        <DecileChart points={points} metric={metric} activeCount={activeCount} highlight={key.highlight} yearLabel={year.label} />
      )}
      {published && anyWithheld && (
        <div data-testid="withheld-note">
          <Note>
            Withheld{narrow ? " (marked –)" : ""}: income decile {withheldDeciles.join(", ")}. A withheld decile rests on
            too few survey households for at least one selected policy, so it has no bar and no net change (
            <MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
