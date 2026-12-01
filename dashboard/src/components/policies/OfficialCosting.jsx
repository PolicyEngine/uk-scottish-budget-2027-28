import { Landmark } from "lucide-react";
import Disclosure from "../Disclosure";
import { yearLabel } from "../../utils/displayYears";
import { formatBnOrM } from "../finances/moneyFormat";

// The Commission's figures as the comparison shows them (moneyFormat): £m
// to the nearest £1m under £1bn ("under £1m" below that), £bn to one
// decimal above; a plus on revenue, as the caption's "+ is more revenue"
// reads; "–" without one
function formatBn(value) {
  if (value === null || value === undefined) return "–";
  const text = formatBnOrM(value);
  return value > 0 && !text.startsWith("under") && text !== "£0" ? `+${text}` : text;
}

const isValue = (value) => typeof value === "number" && Number.isFinite(value);

export const OFFICIAL_COSTING = "Official costing";
export const COSTING_CAPTION = "Scottish Fiscal Commission's costing, £ a year (+ is more revenue)";
export const COSTING_PENDING = "Filled from the Scottish Fiscal Commission's costings when they are published.";

/** A measure's official costing rows (results.json official_costings[]), by year. */
export function costingRows(costings, measureId) {
  return (costings ?? []).filter((row) => row.measure_id === measureId).sort((a, b) => a.year - b.year);
}

/** The closed disclosure's line: the years it covers, or that it is not published yet. */
export function costingPreview(rows) {
  if (!rows.length) return "Not published yet";
  const first = yearLabel(rows[0].year);
  const last = yearLabel(rows[rows.length - 1].year);
  return `${first === last ? first : `${first} to ${last}`} · Source`;
}

/** A source as a link where it is an address, else as its words. */
function Source({ source }) {
  if (typeof source === "string" && /^https?:\/\//.test(source)) {
    return (
      <a className="umm-link" href={source} target="_blank" rel="noopener noreferrer">
        {source}
        <span className="policy-sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  return <>{source}</>;
}

/**
 * A card's "Official costing", in the footer of a card for a measure the
 * dashboard does not model: the Autumn Budget dashboard's "Treasury
 * costing" disclosure (policies/UnmodelledMeasures.jsx there), here the
 * Scottish Fiscal Commission's figures as results.json carries them
 * (official_costings[]): a strip of years, then each row's basis and
 * source. Until the costings file exists it says when it fills in.
 */
export default function OfficialCosting({ measure, costings }) {
  const rows = costingRows(costings, measure.id);
  const sources = [...new Set(rows.map((row) => row.source).filter(Boolean))];
  const bases = [...new Set(rows.map((row) => row.basis).filter(Boolean))];
  // The Commission's figure after behaviour, where the file gives one: a
  // second line under the static figure
  const afterShown = rows.some((row) => isValue(row.official_post_behavioural_bn));
  return (
    <div className="policy-card-modelling">
      <Disclosure
        compact
        title={
          <>
            <Landmark size={14} aria-hidden="true" className="policy-card-icon-inline" />
            {OFFICIAL_COSTING}
          </>
        }
        className="policy-card-details umm-costing-disclosure"
        preview={costingPreview(rows)}
      >
        <section className="umm-costing-section" aria-label={`${OFFICIAL_COSTING}: ${measure.name}`}>
          {rows.length ? (
            <>
              <div className="umm-costing-scroll">
                <table className="umm-costing" data-testid="official-costing">
                  <caption>{COSTING_CAPTION}</caption>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className="policy-sr-only">Row</span>
                      </th>
                      {rows.map((row) => (
                        <th key={row.year} scope="col">
                          {yearLabel(row.year)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" className={afterShown ? undefined : "is-hidden"}>
                        {afterShown ? "Static" : measure.name}
                      </th>
                      {rows.map((row) => (
                        <td key={row.year}>{formatBn(row.official_value_bn)}</td>
                      ))}
                    </tr>
                    {afterShown && (
                      <tr>
                        <th scope="row">After behaviour</th>
                        {rows.map((row) => (
                          <td key={row.year}>{isValue(row.official_post_behavioural_bn) ? formatBn(row.official_post_behavioural_bn) : "—"}</td>
                        ))}
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {bases.length > 0 && <p className="umm-sources">Basis: {bases.join("; ")}</p>}
              {sources.length > 0 && (
                <p className="umm-sources">
                  {sources.length > 1 ? "Sources: " : "Source: "}
                  {sources.map((source, index) => (
                    <span key={source}>
                      {index > 0 && "; "}
                      <Source source={source} />
                    </span>
                  ))}
                </p>
              )}
            </>
          ) : (
            <p className="umm-no-costing">{COSTING_PENDING}</p>
          )}
        </section>
      </Disclosure>
    </div>
  );
}
