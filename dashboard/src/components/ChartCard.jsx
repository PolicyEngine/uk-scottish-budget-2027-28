import ChartDownloadMenu from "./ChartDownloadMenu";
import ChartMoreInfo from "./ChartMoreInfo";
import NotAvailable from "./NotAvailable";
import TitleIcon from "./TitleIcon";
import { CHART_LOGO } from "../utils/chartLogo";

/**
 * One chart card, in the Autumn Budget dashboard's markup (its
 * BudgetaryImpactChart, DecileImpactCard and the rest each write it out):
 * the header (an icon chip and the title, the download menu at the right,
 * one plain sentence below), then the card's rows: controls, the plot,
 * the legend, PolicyEngine's logo and "About this chart". globals.css
 * styles the rows by these class names, and lines two cards side by side
 * up row by row (.charts-grid).
 *
 * Put it straight inside a `.charts-grid` (a card alone takes the full
 * width), in a `<section className="report-section">`.
 *
 * @param {Object} props
 * @param {string} props.icon - TitleIcon name
 * @param {string} props.title
 * @param {React.ReactNode} [props.description] - One plain sentence
 * @param {Object} [props.download] - ChartDownloadMenu's `download` (CSV, PNG, SVG)
 * @param {string} [props.downloadDisabledReason] - Why there is nothing to download yet
 * @param {React.ReactNode} [props.controls]
 * @param {React.ReactNode} [props.legend]
 * @param {React.ReactNode} [props.notes] - Reading notes, under the legend in its row, so the key stays by the plot
 * @param {Object} [props.info] - ChartMoreInfo's props ({info, members, year, period})
 * @param {string} [props.period] - The years the chart covers, for the download's title
 * @param {{current: HTMLElement|null}} [props.chartRef] - The plot, for the image downloads
 * @param {React.ReactNode} [props.actions] - Header buttons before the download menu (a chart or table toggle)
 */
export default function ChartCard({
  icon,
  title,
  description,
  download,
  downloadDisabledReason,
  controls,
  legend,
  notes,
  info,
  period,
  chartRef,
  actions,
  logo = true,
  className = "",
  id,
  testId,
  children,
}) {
  const menu = download ? (
    <ChartDownloadMenu download={download} chartTitle={title} period={period} />
  ) : (
    <ChartDownloadMenu chartTitle={title} disabledReason={downloadDisabledReason ?? "Nothing to download until the figures are in"} />
  );
  return (
    <div className={`chart-card ${className}`.trim()} id={id} data-testid={testId}>
      <div className="chart-header">
        <div>
          <h3>
            <TitleIcon name={icon} />
            <span className="title-text">{title}</span>
          </h3>
          {description && <p className="chart-description">{description}</p>}
        </div>
        {actions ? (
          <div className="chart-header-actions">
            {actions}
            {menu}
          </div>
        ) : (
          menu
        )}
      </div>
      {controls && <div className="chart-controls">{controls}</div>}
      <div className="chart-plot" ref={chartRef}>
        {children}
      </div>
      {(legend || notes) && (
        <div className="chart-legend">
          {legend}
          {notes && <div className="chart-notes">{notes}</div>}
        </div>
      )}
      {logo && (
        <div className="chart-logo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={CHART_LOGO.href} alt="PolicyEngine" />
        </div>
      )}
      {info && (
        <div className="chart-footer">
          <ChartMoreInfo {...info} />
        </div>
      )}
    </div>
  );
}

/**
 * A card for a ported view this analysis does not feed: the card's own
 * header and frame, its plot "Not available for this analysis yet"
 * (NotAvailable), nothing to download. `detail` is one line on what the
 * card would show.
 */
export function PlaceholderCard({ icon, title, description, detail, line, info, kind = "not-available", height = 260, testId }) {
  return (
    <ChartCard
      icon={icon}
      title={title}
      description={description}
      info={info}
      logo={false}
      testId={testId ?? "placeholder-card"}
      downloadDisabledReason={kind === "pending" ? "Nothing to download until the model has run" : "Not available for this analysis yet"}
    >
      <NotAvailable kind={kind} height={height} line={line}>
        {detail}
      </NotAvailable>
    </ChartCard>
  );
}
