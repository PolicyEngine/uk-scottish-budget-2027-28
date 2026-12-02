import { useMemo, useRef } from "react";
import ChartCard from "../ChartCard";
import NotAvailable from "../NotAvailable";
import Note from "../Note";
import { MeasureKey, useMeasureKey } from "../MeasureKey";
import AgeChangeChart from "./AgeChangeChart";
import {
  AGE_CHANGE_INFO,
  ageCsv,
  ageHasEffect,
  agePoints,
  ageSentence,
  hasAgeFigures,
  leftOutBands,
  leftOutBandsText,
  listWords,
  noAgeFiguresNote,
  withAgeFigures,
  withoutAgeFigures,
} from "./ageData";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { drawnNames, exportLegendItems, legendMembership, noFigureReason } from "../../utils/legendMembership";
import { CHART_LOGO } from "../../utils/chartLogo";
import { CHART_COLOURS, noFigures as noFiguresLine, noHouseholdChange, useNarrowViewport } from "../../utils/chartTheme";
import { MethodLink } from "../../utils/methodLink";

const DESCRIPTION = "Average change in household income per person, £ a year, by age group; bars add each policy's own effect.";
const lowerFirst = (text) => `${text.charAt(0).toLowerCase()}${text.slice(1)}`;

/**
 * Average change by age, as on the Autumn Budget 2026 dashboard (its
 * MeanChangeCard): one bar per age band, each stacking the selected
 * policies' own effects, with the net as a line when two or more move it.
 * The decile card (households/DecileImpactCard.jsx) with age bands along
 * the x axis, from results.json's age_impact for the selected measures and
 * the band's year. A selected policy with no rows by age for the year adds
 * nothing and is named.
 *
 * @param {Object} props
 * @param {Array<Object>} props.rows - results.json age_impact
 * @param {Array<Object>} props.selected - The selected measures (catalogue order)
 * @param {{year: number, label: string}} props.year
 */
export default function AgeChangeCard({ rows = [], selected, year }) {
  const catalogue = useMeasureCatalogue();
  const chartRef = useRef(null);
  const narrow = useNarrowViewport();
  const published = hasAgeFigures(rows, year.year);
  // The policies with figures by age this year: the others add nothing and are named
  const measures = useMemo(() => withAgeFigures(rows, selected, year.year), [rows, selected, year.year]);
  const noFigures = noAgeFiguresNote(withoutAgeFigures(rows, selected, year.year), year.label);
  const points = useMemo(() => agePoints(rows, measures, year.year), [rows, measures, year.year]);
  const members = useMemo(
    () =>
      legendMembership(
        catalogue,
        measures.map((m) => m.id),
        (id) => ageHasEffect(rows, id, year.year),
        (id) => noFigureReason(catalogue.byId.get(id), year.year) ?? "no change in household incomes",
      ),
    [catalogue, measures, rows, year.year],
  );
  const activeCount = drawnNames(members).length;
  const netLabel = activeCount > 1 ? "Net change" : undefined;
  const key = useMeasureKey(members, netLabel);
  const withheldBands = points.filter((point) => point.withheld).map((point) => point.label);
  const anyWithheld = withheldBands.length > 0;
  // Every band withheld: no chart, so no tick carries the phone's mark
  const allWithheld = points.every((point) => point.withheld);
  const withheldText = listWords(withheldBands.map(lowerFirst));
  // A withheld figure in a band that still shows the other policies' figures
  const blocks = useMemo(() => leftOutBands(points, measures), [points, measures]);
  const leftOutText = leftOutBandsText(blocks);
  const title = `Average change by age, ${year.label}`;
  const sentence = published ? [ageSentence(points) ?? DESCRIPTION, noFigures].filter(Boolean).join(" ") : DESCRIPTION;
  const download = published
    ? {
        chartRef,
        name: `average-change-by-age-${year.year}`,
        exportOptions: {
          title,
          description: AGE_CHANGE_INFO.shows,
          legendItems: [
            ...exportLegendItems(members, catalogue),
            ...(activeCount > 1 ? [{ color: CHART_COLOURS.net, label: "Net change", type: "line" }] : []),
          ],
          logo: CHART_LOGO,
          notes: [
            anyWithheld && `Withheld: the age group${withheldBands.length > 1 ? "s" : ""} ${withheldText}, so no bar and no net change.`,
            blocks.length > 0 && `Withheld, so left out of the bar and the net change (marked *): ${leftOutText}.`,
            noFigures,
          ].filter(Boolean),
        },
        csv: () => ageCsv(points, measures, { year: year.year, notes: [noFigures].filter(Boolean) }),
        // No image of an empty plot: the CSV only
        image: activeCount > 0 && !allWithheld,
      }
    : null;
  return (
    <ChartCard
      icon="bars"
      title={title}
      description={sentence}
      download={download}
      downloadDisabledReason="Nothing to download until the model has run"
      chartRef={chartRef}
      testId="age-change-card"
      legend={
        published && members.length > 0 ? (
          <MeasureKey members={members} netLabel={netLabel} highlight={key.highlight} onHighlight={key.setHighlight} />
        ) : null
      }
      info={published ? { info: AGE_CHANGE_INFO, members, year: year.year } : null}
    >
      {!published ? (
        <NotAvailable kind="pending" height={400} />
      ) : measures.length === 0 ? (
        <div className="plot-empty" style={{ minHeight: 400 }} role="status">
          <p>No figures by age for the selected policies in {year.label}.</p>
        </div>
      ) : activeCount === 0 && !anyWithheld ? (
        <div className="plot-empty" style={{ minHeight: 400 }} role="status">
          <p>{noHouseholdChange(year.label)}</p>
        </div>
      ) : allWithheld ? (
        // Every band withheld: the note below says which and why, in place of six empty columns
        <div className="plot-empty" style={{ minHeight: 400 }} role="status">
          <p>{noFiguresLine(year.label)}</p>
        </div>
      ) : (
        <AgeChangeChart points={points} measures={measures} activeCount={activeCount} highlight={key.highlight} yearLabel={year.label} />
      )}
      {published && blocks.length > 0 && (
        <div data-testid="age-left-out-note">
          <Note>
            Withheld, so left out of the bar and the net change (marked *): {leftOutText}. Each rests on too few survey
            households (<MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
      {published && anyWithheld && (
        <div data-testid="age-withheld-note">
          <Note>
            Withheld{narrow && !allWithheld ? " (marked –)" : ""}: the age group{withheldBands.length > 1 ? "s" : ""} {withheldText}. No selected
            policy has a figure there that rests on enough survey households, so it has no bar and no net change (
            <MethodLink anchor="disclosure">disclosure</MethodLink>).
          </Note>
        </div>
      )}
    </ChartCard>
  );
}
