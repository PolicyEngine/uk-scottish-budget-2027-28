import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import TitleIcon from "../TitleIcon";
import PolicyCard from "./PolicyCard";
import OfficialCosting, { costingRows } from "./OfficialCosting";
import { OPEN_VIEW_EVENT, policyCardAnchor } from "../../utils/methodLink";
import "./UnmodelledMeasures.css";

export const UNMODELLED_TITLE = "In the Budget, not modelled";

/**
 * The line under the section's heading while it is closed: how many
 * policies it holds, from the data, and what each card says. Open, the
 * cards say it.
 */
export const unmodelledSubtitle = (count) =>
  `${count} ${count === 1 ? "policy" : "policies"} · what each changes and why we leave it out`;

/** The third group: decisions made before the Budget, in every figure as current law (results.json in_baseline). */
export const BASELINE_TITLE = "Decided before the Budget: in our baseline";

/** Its line while closed. */
export const baselineSubtitle = (count) =>
  `${count} ${count === 1 ? "decision" : "decisions"} made before 3 December · in every figure here, not a policy to choose`;

/** Whether the page's address links to one of these cards. */
const linksHere = (anchors) => typeof window !== "undefined" && anchors.has(window.location.hash.slice(1));

/**
 * The Budget measures the dashboard does not model (recorded with the
 * official costing, not computable, or waiting for a model change), as
 * the Autumn Budget 2026 dashboard has them (policies/UnmodelledMeasures.jsx
 * there): a section under the modelled cards, its heading a button that
 * opens and closes it, each measure a Policies card that says why it is
 * left out, with its official costing. The cards stay in the page while
 * closed, so a link to one (the Methodology view's, or an address with its
 * #policy- anchor) finds it; such a link opens the section. Before the run
 * (`preRun`) every card says that its costing is still to come; after it,
 * only a measure the Commission costs has one.
 */
export default function UnmodelledMeasures({
  measures,
  costings = [],
  budgetYear,
  repoUrl,
  title = UNMODELLED_TITLE,
  subtitle = unmodelledSubtitle,
  sectionId = "budget-measures-not-modelled",
  headingId = "budget-policies-we-do-not-model",
  testId = "unmodelled",
  showCosting = true,
  preRun = false,
}) {
  const anchorKey = measures.map((measure) => measure.id).join(",");
  const [open, setOpen] = useState(() => linksHere(new Set(measures.map((m) => policyCardAnchor(m.id)))));
  const id = useId();

  useEffect(() => {
    const anchors = new Set(anchorKey.split(",").filter(Boolean).map(policyCardAnchor));
    const openFor = (anchor) => {
      if (anchors.has(anchor)) setOpen(true);
    };
    const onOpenView = (event) => {
      const { tab, anchor } = event.detail || {};
      if (tab === "policies" && anchor) openFor(anchor);
    };
    const onHashChange = () => openFor(window.location.hash.slice(1));
    window.addEventListener(OPEN_VIEW_EVENT, onOpenView);
    window.addEventListener("hashchange", onHashChange);
    return () => {
      window.removeEventListener(OPEN_VIEW_EVENT, onOpenView);
      window.removeEventListener("hashchange", onHashChange);
    };
  }, [anchorKey]);

  if (!measures.length) return null;
  const toggle = () => setOpen((value) => !value);
  return (
    <section id={sectionId} className="umm" aria-label={title} data-testid={testId}>
      <div id={headingId} className="section-heading has-icon umm-heading">
        <span className="section-icon" aria-hidden="true">
          <TitleIcon name="list" bare size={18} />
        </span>
        <div className="section-heading-text">
          <div className="section-heading-title">
            <h2>
              <button
                type="button"
                className="umm-toggle"
                aria-expanded={open}
                aria-controls={`${id}-cards`}
                aria-describedby={open ? undefined : `${id}-subtitle`}
                onClick={toggle}
              >
                {title}
                <ChevronDown className={`umm-chevron${open ? " is-open" : ""}`} size={22} aria-hidden="true" />
              </button>
            </h2>
          </div>
          {!open && (
            <p id={`${id}-subtitle`} className="umm-subtitle" onClick={toggle}>
              {subtitle(measures.length)}
            </p>
          )}
        </div>
      </div>
      <div id={`${id}-cards`} className="report-section policy-details-content" hidden={!open}>
        <ul className="policy-cards umm-list">
          {measures.map((measure) => (
            <PolicyCard
              key={measure.id}
              measure={measure}
              budgetYear={budgetYear}
              repoUrl={repoUrl}
              footExtra={
                showCosting && (preRun || costingRows(costings, measure.id).length > 0) ? (
                  <OfficialCosting measure={measure} costings={costings} />
                ) : null
              }
            />
          ))}
        </ul>
      </div>
    </section>
  );
}
