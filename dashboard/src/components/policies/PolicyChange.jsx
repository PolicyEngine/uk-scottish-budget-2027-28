import { useId, useState } from "react";
import { ArrowRightLeft, Table } from "lucide-react";
import useElementWidth from "../../hooks/useElementWidth";
import { useNarrowViewport } from "../../utils/chartTheme";
import { changeView, describeSegment, differs, fiscalLabel, formatChange, formatValue } from "./policyParameters";
import "./PolicyChange.css";

// A change's tone, by the catalogue's direction for the measure: a measure
// that costs revenue leaves households better off, one that raises it
// worse off
const TONES = { cost: "gain", revenue: "loss" };

/** The plot's width before it is measured (and in tests, with no layout): a card on a desktop, and on a phone. */
export const DEFAULT_WIDTH = 520;
export const PHONE_WIDTH = 300;

const HEIGHT = 140;
const MARGIN = { top: 22, right: 10, bottom: 24, left: 58 };
// The narrowest a year's column may be and still carry "2027-28" in full
const FULL_LABEL_WIDTH = 56;

/**
 * Current law (grey, dashed) and the measure (its colour) as steps across
 * the policy years, with the gap between them shaded in the gain or loss
 * colour and labelled where it is largest and where it ends. Hover, or the
 * arrow keys, pick a year: a guide and a line in words. `timeline` gives
 * the years (two today, five after the next run), so nothing here counts
 * them; `width` (tests) stands in for the measured width.
 */
export function StepPlot({ segments, timeline, style, tone, label, width: given }) {
  const [wrap, measured] = useElementWidth();
  const narrow = useNarrowViewport();
  const width = given ?? (measured > 0 ? Math.round(measured) : narrow ? PHONE_WIDTH : DEFAULT_WIDTH);
  // The picked step, by index: the segments are rebuilt each render
  const [picked, setPicked] = useState(null);
  const active = picked === null ? null : segments[picked] ?? null;
  const values = segments.flatMap((s) => [s.before, s.after]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = (high - low || Math.abs(high) || 1) * 0.18;
  const lo = low >= 0 ? Math.max(low - pad, 0) : low - pad;
  const hi = high + pad;
  const plotW = Math.max(width - MARGIN.left - MARGIN.right, 60);
  const plotH = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (years) => MARGIN.left + (years / timeline.count) * plotW;
  const y = (value) => MARGIN.top + (1 - (value - lo) / (hi - lo)) * plotH;
  const path = (key) =>
    segments
      .map((s, i) => `${i ? "L" : "M"}${x(s.start).toFixed(1)},${y(s[key]).toFixed(1)}H${x(s.end).toFixed(1)}`)
      .join("");
  const gaps = segments.filter(differs);
  const area = gaps
    .map((s) => `M${x(s.start).toFixed(1)},${y(s.before).toFixed(1)}H${x(s.end).toFixed(1)}V${y(s.after).toFixed(1)}H${x(s.start).toFixed(1)}Z`)
    .join("");
  // The gap's labels: its largest and its latest, once each
  const size = (s) => Math.abs(s.after - s.before);
  const largest = gaps.reduce((big, s) => (size(s) > size(big) + 1e-9 ? s : big), gaps[0]);
  const latest = gaps[gaps.length - 1];
  // Each change labelled once: a lasting step that holds the same gap to
  // the end is labelled where it starts only
  const sameGap = largest && latest && largest.before === latest.before && largest.after === latest.after;
  const labelled = [...new Set(sameGap ? [largest] : [largest, latest])].filter(Boolean);
  const ticks = [...new Set([low, high].map((v) => Math.round(v * 1e6) / 1e6))];
  const years = Array.from({ length: timeline.count }, (_, i) => timeline.first + i);
  const short = plotW / timeline.count < FULL_LABEL_WIDTH;
  const set = (index) => setPicked(index === null || index < 0 || !segments[index] ? null : index);
  const pick = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = box.width > 0 ? width / box.width : 1;
    const at = (((event.clientX - box.left) * scale - MARGIN.left) / plotW) * timeline.count;
    set(segments.findIndex((s) => at >= s.start && at < s.end));
  };
  const step = (event) => {
    if (!["ArrowLeft", "ArrowRight", "Escape"].includes(event.key)) return;
    event.preventDefault();
    if (event.key === "Escape") return set(null);
    const index = picked ?? -1;
    set(event.key === "ArrowRight" ? Math.min(index + 1, segments.length - 1) : Math.max(index - 1, 0));
  };
  // The line in words stays inside the plot: on a phone it is as wide as
  // the plot allows, and wraps
  const half = Math.min(135, width / 2);
  const tipLeft = active ? Math.min(Math.max(x((active.start + active.end) / 2), half), width - half) : 0;
  return (
    <div className="pchg-plot" ref={wrap}>
      <svg
        className={`pchg-svg is-${tone}`}
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-label={label}
        tabIndex={0}
        onPointerMove={pick}
        onPointerDown={pick}
        // A finger has no hover: its tap keeps the line until focus moves on
        onPointerLeave={(event) => event.pointerType === "touch" || set(null)}
        onKeyDown={step}
        onBlur={() => set(null)}
      >
        {years.map((year, i) => (
          <line key={year} className="pchg-grid" x1={x(i)} x2={x(i)} y1={MARGIN.top} y2={HEIGHT - MARGIN.bottom} />
        ))}
        <line className="pchg-axis" x1={MARGIN.left} x2={MARGIN.left + plotW} y1={HEIGHT - MARGIN.bottom} y2={HEIGHT - MARGIN.bottom} />
        {ticks.map((value) => (
          <text key={value} className="pchg-tick" x={MARGIN.left - 6} y={y(value)} dy="0.32em" textAnchor="end">
            {formatValue(value, style)}
          </text>
        ))}
        {years.map((year, i) => (
          <text key={year} className="pchg-year" x={x(i + 0.5)} y={HEIGHT - 6} textAnchor="middle">
            {fiscalLabel(year, short)}
          </text>
        ))}
        {active && (
          <rect className="pchg-guide" x={x(active.start)} width={Math.max(x(active.end) - x(active.start), 2)} y={MARGIN.top} height={plotH} />
        )}
        <path className="pchg-gap" d={area} />
        <path className="pchg-before" d={path("before")} />
        {/* A darker casing under the measure's colour, so a light one shows */}
        <path className="pchg-after-casing" d={path("after")} />
        <path className="pchg-after" d={path("after")} />
        {labelled.map((s) => {
          const cx = Math.min(Math.max(x((s.start + s.end) / 2), MARGIN.left + 28), MARGIN.left + plotW - 28);
          // Inside the gap when it is tall enough, else just above it
          const top = Math.min(y(s.before), y(s.after));
          const bottom = Math.max(y(s.before), y(s.after));
          const cy = bottom - top > 22 ? (top + bottom) / 2 + 4 : top - 7;
          return (
            <text key={s.label} className="pchg-gap-label" x={cx} y={cy} textAnchor="middle">
              {formatChange(s.before, s.after, style)}
            </text>
          );
        })}
      </svg>
      {active && (
        <p className="pchg-tip" style={{ left: tipLeft, maxWidth: 2 * half }} aria-hidden="true">
          {describeSegment(active, style)}
        </p>
      )}
    </div>
  );
}

/** Values side by side: current law, the policy and the change, a line for each year or each value. */
function ChangeTable({ lines, style, tone, caption, first }) {
  return (
    <table className="pchg-table">
      {caption && <caption className="pchg-caption">{caption}</caption>}
      <thead>
        <tr>
          <th scope="col">{first}</th>
          <th scope="col">Current law</th>
          <th scope="col">With the policy</th>
          <th scope="col">
            <span className="policy-sr-only">Change</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => (
          <tr key={line.key}>
            <th scope="row">{line.label}</th>
            <td>{formatValue(line.before, line.style ?? style)}</td>
            <td className="pchg-table-after">{formatValue(line.after, line.style ?? style)}</td>
            <td>
              <span className={`pchg-chip is-${differs(line) ? tone : "neutral"}`}>
                {formatChange(line.before, line.after, line.style ?? style)}
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The plot's key: current law dashed grey, the measure in its colour. */
const Key = () => (
  <p className="pchg-key" aria-hidden="true">
    <span className="pchg-key-before">Current law</span>
    <span className="pchg-key-after">With the policy</span>
  </p>
);

/** A table behind a button, closed until asked for. */
function Reveal({ show, hide, children }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <button
        type="button"
        className="pchg-more"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <Table size={14} aria-hidden="true" />
        {open ? hide : show}
      </button>
      <div id={id} hidden={!open}>
        {open && children}
      </div>
    </>
  );
}

/**
 * A card's "What changes": the values the measure changes, under current
 * law and with it, from results.json's `what_changes` for the measure
 * (policyParameters.js `whatChangesOf`). Ported from the Autumn Budget
 * 2026 dashboard's PolicyChange.jsx, with one difference: every measure
 * that changes a rate or an amount gets its plot, a change that holds from
 * year to year too (that page says such a change in words written for each
 * card, which this one does not have).
 *
 * The main row is plotted; where its change differs from year to year the
 * years are behind "Show the years", and where the measure moves more than
 * one value every change is behind "Show every change". A main row that is
 * not a number (a switch) has its table in the plot's place.
 *
 * `years`: the policy years (results.json's meta.years, as start years);
 * `direction`: the catalogue's, for the gain or loss tone; `width` (tests)
 * stands in for the plot's measured width.
 */
export default function PolicyChange({ entry, years, direction, name, width }) {
  const tone = TONES[direction] ?? "neutral";
  const view = changeView(entry, years);
  if (!view) return null;
  const { main, style, timeline, segments, plotted, varies, lines, periods, everyChange } = view;
  return (
    // Named with its measure: each card's section says "What changes", and
    // regions on one page need different names
    <section className="pchg" aria-label={`What changes: ${name}`} data-testid="what-changes">
      <div className="pchg-head">
        <p className="pchg-title">
          <ArrowRightLeft size={14} aria-hidden="true" />
          What changes
        </p>
      </div>
      {plotted ? (
        <>
          <div className="pchg-head is-plot">
            <p className="pchg-caption">{main.label}</p>
            <Key />
          </div>
          <StepPlot
            segments={segments}
            timeline={timeline}
            style={style}
            tone={tone}
            width={width}
            label={`${main.label}. ${segments.map((s) => describeSegment(s, style)).join("; ")}.`}
          />
        </>
      ) : (
        <ChangeTable lines={main.points} style={style} tone={tone} caption={main.label} first="Year" />
      )}
      {((plotted && varies) || everyChange) && (
        <div className="pchg-reveals">
          {plotted && varies && (
            <Reveal show="Show the years" hide="Hide the years">
              <ChangeTable lines={main.points} style={style} tone={tone} first="Year" />
            </Reveal>
          )}
          {everyChange && (
            <Reveal show="Show every change" hide="Hide every change">
              <ChangeTable
                lines={periods.length === 1 ? lines : lines.map((line) => ({ ...line, label: `${line.label}, ${line.period}` }))}
                style={style}
                tone={tone}
                first={periods.length === 1 ? periods[0] : "Value"}
              />
            </Reveal>
          )}
        </div>
      )}
    </section>
  );
}
