// The views the page publishes: one committed setting, publishedViews.json.
// `published` names one of its `phases`, each a list of the views shown and
// their sub-tabs (none for a view without them). Change that one word and
// every view the new phase names comes back: the tabs, the landing page, the
// links, the household result's parts that rest on the population results,
// and what `scottish-budget combine` writes (scottish_budget/published_views.py
// reads the same file). The release guard (scripts/check-public-files.mjs)
// refuses a results.json that does not match the phase.
import SETTING from "./publishedViews.json" with { type: "json" };

/** Every view and its sub-tabs, whether published or not, in the page's order. */
export const ALL_VIEWS = Object.freeze(SETTING.phases.everything);

/** The views published now: {view: [sub-tabs]}. */
export const PUBLISHED = Object.freeze(SETTING.phases[SETTING.published]);

/** Whether a view is published, or one of its sub-tabs. */
export function isPublished(view, sub) {
  const subs = Object.hasOwn(PUBLISHED, view) ? PUBLISHED[view] : null;
  if (subs === null) return false;
  return sub === undefined || subs.includes(sub);
}

/** The published sub-tabs of a view, in its own order; none for a view without sub-tabs, or a hidden one. */
export const publishedSubs = (view) => (isPublished(view) ? [...PUBLISHED[view]] : []);

/** The published views, in the page's order; the first is the default. */
export const PUBLISHED_TABS = Object.freeze(Object.keys(ALL_VIEWS).filter((view) => isPublished(view)));
export const DEFAULT_TAB = PUBLISHED_TABS[0];

/**
 * Whether results for Scotland's population are published. They are shown on
 * Population impact, and read by the parts of a household's result that
 * compare it with other people in Scotland. Without them results.json holds
 * none: hiding a tab does not hide its data.
 */
export const POPULATION_PUBLISHED = isPublished("dashboard");

/**
 * Whether a published view reads the current-law outlook (outlook.json):
 * Living standards and Poverty under Pre-measures forecast, Living standards
 * under Population impact, and Methodology. While none is, the file is not
 * in public/data: every figure in it is one for Scotland's population.
 */
export const OUTLOOK_PUBLISHED =
  isPublished("outlook", "living") || isPublished("outlook", "poverty") || isPublished("dashboard", "living") || isPublished("methodology");

/**
 * The phase a build is in, for the page's own words: "everything", or a part
 * of it without the population results.
 */
export const EVERYTHING_PUBLISHED = SETTING.published === "everything";
