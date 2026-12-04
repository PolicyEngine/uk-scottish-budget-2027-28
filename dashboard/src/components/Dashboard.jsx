"use client";

// The page: the Autumn Budget 2026 dashboard's layout and navigation
// (PolicyEngine/uk-autumn-budget-dashboard-2026, src/App.jsx), on the
// Scottish Budget's results.json. The title band (PolicyEngine's mark, the
// title, the Year and Policies pills), the view tabs and their sub-tabs,
// the landing page at the bare address, the About drawer on the window's
// edge, and the views, each kept mounted once opened. The Autumn Budget's
// publication machinery (manifest, artifacts, re-checks) is not here: this
// page reads results.json, built with the page, and the Scottish Fiscal
// Commission's economy forecasts for Forecast changes (sfc_forecasts.json).
// Which views are shown is one committed setting (lib/publishedViews.json).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ViewTabs from "./ViewTabs";
import TitleMark, { EdgeAboutTab } from "./HomeButton";
import OverviewDrawer from "./OverviewDrawer";
import LandingPage from "./LandingPage";
import LandingBackdrop from "./landing/LandingBackdrop";
import { BootSkeleton } from "./publication/ViewSkeleton";
import YearSlider from "./YearSlider";
import PolicySelector from "./PolicySelector";
import PopulationImpactView, { POPULATION_SUB_TABS } from "./PopulationImpactView";
import { buildMeasureCatalogue, MeasureCatalogueProvider } from "../utils/measureCatalogue";
import { DisplayYearsContext, openingYear } from "../utils/displayYears";
import { DownloadContext, notIncludedLabel, policiesLabel } from "../utils/downloadContext";
import { MOCK_TEXT } from "./PreReleaseBanner";
import { OPEN_VIEW_EVENT, PolicyLink } from "../utils/methodLink";
import { opensLanding } from "../utils/landing";
import { DEFAULT_TAB, POPULATION_PUBLISHED, isPublished, publishedSubs } from "../lib/publishedViews.mjs";
import { useNarrowViewport } from "../utils/chartTheme";
import { landAt, scrollBelowBars, scrollTopFor, settleHeadings } from "../utils/pageScroll";
import useScrollReveal from "../hooks/useScrollReveal";
import { useBandHidden, useSiteNavReveal, useTabsStuck } from "../hooks/useStickyBars";
import { POPULATION_VIEWS } from "../views/population";
import HouseholdView from "../views/HouseholdView";
import OutlookView from "../views/OutlookView";
import PoliciesView from "../views/PoliciesView";
import MethodologyView from "../views/MethodologyView";
import { heldMeasures } from "./policies/policyStatus";

export const REPO_URL = "https://github.com/PolicyEngine/uk-scottish-budget-2027-28";

/**
 * The published views (lib/publishedViews.json), as tabs under the band,
 * Policies first (María Juaristi, 4 December 2026). `year` and `policies`
 * say which of the band's pills apply to a view; the others stay in the
 * band, faded and inactive, their reason in their accessible names. A pill
 * that applies to no published view is not in the band. The year is chosen
 * once, in the band, for Population impact and the Household calculator
 * alike (its examples are worked out in every year). The example households
 * are computed with every calculator measure, so the policies pill does not
 * change them.
 */
export const VIEWS = [
  { value: "policies", label: "Policies", year: false, policies: false },
  { value: "dashboard", label: "Population impact", year: true, policies: true },
  { value: "household", label: "Household calculator", year: true, policies: false },
  { value: "outlook", label: "Pre-measures forecast", year: false, policies: false },
  { value: "methodology", label: "Methodology", year: false, policies: false },
].filter(({ value }) => isPublished(value));
const YEAR_PILL = VIEWS.some((view) => view.year);
const POLICY_PILL = VIEWS.some((view) => view.policies);

/** Population impact's sub-tabs (PopulationImpactView). */
export const SUBS = POPULATION_SUB_TABS;

const VIEW_BY_KEY = Object.fromEntries(VIEWS.map((view) => [view.value, view]));
const DEFAULT_VIEW = DEFAULT_TAB;

export const YEAR_INACTIVE = "The year doesn't change this tab";
export const POLICIES_INACTIVE = "Policy choices don't change this tab";

const tabId = (view) => `tab-${view}`;
const panelId = (view) => `panel-${view}`;

/** The view a page address opens: ?tab= where it is published, else the default. */
export function viewFromLocation({ search }) {
  const tab = new URLSearchParams(search).get("tab");
  return VIEW_BY_KEY[tab] ? tab : DEFAULT_VIEW;
}

/** Take the open sub-tab (?sub=) out of the address, or put `sub` there. */
function dropSubTab(sub) {
  const params = new URLSearchParams(window.location.search);
  if (!sub && !params.has("sub")) return;
  if (sub) params.set("sub", sub);
  else params.delete("sub");
  const search = params.toString();
  window.history.replaceState({}, "", `${window.location.pathname}${search ? `?${search}` : ""}${window.location.hash}`);
}

const requestedPolicies = (requested) =>
  requested === null ? [] : [...new Set(requested.split(",").map((id) => id.trim()).filter(Boolean))];

export default function Dashboard({ data, forecasts = null }) {
  const { meta } = data;
  const catalogue = useMemo(() => buildMeasureCatalogue(data.measures, data.households), [data.measures, data.households]);
  const POLICIES = catalogue.displayable;
  const years = meta.years;
  const yearValues = useMemo(() => years.map((y) => y.year), [years]);
  const defaultYear = useMemo(() => openingYear(meta, POLICIES), [meta, POLICIES]);
  const allIds = useMemo(() => POLICIES.map((m) => m.id), [POLICIES]);

  // A link's ?policies= is a chosen selection; without one the selection
  // is every measure with figures
  const [chosenPolicies, setChosenPolicies] = useState([]);
  const [selectionChosen, setSelectionChosen] = useState(false);
  const selectedIds = useMemo(
    () => (selectionChosen ? chosenPolicies.filter((id) => catalogue.byId.get(id)?.displayable) : allIds),
    [selectionChosen, chosenPolicies, allIds, catalogue],
  );
  const selected = useMemo(() => POLICIES.filter((m) => selectedIds.includes(m.id)), [POLICIES, selectedIds]);

  const [year, setYear] = useState(defaultYear);
  const [activeTab, setActiveTab] = useState(DEFAULT_VIEW);
  const [locationReady, setLocationReady] = useState(false);
  // The landing page, at the bare address only, over the default view,
  // which stays mounted behind it, faded and inert
  const [landing, setLanding] = useState(true);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const aboutTabRef = useRef(null);
  const aboutInRow = useNarrowViewport();
  const closeOverview = useCallback(() => setOverviewOpen(false), []);
  const mainRef = useRef(null);
  useScrollReveal(mainRef);
  // The views opened so far stay mounted, hidden while another is shown
  const [visited, setVisited] = useState([]);
  if (!landing && !visited.includes(activeTab)) setVisited([...visited, activeTab]);

  // The server and the first render share the default shell; the address
  // is read before paint, and only then is the address writer allowed
  useLayoutEffect(() => {
    setLanding(opensLanding(window.location));
    setActiveTab(viewFromLocation(window.location));
    const params = new URLSearchParams(window.location.search);
    const askedYear = Number(params.get("year"));
    if (YEAR_PILL && yearValues.includes(askedYear)) setYear(askedYear);
    const linked = POLICY_PILL ? params.get("policies") : null;
    if (linked !== null) {
      setChosenPolicies(requestedPolicies(linked));
      setSelectionChosen(true);
    }
    setLocationReady(true);
    // Once, on mount: the address as the page opened
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!locationReady) return;
    const params = new URLSearchParams(window.location.search);
    if (landing) params.delete("tab");
    else params.set("tab", activeTab);
    // A view shown without sub-tabs has none to name
    if (landing || publishedSubs(activeTab).length < 2) params.delete("sub");
    // A chosen selection stays in the address (the default stays out)
    if (!landing && selectionChosen) params.set("policies", selectedIds.join(","));
    else params.delete("policies");
    if (!landing && year !== defaultYear) params.set("year", String(year));
    else params.delete("year");
    window.history.replaceState({}, "", `${window.location.pathname}${params.size ? `?${params}` : ""}${window.location.hash}`);
  }, [selectedIds, selectionChosen, activeTab, landing, locationReady, year, defaultYear]);

  // The sticky bars (hooks/useStickyBars.js)
  useSiteNavReveal();
  const appRef = useRef(null);
  const titleSentinelRef = useRef(null);
  const tabsSentinelRef = useRef(null);
  const tabsStuck = useTabsStuck(tabsSentinelRef, appRef);
  const bandHidden = useBandHidden(titleSentinelRef);
  const [titleStuck, setTitleStuck] = useState(false);
  useEffect(() => {
    const sentinel = titleSentinelRef.current;
    if (!sentinel || typeof IntersectionObserver === "undefined") return undefined;
    const observer = new IntersectionObserver(([entry]) => setTitleStuck(!entry.isIntersecting));
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, []);

  // The first load (?tab=&sub=, a #hash) and back/forward land with the
  // target, and every section heading, clear of the sticky bars
  useEffect(() => {
    if ("scrollRestoration" in window.history) window.history.scrollRestoration = "manual";
    let timer = 0;
    const land = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        let id = window.location.hash.slice(1);
        try {
          id = decodeURIComponent(id);
        } catch {
          // A malformed fragment is left as it is
        }
        const target = id ? document.getElementById(id) : null;
        if (target) scrollBelowBars(target);
        else settleHeadings();
      }, 300);
    };
    land();
    window.addEventListener("popstate", land);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("popstate", land);
    };
  }, []);

  // Switch view. If the reader had scrolled past the tabs, bring the new
  // view's top up under them, so it does not open part way down; a view
  // opened before returns to where it was left.
  const tabScrollPending = useRef(false);
  const tabScroll = useRef({});
  const handleTabChange = (tab, sub) => {
    const next = VIEW_BY_KEY[tab] ? tab : DEFAULT_VIEW;
    const changing = next !== activeTab || landing;
    if (changing) {
      dropSubTab(sub);
      if (!landing) tabScroll.current[activeTab] = window.scrollY;
    }
    setLanding(false);
    setActiveTab(next);
    tabScrollPending.current = changing;
  };
  useLayoutEffect(() => {
    if (!tabScrollPending.current) return;
    tabScrollPending.current = false;
    const sentinel = tabsSentinelRef.current;
    if (!sentinel || !appRef.current) return;
    const top = scrollTopFor(sentinel, { gap: 0, above: sentinel });
    const saved = tabScroll.current[activeTab];
    if (saved !== undefined && saved > Math.max(0, top)) landAt(saved);
    else scrollBelowBars(sentinel, { gap: 0, above: true, onlyUp: true });
  }, [activeTab, landing]);

  // A link to Methodology or a policy card (utils/methodLink): switch in
  // place, then bring the target into view, opening any folded details
  const openViewRef = useRef(handleTabChange);
  useEffect(() => {
    openViewRef.current = handleTabChange;
  });
  useEffect(() => {
    const onOpenView = (event) => {
      const { tab, anchor } = event.detail || {};
      if (!tab) return;
      openViewRef.current(tab);
      if (!anchor) return;
      window.history.replaceState({}, "", `${window.location.pathname}${window.location.search}#${anchor}`);
      let tries = 0;
      const find = () => {
        const target = document.getElementById(anchor);
        if (!target) {
          if ((tries += 1) < 30) setTimeout(find, 100);
          return;
        }
        let folded = target.closest("details");
        while (folded) {
          folded.open = true;
          folded = folded.parentElement?.closest("details");
        }
        scrollBelowBars(target);
      };
      setTimeout(find, 100);
    };
    window.addEventListener(OPEN_VIEW_EVENT, onOpenView);
    return () => window.removeEventListener(OPEN_VIEW_EVENT, onOpenView);
  }, []);

  const handlePolicyToggle = (id) => {
    if (!catalogue.byId.get(id)?.displayable) return;
    setChosenPolicies(selectedIds.includes(id) ? selectedIds.filter((x) => x !== id) : [...selectedIds, id]);
    setSelectionChosen(true);
  };
  const handlePoliciesSet = (ids) => {
    setChosenPolicies(ids.filter((id) => catalogue.byId.get(id)?.displayable));
    setSelectionChosen(true);
  };
  // A policy card's "See its effect": Population impact with that measure only
  const handleShowEffect = (id) => {
    if (!catalogue.byId.get(id)?.displayable) return;
    setChosenPolicies([id]);
    setSelectionChosen(true);
    handleTabChange("dashboard");
  };

  const view = VIEW_BY_KEY[activeTab] ?? VIEW_BY_KEY[DEFAULT_VIEW];
  const yearShown = landing || view.year;
  const policiesShown = landing || view.policies;
  const hasSubTabs = !landing && publishedSubs(activeTab).length > 1;
  const yearObject = years.find((y) => y.year === year) ?? years[0];
  // While the figures are not final (placeholder, provisional, or a drill
  // build), every download says so
  const mock = process.env.NEXT_PUBLIC_MOCK && process.env.NEXT_PUBLIC_MOCK !== "0";
  const provisional = mock
    ? MOCK_TEXT
    : meta.placeholder || meta.status !== "published"
      ? meta.notice ?? "Not final figures"
      : null;
  // Policies whose population results are under review: named over every
  // Population impact sub-tab and in its downloads, as "every measure" there
  // leaves them out. Hand-built households (the calculator's, and the income
  // tax lines) have them
  const held = useMemo(() => heldMeasures(catalogue.measures), [catalogue]);
  const notIncluded = notIncludedLabel(held);
  const downloadContext = (value) =>
    VIEW_BY_KEY[value]?.policies
      ? { policies: policiesLabel(selectedIds, POLICIES), provisional, notIncluded }
      : { policies: null, provisional, notIncluded: null };

  // Which policies the charts show, when not all
  const showingLine = selected.length > 0 && selected.length < POLICIES.length && (
    <p className="showing-line">
      {selected.length === 1 ? `Showing: ${selected[0].name}` : `Showing ${selected.length} of ${POLICIES.length} policies`}
    </p>
  );
  const heldLine = held.length > 0 && (
    <p className="showing-line" data-testid="held-line">
      Not in these figures while we review our data:{" "}
      {held.map((measure, index) => (
        <span key={measure.id}>
          {index > 0 && ", "}
          <PolicyLink id={measure.id}>{measure.name}</PolicyLink>
        </span>
      ))}
      . The household calculator has {held.length === 1 ? "it" : "them"}, as do the income tax lines by household type.
    </p>
  );

  const viewProps = {
    data,
    forecasts,
    catalogue,
    selected,
    selectedIds,
    year: yearObject,
    years,
    // The calculator moves the band's year to an example's, where its card shows another
    onYearChange: setYear,
    placeholder: Boolean(meta.placeholder),
    onOpenTab: handleTabChange,
    // "See its effect" opens Population impact
    onShowEffect: POPULATION_PUBLISHED ? handleShowEffect : undefined,
    repoUrl: REPO_URL,
  };

  // With no policies chosen, the policy-driven views offer them all back
  const emptyState = (
    <div className="empty-state">
      <p>Select policies to analyse their impact on government revenue and household incomes.</p>
      <div className="preset-buttons">
        <button type="button" className="preset-button" onClick={() => setSelectionChosen(false)}>
          All policies
        </button>
      </div>
    </div>
  );

  const populationPanel = (sub) => {
    const Panel = POPULATION_VIEWS[sub];
    if (!Panel) return null;
    if (selected.length === 0 && Panel.usesSelection) return emptyState;
    return <Panel {...viewProps} />;
  };

  return (
    <MeasureCatalogueProvider catalogue={catalogue}>
      <DisplayYearsContext.Provider value={years}>
        <div
          className="app"
          ref={appRef}
          data-sub-band={hasSubTabs ? "" : undefined}
          // One row at every width with no pills in the band (globals.css)
          data-band={YEAR_PILL || POLICY_PILL ? undefined : "compact"}
          data-tabs-stuck={tabsStuck ? "" : undefined}
          data-band-hidden={bandHidden ? "" : undefined}
        >
          {/* A div, not <main>: the PolicyEngine shell around the page is
              the main landmark */}
          <div className="main-content" ref={mainRef}>
            <div ref={titleSentinelRef} className="title-sentinel" aria-hidden="true" />
            <div className={`title-row ${titleStuck ? "is-stuck" : ""}`}>
              <div className="title-head">
                <TitleMark />
                <h1>Scottish Budget 2027-28</h1>
              </div>
              {YEAR_PILL && (
                <div className={`band-year${yearShown ? "" : " is-inactive"}`}>
                  <YearSlider
                    years={yearValues}
                    selectedYear={year}
                    onYearChange={setYear}
                    inactiveReason={yearShown ? undefined : YEAR_INACTIVE}
                  />
                </div>
              )}
              {POLICY_PILL && (
                <div className={`band-policy${policiesShown ? "" : " is-inactive"}`}>
                  <PolicySelector
                    policies={POLICIES}
                    selectedPolicies={selectedIds}
                    onPolicyToggle={handlePolicyToggle}
                    onPoliciesSet={handlePoliciesSet}
                    inactiveReason={policiesShown ? undefined : POLICIES_INACTIVE}
                  />
                </div>
              )}
            </div>

            <div ref={tabsSentinelRef} className="view-tabs-sentinel" aria-hidden="true" />
            {!landing && !aboutInRow && (
              <EdgeAboutTab open={overviewOpen} onToggle={() => setOverviewOpen((was) => !was)} buttonRef={aboutTabRef} />
            )}
            <ViewTabs
              leading={
                !landing &&
                aboutInRow && (
                  <EdgeAboutTab
                    placement="row"
                    open={overviewOpen}
                    onToggle={() => setOverviewOpen((was) => !was)}
                    buttonRef={aboutTabRef}
                  />
                )
              }
              tabs={VIEWS}
              value={landing ? null : activeTab}
              onChange={handleTabChange}
              tabId={tabId}
              panelId={panelId}
              notch={hasSubTabs}
              hidden={landing}
            />

            {/* A link to a view, before the page's code opens it: the
                landing page is hidden (LandingPage.css), so that view's
                placeholder shows instead (utils/bootView.js) */}
            {landing && <BootSkeleton viewTabs={VIEWS} />}
            <div className={`view-stage${landing ? " is-landing" : ""}`}>
              {landing && <LandingPage onOpen={handleTabChange} provisionalWording={Boolean(meta.placeholder)} provisional={provisional} forecast={meta.forecast} />}
              {landing && <LandingBackdrop />}
              <div className="view-panels">
                {VIEWS.filter(({ value }) => visited.includes(value)).map(({ value }) => (
                  <div
                    key={value}
                    id={panelId(value)}
                    role="tabpanel"
                    aria-labelledby={tabId(value)}
                    className="tab-panel"
                    hidden={landing || value !== activeTab}
                  >
                    <DownloadContext.Provider value={downloadContext(value)}>
                      {value === "dashboard" && (
                        <PopulationImpactView
                          note={
                            <>
                              {showingLine}
                              {heldLine}
                            </>
                          }
                          active={activeTab === value && !landing}
                        >
                          {populationPanel}
                        </PopulationImpactView>
                      )}
                      {value === "household" && <HouseholdView {...viewProps} active={activeTab === value && !landing} />}
                      {value === "outlook" && <OutlookView {...viewProps} active={activeTab === value && !landing} />}
                      {value === "policies" && <PoliciesView {...viewProps} />}
                      {value === "methodology" && <MethodologyView {...viewProps} />}
                    </DownloadContext.Provider>
                  </div>
                ))}
              </div>
            </div>
            {!landing && (
              <OverviewDrawer
                open={overviewOpen}
                onClose={closeOverview}
                onOpen={handleTabChange}
                returnFocus={aboutTabRef}
                provisionalWording={Boolean(meta.placeholder)}
                provisional={provisional}
                policyengine={meta.policyengine}
                forecast={meta.forecast}
              />
            )}
          </div>
        </div>
      </DisplayYearsContext.Provider>
    </MeasureCatalogueProvider>
  );
}
