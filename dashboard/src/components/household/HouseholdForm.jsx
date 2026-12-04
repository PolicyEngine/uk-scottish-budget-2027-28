import { useId, useState } from "react";
import TitleIcon from "../TitleIcon";
import UnavailableNotice from "../publication/UnavailableNotice";
import useCollapse from "../../hooks/useCollapse";
import {
  COUNCIL_TAX_YEAR,
  DEFAULT_INPUTS,
  FORM_GROUPS,
  childAsksEducation,
  housingOf,
  parseAmount,
  tenureFor,
  withChildren,
  YES_NO,
} from "./householdInputs";

export { FORM_GROUPS } from "./householdInputs";

/**
 * The Autumn Budget 2026 dashboard's household form (its
 * HouseholdCalculator.jsx and personal/FormControls.jsx): the seven
 * numbered steps, the same boxes, tiles and selects, Calculate and Reset
 * answers. Every answer starts at a typical value; the answers go to the
 * household calculator's service (householdApi.js) when Calculate is
 * pressed.
 *
 * A build with no NEXT_PUBLIC_HOUSEHOLD_API_URL has no calculator: the
 * form is then a preview, every field disabled, and says so.
 */
export const NOT_AVAILABLE_NOTICE = "The household calculator is not available for this analysis yet";

/** A choice as AB's ChoiceTiles: joined tiles, one chosen. */
function ChoiceField({ label, options, value, onChange, disabled, layout = "segmented", name, hint, groupLabel }) {
  const uid = useId();
  // groupLabel names the group for a screen reader where the visible label
  // repeats (each child's education question carries the child's number)
  const named = groupLabel ? { "aria-label": groupLabel } : { "aria-labelledby": `${uid}-label` };
  return (
    <div
      className={`choice-field choice-${layout}`}
      role="radiogroup"
      {...named}
      aria-describedby={hint ? `${uid}-hint` : undefined}
      data-field={name}
    >
      <div className="label-with-info">
        <span id={`${uid}-label`} className="field-label">
          {label}
        </span>
      </div>
      {hint && (
        <p className="field-hint" id={`${uid}-hint`}>
          {hint}
        </p>
      )}
      <div className="choice-tiles" style={{ "--choice-count": options.length }}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <label key={String(option.value)} className={`choice-tile ${checked ? "is-checked" : ""}`.trim()} htmlFor={`${uid}-${option.value}`}>
              <input
                id={`${uid}-${option.value}`}
                type="radio"
                name={`${uid}-${name}`}
                value={String(option.value)}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(option.value)}
              />
              <span className="choice-tile-label">{option.label}</span>
              {option.hint && <span className="choice-tile-hint">{option.hint}</span>}
            </label>
          );
        })}
      </div>
    </div>
  );
}

/** A number as AB's NumberField: − and + for counts and ages, £ and its unit for amounts. */
function NumberField({ label, value, onChange, disabled, money, suffix, min, max, hint, problem, name }) {
  const uid = useId();
  const fieldId = `household-${name}-${uid}`;
  const stepper = !money;
  const step = (by) => {
    const now = parseAmount(value);
    const next = Math.min(max, Math.max(min, (Number.isFinite(now) ? now : min) + by));
    onChange(String(next));
  };
  const described = [hint && `${fieldId}-hint`, problem && `${fieldId}-error`].filter(Boolean).join(" ") || undefined;
  return (
    <div className={`number-field ${money ? "is-money" : ""}`.trim()} data-field={name}>
      <label className="field-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className={`number-stepper ${stepper ? "" : "no-steppers"}`.trim()}>
        <div className={`number-box ${money ? "is-money" : ""}`.trim()}>
          {money && (
            <span className="number-prefix" aria-hidden="true">
              £
            </span>
          )}
          <input
            id={fieldId}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={value}
            disabled={disabled}
            aria-invalid={problem ? true : undefined}
            aria-describedby={described}
            onChange={(event) => onChange(event.target.value)}
          />
        </div>
        {suffix && <span className="number-suffix">{suffix}</span>}
        {stepper && (
          <button type="button" className="stepper-button" aria-label={`${label}: less`} disabled={disabled} onClick={() => step(-1)}>
            −
          </button>
        )}
        {stepper && (
          <button type="button" className="stepper-button" aria-label={`${label}: more`} disabled={disabled} onClick={() => step(1)}>
            +
          </button>
        )}
      </div>
      {hint && (
        <p className="field-hint" id={`${fieldId}-hint`}>
          {hint}
        </p>
      )}
      {problem && (
        <p className="field-error" id={`${fieldId}-error`} role="alert">
          {problem}
        </p>
      )}
    </div>
  );
}

/** A select as AB's SelectField. */
function SelectField({ label, options, value, onChange, disabled, empty, name }) {
  const uid = useId();
  const fieldId = `household-${name}-${uid}`;
  return (
    <div className="select-field" data-field={name}>
      <label className="field-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="select-box">
        <select id={fieldId} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
          {empty !== undefined && <option value="">{empty}</option>}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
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

/** One field of a step, bound to the answers. */
function Field({ field, inputs, update, disabled, problems, yearLabel }) {
  const set = (value) => update(field.alsoSets ? { [field.key]: value, [field.alsoSets]: value } : { [field.key]: value });
  // A hint may depend on the answers and the year; an empty amount may show
  // the value it stands for (`prefill`, as the Council Tax Reduction award's)
  const hint = typeof field.hint === "function" ? field.hint(inputs, yearLabel) : field.hint;
  const own = inputs[field.key];
  const prefill = field.prefill && String(own ?? "").trim() === "" ? field.prefill(yearLabel) : null;
  let control;
  if (field.kind === "choice") {
    control = (
      <ChoiceField
        name={field.key}
        label={field.label}
        hint={hint}
        options={field.options}
        value={inputs[field.key]}
        onChange={set}
        disabled={disabled}
        layout={field.layout}
      />
    );
  } else if (field.kind === "select") {
    control = <SelectField name={field.key} label={field.label} options={field.options} value={inputs[field.key]} onChange={set} disabled={disabled} empty={field.empty} />;
  } else if (field.kind === "housing") {
    control = (
      <ChoiceField
        name="housing"
        label={field.label}
        options={field.options}
        value={housingOf(inputs.tenure)}
        onChange={(housing) => update({ tenure: tenureFor(housing, inputs) })}
        disabled={disabled}
      />
    );
  } else if (field.kind === "children") {
    control = (
      <ChoiceField
        name="children"
        label={field.label}
        options={field.options}
        value={inputs.children.length}
        onChange={(count) => update({ children: withChildren(inputs.children, count) })}
        disabled={disabled}
      />
    );
  } else {
    control = (
      <NumberField
        name={field.key}
        label={field.label}
        value={prefill !== null && prefill !== undefined ? String(prefill) : own}
        onChange={set}
        disabled={disabled}
        money={field.kind === "money"}
        suffix={field.suffix}
        min={field.min}
        max={field.max}
        hint={hint}
        problem={problems[field.key]}
      />
    );
  }
  return (
    <div className="household-field" data-row={field.key}>
      {control}
    </div>
  );
}

/** Each child's age and, from 16, whether they are in full-time education. */
function ChildFields({ inputs, update, disabled, problems }) {
  const change = (index, values) => update({ children: inputs.children.map((child, i) => (i === index ? { ...child, ...values } : child)) });
  return inputs.children.map((child, index) => {
    const education = childAsksEducation(child.age);
    return (
      <div key={index} className={`household-field household-child ${education ? "has-education" : ""}`.trim()} data-row={`child-${index + 1}`}>
        <div className="child-answers">
          <NumberField
            name={`child-${index + 1}-age`}
            label={`Child ${index + 1}'s age`}
            value={child.age}
            onChange={(age) => change(index, { age })}
            disabled={disabled}
            min={0}
            max={19}
            problem={problems[`children.${index}`]}
          />
          {education && (
            <ChoiceField
              name={`child-${index + 1}-education`}
              label="At school or college full time"
              hint="Not university or other higher education"
              groupLabel={`Child ${index + 1}: at school or college full time`}
              options={YES_NO}
              value={child.in_education !== false}
              onChange={(in_education) => change(index, { in_education })}
              disabled={disabled}
            />
          )}
        </div>
      </div>
    );
  });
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
 * The form. Live (`live`): the answers are the view's (`inputs`,
 * `onChange`), Calculate asks the calculator (`onSubmit`), Reset answers
 * puts the typical values back. Without a calculator it is a preview:
 * every field disabled and nothing sent.
 *
 * @param {Object} props
 * @param {string} props.id - The panel's id (the banner's aria-controls)
 * @param {boolean} props.open - Whether the panel is open
 * @param {string} props.yearLabel - The year chosen, "2027-28"
 * @param {boolean} [props.live] - Whether a calculator answers this build
 * @param {Object} [props.inputs] - The answers (householdInputs.js)
 * @param {(changes: Object) => void} [props.onChange]
 * @param {() => void} [props.onSubmit]
 * @param {() => void} [props.onReset]
 * @param {boolean} [props.running] - A calculation is in flight
 * @param {Object} [props.problems] - inputProblems(inputs)
 */
export default function HouseholdForm({ id, open, yearLabel, live = false, inputs = DEFAULT_INPUTS, onChange = () => {}, onSubmit = () => {}, onReset = () => {}, running = false, problems = {} }) {
  const collapse = useCollapse(open);
  const [stepOpen, setStepOpen] = useState(() => Object.fromEntries(FORM_GROUPS.map((group) => [group.key, Boolean(group.open)])));
  if (!collapse.mounted) return null;
  const disabled = !live;
  const blocked = Object.keys(problems).length > 0;
  return (
    <div id={id} className={`expander-body household-form-panel ${collapse.expanded ? "is-expanded" : ""}`} data-open={open}>
      <div className="expander-inner">
        <form
          className={`card household-form ${live ? "" : "is-preview"}`.trim()}
          aria-label={live ? "Your household" : "Your household (preview)"}
          data-testid="household-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (live && !running && !blocked) onSubmit();
          }}
        >
          <div className="household-form-header">
            <div className="household-form-title">
              <h2>
                <TitleIcon name="house" />
                Your household
              </h2>
              <p>
                {live
                  ? `Every answer starts at a typical value. Change any of them, then press Calculate. Amounts are for ${yearLabel}${
                      yearLabel === COUNCIL_TAX_YEAR ? "" : ", except your council tax bill, which is this year's"
                    }.`
                  : "The questions the calculator would ask. Nothing you could enter here is sent anywhere."}
              </p>
            </div>
            <div className="household-header-actions">
              {live && (
                <button type="button" className="reset-answers-button" onClick={onReset}>
                  Reset answers
                </button>
              )}
              <button
                type="submit"
                className={`calculate-button ${running ? "is-busy" : ""}`.trim()}
                disabled={!live || running || blocked}
                aria-disabled={!live || running || blocked}
                aria-busy={running || undefined}
              >
                {running ? (
                  <>
                    <span className="calculate-spinner" aria-hidden="true" />
                    Calculating…
                  </>
                ) : (
                  <>
                    Calculate
                    <span className="calculate-arrow" aria-hidden="true">
                      →
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
          {!live && (
            <div className="household-preview-notice">
              <UnavailableNotice reason={NOT_AVAILABLE_NOTICE}>
                <p>The example households above are computed for this analysis, with the measures in force in {yearLabel}.</p>
              </UnavailableNotice>
            </div>
          )}
          {live && blocked && (
            <p className="household-form-problems" role="status">
              Check the answers marked below, then press Calculate.
            </p>
          )}
          <div className={live ? "household-fields" : "household-preview-fields"}>
            {FORM_GROUPS.map((group, index) => (
              <StepGroup
                key={group.key}
                group={group}
                number={index + 1}
                last={index === FORM_GROUPS.length - 1}
                open={stepOpen[group.key]}
                onToggle={() => setStepOpen((was) => ({ ...was, [group.key]: !was[group.key] }))}
              >
                {group.fields
                  .filter((field) => !field.shown || field.shown(inputs))
                  .flatMap((field) => {
                    const own = <Field key={field.key} field={field} inputs={inputs} update={onChange} disabled={disabled} problems={problems} yearLabel={yearLabel} />;
                    return field.kind === "children"
                      ? [own, <ChildFields key="child-fields" inputs={inputs} update={onChange} disabled={disabled} problems={problems} />]
                      : [own];
                  })}
              </StepGroup>
            ))}
          </div>
        </form>
      </div>
    </div>
  );
}
