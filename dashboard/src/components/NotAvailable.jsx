/**
 * The plot area of a chart, card or view that has nothing to show, in the
 * Autumn Budget dashboard's quiet grey panel (its UnpublishedPlot): the
 * same place and height as the chart, one line in a white pill, never a
 * zero or an empty axis. Two cases, each with its own line:
 *
 * - "not-available": this analysis does not produce the figures (no
 *   pipeline output feeds the view). The ported Autumn Budget views the
 *   Scottish pipeline cannot fill show this (the decisions memo lists what
 *   would feed each).
 * - "pending": the pipeline fills it on the day, from the model run; the
 *   pre-release file has no rows for it yet.
 *
 * `line` replaces the kind's own line where the figures come from
 * elsewhere (the Scottish Fiscal Commission's costings).
 */
export const NOT_AVAILABLE = "Not available for this analysis yet";
export const PENDING = "Shown once the measures are run through the model on the day";

export default function NotAvailable({ kind = "not-available", height = 220, line, children }) {
  return (
    <div
      className={`not-available is-${kind}`}
      style={{ minHeight: height }}
      role="status"
      data-testid={kind === "pending" ? "pending-panel" : "not-available"}
    >
      <p className="not-available-line">{line ?? (kind === "pending" ? PENDING : NOT_AVAILABLE)}</p>
      {children && <p className="not-available-detail">{children}</p>}
    </div>
  );
}
