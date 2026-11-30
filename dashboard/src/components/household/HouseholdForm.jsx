import { useId, useState } from "react";
import TitleIcon from "../TitleIcon";
import UnavailableNotice from "../publication/UnavailableNotice";
import useCollapse from "../../hooks/useCollapse";

/**
 * The Autumn Budget 2026 dashboard's household form (its
 * HouseholdCalculator.jsx and personal/FormControls.jsx), as a preview:
 * the seven numbered steps, the same boxes, tiles and selects, every field
 * disabled and empty. This analysis has no household calculator (nothing
 * computes a household's answers), so the form says so, asks nothing and
 * sends nothing. Its questions are the ones the Scottish measures would
 * read; which stay is María's decision (see the decisions memo).
 */
export const NOT_AVAILABLE_NOTICE = "The household calculator is not available for this analysis yet";

const YES_NO = [
  { value: "no", label: "No" },
  { value: "yes", label: "Yes" },
];

/**
 * The steps, top to bottom, as AB's FORM_GROUPS: a key, a title, one line
 * under it and the step's fields. A field is a choice (`options`, shown as
 * joined tiles, or `select`), or a number (`money` for £ with its unit).
 */
export const FORM_GROUPS = [
  {
    key: "you",
    title: "You",
    hint: "Your age, your pay before tax, and where you live.",
    open: true,
    fields: [
      { id: "age", label: "Age" },
      { id: "salary", label: "Salary", money: true, suffix: "a year" },
      { id: "council", label: "Council", select: "Your council in Scotland" },
    ],
  },
  {
    key: "household",
    title: "Household",
    hint: "Who lives with you, and your home.",
    open: true,
    fields: [
      { id: "partner", label: "Partner", options: YES_NO },
      { id: "children", label: "Children", options: [0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) })) },
      {
        id: "housing",
        label: "Housing",
        options: [
          { value: "rent", label: "Rent" },
          { value: "mortgage", label: "Mortgage" },
          { value: "owned", label: "Own outright" },
        ],
      },
      { id: "rent_from", label: "Rent from", select: "Private landlord, council or housing association" },
      { id: "rent", label: "Rent", money: true, suffix: "a month" },
    ],
  },
  {
    key: "spending",
    title: "Spending",
    hint: "What you spend on energy and fuel.",
    fields: [
      { id: "energy", label: "Electricity and gas", money: true, suffix: "a year" },
      { id: "fuel", label: "Petrol and diesel", money: true, suffix: "a year" },
    ],
  },
  {
    key: "savings",
    title: "Savings and other income",
    hint: "Your own income from savings, investments, property and self-employment, before tax.",
    fields: [
      { id: "savings_interest", label: "Savings interest", money: true, suffix: "a year" },
      { id: "dividends", label: "Dividends", money: true, suffix: "a year" },
      { id: "property_income", label: "Property income", money: true, suffix: "a year" },
      { id: "self_employment", label: "Self-employment income", money: true, suffix: "a year" },
    ],
  },
  {
    key: "home",
    title: "Council tax",
    hint: "Your home's band, as on your council tax bill.",
    fields: [
      {
        id: "council_tax_band",
        label: "Council tax band",
        options: ["A", "B", "C", "D", "E", "F", "G", "H"].map((band) => ({ value: band, label: band })),
      },
    ],
  },
  {
    key: "benefits",
    title: "Benefits and loans",
    hint: "Yes to Universal Credit counts what your answers entitle you to.",
    fields: [
      {
        id: "universal_credit",
        label: "Universal Credit",
        options: [
          { value: "yes", label: "Yes" },
          { value: "no", label: "No" },
        ],
      },
      { id: "carer", label: "Carer", options: YES_NO },
      { id: "care_hours", label: "Hours of care a week" },
    ],
  },
  {
    key: "pensions",
    title: "Pensions and student loan",
    hint: "Pensions you receive before tax, and any student loan.",
    fields: [
      { id: "state_pension", label: "State Pension", money: true, suffix: "a year" },
      { id: "private_pension", label: "Private pension", money: true, suffix: "a year" },
      {
        id: "student_loan_plan",
        label: "Student loan plan",
        options: [
          { value: "none", label: "No loan" },
          { value: "plan_1", label: "Plan 1" },
          { value: "plan_2", label: "Plan 2" },
          { value: "plan_4", label: "Plan 4", hint: "Scotland" },
          { value: "plan_5", label: "Plan 5" },
          { value: "postgraduate", label: "Postgraduate" },
        ],
        layout: "grid",
      },
    ],
  },
];

/** A choice as AB's ChoiceTiles: joined tiles, none chosen, all disabled. */
function PreviewChoice({ field }) {
  const uid = useId();
  const layout = field.layout ?? "segmented";
  return (
    <div className={`choice-field choice-${layout}`} role="radiogroup" aria-labelledby={`${uid}-label`} data-field={field.id}>
      <div className="label-with-info">
        <span id={`${uid}-label`} className="field-label">
          {field.label}
        </span>
      </div>
      <div className="choice-tiles" style={{ "--choice-count": field.options.length }}>
        {field.options.map((option) => (
          <label key={option.value} className="choice-tile" htmlFor={`${uid}-${option.value}`}>
            <input id={`${uid}-${option.value}`} type="radio" name={`${uid}-${field.id}`} value={option.value} disabled />
            <span className="choice-tile-label">{option.label}</span>
            {option.hint && <span className="choice-tile-hint">{option.hint}</span>}
          </label>
        ))}
      </div>
    </div>
  );
}

/** A number as AB's NumberField: steppers for counts, £ and its unit for amounts; empty and disabled. */
function PreviewNumber({ field }) {
  const fieldId = `household-preview-${field.id}`;
  const stepper = !field.money;
  return (
    <div className={`number-field ${field.money ? "is-money" : ""}`.trim()} data-field={field.id}>
      <label className="field-label" htmlFor={fieldId}>
        {field.label}
      </label>
      <div className={`number-stepper ${stepper ? "" : "no-steppers"}`.trim()}>
        {stepper && (
          <button type="button" className="stepper-button" aria-label={`${field.label}: less`} disabled>
            −
          </button>
        )}
        <div className={`number-box ${field.money ? "is-money" : ""}`.trim()}>
          {field.money && (
            <span className="number-prefix" aria-hidden="true">
              £
            </span>
          )}
          <input id={fieldId} type="text" inputMode="decimal" autoComplete="off" value="" placeholder="–" readOnly disabled />
        </div>
        {stepper && (
          <button type="button" className="stepper-button" aria-label={`${field.label}: more`} disabled>
            +
          </button>
        )}
        {field.suffix && <span className="number-suffix">{field.suffix}</span>}
      </div>
    </div>
  );
}

/** A select as AB's SelectField: one line saying what it lists, disabled. */
function PreviewSelect({ field }) {
  const fieldId = `household-preview-${field.id}`;
  return (
    <div className="select-field" data-field={field.id}>
      <label className="field-label" htmlFor={fieldId}>
        {field.label}
      </label>
      <div className="select-box">
        <select id={fieldId} value="" disabled onChange={() => {}}>
          <option value="">{field.select}</option>
        </select>
        <svg
          className="select-chevron"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </div>
    </div>
  );
}

function PreviewField({ field }) {
  const control = field.options ? (
    <PreviewChoice field={field} />
  ) : field.select ? (
    <PreviewSelect field={field} />
  ) : (
    <PreviewNumber field={field} />
  );
  return (
    <div className="household-field" data-row={field.id}>
      {control}
    </div>
  );
}

/**
 * One numbered step, as AB's StepGroup: a heading button that opens and
 * closes the step's boxes, its number in a small circle, its one line
 * under the title.
 */
function StepGroup({ group, number, last, open, onToggle, children }) {
  const collapse = useCollapse(open);
  const headId = `household-step-${group.key}`;
  const hintId = `${headId}-hint`;
  const panelId = `${headId}-panel`;
  return (
    <section
      className={`household-group household-step ${open ? "is-open" : ""}`.trim()}
      role="group"
      aria-labelledby={headId}
      data-step={group.key}
      data-last={last || undefined}
    >
      <h3 className="household-step-heading">
        <button
          type="button"
          className="household-step-head household-step-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          aria-labelledby={headId}
          aria-describedby={hintId}
          onClick={onToggle}
        >
          <span className="household-step-number" aria-hidden="true">
            {number}
          </span>
          <span className="household-step-text">
            <span className="household-step-title" id={headId}>
              <span className="visually-hidden">{`Step ${number}:`}</span> {group.title}
            </span>
            <span className="household-step-hint" id={hintId}>
              {group.hint}
            </span>
          </span>
          <svg
            className="household-more-chevron household-step-chevron"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polyline points="6 9 12 15 18 9" />
          </svg>
        </button>
      </h3>
      {collapse.mounted && (
        <div id={panelId} className={`expander-body household-step-body ${collapse.expanded ? "is-expanded" : ""}`}>
          <div className="expander-inner">
            <div className="household-grid household-grid-step">{children}</div>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * The form, as a preview. The steps open and close as AB's do; the fields
 * and Calculate are disabled, and submitting does nothing.
 *
 * @param {Object} props
 * @param {string} props.id - The panel's id (the banner's aria-controls)
 * @param {boolean} props.open - Whether the panel is open
 * @param {string} props.yearLabel - The Budget year, "2027-28"
 */
export default function HouseholdForm({ id, open, yearLabel }) {
  const collapse = useCollapse(open);
  const [stepOpen, setStepOpen] = useState(() => Object.fromEntries(FORM_GROUPS.map((group) => [group.key, Boolean(group.open)])));
  if (!collapse.mounted) return null;
  return (
    <div id={id} className={`expander-body household-form-panel ${collapse.expanded ? "is-expanded" : ""}`} data-open={open}>
      <div className="expander-inner">
        <form
          className="card household-form is-preview"
          aria-label="Your household (preview)"
          data-testid="household-form"
          onSubmit={(event) => event.preventDefault()}
        >
          <div className="household-form-header">
            <div className="household-form-title">
              <h2>
                <TitleIcon name="house" />
                Your household
              </h2>
              <p>The questions the calculator would ask. Nothing you could enter here is sent anywhere.</p>
            </div>
            <div className="household-header-actions">
              <button type="submit" className="calculate-button" disabled aria-disabled="true">
                Calculate
                <span className="calculate-arrow" aria-hidden="true">
                  →
                </span>
              </button>
            </div>
          </div>
          <div className="household-preview-notice">
            <UnavailableNotice reason={NOT_AVAILABLE_NOTICE}>
              <p>
                The example households above are computed for this analysis, with the measures in force in {yearLabel}.
              </p>
            </UnavailableNotice>
          </div>
          {/* Every box, tile and select is disabled; the steps still open
              and close, as AB's do */}
          <div className="household-preview-fields">
            {FORM_GROUPS.map((group, index) => (
              <StepGroup
                key={group.key}
                group={group}
                number={index + 1}
                last={index === FORM_GROUPS.length - 1}
                open={stepOpen[group.key]}
                onToggle={() => setStepOpen((was) => ({ ...was, [group.key]: !was[group.key] }))}
              >
                {group.fields.map((field) => (
                  <PreviewField key={field.id} field={field} />
                ))}
              </StepGroup>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
