import { useMemo } from "react";
import { Percent, Scale, UsersRound, Wallet } from "lucide-react";
import NotAvailable from "../NotAvailable";
import { InfoTip } from "../Tip";
import { POPULATION_PUBLISHED } from "../../lib/publishedViews.mjs";
import { prefersReducedMotion } from "../../utils/chartMotion";
import { scrollBelowBars } from "../../utils/pageScroll";
import AboutResult from "./AboutResult";
import NetIncomeWaterfall, { WaterfallTitle } from "./NetIncomeWaterfall";
import { PLACEHOLDER, WITHHELD, toneOf } from "./householdFigures";
import { PENDING_REASON, PERCENTILE_DEFINITION, positionSummary, shortPlace, signedPct, tenthTotals, tenthsLeftOut } from "./incomePlace";
import { decileOf } from "./incomePosition";
import { A_YEAR } from "./YearChoice";
import { MINUS, money, signedMoney } from "./singleYear";
import useCountUp from "./useCountUp";

// The twin is the household under England's rules, the rest of the UK's
// (household.rest_of_uk_twin), with its own council tax and Council Tax
// Reduction, which the model cannot work out there: the tile says so
const TWIN_NOTE =
  "Under England's rules, which most of the rest of the UK lives under: its income tax and benefits in place of Scotland's. Your council tax and Council Tax Reduction stay as they are.";
// A difference in net income, not in tax: a household that pays £500 more income tax in Scotland reads −£500
const TWIN_TIP =
  "Your net income with the policies in force, less the same household's under the rest of the UK's rules on the same incomes. Council tax and Council Tax Reduction are yours on both sides: the model has no Council Tax Reduction scheme for most of England. It is a difference in net income: a household that pays £500 more income tax in Scotland, and gets no more in benefits, reads −£500.";

/** The change tile's line: the year and how many policies are in force in it, a link to the waterfall's split of them. */
function ChangeNote({ answer, inForce, period = A_YEAR, waterfallId }) {
  const count = inForce ?? answer.included.length;
  if (count > 0) {
    return (
      <>
        {period === A_YEAR ? `In ${answer.yearLabel}, with ` : "With "}
        <a className="result-policies-link" href={`#${waterfallId}`} onClick={(event) => scrollToPart(event, waterfallId)}>
          {`${count} ${count === 1 ? "policy" : "policies"}`}
        </a>
      </>
    );
  }
  // None, or an older file that does not say which
  return answer.byPolicy ? "No policy in this analysis applies in the household calculator" : `In ${answer.yearLabel}`;
}

/** "+£88", "−£12" or "No change", from whole pounds. */
const signedPounds = (value) => (value === 0 ? "No change" : `${value > 0 ? "+" : MINUS}${money(Math.abs(value))}`);

/** Scroll to a part of the results, under the sticky band. */
function scrollToPart(event, id) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  scrollBelowBars(target, { behavior: prefersReducedMotion() ? "auto" : "smooth" });
}

/**
 * One tile, as the Autumn Budget 2026 dashboard's
 * livingStandards/HeadlineTile.jsx without its trend, which a household's
 * figure has none of: icon and name (with an info tip when given), a big
 * figure and what it is, a divider and a small line.
 */
function ResultTile({ id, icon: Icon, name, info, value, isWord = false, caption, meaning }) {
  return (
    <div className="forecast-tile" data-tile={id}>
      <div className="forecast-tile-head">
        <span className="forecast-tile-icon" aria-hidden="true">
          <Icon size={16} strokeWidth={1.8} />
        </span>
        <span className="forecast-tile-name">{name}</span>
        {info && (
          <span className="forecast-tile-info">
            <InfoTip content={info} label={`About ${name}`} />
          </span>
        )}
      </div>
      <div>
        <p className={`forecast-tile-value${isWord ? " is-text" : ""}`}>{value}</p>
        <p className="forecast-tile-sub">{caption}</p>
      </div>
      <p className="forecast-tile-meaning is-small">{meaning}</p>
    </div>
  );
}

const nbsp = "\u00a0";

/** The share tile's line: what your tenth's average is, or why there is none. */
function tenthLine(place, answer, data) {
  if (place.status !== "ready") return "Average for your income tenth: not available yet";
  // Your tenth ranked before the policies, as the card below and the
  // income deciles rank it, so the tile and the card name one tenth
  const tenth = decileOf(place.position.before) ?? decileOf(place.position.after);
  const average = tenthTotals(data.decile_impact, answer.included, answer.year, "pct_change")?.[tenth];
  if (average === undefined) return "We have not published your tenth's average";
  const partial = tenthsLeftOut(data.decile_impact, answer.included, answer.year).some(({ tenths }) => tenths.includes(tenth));
  return `Average for your income tenth${partial ? ", figures shown" : ""}: ${average === null ? "withheld" : signedPct(average)}`;
}

/** The percentile tile's figure, caption, line and tip. */
function percentileTile(place, answer) {
  if (place.status !== "ready") {
    return { value: "—", caption: "Not available yet", meaning: <span className="result-tile-missing">{place.reason}</span> };
  }
  const { position } = place;
  const summary = positionSummary(position, answer.net.change, answer.net.before);
  // Off the published range there is no percentile to compare: its ends
  const rank = (pos) => (pos.below ? 0 : pos.above ? 100 : pos.percentile);
  const moveWords =
    position.pointChange === null
      ? null
      : position.pointChange === 0
        ? "You stay in the same percentile."
        : `You move ${position.pointChange > 0 ? "up" : "down"} ${Math.abs(position.pointChange)} ${Math.abs(position.pointChange) === 1 ? "percentile" : "percentiles"}.`;
  return {
    value: shortPlace(position.after),
    caption: summary.headline,
    meaning: summary.moved
      ? `${rank(position.after) > rank(position.before) ? "Up" : "Down"} from ${shortPlace(position.before)} under current law`
      : "No change from the policies",
    info: [PERCENTILE_DEFINITION, moveWords].filter(Boolean).join(" "),
  };
}

/** The rest-of-UK tile's figure and caption, from the twin's gap in net income. */
function twinTile(gap) {
  const pounds = Math.round(gap);
  const than = "the same household under the rest of the UK's rules";
  return {
    value: <span className={`result-gap-value ${toneOf(gap)}`}>{signedMoney(gap)}</span>,
    caption: pounds === 0 ? `a year: the same net income as ${than}` : `a year: ${pounds > 0 ? "more" : "less"} net income than ${than}`,
  };
}

/**
 * The tiles at the top of the result card, alike: name, value, one short
 * line, a divider, a footnote. The Autumn Budget's three (your change, its
 * share of net income with your tenth's average, and your income
 * percentile, in Scotland) and one that is Scottish: against the same
 * household under the rest of the UK's rules. With no figures, each
 * says the `word` that stands for them, never 0 or a blank. Without the
 * population results (lib/publishedViews.json) there is no percentile, and
 * the share stands beside your net income, not your tenth's average.
 */
function ResultTiles({ answer, totals, word, place, data, changeValue, changeNote, pending, period }) {
  const { net, restOfUk } = answer;
  // From the unrounded net income, as the card below, so the two agree
  const share = totals && net.before > 0 ? (net.change / net.before) * 100 : null;
  const percentile = percentileTile(place, answer);
  // While the measures wait, so does the twin with them in force
  const twin = word !== PLACEHOLDER && restOfUk.gap !== null ? twinTile(restOfUk.gap) : null;
  const line = useMemo(
    () =>
      POPULATION_PUBLISHED
        ? tenthLine(place, answer, data)
        : totals
          ? `Net income under current law: ${money(totals.before)} a year`
          : nbsp,
    [place, answer, data, totals],
  );
  return (
    <div className={`forecast-tiles result-tiles${POPULATION_PUBLISHED ? "" : " is-three"}`}>
      <ResultTile
        id="change"
        icon={Wallet}
        name="Your change"
        value={changeValue}
        isWord={!totals}
        caption={totals ? `${period}, with the policies` : nbsp}
        meaning={changeNote}
      />
      <ResultTile
        id="share"
        icon={Percent}
        name="Share of your income"
        value={totals ? (share === null ? "Not available" : signedPct(share)) : "—"}
        isWord={Boolean(totals) && share === null}
        caption="of your household's net income"
        meaning={pending ? PENDING_REASON : line}
      />
      {POPULATION_PUBLISHED && (
        <ResultTile
          id="percentile"
          icon={UsersRound}
          name="Income percentile"
          info={percentile.info}
          value={percentile.value}
          caption={percentile.caption}
          meaning={percentile.meaning}
        />
      )}
      <ResultTile
        id="rest-of-uk"
        icon={Scale}
        name="Against the rest of the UK"
        info={TWIN_TIP}
        value={twin ? twin.value : (word ?? WITHHELD)}
        isWord={!twin}
        caption={twin ? twin.caption : nbsp}
        meaning={TWIN_NOTE}
      />
    </div>
  );
}

/**
 * The change, counted up from £0 as the result arrives; one element, so it
 * reads (and copies) once. "No change" only at its end, never in passing
 * (the Autumn Budget's count starts on it).
 */
function ChangeValue({ change }) {
  const shown = Math.round(useCountUp(change, { fromZero: true }));
  const counting = shown !== change;
  return (
    <span className="result-change-value" aria-busy={counting || undefined}>
      {counting ? signedMoney(shown) : signedPounds(change)}
    </span>
  );
}

/**
 * The result: one card, as the Autumn Budget 2026 dashboard's
 * (personal/SingleYearResults.jsx ResultCard). The tiles on top, then
 * the waterfall from net income under current law through each policy with
 * an effect to net income with the policies, and About this result. Each
 * fact once.
 *
 * @param {Object} props
 * @param {Object} props.answer - answer.js's shape
 * @param {Object|null} props.totals - headlineTotals, null while there are no figures
 * @param {string|null} props.word - What stands for a figure there is not ("Placeholder", "withheld")
 * @param {Object} props.place - incomePlace.js positionFor
 * @param {Object} props.data - results.json
 * @param {number} [props.inForce] - How many of the policies applied are in force in the year
 * @param {string} [props.period] - "a year", or the year of a payment made once (YearChoice.jsx changePeriod)
 * @param {Object|null} props.bars - policyRows(...)
 * @param {"ready"|"pending"|"unavailable"} props.split - The waterfall's split by policy
 * @param {React.ReactNode} [props.foot] - Under the waterfall's bars (its split's waiting panel)
 * @param {Array<Object>} props.items - basedOn.js
 * @param {boolean} [props.caution]
 * @param {string} props.waterfallId
 */
export default function ResultCard({ answer, totals, word, place, data, inForce, period = A_YEAR, bars, split, foot = null, items, caution = false, waterfallId }) {
  const { yearLabel } = answer;
  const pending = place.status === "pending";
  const tone = totals ? (totals.change > 0 ? "is-gain" : totals.change < 0 ? "is-loss" : "is-zero") : "";
  return (
    <section className={`card result-card ${tone}`.trim()} aria-label="Your result" data-testid="result-card">
      <ResultTiles
        answer={answer}
        totals={totals}
        word={word}
        place={place}
        data={data}
        pending={pending}
        period={period}
        changeValue={totals ? <ChangeValue change={totals.change} /> : word}
        changeNote={totals ? <ChangeNote answer={answer} inForce={inForce} period={period} waterfallId={waterfallId} /> : pending ? PENDING_REASON : nbsp}
      />
      <div className="result-card-body">
        {totals ? (
          <NetIncomeWaterfall totals={totals} steps={bars ? bars.rows : null} yearLabel={yearLabel} period={period} id={waterfallId} split={split} foot={foot} />
        ) : (
          <div className="net-income-waterfall" id={waterfallId}>
            <div className="waterfall-header">
              <WaterfallTitle />
            </div>
            <NotAvailable kind={pending ? "pending" : "not-available"} height={180} />
          </div>
        )}
      </div>
      <AboutResult items={items} caution={caution} bars={bars} byPolicy={answer.byPolicy} totals={totals} />
    </section>
  );
}
