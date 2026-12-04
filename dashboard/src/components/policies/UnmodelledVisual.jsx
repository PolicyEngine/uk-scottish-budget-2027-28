import { ArrowRight, ArrowRightLeft } from "lucide-react";
import "./UnmodelledVisual.css";

/**
 * "What changes" on the card of a Budget measure we do not model: one small
 * picture a measure (utils/unmodelledDetails.js), as the Autumn Budget 2026
 * dashboard's (policies/UnmodelledVisual.jsx there), drawn in HTML and CSS
 * with no motion. Greys only: what stays as it was light, what changes dark.
 * The whole picture is one image to a screen reader, named by its `alt`.
 */
const pct = (value, max) => `${Math.min(100, (100 * value) / max)}%`;

/** Horizontal bars from zero: the value as it was, then the change. */
function Bars({ spec }) {
  return (
    <div className="umv-bars">
      {spec.rows.map((row) => {
        const changes = row.base !== undefined;
        return (
          <div className="umv-bar-row" key={row.label}>
            <span className="umv-label">{row.label}</span>
            <span className="umv-track">
              {changes && row.base > 0 && <span className="umv-fill is-before" style={{ left: 0, width: pct(row.base, spec.max) }} />}
              <span
                className={`umv-fill ${changes ? "is-change" : "is-before"}`}
                style={{ left: pct(row.base ?? 0, spec.max), width: pct(row.value - (row.base ?? 0), spec.max) }}
              />
            </span>
            <span className={`umv-value ${changes ? "is-change" : "is-before"}`}>{row.text}</span>
          </div>
        );
      })}
    </div>
  );
}

/** What each thing was, and what it becomes, in words. */
function Pairs({ spec }) {
  return (
    <div className="umv-pairs">
      {spec.rows.map((row) => (
        <div className="umv-pair" key={row.label}>
          <span className="umv-label">{row.label}</span>
          <span className="umv-pair-values">
            <span className="umv-was">{row.before}</span>
            <ArrowRight size={14} aria-hidden="true" />
            <strong>{row.after}</strong>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Dated steps along a line, the last one the measure's. */
function Steps({ spec }) {
  return (
    <ol className="umv-steps">
      {spec.steps.map((step) => (
        <li key={`${step.when} ${step.what}`} className={step.end ? "is-end" : undefined}>
          <span className="umv-step-dot" />
          <span className="umv-step-when">{step.when}</span>
          <span className="umv-label">{step.what}</span>
        </li>
      ))}
    </ol>
  );
}

/** Bands side by side along one axis, each named in it. */
function Bands({ spec }) {
  return (
    <div className="umv-bands">
      {spec.bands.map((band) => (
        <span key={band.text} className={`umv-band is-${band.tone ?? "before"}`} style={{ width: `${band.share}%` }}>
          <strong>{band.text}</strong>
          <span>{band.note}</span>
        </span>
      ))}
    </div>
  );
}

/** One figure, and what it is. */
function Figure({ spec }) {
  return (
    <div className="umv-figure">
      <strong>{spec.value}</strong>
      <span className="umv-label">{spec.note}</span>
    </div>
  );
}

const KINDS = { bars: Bars, pairs: Pairs, steps: Steps, bands: Bands, figure: Figure };

/** The card's "What changes" (or the spec's own title, for a decision that holds a value): its heading, the picture's caption and the picture. */
export default function UnmodelledVisual({ spec, name }) {
  const Picture = KINDS[spec.kind];
  return (
    <section className="pchg umv-section" aria-label={`${spec.title ?? "What changes"}: ${name}`}>
      <div className="pchg-head">
        <p className="pchg-title">
          <ArrowRightLeft size={14} aria-hidden="true" />
          {spec.title ?? "What changes"}
        </p>
      </div>
      <figure className="umv" role="img" aria-label={spec.alt} data-kind={spec.kind}>
        <figcaption className="umv-caption" aria-hidden="true">
          {spec.caption}
        </figcaption>
        <div className="umv-picture" aria-hidden="true">
          <Picture spec={spec} />
        </div>
      </figure>
    </section>
  );
}
