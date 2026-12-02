// Population impact's sub-tabs (PopulationImpactView.jsx), each a view of
// its own. `usesSelection`: the view shows the selected policies, so with
// none selected the page offers them all back (Dashboard.jsx's empty state).
import PublicFinancesView from "./PublicFinancesView";
import AllHouseholdsView from "./AllHouseholdsView";
import ScotlandRukView from "./ScotlandRukView";
import ByAgeView from "./ByAgeView";
import LivingStandardsView from "./LivingStandardsView";
import PovertyView from "./PovertyView";

export const POPULATION_VIEWS = {
  finances: PublicFinancesView,
  all: AllHouseholdsView,
  ruk: ScotlandRukView,
  age: ByAgeView,
  living: LivingStandardsView,
  poverty: PovertyView,
};
