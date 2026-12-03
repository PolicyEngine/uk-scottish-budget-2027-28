import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Armchair, ArrowRight, Baby, BriefcaseBusiness, ChevronDown, HandHeart, House, KeyRound, LayoutGrid, UsersRound } from "lucide-react";
import NoBreakYear from "../NoBreakYear";
import SectionHeading from "../SectionHeading";
import Tip from "../Tip";
import { fiscalYearTick, shortFiscalYearTick } from "../../utils/chartTheme";
import { formatChangeGbp } from "../../utils/format";
import { useMeasureCatalogue } from "../../utils/measureCatalogue";
import { NO_MEASURES, cardMeasures, changeSeries, examplePlace, moreText } from "./exampleCards";
import { figureText, isWord, toneOf } from "./householdFigures";
import { curveOf } from "./incomePosition";
import YearChoice, { A_YEAR, changePeriod } from "./YearChoice";
import { POPULATION_PUBLISHED } from "../../lib/publishedViews.mjs";
import { yearLabel as labelOfYear } from "../../utils/displayYears";

/** Each example's icon, by the name its row gives (src/scottish_budget/household.py). */
export const EXAMPLE_ICONS = {
  briefcase: BriefcaseBusiness,
  users: UsersRound,
  baby: Baby,
  armchair: Armchair,
  hand_heart: HandHeart,
  key: KeyRound,
  house: House,
};

// An older file names no icon: by its id's first word
const ICONS_BY_ID = [
  [/^single_/, BriefcaseBusiness],
  [/^couple_/, UsersRound],
  [/^lone_parent_/, Baby],
  [/^pensioner_/, Armchair],
  [/^carer_/, HandHeart],
];

/** An example's icon: the one its row names, else its id's, else the house. */
export function householdIcon(id, icon) {
  return EXAMPLE_ICONS[icon] ?? ICONS_BY_ID.find(([pattern]) => pattern.test(id))?.[1] ?? House;
}

/** A change as the cards and chips write it: "+£12" or "No change". */
const changeWords = (change) => (Math.round(change) === 0 ? "No change" : formatChangeGbp(change));

/** "+£12 a year" (or "+£100 in 2026-27", changePeriod), or "No change". */
const changeText = (change, period = A_YEAR) => `${changeWords(change)}${Math.round(change) === 0 ? "" : ` ${period}`}`;

/** The same for a card's large figure, its unit smaller. */
function ChangeFigure({ change, period = A_YEAR }) {
  return (
    <>
      {changeWords(change)}
      {Math.round(change) !== 0 && (
        <>
          {" "}
          <span className="household-card-figure-unit">
            <NoBreakYear text={period} />
          </span>
        </>
      )}
    </>
  );
}

// The bars' geometry: each bar BAR wide, PITCH apart, in PLOT of height
const BAR = 12;
const PITCH = 17;
const PLOT = 34;

/**
 * The change in each year as bars about a zero line, gains above it and
 * losses below, with the first and last years under them. The card's year
 * is highlighted; hovering, tapping or (once focused) the arrow keys
 * highlight another and show its figure in a small tooltip. One tab stop,
 * labelled with every year's figure. AB's, without its stub for a year
 * still being calculated: the file holds every year.
 *
 * @param {Object} props
 * @param {Array<{year: number, change: number}>} props.series
 * @param {number} props.year - The year of the card's figure
 * @param {(year: number) => boolean} [props.isOnce] - Whether a year's change is paid in it alone
 */
export function YearBars({ series, year, isOnce = () => false }) {
  // The year shown in the tooltip: hovered, tapped or reached by the keys
  const [active, setActive] = useState(null);
  const highlighted = active ?? year;
  const changes = series.map((point) => point.change);
  const most = Math.max(0, ...changes);
  const least = Math.min(0, ...changes);
  const span = most - least || 1;
  // The zero line: at the foot when nothing falls (or changes at all, as
  // AB's examples always do), at the top when nothing rises
  const zero = least === 0 ? PLOT : (PLOT * most) / span;
  const width = series.length * PITCH - (PITCH - BAR);
  const point = series.find((item) => item.year === active);
  // The year is named beside each figure: one paid in it alone is not "a year"
  const textOf = (item) => (isOnce(item.year) ? changeWords(item.change) : changeText(item.change));
  const label = `Change in net income by year: ${series.map((item) => `${fiscalYearTick(item.year)} ${textOf(item)}`).join(", ")}`;
  const move = (step) => {
    const index = series.findIndex((item) => item.year === highlighted);
    const next = series[Math.min(series.length - 1, Math.max(0, (index < 0 ? 0 : index) + step))];
    if (next) setActive(next.year);
  };
  const onKeyDown = (event) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (step !== undefined) {
      event.preventDefault();
      move(step);
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      setActive(series[event.key === "Home" ? 0 : series.length - 1].year);
    } else if (event.key === "Escape") {
      setActive(null);
    }
  };
  return (
    <span
      className="household-card-spark"
      role="group"
      aria-label={label}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onFocus={() => setActive((current) => current ?? year)}
      onBlur={() => setActive(null)}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setActive(null);
      }}
      // A tap here shows a year's figure, it does not choose the card
      onClick={(event) => event.stopPropagation()}
    >
      <span className={`household-card-spark-tip ${point ? "is-shown" : ""}`.trim()} aria-live="polite">
        {point ? `${fiscalYearTick(point.year)}: ${textOf(point)}` : ""}
      </span>
      <svg width={width} height={PLOT} viewBox={`0 0 ${width} ${PLOT}`} aria-hidden="true" focusable="false">
        {series.map((item, index) => {
          const size = Math.max(1.5, (Math.abs(item.change) * PLOT) / span);
          return (
            <g key={item.year}>
              <rect
                className={`${toneOf(item.change)} ${item.year === highlighted ? "is-current" : ""}`.trim()}
                x={index * PITCH}
                y={item.change >= 0 ? zero - size : zero}
                width={BAR}
                height={size}
                rx={2}
              />
              {/* The bar's whole column answers the pointer, not only the bar */}
              <rect
                className="household-card-spark-hit"
                x={index * PITCH - (PITCH - BAR) / 2}
                y={0}
                width={PITCH}
                height={PLOT}
                onPointerEnter={() => setActive(item.year)}
                onClick={() => setActive(item.year)}
              />
            </g>
          );
        })}
        <line className="household-card-spark-zero" x1={0} x2={width} y1={zero} y2={zero} />
      </svg>
      <span className="household-card-spark-years" aria-hidden="true">
        <span>{shortFiscalYearTick(series[0].year)}</span>
        {series.length > 1 && <span>{shortFiscalYearTick(series[series.length - 1].year)}</span>}
      </span>
    </span>
  );
}

/** A small strip with a dot where the example sits, and its percentile. */
function PositionStrip({ place, yearLabel }) {
  return (
    <Tip content={`Income percentile among people in Scotland, ${yearLabel}, with the policies`}>
      <span className="household-card-position">
        <span className="household-card-position-track" aria-hidden="true">
          <span className="household-card-position-dot" style={{ left: `${place.at}%` }} />
        </span>
        <span className="household-card-position-label">{place.label}</span>
      </span>
    </Tip>
  );
}

/**
 * One example's card, as AB draws its examples: the icon, the name, the
 * change a year with a bar for each year, the place in the income
 * distribution, one line on who they are, and a chip for each measure that
 * changes them most (exampleCards.js cardMeasures). A row whose part the
 * file does not hold is left empty at its height, so every card is the
 * same size.
 *
 * A box with one button over it (its name, pressed when chosen), so that
 * its year bars, a control of their own, sit outside the button. The
 * figure and the chips lie above the button, so that their tips open on
 * hover (AB's lie under it, where the pointer never reaches them), and the
 * box takes the clicks on them as it takes the button's.
 *
 * The figure is plain text: AB's counts up (CountUpText) as the year or
 * the policies change, and neither changes this view.
 */
function ExampleCard({ card, index, pressed, place, placeholder, yearLabel, period, isOnce, onChoose }) {
  const { household, Icon, chips, more, accent } = card;
  const series = placeholder ? null : changeSeries(household);
  const word = isWord(household.change, placeholder);
  const idOf = (part) => `household-card-${household.id}-${part}`;
  return (
    <div
      className={`household-card ${pressed ? "is-selected" : ""}`.trim()}
      style={{ "--card-accent": accent ?? undefined, "--i": index + 1 }}
      onClick={onChoose}
      data-testid="household-card"
    >
      <span className="household-card-icon" aria-hidden="true">
        <Icon size={22} strokeWidth={1.8} />
      </span>
      <button type="button" className="household-card-hit" aria-pressed={pressed} aria-describedby={`${idOf("result")} ${idOf("description")}`}>
        <span className="household-card-name">{household.label}</span>
      </button>
      <span className="household-card-result">
        <Tip content={`Change in net income in ${yearLabel} with the policies`}>
          <span className={`household-card-figure ${word ? "is-muted" : toneOf(household.change)}`} id={idOf("result")}>
            {word ? figureText(household.change, { placeholder }) : <ChangeFigure change={household.change} period={period} />}
          </span>
        </Tip>
        {series && <YearBars series={series} year={household.year} isOnce={isOnce} />}
      </span>
      {/* Where they sit: its own row, empty when not known, so every card
          keeps the same height. It rests on the population results */}
      {POPULATION_PUBLISHED && (
        <span className="household-card-position-row">{place && <PositionStrip place={place} yearLabel={yearLabel} />}</span>
      )}
      <span className="household-card-description" id={idOf("description")}>
        {household.description ?? ""}
      </span>
      <Tip content={moreText(more, yearLabel)}>
        <span className="household-card-tags">
          {chips.map((chip) => (
            <span
              key={chip.id}
              className={`household-card-tag ${chip.part === null ? "is-later" : ""}`.trim()}
              style={{ "--chip-accent": chip.color ?? undefined }}
            >
              <span className="household-card-dot" aria-hidden="true" />
              <span className="household-card-tag-name">{chip.name}</span>
              {chip.from !== null && (
                <span className="household-card-tag-part">
                  <NoBreakYear text={`from ${fiscalYearTick(chip.from)}`} />
                </span>
              )}
              {chip.past && (
                <span className="household-card-tag-part">
                  <NoBreakYear text={`in ${fiscalYearTick(chip.past)}`} />
                </span>
              )}
              {chip.part !== null && <span className="household-card-tag-part">{formatChangeGbp(chip.part)}</span>}
            </span>
          ))}
        </span>
      </Tip>
    </div>
  );
}

/**
 * The Household calculator view's cards, as AB's personal/HouseholdCards.jsx:
 * first one wide "Your household" card, which opens the form below the
 * cards; then the example households, in the file's order, all the same
 * size, each of which shows its result below. One section heading over
 * them, the page's own (SectionHeading). Once a household is chosen they
 * fold into a strip of chips.
 *
 * @param {Object} props
 * @param {Array<Object>} props.households - results.json households[], a row an example (YearChoice.jsx cardRows)
 * @param {Array<Object>} [props.distribution] - results.json income_distribution
 * @param {boolean} props.placeholder - meta.placeholder: every figure reads "Placeholder"
 * @param {boolean} [props.provisional] - The figures are not the Budget's final ones
 * @param {string|null} props.value - The chosen example's id
 * @param {(id: string, year: number) => void} props.onChoose - An example pressed, and the year its card shows
 * @param {boolean} props.formOpen - Whether the form is open below the cards
 * @param {string} [props.formId] - The form panel's id, for aria-controls, while it is in the page
 * @param {() => void} props.onYours - "Your household" pressed
 * @param {number|null} [props.yoursChange] - Your household's change, once calculated
 * @param {boolean} [props.yoursSelected] - Your household is the one chosen
 *   (its form open, or its result shown)
 * @param {boolean} [props.chosen] - A household has been chosen: the cards
 *   fold into a strip of chips, the full grid a "Show all households" away
 * @param {string} props.yearLabel - The year chosen, "2027-28"
 * @param {Array<{year: number, label: string}>} [props.years] - The years to choose from (YearChoice.jsx)
 * @param {number} [props.year] - The year chosen
 * @param {(year: number) => void} [props.onYear]
 * @param {Array<Object>} [props.applied] - The measures the calculator applies
 * @param {number|null} [props.budgetYear]
 * @param {boolean} [props.live] - Whether a calculator answers this build
 */
export default function HouseholdCards({
  households,
  distribution,
  placeholder,
  provisional = placeholder,
  value,
  onChoose,
  formOpen,
  formId,
  onYours,
  yoursChange = null,
  yoursSelected = false,
  chosen = false,
  yearLabel,
  years = [],
  year: chosenYear = null,
  onYear = () => {},
  applied = [],
  budgetYear = null,
  live = false,
}) {
  const catalogue = useMeasureCatalogue();
  // Each example with its icon and its measures, for its card and its chip
  const cards = households.map((household) => ({
    household,
    Icon: householdIcon(household.id, household.icon),
    ...(placeholder ? NO_MEASURES : cardMeasures(household, catalogue)),
  }));
  const year = households[0]?.year;
  // With a choice of year, each figure names its own: a card shows the year
  // its household changes in. Else "a year", or the year of a payment made
  // once
  const periodOf = (of) => (years.length > 1 ? `in ${labelOfYear(of)}` : changePeriod(applied, of, budgetYear));
  const yoursPeriod = periodOf(chosenYear ?? year);
  const isOnce = (of) => changePeriod(applied, of, budgetYear) !== A_YEAR;
  const curves = useMemo(
    () => ({ before: curveOf(distribution, { year, side: "baseline" }), after: curveOf(distribution, { year, side: "reform" }) }),
    [distribution, year],
  );
  // Folded into the strip once a household is chosen; "Show all
  // households" opens the grid again, and a choice there folds it
  const [showAll, setShowAll] = useState(false);
  const folded = chosen && !showAll;
  const choose = (action) => {
    setShowAll(false);
    action();
  };
  // Folding away the part with the focus in it would drop the focus (a
  // folded part is inert): it goes to the chosen chip, or to the banner
  const gridRef = useRef(null);
  const stripRef = useRef(null);
  useLayoutEffect(() => {
    const [from, to] = folded ? [gridRef.current, stripRef.current] : [stripRef.current, gridRef.current];
    if (!from.contains(document.activeElement)) return;
    to.querySelector(folded ? '[role="option"][tabindex="0"]' : "button").focus({ preventScroll: true });
  }, [folded]);
  return (
    <section className={`household-cards ${folded ? "is-folded" : ""}`.trim()} aria-label="Choose a household">
      {/* The page's section heading, as on every tab, with "Show all
          households" beside it once a household is chosen */}
      <div className="household-cards-head">
        <SectionHeading icon="users" title="Choose a household" subtitle="Enter your own household, or start from an example below." />
        {/* At the end of the heading row, a teal button: plain to see */}
        {chosen && (
          <button
            type="button"
            className="household-cards-back"
            aria-expanded={!folded}
            aria-controls="household-cards-grid"
            onClick={() => setShowAll((open) => !open)}
          >
            <LayoutGrid size={15} strokeWidth={2} aria-hidden="true" />
            {folded ? "Show all households" : "Show fewer"}
          </button>
        )}
      </div>
      <YearChoice years={years} value={chosenYear} onChange={onYear} measures={applied} budgetYear={budgetYear} />
      <HouseholdStrip
        ref={stripRef}
        cards={cards}
        placeholder={placeholder}
        value={value}
        yoursChange={yoursChange}
        yoursSelected={yoursSelected}
        yoursPeriod={yoursPeriod}
        periodOf={periodOf}
        formId={formId}
        live={live}
        shown={folded}
        onYours={onYours}
        onChoose={onChoose}
      />
      <div ref={gridRef} className={`household-cards-fold ${folded ? "" : "is-open"}`.trim()} aria-hidden={folded || undefined} inert={folded || undefined}>
        <div className="household-cards-fold-inner">
          <YourHouseholdCard
            selected={yoursSelected}
            formOpen={formOpen}
            formId={formId}
            change={yoursChange}
            period={yoursPeriod}
            provisional={provisional}
            live={live}
            onClick={() => choose(onYours)}
          />
          <div className="household-cards-grid" id="household-cards-grid" role="group" aria-label="Example households">
            {cards.map((card, index) => (
              <ExampleCard
                key={card.household.id}
                card={card}
                index={index}
                pressed={value === card.household.id}
                place={placeholder ? null : examplePlace(card.household, curves)}
                placeholder={placeholder}
                yearLabel={years.length > 1 ? labelOfYear(card.household.year) : yearLabel}
                period={periodOf(card.household.year)}
                isOnce={isOnce}
                onChoose={() => choose(() => onChoose(card.household.id, card.household.year))}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * "Enter your own household", above the examples, the width of the grid:
 * an invitation to enter your own, how long it takes and, once calculated,
 * your result. Pressing it opens the form below (pressed, as an example
 * is); pressing it again closes it. "In about a minute": the calculator
 * takes about 35 seconds for the result, then more for each measure's
 * part. With no calculator in the build (`live` false) the form is a
 * preview and the banner says so.
 */
function YourHouseholdCard({ selected, formOpen, formId, change, period, provisional, live, onClick }) {
  const calculated = Number.isFinite(change);
  const open = live ? (calculated ? "Change your answers" : "Enter your household") : "See the questions";
  const close = live ? "Hide your answers" : "Hide the questions";
  // While they are provisional, they are the policies, not the Budget
  const lead = `${provisional ? "See how the policies change your income" : "See how the Budget changes your income"}, in about a minute.`;
  return (
    <button
      type="button"
      className={`household-yours ${selected ? "is-selected" : ""} ${formOpen ? "is-open" : ""}`.replace(/\s+/g, " ").trim()}
      aria-pressed={selected}
      aria-controls={formId}
      onClick={onClick}
      data-testid="household-yours"
    >
      <span className="household-yours-art" aria-hidden="true">
        <House size={24} strokeWidth={1.8} />
      </span>
      <span className="household-yours-words">
        {/* The card's name, for the button's: the title says it on screen */}
        <span className="household-card-name visually-hidden">Your household</span>
        <span className="household-yours-title">Enter your own household</span>
        <span className="household-yours-lead">
          {live ? lead : "Not available for this analysis yet. The example households below are computed for this analysis."}
        </span>
      </span>
      <span className="household-yours-side">
        {calculated && (
          <span className="household-yours-result">
            <span className="household-yours-result-label">Your result</span>
            <span className={`household-card-figure ${toneOf(change)}`}>
              <ChangeFigure change={change} period={period} />
            </span>
          </span>
        )}
        <span className="household-yours-action">
          {formOpen ? close : open}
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
 * The cards folded: a chip for each card, in the cards' order and grid
 * (Your household the width of the grid, then the examples below it), each
 * its icon, a short name and its change, the chosen one in its colour
 * (fill and border). One listbox, Your household first (choosing it opens
 * the form, which it controls; choosing it again while chosen closes or
 * reopens the form): the arrow keys (and Home, End) move between chips,
 * Enter or Space chooses one, a click chooses it at once.
 */
function HouseholdStrip({ ref, cards, placeholder, value, yoursChange, yoursSelected, yoursPeriod, periodOf, formId, live, shown, onYours, onChoose }) {
  const items = [
    { id: null, label: "Your household", short: "Your household", Icon: House, change: yoursChange, accent: null, period: yoursPeriod },
    ...cards.map(({ household, Icon, accent }) => ({
      id: household.id,
      label: household.label,
      short: household.short ?? household.label,
      Icon,
      change: placeholder ? null : household.change,
      accent,
      year: household.year,
      period: periodOf(household.year),
    })),
  ];
  const selected = yoursSelected ? 0 : items.findIndex((item) => item.id !== null && item.id === value);
  // The chip Tab lands on: the chosen one, until the arrow keys move on
  // (a new choice starts from it again)
  const [moved, setMoved] = useState({ from: selected, index: null });
  const focus = moved.from === selected && moved.index !== null ? moved.index : Math.max(0, selected);
  const setFocus = (index) => setMoved({ from: selected, index });
  const refs = useRef([]);
  const activate = (item) => (item.id === null ? onYours() : onChoose(item.id, item.year));
  const onKeyDown = (event) => {
    const last = items.length - 1;
    const next = {
      ArrowRight: Math.min(last, focus + 1),
      ArrowDown: Math.min(last, focus + 1),
      ArrowLeft: Math.max(0, focus - 1),
      ArrowUp: Math.max(0, focus - 1),
      Home: 0,
      End: last,
    }[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setFocus(next);
      refs.current[next]?.focus();
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      activate(items[focus]);
    }
  };
  // What "Your household" says until it has a figure
  const hint = live ? "enter your own" : "see the questions";
  // A chip's name starts with its visible text (WCAG 2.5.3, label in
  // name), then the full description where the chip shortens it
  const chipName = (item, figure) => {
    const amount = figure ? `, ${figure}${figure === "No change" ? "" : ` ${item.period}`}` : item.id === null ? `, ${hint}` : "";
    return `${item.short}${amount}${item.label === item.short ? "" : `: ${item.label}`}`;
  };
  return (
    <div ref={ref} className={`household-strip-fold ${shown ? "is-open" : ""}`.trim()} aria-hidden={!shown || undefined} inert={!shown || undefined}>
      <div className="household-strip-fold-inner">
        <ul className="household-strip" role="listbox" aria-label="Households" aria-orientation="horizontal" onKeyDown={onKeyDown}>
          {items.map((item, index) => {
            const figure = Number.isFinite(item.change) ? changeWords(item.change) : null;
            return (
              <li
                key={item.id ?? "yours"}
                ref={(node) => {
                  refs.current[index] = node;
                }}
                role="option"
                aria-selected={index === selected}
                aria-controls={item.id === null ? formId : undefined}
                aria-label={chipName(item, figure)}
                tabIndex={index === focus ? 0 : -1}
                className={`household-chip ${item.id === null ? "is-yours" : ""}`.trim()}
                title={item.label}
                style={item.accent ? { "--card-accent": item.accent, "--i": index } : { "--i": index }}
                onClick={() => {
                  setFocus(index);
                  activate(item);
                }}
              >
                <span className="household-chip-icon" aria-hidden="true">
                  <item.Icon size={14} strokeWidth={1.9} />
                </span>
                <span className="household-chip-name">
                  {item.short}
                  {item.id === null && figure === null && <span className="household-chip-hint"> · {hint}</span>}
                </span>
                {figure && <span className={`household-chip-figure ${toneOf(item.change)}`}>{figure}</span>}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
