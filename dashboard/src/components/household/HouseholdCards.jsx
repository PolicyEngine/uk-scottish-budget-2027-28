import { Armchair, ArrowRight, Baby, BriefcaseBusiness, ChevronDown, HandHeart, House, UsersRound } from "lucide-react";
import SectionHeading from "../SectionHeading";
import Tip from "../Tip";
import { figureText, isWord, restOfUkLine, toneOf } from "./householdFigures";

/**
 * Each example's icon, from its id's first word (the ids are
 * src/scottish_budget/household.py's), as AB's EXAMPLE_ICONS give each of
 * its examples one. An id this does not know takes the house.
 */
const ICONS = [
  [/^single_/, BriefcaseBusiness],
  [/^couple_/, UsersRound],
  [/^lone_parent_/, Baby],
  [/^pensioner_/, Armchair],
  [/^carer_/, HandHeart],
];

export function householdIcon(id) {
  return ICONS.find(([pattern]) => pattern.test(id))?.[1] ?? House;
}

/** The card's change: "+£12 a year", "No change", "Placeholder" or "withheld". */
function CardFigure({ household, placeholder, yearLabel }) {
  const value = household.change;
  const word = isWord(value, placeholder);
  const tone = word ? "is-muted" : toneOf(value);
  const none = !word && Math.round(value) === 0;
  return (
    <Tip content={`Change in net income in ${yearLabel} with the measures`}>
      <span className={`household-card-figure ${tone}`} id={`household-card-${household.id}-result`}>
        {none ? "No change" : figureText(value, { placeholder, change: true })}
        {!word && !none && <span className="household-card-figure-unit"> a year</span>}
      </span>
    </Tip>
  );
}

/**
 * "Enter your own household", above the examples, the width of the grid,
 * as AB's YourHouseholdCard: pressing it opens the form below, pressing it
 * again closes it. With no calculator in the build (`live` false) the form
 * is a preview and the banner says so.
 */
function YourHouseholdCard({ formOpen, formId, onClick, live, yearLabel }) {
  return (
    <button
      type="button"
      className={`household-yours ${formOpen ? "is-selected is-open" : ""}`.trim()}
      aria-pressed={formOpen}
      aria-controls={formId}
      onClick={onClick}
      data-testid="household-yours"
    >
      <span className="household-yours-art" aria-hidden="true">
        <House size={24} strokeWidth={1.8} />
      </span>
      <span className="household-yours-words">
        <span className="household-card-name visually-hidden">Your household</span>
        <span className="household-yours-title">Enter your own household</span>
        <span className="household-yours-lead">
          {live
            ? `Answer a few questions to see how the measures change your household's net income in ${yearLabel}.`
            : "Not available for this analysis yet. The example households below are computed for this analysis."}
        </span>
      </span>
      <span className="household-yours-side">
        <span className="household-yours-action">
          {formOpen ? "Hide the questions" : live ? "Enter your answers" : "See the questions"}
          {formOpen ? (
            <ChevronDown className="household-card-chevron" size={16} strokeWidth={2.2} aria-hidden="true" />
          ) : (
            <ArrowRight className="household-yours-arrow" size={16} strokeWidth={2.2} aria-hidden="true" />
          )}
        </span>
      </span>
    </button>
  );
}

/**
 * "Choose a household": the section heading, the "Enter your own
 * household" banner and a card for each example in results.json's
 * households[], as AB's personal/HouseholdCards.jsx draws its examples:
 * an icon, the name, the change a year, the place in the income
 * distribution (empty: this analysis does not publish it) and one line,
 * here the household against the same household in the rest of the UK.
 * Pressing a card shows its result below (HouseholdResult).
 *
 * @param {Object} props
 * @param {Array<Object>} props.households - results.json households[]
 * @param {boolean} props.placeholder - meta.placeholder: every figure reads "Placeholder"
 * @param {string|null} props.value - The chosen example's id
 * @param {(id: string) => void} props.onChoose
 * @param {boolean} props.formOpen
 * @param {string} props.formId - The form panel's id
 * @param {() => void} props.onYours - Open or close the form
 * @param {string} props.yearLabel
 */
export default function HouseholdCards({ households, placeholder, value, onChoose, formOpen, formId, onYours, yearLabel, live = false }) {
  return (
    <section className="household-cards" aria-label="Choose a household">
      <div className="household-cards-head">
        <SectionHeading icon="users" title="Choose a household" subtitle="Enter your own household, or start from an example below." />
      </div>
      <YourHouseholdCard formOpen={formOpen} formId={formId} onClick={onYours} live={live} yearLabel={yearLabel} />
      <div className="household-cards-grid" id="household-cards-grid" role="group" aria-label="Example households">
        {households.map((household, index) => {
          const Icon = householdIcon(household.id);
          const pressed = value === household.id;
          return (
            <div
              key={household.id}
              className={`household-card ${pressed ? "is-selected" : ""}`.trim()}
              style={{ "--i": index + 1 }}
              data-testid="household-card"
            >
              <span className="household-card-icon" aria-hidden="true">
                <Icon size={22} strokeWidth={1.8} />
              </span>
              <button
                type="button"
                className="household-card-hit"
                aria-pressed={pressed}
                aria-describedby={`household-card-${household.id}-result household-card-${household.id}-description`}
                onClick={() => onChoose(household.id)}
              >
                <span className="household-card-name">{household.label}</span>
              </button>
              <span className="household-card-result">
                <CardFigure household={household} placeholder={placeholder} yearLabel={yearLabel} />
              </span>
              {/* Where the household sits in the income distribution:
                  its own row, empty while not published, so every card
                  keeps the same height (as AB's) */}
              <span className="household-card-position-row" />
              <span className="household-card-description" id={`household-card-${household.id}-description`}>
                {restOfUkLine(household, placeholder)}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
