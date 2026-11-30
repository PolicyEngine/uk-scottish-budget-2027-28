import { useEffect, useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import TitleIcon from "../TitleIcon";
import PolicyCard from "./PolicyCard";
import OfficialCosting from "./OfficialCosting";
import { OPEN_VIEW_EVENT, policyCardAnchor } from "../../utils/methodLink";
import "./UnmodelledMeasures.css";

export const UNMODELLED_TITLE = "Budget policies we do not model";

/**
 * The line under the section's heading while it is closed: how many
 * policies it holds, from the data, and what each card says. Open, the
 * cards say it.
 */
export const unmodelledSubtitle = (count) =>
  `${count} ${count === 1 ? "policy" : "policies"} · what each changes and why we leave it out`;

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
 * #policy- anchor) finds it; such a link opens the section.
 */
export default function UnmodelledMeasures({ measures, costings = [], budgetYear, repoUrl }) {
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
    <section id="budget-measures-not-modelled" className="umm" aria-label={UNMODELLED_TITLE} data-testid="unmodelled">
      <div id="budget-policies-we-do-not-model" className="section-heading has-icon umm-heading">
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
                {UNMODELLED_TITLE}
                <ChevronDown className={`umm-chevron${open ? " is-open" : ""}`} size={22} aria-hidden="true" />
              </button>
            </h2>
          </div>
          {!open && (
            <p id={`${id}-subtitle`} className="umm-subtitle" onClick={toggle}>
              {unmodelledSubtitle(measures.length)}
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
              footExtra={<OfficialCosting measure={measure} costings={costings} />}
            />
          ))}
        </ul>
      </div>
    </section>
  );
}
