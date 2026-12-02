import { formatShare } from "../../utils/format";
import "./ShareRows.css";

/**
 * Shares by row, in the Autumn Budget dashboard's winners and losers style
 * (its MeasureSharesChart): the row's name, a 100% bar of its shares and
 * one right-aligned column per share. A withheld row has no bar and reads
 * "withheld" in every column, never a share of 0 or 100%. `focus` marks
 * the row for the band's year.
 *
 * @param {Object} props
 * @param {Array<{key: string, label: string, shortLabel?: string, color: string, symbol?: string}>} props.outcomes - The
 *   shares, in order; a narrow card heads a column with its `shortLabel`, where it has one
 * @param {Array<{id: string, name: string, label?: React.ReactNode, row: Object|null, withheld?: boolean}>} props.rows -
 *   `label` is drawn in place of the name (a name with a line under it)
 * @param {string} props.ariaLabel
 * @param {string} [props.focus] - The id of the row to emphasise
 */
export default function ShareRows({ outcomes, rows, ariaLabel, focus = null, testId }) {
  return (
    <div className="share-rows-wrap">
      <div className="share-rows" role="table" aria-label={ariaLabel} data-testid={testId} style={{ "--share-columns": outcomes.length }}>
        <div className="share-row share-head" role="row">
          <span className="share-label" />
          <span className="share-bar-cell" />
          {outcomes.map((o) => (
            <span key={o.key} className="share-num" role="columnheader">
              <span className="share-swatch" style={{ "--share-colour": o.color }} aria-hidden="true" />
              {o.shortLabel ? (
                <>
                  <span className="share-head-full">{o.label}</span>
                  <span className="share-head-short" aria-hidden="true">
                    {o.shortLabel}
                  </span>
                </>
              ) : (
                o.label
              )}
            </span>
          ))}
        </div>
        {rows.map(({ id, name, label = name, row, withheld }) => (
          <div key={id} className={`share-row row-band${id === focus ? " is-focus" : ""}`} role="row">
            <span className="share-label" role="rowheader">
              {label}
            </span>
            <span className="share-bar-cell" role="cell">
              {withheld ? (
                <span className="share-bar is-withheld">withheld</span>
              ) : (
                <span
                  className="share-bar"
                  role="img"
                  aria-label={outcomes.map((o) => `${o.label} ${formatShare(row[o.key])}`).join(", ")}
                >
                  {outcomes.map((o) =>
                    row[o.key] > 0 ? (
                      <span key={o.key} className="share-seg" style={{ flexBasis: `${row[o.key] * 100}%`, background: o.color }} />
                    ) : null,
                  )}
                </span>
              )}
            </span>
            {outcomes.map((o) => (
              <span key={o.key} className={`share-num row-band-value${withheld ? " withheld" : ""}`} role="cell">
                {withheld ? "withheld" : formatShare(row[o.key])}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
