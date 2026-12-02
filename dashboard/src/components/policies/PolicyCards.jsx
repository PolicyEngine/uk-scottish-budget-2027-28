import PolicyCard from "./PolicyCard";

/**
 * The Policies view's cards for the measures the dashboard models, two to
 * a row, in the catalogue's order (raising revenue first, then costing it,
 * each largest first: utils/measureCatalogue.jsx), as on the Autumn Budget
 * 2026 dashboard (components/PolicyCards.jsx there). Figures stay in the
 * charts: "See its effect" opens Population impact with only that measure
 * selected. `years` (the policy years, as start years) and `preRun` (a
 * file from before the model run) are for each card's "What changes".
 */
export default function PolicyCards({ measures, budgetYear, years, preRun = false, repoUrl, onShowEffect }) {
  if (!measures.length) return null;
  return (
    <ul className="policy-cards" data-testid="policy-cards">
      {measures.map((measure) => (
        <PolicyCard
          key={measure.id}
          measure={measure}
          budgetYear={budgetYear}
          years={years}
          preRun={preRun}
          repoUrl={repoUrl}
          onShowEffect={onShowEffect}
        />
      ))}
    </ul>
  );
}
