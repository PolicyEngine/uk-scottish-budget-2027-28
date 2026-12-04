import { useMemo, useState } from "react";
import { PlaceholderCard } from "../ChartCard";
import SeriesToggle from "../SeriesToggle";
import { useNarrowViewport } from "../../utils/chartTheme";
import EarningsChart from "./EarningsChart";
import MarginalRateChart from "./MarginalRateChart";
import { partsInUse } from "./marginalRateParts";
import { layerRows, layersInUse } from "./netIncomeParts";
import { sweepPoints } from "./singleYear";
import { componentsInUse, sharedSweepChips } from "./sweepComponents";
import "./AcrossEarnings.css";

const NET_DESCRIPTION = "Net income under current law and with the policies, at each level of earnings.";
const RATE_DESCRIPTION = "The share of each extra pound of earnings that taxes and benefit withdrawals take.";

/**
 * "Across earnings": the household's net income and its marginal tax rate
 * as the first adult's salary varies, as the Autumn Budget 2026 dashboard
 * draws them (AcrossEarnings in its personal/SingleYearResults.jsx). An
 * answer with no sweep (an older file or service) keeps the two cards,
 * which say so.
 *
 * @param {Object} props
 * @param {Object|null} props.sweep - answer.sweep
 * @param {number|null} props.salary - answer.salaryUsed
 * @param {string} props.yearLabel - "2027-28"
 * @param {string} [props.name] - What its files are named after: an example's id, or "your-household"
 * @param {{id: string, label: string}|null} [props.example] - A chosen example, which the files' titles name
 */
export default function AcrossEarnings({ sweep, salary, yearLabel, period = "a year", name = "your-household", example = null }) {
  if (!sweep) {
    return (
      <div className="charts-grid">
        <PlaceholderCard icon="trend" title={`Household net income, ${yearLabel}`} description={NET_DESCRIPTION} />
        <PlaceholderCard icon="percent" title={`Marginal tax rate across earnings, ${yearLabel}`} description={RATE_DESCRIPTION} />
      </div>
    );
  }
  // Its own view and chips for each example
  return <EarningsPair key={name} sweep={sweep} salary={salary ?? sweep.own?.income ?? null} yearLabel={yearLabel} period={period} name={name} example={example} />;
}

/**
 * The two cards, in step, side by side (stacked on a phone): one Current
 * law | With the policies | Both | Change choice, the same "Show:" chips
 * under each card's plot for the components they share (one state here, so
 * a chip switches a component on both cards and both keys, and hovering one
 * brings it forward on both), and the salary hovered on one marked on the
 * other.
 */
function EarningsPair({ sweep, salary, yearLabel, period, name, example }) {
  const narrow = useNarrowViewport();
  const [view, setView] = useState("after");
  const [hidden, setHidden] = useState([]);
  const [hover, setHover] = useState(null);
  const [focus, setFocus] = useState(null);
  // "N more with no effect for you", open or not
  const [expanded, setExpanded] = useState(false);
  // Each card's parts in use (as each chart draws them), and the
  // components that apply on either card
  const { netInUse, rateInUse, union } = useMemo(() => {
    const points = sweepPoints(sweep);
    const net = sweep.netParts
      ? new Set(layersInUse([...layerRows(points, sweep.netParts, "before"), ...layerRows(points, sweep.netParts, "after")]).map((layer) => layer.key))
      : new Set();
    const rate = sweep.parts ? new Set(partsInUse([...sweep.parts.before, ...sweep.parts.after]).map((part) => part.name)) : new Set();
    return { netInUse: net, rateInUse: rate, union: componentsInUse(net, rate) };
  }, [sweep]);
  // One control only when both cards draw their parts; else each its own key
  const shared = Boolean(sweep.netParts && sweep.parts);
  const chips = useMemo(() => sharedSweepChips(netInUse, rateInUse), [netInUse, rateInUse]);
  // The one key both cards draw under their plots: the same chips, the
  // same state; a card adds only its own non-chip items (`extras`)
  const legend = shared
    ? (extras = []) => (
        <SeriesToggle
          lead="Show:"
          label="Components"
          series={chips}
          shown={chips.filter((chip) => !chip.disabled && !hidden.includes(chip.key)).map((chip) => chip.key)}
          onChange={(next) => {
            const mine = chips.filter((chip) => !chip.disabled).map((chip) => chip.key);
            setHidden(mine.filter((key) => !next.includes(key)));
          }}
          onHover={setFocus}
          collapseDisabled
          expanded={expanded}
          onExpandedChange={setExpanded}
          noEffectOn="either chart"
          narrow={narrow}
          extras={extras}
        />
      )
    : null;
  const sync = { view, setView, hidden, setHidden, hover, setHover, expanded, setExpanded, union, focus, setFocus: shared ? setFocus : undefined, legend };
  // An answer without the parts (a service or file from before they were
  // added) draws the totals alone: said here, never silently. The Autumn
  // Budget's line names its calculation server; an example's result here
  // comes from the results file, so this one does not
  const missing = [!sweep.netParts && "net income", !sweep.parts && "the marginal tax rate"].filter(Boolean);
  return (
    <>
      {missing.length > 0 && (
        <p className="single-year-quiet across-earnings-no-parts" role="note">
          This result has no breakdown of {missing.join(" or ")} by tax and benefit, so{" "}
          {missing.length === 2 ? "both charts show" : "that chart shows"} the total only.
        </p>
      )}
      <div className="charts-grid single-year-chart-pair" data-testid="across-earnings">
        <EarningsChart sweep={sweep} salary={salary} yearLabel={yearLabel} period={period} name={name} example={example} sync={sync} />
        <MarginalRateChart sweep={sweep} salary={salary} yearLabel={yearLabel} name={name} example={example} sync={sync} />
      </div>
    </>
  );
}
