import { POPULATION_PUBLISHED } from "../../lib/publishedViews.mjs";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { useDisplayYears } from "../../utils/displayYears";

// The drawing's own units: the page column's width
const W = 1120;
const H = 680;
const PLOT = { left: 120, right: W - 60, top: 300, bottom: H - 40 };

/**
 * The silhouette's bars: each charted measure's figure in each year, as the
 * Revenue impact chart draws them (a withheld figure has no bar), in the
 * measure's own colour. From the page's results.json, so the backdrop
 * never carries a figure the page does not show.
 */
export function silhouetteBars(measures, years) {
  return measures.map((measure) => ({
    color: measure.color,
    values: years.map((year) => measure.budgetary_impact?.find((figure) => figure.year === year)?.value_bn ?? 0),
  }));
}

/** The frame both silhouettes are drawn in. */
function Silhouette({ children }) {
  return (
    <div className="landing-backdrop" aria-hidden="true">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMin slice" focusable="false">
        {children}
      </svg>
    </div>
  );
}

/**
 * The landing page's background, a silhouette of the first view: Population
 * impact's Public finances, or the Household calculator while the
 * population results are not published. LandingPage.css fades and blurs it;
 * it is decoration only, hidden from assistive tech.
 */
export default function LandingBackdrop() {
  return POPULATION_PUBLISHED ? <FinancesSilhouette /> : <HouseholdSilhouette />;
}

// The example households' cards, four a row
const CARDS = { width: 262, height: 196, gap: 24, top: 262 };

/**
 * The Household calculator: its heading, the "Enter your own household"
 * banner and the example cards. The shapes of the page, with no figure.
 */
function HouseholdSilhouette() {
  return (
    <Silhouette>
      {/* The section heading */}
      <circle className="lb-icon" cx="20" cy="36" r="20" />
      <rect className="lb-text is-strong" x="56" y="22" width="230" height="20" rx="6" />
      <rect className="lb-text" x="56" y="54" width="470" height="12" rx="6" />
      {/* Enter your own household */}
      <rect className="lb-card" x="0.5" y="104.5" width={W - 1} height="120" rx="12" />
      <circle className="lb-icon" cx="60" cy="164" r="26" />
      <rect className="lb-text is-strong" x="108" y="142" width="260" height="18" rx="6" />
      <rect className="lb-text" x="108" y="174" width="420" height="12" rx="6" />
      <rect className="lb-pill" x={W - 220} y="144" width="190" height="40" rx="20" />
      {/* The example households */}
      {Array.from({ length: 8 }, (_, i) => {
        const x = (i % 4) * (CARDS.width + CARDS.gap);
        const y = CARDS.top + Math.floor(i / 4) * (CARDS.height + CARDS.gap);
        return (
          <g key={i}>
            <rect className="lb-card" x={x + 0.5} y={y + 0.5} width={CARDS.width - 1} height={CARDS.height} rx="12" />
            <circle className="lb-icon" cx={x + 40} cy={y + 40} r="20" />
            <rect className="lb-text is-strong" x={x + 76} y={y + 32} width="150" height="14" rx="6" />
            <rect className="lb-text is-strong" x={x + 22} y={y + 84} width="110" height="20" rx="6" />
            <rect className="lb-text" x={x + 22} y={y + 128} width={CARDS.width - 70} height="11" rx="5" />
            <rect className="lb-text" x={x + 22} y={y + 152} width={CARDS.width - 110} height="11" rx="5" />
          </g>
        );
      })}
    </Silhouette>
  );
}

/**
 * Population impact's Public finances view: its sub-tabs, heading and
 * Revenue impact chart, drawn from the measures the page charts
 * (silhouetteBars).
 */
function FinancesSilhouette() {
  const { displayable } = useMeasureCatalogue();
  const years = useDisplayYears().map((y) => y.year);
  const bars = silhouetteBars(displayable, years);
  const stacks = years.map((_, i) => {
    let up = 0;
    let down = 0;
    return bars.map((bar) => {
      const value = bar.values[i];
      const from = value >= 0 ? up : down;
      if (value >= 0) up += value;
      else down += value;
      return { bar, from, to: from + value };
    });
  });
  const top = Math.max(1, ...stacks.flat().map((s) => Math.max(s.from, s.to)));
  const bottom = Math.min(-1, ...stacks.flat().map((s) => Math.min(s.from, s.to)));
  const y = (v) => PLOT.top + ((top - v) / (top - bottom)) * (PLOT.bottom - PLOT.top);
  const step = (PLOT.right - PLOT.left) / years.length;
  const barW = step * 0.8;
  return (
    <Silhouette>
      {/* The sub-tabs */}
        <rect className="lb-band" x="0" y="0" width={W} height="52" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <rect key={i} className={i === 0 ? "lb-pill is-chosen" : "lb-pill"} x={8 + i * 168} y="10" width={i === 0 ? 150 : 132} height="32" rx="16" />
        ))}
        {/* The section heading */}
        <circle className="lb-icon" cx="20" cy="104" r="20" />
        <rect className="lb-text is-strong" x="56" y="92" width="190" height="20" rx="6" />
        <rect className="lb-text" x="56" y="124" width="520" height="12" rx="6" />
        {/* The Revenue impact card */}
        <rect className="lb-card" x="0.5" y="168.5" width={W - 1} height={H} rx="12" />
        <rect className="lb-text is-strong" x="28" y="196" width="160" height="18" rx="6" />
        <rect className="lb-text" x="28" y="232" width="560" height="12" rx="6" />
        {[top, top / 2, 0, bottom / 2, bottom].map((v) => (
          <line key={v} className={v === 0 ? "lb-zero" : "lb-grid"} x1={PLOT.left - 30} x2={PLOT.right} y1={y(v)} y2={y(v)} />
        ))}
        {stacks.map((stack, i) =>
          stack
            .filter((s) => s.to !== s.from)
            .map((s, k) => (
              <rect
                key={`${i}-${k}`}
                x={PLOT.left + i * step + (step - barW) / 2}
                y={y(Math.max(s.from, s.to))}
                width={barW}
                height={Math.abs(y(s.to) - y(s.from))}
                fill={s.bar.color}
              />
            )),
        )}
    </Silhouette>
  );
}
