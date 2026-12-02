import { CHART_COLOURS, shortFiscalYearTick } from "../../utils/chartTheme";

/**
 * The short year labels a phone needs when the full ones would touch: with
 * more than three years, "2027-28" is drawn as "27–28"; null otherwise.
 */
export function shortYearLabels(points, narrow) {
  return narrow && points.length > 3 ? new Map(points.map((p) => [p.label, shortFiscalYearTick(p.year)])) : null;
}

/**
 * A year's tick: its label (`short`: a Map of label to a shorter one, for a
 * phone), and under a withheld year the word "withheld" (with a title
 * saying why).
 */
export function YearTick({ x, y, payload, withheld, short = null }) {
  const isWithheld = withheld.has(payload?.value);
  return (
    <g transform={`translate(${x},${y})`}>
      {isWithheld && <title>{`${payload.value}: withheld, as it rests on too few survey households`}</title>}
      <text dy={12} textAnchor="middle" fontSize={12} fill={CHART_COLOURS.tick}>
        {short?.get(payload?.value) ?? payload?.value}
      </text>
      {isWithheld && (
        <text dy={26} textAnchor="middle" fontSize={11} fontStyle="italic" fill={CHART_COLOURS.tick}>
          withheld
        </text>
      )}
    </g>
  );
}
