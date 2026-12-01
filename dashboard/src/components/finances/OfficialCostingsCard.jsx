import { useLayoutEffect, useRef, useState } from "react";
import ChartDownloadMenu from "../ChartDownloadMenu";
import ChartMoreInfo from "../ChartMoreInfo";
import MeasureRowLabel from "../MeasureRowLabel";
import NoBreakYear from "../NoBreakYear";
import TitleIcon from "../TitleIcon";
import ViewToggle from "../ViewToggle";
import { PlaceholderCard } from "../ChartCard";
import ControlBar from "../ControlBar";
import SwapTransition from "./SwapTransition";
import OfficialCostingsChart, { dumbbellLegendItems } from "./OfficialCostingsChart";
import OfficialDifferencePanel from "./OfficialDifferencePanel";
import {
  COMPARISON_INFO,
  COMPARISON_PENDING,
  COMPARISON_TITLE,
  comparisonCsv,
  comparisonRows,
  comparisonSentence,
  formatBn,
  formatDifference,
  rowDecimals,
  rowsKind,
  hasAfterBehaviour,
  shownDifference,
} from "./officialCostings";
import { WITHHELD } from "./revenueData";
import { CHART_LOGO } from "../../utils/chartLogo";
import { CHART_COLOURS } from "../../utils/chartTheme";
import "./OfficialCostingsCard.css";

const isValue = (value) => typeof value === "number" && Number.isFinite(value);

/**
 * How our estimates compare with the Scottish Fiscal Commission's
 * costings, for the year in the title band: the Autumn Budget 2026
 * dashboard's comparison card (OBRComparisonTable.jsx) on results.json's
 * official_costings. A dumbbell chart (or a table) per policy, largest
 * official costing first, the difference at the right, and beside it the
 * selected policy's figures, basis and source. Until the Commission's
 * costings are in results.json, the card says when it fills in.
 *
 * @param {Object} props
 * @param {Array<Object>} props.costings - results.json official_costings
 * @param {Array<Object>} props.measures - The selected catalogue measures
 * @param {{year: number, label: string}} props.year
 * @param {boolean} [props.placeholder]
 */
export default function OfficialCostingsCard({ costings = [], measures, year, placeholder = false }) {
  const [view, setView] = useState("chart");
  const [scale, setScale] = useState("bn");
  const [picked, setPicked] = useState(null);
  const layoutRef = useRef(null);
  const chartRef = useRef(null);
  const tableRef = useRef(null);
  const [connector, setConnector] = useState(null);
  // The callout line from the selected row to the panel (wide screens)
  useLayoutEffect(() => {
    const layout = layoutRef.current;
    if (!layout) return undefined;
    const measure = () => {
      const row = layout.querySelector(".obr-dumbbell-row.is-selected .obr-dumbbell-hit");
      const panel = layout.querySelector(".obr-panel");
      if (!row || !panel || typeof window === "undefined" || window.innerWidth < 900) {
        setConnector((current) => (current === null ? current : null));
        return;
      }
      const box = layout.getBoundingClientRect();
      const r = row.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const rowY = Math.round(r.top + r.height / 2 - box.top);
      const panelY = Math.round(Math.min(Math.max(rowY, p.top - box.top + 20), p.bottom - box.top - 20));
      const next = { rowY, panelY, left: Math.round(r.right - box.left), right: Math.round(p.left - box.left) };
      setConnector((current) =>
        current && current.rowY === next.rowY && current.panelY === next.panelY && current.left === next.left && current.right === next.right
          ? current
          : next,
      );
    };
    measure();
    if (typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(layout);
    return () => observer.disconnect();
  });

  // Nothing published yet: the card's frame, and when it fills in
  if (!costings.length) {
    return (
      <PlaceholderCard
        icon="scale"
        title={COMPARISON_TITLE}
        kind="pending"
        line={COMPARISON_PENDING}
        height={200}
        testId="official-pending"
      />
    );
  }

  const rows = comparisonRows(costings, measures, year.year);
  const title = `${COMPARISON_TITLE}, ${year.label}`;
  const kind = rowsKind(rows);
  const covered = rows.some((row) => row.official !== null);
  const afterShown = hasAfterBehaviour(rows);
  const showTable = view === "table";
  const hasGap = (row) => row.pe !== null && row.official !== null && shownDifference(row.pe, row.official, rowDecimals(row.pe, row.official)) !== 0;
  const selectedRow = rows.find((row) => row.id === picked) ?? rows.find(hasGap) ?? rows[0];
  const notCovered = `The Commission's costings have no figure for the selected policies in ${year.label}.`;
  const sentence = covered ? comparisonSentence(rows) : notCovered;
  const download = {
    chartRef: showTable ? tableRef : chartRef,
    name: `scottish-budget-official-costings-${year.year}`,
    csv: () => comparisonCsv(rows, { title, placeholder }),
    image: covered,
    exportOptions: {
      title,
      description: `Each row shows a policy's effect on revenue in ${year.label}: our static estimate and the Scottish Fiscal Commission's costing (its static figure where it publishes one), with the difference (ours minus official) at the right.`,
      legendItems: dumbbellLegendItems(kind),
      logo: CHART_LOGO,
      svgSelector: showTable ? undefined : "svg",
      reservedLegendHeight: 0,
    },
  };
  const options = !showTable && covered
    ? [
        {
          label: "Scale",
          value: scale,
          onChange: setScale,
          options: [
            { value: "bn", label: "£bn" },
            { value: "pct", label: "Our estimate as % of the official costing" },
          ],
        },
      ]
    : [];
  const shownZero = (text) => text === "£0";
  const cell = (value, decimals, className, withheld = false) => {
    if (withheld) return <td className={`value-cell ${className} withheld`}>{WITHHELD}</td>;
    if (!isValue(value)) return <td className={`value-cell ${className} is-none`}>—</td>;
    const text = formatBn(value, decimals);
    return <td className={`value-cell ${className}${shownZero(text) ? " is-zero" : ""}`}>{text}</td>;
  };

  return (
    <div className="obr-comparison-card" data-testid="official-comparison">
      <div className="chart-header">
        <div>
          <h3>
            <TitleIcon name="scale" />
            <span className="title-text">
              <NoBreakYear text={title} />
            </span>
          </h3>
          {sentence && <p className="chart-description">{sentence}</p>}
        </div>
        <div className="chart-header-actions">
          <ViewToggle value={view} onChange={setView} name="the official costings comparison" />
          <ChartDownloadMenu download={download} chartTitle={title} />
        </div>
      </div>
      {options.length > 0 && (
        <div className="chart-controls ls-controls">
          <ControlBar name="The official costings comparison" options={options} />
        </div>
      )}
      <div className="obr-compare-layout" ref={layoutRef}>
        <div className="obr-compare-main">
          <SwapTransition swapKey={`${view}-${covered}`}>
            {!showTable &&
              (covered ? (
                <OfficialCostingsChart
                  rows={rows}
                  yearLabel={year.label}
                  kind={kind}
                  scale={scale}
                  chartRef={chartRef}
                  tooltipKey={String(year.year)}
                  selectedId={selectedRow?.id ?? null}
                  showLogo={false}
                  onSelect={setPicked}
                />
              ) : (
                <p className="obr-dumbbell-empty obr-not-covered">{notCovered}</p>
              ))}
            {showTable && (
              <div className="comparison-table-wrapper">
                <table ref={tableRef} className="comparison-table" data-testid="official-table">
                  <thead>
                    <tr>
                      <th scope="col">Policy</th>
                      <th scope="col" className="num">
                        Ours
                      </th>
                      <th scope="col" className="num">
                        Scottish Fiscal Commission
                      </th>
                      <th scope="col" className="num">
                        Difference
                      </th>
                      {afterShown && (
                        <th scope="col" className="num">
                          After behaviour
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row, index) => {
                      const decimals = rowDecimals(row.pe, row.official);
                      const difference = shownDifference(row.pe, row.official, decimals);
                      return (
                        <tr
                          key={row.id}
                          className={`row-band${index % 2 === 0 ? " is-banded" : ""}${row.id === selectedRow?.id ? " is-selected" : ""}`}
                          onClick={() => setPicked(row.id)}
                          aria-current={row.id === selectedRow?.id ? "true" : undefined}
                          tabIndex={0}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setPicked(row.id);
                            }
                          }}
                        >
                          <td className="policy-name-cell">
                            <MeasureRowLabel measure={row.measure} name={row.name} />
                          </td>
                          {cell(row.pe, decimals, "pe", row.peWithheld)}
                          {cell(row.official, decimals, "obr")}
                          <td className={`value-cell difference${row.peWithheld ? " withheld" : difference === null ? " is-none" : ""}`}>
                            {row.peWithheld ? WITHHELD : formatDifference(difference, decimals)}
                          </td>
                          {afterShown && cell(row.afterBehaviour, decimals, "obr after")}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <p className="comparison-table-note">Difference: ours minus the Commission&apos;s costing.</p>
                {afterShown && (
                  <p className="comparison-table-note">
                    After behaviour: the Commission&apos;s figure with the behavioural responses it expects, shown beside the comparison and not differenced.
                  </p>
                )}
                {rows.some((row) => row.peWithheld) && (
                  <p className="comparison-table-note">
                    Withheld: our estimate rests on too few survey households to publish, so it has no difference.
                  </p>
                )}
              </div>
            )}
          </SwapTransition>
        </div>
        <div className="obr-panel-cell">
          <OfficialDifferencePanel row={selectedRow} yearLabel={year.label} kind={kind} />
        </div>
        {connector && !showTable && (
          <svg className="obr-connector" aria-hidden="true" style={{ left: connector.left, width: Math.max(connector.right - connector.left, 0) }}>
            <path
              d={`M0,${connector.rowY} H${(connector.right - connector.left) / 2} V${connector.panelY} H${connector.right - connector.left}`}
              fill="none"
              stroke={CHART_COLOURS.gain}
              strokeWidth={1.5}
            />
          </svg>
        )}
      </div>
      {(showTable || covered) && (
        <div className="obr-figure-logo">
          <svg width={CHART_LOGO.width} height={CHART_LOGO.height} role="img" aria-label="PolicyEngine">
            <image href={CHART_LOGO.href} width={CHART_LOGO.width} height={CHART_LOGO.height} />
          </svg>
        </div>
      )}
      <div className="chart-footer">
        <ChartMoreInfo info={COMPARISON_INFO} />
      </div>
    </div>
  );
}
