import MeasureRowLabel from "../MeasureRowLabel";
import { formatBn, formatDifference, rowDecimals, shownDifference } from "./officialCostings";
import { WITHHELD } from "./revenueData";
import "./OfficialDifferencePanel.css";

const isValue = (value) => typeof value === "number" && Number.isFinite(value);
const line = (text) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * The selected policy beside the comparison chart, as the Autumn Budget
 * 2026 dashboard's ObrDifferencePanel.jsx: the policy, the two figures for
 * the year and the gap (and, across under them, the Commission's figure
 * after behaviour where it gives one: beside the comparison, never
 * differenced), then the official costing's basis and source. The
 * Autumn Budget panel's "Why they differ" points were written by hand per
 * measure after its costings came out; there are none here until the
 * Commission's are in. A withheld estimate of ours reads "withheld", and so
 * does the difference.
 */
export default function OfficialDifferencePanel({ row, yearLabel, kind }) {
  if (!row) return null;
  const decimals = rowDecimals(row.pe, row.official);
  const difference = shownDifference(row.pe, row.official, decimals);
  const noOurs = isValue(row.official) && !isValue(row.pe) && !row.peWithheld;
  const why = !isValue(row.official) ? `No official figure for ${yearLabel}.` : null;
  return (
    <aside className="obr-panel" aria-label={`Our estimate and the official costing: ${row.name}`} aria-live="polite" data-testid="official-panel">
      <div className="obr-panel-body" key={row.id}>
        <p className="obr-panel-name">
          <MeasureRowLabel measure={row.measure ?? { id: row.id, name: row.name }} name={row.name} tip={false} />
        </p>
        {why ? (
          <p className="obr-panel-why">{why}</p>
        ) : (
          <dl className="obr-panel-figures">
            <div>
              <dt>
                <span className="obr-panel-key is-ours" aria-hidden="true" />
                Ours
              </dt>
              <dd className={row.peWithheld ? "is-ours withheld" : "is-ours"}>
                {row.peWithheld ? WITHHELD : noOurs ? `None for ${yearLabel}` : formatBn(row.pe, decimals)}
              </dd>
            </div>
            <div>
              <dt title={kind ? `Official costing (${kind})` : "Official costing"}>
                <span className="obr-panel-key is-official" aria-hidden="true" />
                Official
              </dt>
              <dd>{formatBn(row.official, decimals)}</dd>
            </div>
            <div>
              <dt>Difference</dt>
              <dd className={row.peWithheld ? "withheld" : undefined}>{row.peWithheld ? WITHHELD : noOurs ? "—" : formatDifference(difference, decimals)}</dd>
            </div>
            {isValue(row.afterBehaviour) && (
              <div className="is-after">
                <dt>Official, after behaviour</dt>
                <dd>{formatBn(row.afterBehaviour, decimals)}</dd>
              </div>
            )}
          </dl>
        )}
        {(row.basis || row.source) && (
          <dl className="obr-panel-basis">
            {row.basis && (
              <div>
                <dt>Official basis</dt>
                <dd>{line(String(row.basis))}</dd>
              </div>
            )}
            {row.source && (
              <div>
                <dt>Source</dt>
                <dd>{line(String(row.source))}</dd>
              </div>
            )}
          </dl>
        )}
      </div>
    </aside>
  );
}
