import { Fragment } from "react";
import { ArrowRightLeft, BadgeCheck, CalendarCheck, CalendarX, ChartColumn, CircleSlash, ExternalLink, FlaskConical, Route } from "lucide-react";
import Disclosure from "../Disclosure";
import InfoSections, { hasInfo, infoPreview } from "../InfoSections";
import NotAvailable from "../NotAvailable";
import TitleIcon from "../TitleIcon";
import { measureCategoryOf } from "../../utils/measureCategory";
import { policyCardAnchor } from "../../utils/methodLink";
import { policyDetail } from "../../utils/policyDetails";
import { POPULATION_PUBLISHED } from "../../lib/publishedViews.mjs";
import { onlyYear, yearLabel } from "../../utils/displayYears";
import { EXTERNAL } from "../../utils/sources";
import { budgetSources, unmodelledDetail, unmodelledPoints } from "../../utils/unmodelledDetails";
import PolicyChange from "./PolicyChange";
import UnmodelledVisual from "./UnmodelledVisual";
import { whatChangesOf, whatChangesState } from "./policyParameters";
import { isModelled, routeSentence, statusLabel, whyNotModelled } from "./policyStatus";
import "../MeasureRowLabel.css";
import "./PolicyCards.css";

/** The one name of every modelled card's disclosure, as on the Autumn Budget dashboard. */
export const HOW_IT_IS_MODELLED = "About this result";

/** The heading of a measure's reason for being left out of the model. */
export const WHY_NOT_MODELLED = "Why we don't model it";

/** What the card's "What changes" charts, said under the line that stands in for it before the file has the values. */
export const WHAT_CHANGES_PENDING = "A chart of the values this measure changes, under current law and with the measure.";

/**
 * A card's At a glance facts: when it starts (its first year, else the
 * Budget year; a measure with an effect in one year only says which), its
 * status in plain words and, where it says more than the status, how the
 * model takes it (the registry's route label). A measure we do not model,
 * with its own detail (utils/unmodelledDetails.js), says when it starts and
 * ends: its section says that we do not model it.
 *
 * @returns {Array<{key: string, label: string, value: string}>}
 */
export function cardFacts(measure, budgetYear) {
  const unmodelled = isModelled(measure) ? null : unmodelledDetail(measure);
  if (unmodelled) {
    return [
      { key: "starts", label: "Starts", value: unmodelled.starts },
      { key: "ends", label: "Ends", value: unmodelled.ends },
      // A decision made before the Budget is in every figure, not "not modelled"
      ...(measure.in_baseline ? [{ key: "status", label: "Status", value: "Current law" }] : []),
    ];
  }
  // A decision made before the Budget is in every figure, not "not modelled"
  const status = measure.in_baseline ? "Current law" : statusLabel(measure);
  const baseline = Boolean(measure.in_baseline);
  const only = onlyYear(measure);
  const facts = [
    // A decision already in force has no Budget start, unless the file gives one
    only !== null
      ? { key: "starts", label: "When", value: `${yearLabel(only)} only` }
      : !baseline || measure.first_year
        ? { key: "starts", label: "Starts", value: yearLabel(measure.first_year ?? budgetYear) }
        : null,
    // Why a modelled figure is not final yet (one awaiting sign-off), under its status
    { key: "status", label: "Status", value: status, detail: isModelled(measure) && !baseline ? measure.reason ?? null : null },
  ].filter(Boolean);
  // A baseline row is a ledger row only in the registry: it is in every
  // figure. A measure in the calculator alone has said so in its status
  if (!baseline && measure.route_label && measure.route_label !== status && (POPULATION_PUBLISHED || measure.status !== "held")) {
    facts.push({ key: "route", label: "In the model", value: measure.route_label });
  }
  return facts;
}

/** Where a baseline decision came from: results.json's `origin` (a key or its label). */
export const ORIGIN_LABELS = {
  scottish_budget_2026_27: "Scottish Budget 2026-27",
  uk_autumn_budget_2026: "UK Autumn Budget 2026",
  uk_budget_2025: "UK Budget 2025",
  existing_policy: "Existing policy",
};
export const originLabel = (measure) => (measure.origin ? ORIGIN_LABELS[measure.origin] ?? measure.origin : null);

/** The short flags at the top of a card: a start in another year than the Budget's, and a baseline decision's origin. */
export function cardPills(measure) {
  const only = onlyYear(measure);
  return [
    only !== null ? `${yearLabel(only)} only` : measure.first_year ? `From ${yearLabel(measure.first_year)}` : null,
    measure.in_baseline ? originLabel(measure) : null,
  ].filter(Boolean);
}

/** A baseline decision's card says how it sits in the figures, not why it is left out. */
export const IN_BASELINE = "In our baseline";
const BASELINE_LINE = "Decided before the Budget, so it is in current law for every figure here, not a policy to choose.";

/**
 * A modelled card's "About this result": how the model takes it; then, as
 * caveats, why its figure is not final yet where the file says (a measure
 * still awaiting sign-off: combine keeps it provisional with no figure, and
 * a reason), and its basis note.
 */
export function modellingInfo(measure) {
  return {
    how: [routeSentence(measure)],
    caveats: [measure.basis_note],
  };
}

const FACT_ICONS = { starts: CalendarCheck, ends: CalendarX, status: BadgeCheck, route: Route };

/** Where the measure is set out: links in the card's foot, opened in a new tab. */
function BudgetSources({ sources }) {
  return (
    <p className="policy-card-example-source">
      {sources.length > 1 ? "Sources" : "Source"}:{" "}
      {sources.map((source, index) => (
        <Fragment key={source.href}>
          {index > 0 && "; "}
          <a href={source.href} {...EXTERNAL}>
            {source.label}
            <ExternalLink size={12} aria-hidden="true" />
            <span className="policy-sr-only"> (opens in a new tab)</span>
          </a>
        </Fragment>
      ))}
    </p>
  );
}

/**
 * One measure's card, in the Autumn Budget dashboard's Policies card
 * (its components/PolicyCards.jsx PolicyCard): a band in the measure's
 * colour, the category chip and any flags, the name, the registry's
 * description (and card text written for it, utils/policyDetails.js), At
 * a glance (Starts, Status, In the model), What changes, then the footer.
 * A modelled measure's footer holds "About this result", its model notes
 * and "See its effect"; a measure the dashboard does not model says why
 * instead, and takes `footExtra` (its official costing). With its own
 * detail (utils/unmodelledDetails.js) it has, as on the Autumn Budget
 * dashboard, a small picture of what changes, then what it means for a
 * household, who it reaches and why we leave it out, all in grey. Each
 * section keeps its row of the list's grid, so a row's cards line up.
 *
 * "What changes" charts the values the measure changes, under current law
 * and with it (PolicyChange.jsx), from the measure's `what_changes` in
 * results.json. Without it (policyParameters.js whatChangesState): a file
 * from before the run (`preRun`, results.json's meta.placeholder), or a
 * measure still on placeholder figures, says the chart is shown once the
 * measures are run; an older file with no such field says it is not
 * available; and a run that found nothing to chart (a measure that changes
 * a rule, not a value) leaves the block out, as either line would mislead.
 * `years`: the policy years (meta.years, as start years), for the plot.
 */
export default function PolicyCard({ measure, budgetYear, years, preRun = false, repoUrl, onShowEffect, footExtra = null }) {
  const modelled = isModelled(measure);
  const changes = modelled ? whatChangesState(measure, { preRun, years }) : "none";
  const category = measureCategoryOf(measure);
  const detail = policyDetail(measure);
  const pills = cardPills(measure);
  const info = modellingInfo(measure);
  // The repository's notes on the survey data and the model, beside the population results they are about
  const issues = POPULATION_PUBLISHED ? (measure.issues ?? []) : [];
  const canShowEffect = Boolean(onShowEffect && measure.displayable);
  const baseline = Boolean(measure.in_baseline);
  const unmodelled = modelled ? null : unmodelledDetail(measure);
  const sources = budgetSources(measure);
  // A baseline decision says how it sits in the figures: its own note
  // (the registry writes it as basis_note), else its reason, else one line
  const why = modelled ? null : baseline ? measure.basis_note || measure.reason || BASELINE_LINE : whyNotModelled(measure);
  // A not-modelled Budget measure with both: the reason first, the note under it
  const whyNote = !modelled && !baseline && measure.reason && measure.basis_note ? measure.basis_note : null;
  const whyTitle = baseline ? IN_BASELINE : WHY_NOT_MODELLED;
  const WhyIcon = baseline ? CalendarCheck : CircleSlash;
  return (
    <li
      id={policyCardAnchor(measure.id)}
      className={`policy-card${modelled ? "" : " is-not-modelled"}`}
      style={{ "--policy-accent": measure.color }}
      data-testid="policy-card"
      data-measure={measure.id}
    >
      <div className="policy-card-head">
        <div className="policy-card-titles">
          <div className="policy-card-topline">
            <p className="policy-card-type">
              <span className="mrl-icon" aria-hidden="true" style={{ "--mrl-colour": measure.color }}>
                <TitleIcon name={category.icon} bare size={13} />
              </span>
              {category.label}
            </p>
            {pills.length > 0 && (
              <p className="policy-card-pills">
                {pills.map((pill) => (
                  <span key={pill} className="policy-card-pill">
                    {pill}
                  </span>
                ))}
              </p>
            )}
          </div>
          <h3 className="policy-card-name">{measure.name}</h3>
        </div>
      </div>

      <div className="policy-card-summary is-full" data-testid="policy-card-text">
        <p>{measure.description}</p>
        {detail && <p>{detail}</p>}
      </div>

      <div className="policy-card-when">
        <p className="policy-card-glance-title policy-sr-only">At a glance</p>
        <dl className="policy-card-dates">
          {cardFacts(measure, budgetYear).map(({ key, label, value, detail }) => {
            const Icon = FACT_ICONS[key];
            return (
              <div key={key} className={key === "route" ? "policy-card-affects" : undefined} data-fact={key}>
                <dt>
                  <Icon size={13} aria-hidden="true" />
                  {label}
                </dt>
                <dd>
                  {value}
                  {detail && <span className="policy-card-fact-detail">{detail}</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>

      {changes !== "none" && (
        <div className="policy-card-spec">
          {changes === "chart" ? (
            <PolicyChange entry={whatChangesOf(measure)} years={years} direction={measure.direction} name={measure.name} />
          ) : (
            <section className="pchg" aria-label={`What changes: ${measure.name}`}>
              <div className="pchg-head">
                <p className="pchg-title">
                  <ArrowRightLeft size={14} aria-hidden="true" />
                  What changes
                </p>
              </div>
              {/* "pending" before the run, "not-available" for an older file */}
              <NotAvailable kind={changes} height={112}>
                {WHAT_CHANGES_PENDING}
              </NotAvailable>
            </section>
          )}
        </div>
      )}

      {unmodelled && (
        <div className="policy-card-spec">
          <UnmodelledVisual spec={unmodelled.visual} name={measure.name} />
          <ul className="policy-card-points is-labelled">
            {unmodelledPoints(unmodelled, [why, whyNote].filter(Boolean).join(" "), baseline ? IN_BASELINE : undefined).map(([label, text]) => (
              <li key={label}>
                <span className="policy-card-point-label">{label}</span>
                <span>{text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="policy-card-foot">
        {why && !unmodelled && (
          <section className="policy-card-why" aria-label={`${whyTitle}: ${measure.name}`}>
            <p className="policy-card-example-title">
              <WhyIcon size={14} aria-hidden="true" />
              {whyTitle}
            </p>
            <p className="policy-card-example-text">{why}</p>
            {whyNote && <p className="policy-card-example-text">{whyNote}</p>}
          </section>
        )}
        {modelled && hasInfo(info) && (
          <div className="policy-card-modelling">
            <Disclosure
              compact
              title={
                <>
                  <FlaskConical size={14} aria-hidden="true" className="policy-card-icon-inline" />
                  {HOW_IT_IS_MODELLED}
                </>
              }
              className="policy-card-details"
              preview={infoPreview(info)}
            >
              <InfoSections info={info} />
            </Disclosure>
          </div>
        )}
        {footExtra}
        {sources.length > 0 && <BudgetSources sources={sources} />}
        {(issues.length > 0 || canShowEffect) && (
          <div className="policy-card-actions">
            {issues.length > 0 && (
              <p className="policy-card-notes">
                Model notes:{" "}
                {issues.map((number, index) => (
                  <span key={number}>
                    {index > 0 && ", "}
                    <a href={`${repoUrl}/issues/${number}`} target="_blank" rel="noopener noreferrer">
                      issue {number}
                      <span className="policy-sr-only"> (opens in a new tab)</span>
                    </a>
                  </span>
                ))}
              </p>
            )}
            {canShowEffect && (
              <button
                type="button"
                className="policy-card-effect"
                onClick={() => onShowEffect(measure.id)}
                aria-label={`See its effect: ${measure.name}, on Population impact`}
              >
                <ChartColumn size={16} aria-hidden="true" />
                See its effect
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
