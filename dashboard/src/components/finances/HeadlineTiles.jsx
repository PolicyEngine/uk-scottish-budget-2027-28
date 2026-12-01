import { formatShare } from "../../utils/format";
import { figureIn, WITHHELD } from "./revenueData";
import { formatBnOrM } from "./moneyFormat";

/**
 * Headline figures for the year in the title band, in the Autumn Budget
 * 2026 dashboard's StatTiles design (one card, the figures side by side,
 * each a large number over a short label; stacked on a phone), with the
 * Scottish template's three: the selected policies' net effect on revenue,
 * the share of taxpayers paying less than in the rest of the UK, and the
 * change in children in poverty. A withheld figure reads "withheld"; a
 * table the model fills on the day reads "—" with a line saying so. A
 * withheld cost is left out of the revenue total and the tile says so.
 */
const PENDING_LINE = "Shown once the measures are run through the model on the day.";

const signedCount = (value) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value).toLocaleString("en-GB")}`;

/**
 * The revenue tile's figure: {value: text, sub: text}. It adds only the
 * policies with a figure for the year (as #31 made the template's net
 * effect tile do): a withheld figure is left out and named, and so is a
 * policy with no figure that year, so neither adds a silent zero. With
 * no figure at all it reads "–", not £0.
 */
export function revenueTile(measures, year, placeholder) {
  const figures = measures.map((measure) => figureIn(measure, year.year));
  const withheld = figures.filter((figure) => figure.withheld).length;
  const shown = figures.filter((figure) => figure.value !== null);
  const missing = figures.length - shown.length - withheld;
  const total = shown.reduce((sum, figure) => sum + figure.value, 0);
  const notes = ["Selected policies; negative is a cost."];
  if (withheld) notes.push(`Leaves out ${withheld} withheld figure${withheld === 1 ? "" : "s"}.`);
  if (missing) notes.push(`${missing} without a figure ${missing === 1 ? "is" : "are"} not included.`);
  if (placeholder) notes.push("Placeholder figures.");
  const value = shown.length ? formatBnOrM(Math.round(total * 1e6) / 1e6) || "£0" : withheld ? WITHHELD : "–";
  return { value, withheld: shown.length === 0 && withheld > 0, sub: notes.join(" ") };
}

function Tile({ value, label, sub, withheld = false, testId }) {
  return (
    <div className="stat-tile" data-testid={testId}>
      <p className={`stat-value${withheld ? " withheld" : ""}`}>{value}</p>
      <p className="stat-label">{label}</p>
      {sub && <p className="stat-sub">{sub}</p>}
    </div>
  );
}

/**
 * @param {Object} props
 * @param {Array<Object>} props.measures - The selected catalogue measures
 * @param {{year: number, label: string}} props.year
 * @param {Array<Object>} props.versus - results.json scotland_vs_rest_of_uk
 * @param {Array<Object>} props.poverty - results.json poverty
 * @param {boolean} [props.placeholder]
 */
export default function HeadlineTiles({ measures, year, versus = [], poverty = [], placeholder = false }) {
  const revenue = revenueTile(measures, year, placeholder);
  const less = versus.find((row) => row.year === year.year && row.scenario === "with_measures");
  const child = poverty.find((row) => row.year === year.year && row.group === "children" && row.basis === "ahc");
  return (
    <div className="card stat-tiles" data-testid="stat-tiles">
      <div className="stat-tiles-row" style={{ "--stat-count": 3 }}>
        <Tile
          testId="tile-revenue"
          value={revenue.value}
          withheld={revenue.withheld}
          label={`Net effect on Scottish Government revenue, ${year.label}`}
          sub={revenue.sub}
        />
        <Tile
          testId="tile-rest-of-uk"
          value={less ? (less.withheld ? WITHHELD : formatShare(less.share_paying_less)) : "—"}
          withheld={Boolean(less?.withheld)}
          label="Scottish income taxpayers paying less than in the rest of the UK"
          sub={less ? "With all the measures." : PENDING_LINE}
        />
        <Tile
          testId="tile-child-poverty"
          value={child ? (child.withheld || child.change_count == null ? WITHHELD : signedCount(child.change_count)) : "—"}
          withheld={Boolean(child && (child.withheld || child.change_count == null))}
          label="Change in the number of children in poverty"
          sub={child ? "Relative poverty after housing costs, all the measures." : PENDING_LINE}
        />
      </div>
    </div>
  );
}
