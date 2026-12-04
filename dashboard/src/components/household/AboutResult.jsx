import { CircleSlash, Info, ListChecks, TriangleAlert } from "lucide-react";
import Disclosure from "../Disclosure";
import { InfoTip } from "../Tip";
import "../InfoSections.css";
import { waterfallScaleStart } from "./NetIncomeWaterfall";
import { PROGRAMME_LABELS, money } from "./singleYear";

/** An employer cost's note, without the API's leading label, as a sentence. */
const shortReason = (text) => {
  const rest = (text ?? "").replace(/^No household effect \(employer cost\):\s*/i, "");
  return rest.charAt(0).toUpperCase() + rest.slice(1);
};

/**
 * Why a measure leaves net income where it was though it moves amounts:
 * they cancel out. "Council tax falls by £48 and Council Tax Reduction
 * falls by £48, so your net income does not change." Null for a measure
 * that moves nothing.
 */
export function offsetReason(measure) {
  const moved = (measure?.programmes ?? []).filter((row) => Math.round(row.change) !== 0);
  if (moved.length < 2) return null;
  const parts = moved.map(
    (row) => `${PROGRAMME_LABELS[row.id] ?? row.label} ${row.change > 0 ? "rises" : "falls"} by ${money(Math.abs(row.change))}`,
  );
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}, so your net income does not change.`;
}

/**
 * The result card's "About this result", as the Autumn Budget 2026
 * dashboard's (personal/SingleYearResults.jsx), in the charts' "About this
 * chart" style (InfoSections): two columns with matching headings, "Based
 * on" (each fact with its tip) and "No effect on you" (a chip each, with
 * why in its tip where there is a reason, else what the policy does); then Notes (where the bars
 * start, a policy under £1 a year, any measure's own note); then Caveats,
 * on an estimated council tax bill when most of the change comes from it
 * (the Autumn Budget's is on assumed fuel and electricity spending). Each
 * fact once.
 *
 * @param {Object} props
 * @param {Array<{id, label, value, detail}>} props.items - basedOn.js
 * @param {boolean} [props.caution] - mostlyFromEstimatedCouncilTax
 * @param {Object|null} [props.bars] - policyRows(...)
 * @param {Object|null} [props.byPolicy] - The answer's, for what a measure with no effect moves
 * @param {Object|null} [props.totals] - headlineTotals, null while there are no figures
 */
export default function AboutResult({ items, caution = false, bars = null, byPolicy = null, totals = null }) {
  const noEffect = (bars?.noEffectItems ?? []).map((item) => ({
    ...item,
    reason: item.reason ?? offsetReason(byPolicy?.measures.find((measure) => measure.id === item.id)),
  }));
  // Employer costs are said with their chip under "No effect on you"
  const notes = (bars?.notes ?? []).filter((note) => note.kind !== "employer_cost");
  const under = bars?.underAPound ?? [];
  // The waterfall's bars start above £0 (its axis tick shows where): why
  const scaleStart = totals ? waterfallScaleStart(totals, bars ? bars.rows : null) : 0;
  const parts = [
    items.length > 0 && "Based on",
    noEffect.length > 0 && "No effect on you",
    (notes.length > 0 || under.length > 0 || scaleStart !== 0) && "Notes",
    caution && "Caveats",
  ].filter(Boolean);
  if (parts.length === 0) return null;
  const extra = [
    ...(scaleStart !== 0 ? [`The bars start at ${money(scaleStart)} so the changes are visible.`] : []),
    ...(under.length > 0 ? [`Less than £1 a year: ${under.join(", ")}.`] : []),
    ...notes.map((note) => (
      <span key={note.id} data-note={note.kind}>
        <strong>{note.name}</strong>: {note.text}
      </span>
    )),
  ];
  return (
    <Disclosure inCard title="About this result" preview={parts.join(" · ")} className="result-card-about">
      <div className="info-sections result-about">
        <div className="result-about-columns">
          {items.length > 0 && (
            <section className="info-section result-card-basis">
              <h4 className="info-heading">
                <ListChecks aria-hidden="true" strokeWidth={1.75} />
                Based on
              </h4>
              <dl className="result-foot-items" aria-label="Based on">
                {items.map((item) => (
                  <div key={item.id} className="result-foot-item" data-basis={item.id}>
                    <dt>{item.label}</dt>
                    <dd>
                      {item.value}
                      {item.detail && <InfoTip content={item.detail} label={`About ${item.label}: ${item.detail}`} />}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          {noEffect.length > 0 && (
            <section className="info-section result-card-no-effect">
              <h4 className="info-heading">
                <CircleSlash aria-hidden="true" strokeWidth={1.75} />
                No effect on you
              </h4>
              <ul className="result-no-effect-chips">
                {noEffect.map((item) => (
                  // The why tip, or what the policy does, is the chip's one tip: the native title only without either
                  <li key={item.id} className="result-no-effect-chip" title={item.reason || item.about ? undefined : item.name}>
                    {item.label ?? item.name}
                    {item.reason ? (
                      <InfoTip content={shortReason(item.reason)} label={`Why ${item.name} has no effect`} />
                    ) : (
                      item.about && <InfoTip content={item.about} label={`What ${item.name} does`} />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        {extra.length > 0 && (
          <section className="info-section result-card-notes">
            <h4 className="info-heading">
              <Info aria-hidden="true" strokeWidth={1.75} />
              Notes
            </h4>
            <div className="info-body">
              {extra.length > 1 ? (
                <ul className="info-list">
                  {extra.map((item, index) => (
                    <li key={index}>{item}</li>
                  ))}
                </ul>
              ) : (
                <div className="info-text">{extra[0]}</div>
              )}
            </div>
          </section>
        )}
        {caution && (
          <section className="info-section">
            <h4 className="info-heading">
              <TriangleAlert aria-hidden="true" strokeWidth={1.75} />
              Caveats
            </h4>
            <div className="info-body">
              <div className="info-text info-caveats result-about-caution">
                Most of the change comes from an estimated council tax bill.
              </div>
            </div>
          </section>
        )}
      </div>
    </Disclosure>
  );
}
