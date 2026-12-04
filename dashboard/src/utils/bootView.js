/**
 * Which view a page address opens, as "tab:sub" or "tab", read before the
 * page's code runs: the layout's inline script (BOOT_VIEW_SCRIPT) marks it
 * on <html> (data-boot-view), so the server's placeholders for that view
 * show at once (components/publication/ViewSkeleton.jsx, publication.css).
 * As on the Autumn Budget 2026 dashboard (utils/bootView.js there), with
 * this dashboard's views and sub-tabs: the published ones
 * (lib/publishedViews.json). An address of a hidden view or sub-tab opens
 * the first one shown.
 */
import { DEFAULT_TAB, PUBLISHED_TABS, isPublished, publishedSubs } from "../lib/publishedViews.mjs";

export const BOOT_TABS = Object.freeze([...PUBLISHED_TABS]);
export const BOOT_SUBS = Object.freeze(
  Object.fromEntries(BOOT_TABS.filter((tab) => publishedSubs(tab).length > 0).map((tab) => [tab, Object.freeze(publishedSubs(tab))])),
);
// #deciles is the income decile pair, on Population impact's All households
const DECILES = isPublished("dashboard", "all") ? "dashboard:all" : null;

export function bootView({ search, hash }) {
  const params = new URLSearchParams(search);
  if (DECILES && hash === "#deciles") return DECILES;
  const asked = params.get("tab");
  const tab = BOOT_TABS.includes(asked) ? asked : DEFAULT_TAB;
  const subs = BOOT_SUBS[tab];
  if (!subs) return tab;
  const sub = params.get("sub");
  return `${tab}:${subs.includes(sub) ? sub : subs[0]}`;
}

/** The same rule, run in <head> before the first paint. */
export const BOOT_VIEW_SCRIPT =
  "(function(){try{" +
  `var T=${JSON.stringify(BOOT_TABS)},S=${JSON.stringify(BOOT_SUBS)},D=${JSON.stringify(DECILES)};` +
  "var l=window.location,p=new URLSearchParams(l.search),v;" +
  'if(D&&l.hash==="#deciles")v=D;else{' +
  `var t=T.indexOf(p.get("tab"))>=0?p.get("tab"):${JSON.stringify(DEFAULT_TAB)},s=S[t];` +
  'if(!s)v=t;else{var r=p.get("sub");v=t+":"+(s.indexOf(r)>=0?r:s[0]);}}' +
  'document.documentElement.setAttribute("data-boot-view",v);' +
  "}catch(e){}})();";
