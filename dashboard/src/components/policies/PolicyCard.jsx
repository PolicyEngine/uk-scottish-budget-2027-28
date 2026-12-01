import { ArrowRightLeft, BadgeCheck, CalendarCheck, ChartColumn, CircleSlash, FlaskConical, Route } from "lucide-react";
import Disclosure from "../Disclosure";
import InfoSections, { hasInfo, infoPreview } from "../InfoSections";
import NotAvailable from "../NotAvailable";
import TitleIcon from "../TitleIcon";
import { measureCategoryOf } from "../../utils/measureCategory";
import { policyCardAnchor } from "../../utils/methodLink";
import { policyDetail } from "../../utils/policyDetails";
import { yearLabel } from "../../utils/displayYears";
import { isModelled, routeSentence, statusLabel, whyNotModelled } from "./policyStatus";
import "../MeasureRowLabel.css";
import "./PolicyCards.css";

/** The one name of every modelled card's disclosure, as on the Autumn Budget dashboard. */
export const HOW_IT_IS_MODELLED = "About this result";

/** The heading of a measure's reason for being left out of the model. */
export const WHY_NOT_MODELLED = "Why we don't model it";

/** What the card's "What changes" would chart, while results.json has no parameter values. */
export const WHAT_CHANGES_PENDING = "A chart of the values this measure changes, under current law and with the measure.";

/**
 * A card's At a glance facts: when it starts (its first year, else the
 * Budget year), its status in plain words and, where it says more than the
 * status, how the model takes it (the registry's route label).
 *
 * @returns {Array<{key: string, label: string, value: string}>}
 */
export function cardFacts(measure, budgetYear) {
  // A decision made before the Budget is in every figure, not "not modelled"
  const status = measure.in_baseline ? "Current law" : statusLabel(measure);
  const baseline = Boolean(measure.in_baseline);
  const facts = [
    // A decision already in force has no Budget start, unless the file gives one
    !baseline || measure.first_year ? { key: "starts", label: "Starts", value: yearLabel(measure.first_year ?? budgetYear) } : null,
    // Why a modelled figure is not final yet (one awaiting sign-off), under its status
    { key: "status", label: "Status", value: status, detail: isModelled(measure) && !baseline ? measure.reason ?? null : null },
  ].filter(Boolean);
  // A baseline row is a ledger row only in the registry: it is in every figure
  if (!baseline && measure.route_label && measure.route_label !== status) {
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

/** The short flags at the top of a card: a later start, and a baseline decision's origin. */
export function cardPills(measure) {
  return [
    measure.first_year ? `From ${yearLabel(measure.first_year)}` : null,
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

const FACT_ICONS = { starts: CalendarCheck, status: BadgeCheck, route: Route };

/**
 * One measure's card, in the Autumn Budget dashboard's Policies card
 * (its components/PolicyCards.jsx PolicyCard): a band in the measure's
 * colour, the category chip and any flags, the name, the registry's
 * description (and card text written for it, utils/policyDetails.js), At
 * a glance (Starts, Status, In the model), What changes, then the footer.
 * A modelled measure's footer holds "About this result", its model notes
 * and "See its effect"; a measure the dashboard does not model says why
 * instead, and takes `footExtra` (its official costing). Each section
 * keeps its row of the list's grid, so a row's cards line up.
 *
 * "What changes" would chart the measure's values before and after (the
 * Autumn Budget's PolicyChange); results.json carries no parameter
 * values, so it says it is not available for this analysis yet.
 */
export default function PolicyCard({ measure, budgetYear, repoUrl, onShowEffect, footExtra = null }) {
  const modelled = isModelled(measure);
  const category = measureCategoryOf(measure);
  const detail = policyDetail(measure);
  const pills = cardPills(measure);
  const info = modellingInfo(measure);
  const issues = measure.issues ?? [];
  const canShowEffect = Boolean(onShowEffect && measure.displayable);
  const baseline = Boolean(measure.in_baseline);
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

      {modelled && (
        <div className="policy-card-spec">
          <section className="pchg" aria-label={`What changes: ${measure.name}`}>
            <div className="pchg-head">
              <p className="pchg-title">
                <ArrowRightLeft size={14} aria-hidden="true" />
                What changes
              </p>
            </div>
            <NotAvailable height={112}>{WHAT_CHANGES_PENDING}</NotAvailable>
          </section>
        </div>
      )}

      <div className="policy-card-foot">
        {why && (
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
