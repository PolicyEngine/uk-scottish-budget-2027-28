import SourceLink from "./SourceLink";
import ForecastLink from "./ForecastLink";
import { ChevronRight } from "lucide-react";
import TitleIcon from "./TitleIcon";
import { POPULATION_PUBLISHED, isPublished } from "../lib/publishedViews.mjs";
import "./LandingPage.css";

/** One of the three boxes: a link that opens its view in place. */
function LandingBox({ tab, sub, icon, title, description, onOpen }) {
  const href = `?${new URLSearchParams({ tab, ...(sub ? { sub } : {}) })}`;
  return (
    <li className="landing-box-item">
      <a
        className="landing-box"
        href={href}
        onClick={(event) => {
          // A new tab or window opens the address as usual
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onOpen(tab, sub);
        }}
      >
        <svg className="landing-box-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 17 17 7M8 7h9v9" />
        </svg>
        <TitleIcon name={icon} size={24} className="landing-box-icon" />
        <span className="landing-box-title">{title}</span>
        <span className="landing-box-description">{description}</span>
        <span className="landing-box-explore">
          Explore<span className="landing-box-arrow" aria-hidden="true">→</span>
        </span>
      </a>
    </li>
  );
}

/**
 * The three ways in, in order: [tab, sub, icon, title, line]. While the
 * measures are provisional, the policies box names them as modelled
 * measures, not the Budget's contents. Only published views have a box
 * (lib/publishedViews.json): without Population impact, the economy
 * forecasts take its place.
 */
const boxes = (provisional) =>
  [
    POPULATION_PUBLISHED ? ["dashboard", "finances", "users", "The Budget and society", "Costs and who gains or loses"] : null,
    [
      "household",
      undefined,
      "house",
      "Your household",
      POPULATION_PUBLISHED ? "How example households' incomes change" : "How example households' incomes change, and yours",
    ],
    POPULATION_PUBLISHED
      ? null
      : ["outlook", "forecast", "trend", "Economy forecasts", "The Scottish Fiscal Commission's, beside January's"],
    [
      "policies",
      undefined,
      "list",
      provisional ? "The measures modelled" : "What's in the Budget",
      POPULATION_PUBLISHED ? "Every measure, and how we model it" : "Each policy, and whether we model it",
    ],
  ].filter((box) => box && isPublished(box[0], box[1]));

/** What the dashboard is, with every view published: its title and paragraph. */
const FULL_INTRO = {
  heading: "Scottish Budget 2027-28: fiscal and distributional analysis",
  Text: ({ forecast }) => (
    <>
      Estimates from <SourceLink source="policyengine_uk_model" />{" "}of how
      Scottish Budget 2027-28 measures affect the Scottish Government&rsquo;s
      revenue and the incomes of households in Scotland across the income
      distribution, set against current law. The figures are our own; the
      economic forecast is the <ForecastLink forecast={forecast} />.
    </>
  ),
};

/** Without the population results: the calculator, the forecasts and the policies. */
const CALCULATOR_INTRO = {
  heading: "Scottish Budget 2027-28: households, forecasts and policies",
  Text: ({ forecast }) => (
    <>
      How the policies we model change a household&rsquo;s net income, what
      else is in the Budget, and the Scottish Fiscal Commission&rsquo;s new
      economy forecasts. The household figures are estimates from{" "}
      <SourceLink source="policyengine_uk_model" />, against current law, on
      the <ForecastLink forecast={forecast} />.
    </>
  ),
};

/**
 * What the dashboard is: the heading (its id given, as the
 * landing page and the overview drawer each name themselves by it), the
 * paragraph and the provisional notice. One source for both, and it says
 * only what the published views show.
 */
export function LandingIntro({ headingId, provisional, note = null, forecast = null, className = "landing-hero" }) {
  const { heading, Text } = POPULATION_PUBLISHED ? FULL_INTRO : CALCULATOR_INTRO;
  return (
    <div className={className}>
      <h2 id={headingId} className="landing-heading">{heading}</h2>
      <p className="landing-intro">
        <Text forecast={forecast} />
      </p>
      {note && <p className="landing-intro landing-intro-note">{note}</p>}
      {typeof provisional === "string" ? <p className="publication-provisional">{provisional}</p> : provisional}
    </div>
  );
}

/** A way in as a row of a list (the overview drawer): the whole row is the link. */
function LandingRow({ tab, sub, icon, title, description, onOpen }) {
  const href = `?${new URLSearchParams({ tab, ...(sub ? { sub } : {}) })}`;
  return (
    <li>
      <a
        className="landing-row"
        href={href}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          onOpen(tab, sub);
        }}
      >
        <TitleIcon name={icon} size={18} className="landing-row-icon" />
        <span className="landing-row-text">
          <span className="landing-row-title">{title}</span>
          <span className="landing-row-description">{description}</span>
        </span>
        <ChevronRight className="landing-row-chevron" size={18} strokeWidth={2} aria-hidden="true" />
      </a>
    </li>
  );
}

/**
 * The three ways in: boxes side by side (the landing page), or a list of
 * rows (`list`, the overview drawer's "In this dashboard" card), labelled
 * by `labelledBy`.
 */
export function LandingBoxes({ onOpen, list = false, labelledBy, provisional = false }) {
  const BOXES = boxes(provisional);
  if (list) {
    return (
      <ul className="landing-rows" aria-labelledby={labelledBy}>
        {BOXES.map(([tab, sub, icon, title, description]) => (
          <LandingRow key={tab} tab={tab} sub={sub} icon={icon} title={title} description={description} onOpen={onOpen} />
        ))}
      </ul>
    );
  }
  return (
    <ul className="landing-boxes">
      {BOXES.map(([tab, sub, icon, title, description]) => (
        <LandingBox key={tab} tab={tab} sub={sub} icon={icon} title={title} description={description} onOpen={onOpen} />
      ))}
    </ul>
  );
}

/**
 * The landing page, at the bare address only (utils/landing.js): what the
 * dashboard does, then three ways in, over a silhouette of the first view
 * (landing/LandingBackdrop.jsx).
 *
 * @param {Object} props
 * @param {(tab: string, sub?: string) => void} props.onOpen - Open a view (App's handleTabChange)
 * @param {React.ReactNode} [props.provisional] - The provisional notice, when it applies
 * @param {boolean} [props.provisionalWording] - Whether the measures are provisional (the boxes' wording)
 */
export default function LandingPage({ onOpen, provisional, provisionalWording = false, forecast = null }) {
  return (
    <section className="landing" aria-labelledby="landing-heading">
      <LandingIntro headingId="landing-heading" provisional={provisional} forecast={forecast} />
      <LandingBoxes onOpen={onOpen} provisional={provisionalWording} />
    </section>
  );
}
