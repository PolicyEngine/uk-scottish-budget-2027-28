/**
 * Which view a page address opens, as "tab:sub" or "tab", read before the
 * page's code runs: the layout's inline script (BOOT_VIEW_SCRIPT) marks it
 * on <html> (data-boot-view), so the server's placeholders for that view
 * show at once (components/publication/ViewSkeleton.jsx, publication.css).
 * As on the Autumn Budget 2026 dashboard (utils/bootView.js there), with
 * this dashboard's views and sub-tabs.
 */
export const BOOT_TABS = Object.freeze(["dashboard", "household", "outlook", "policies", "methodology"]);
export const BOOT_SUBS = Object.freeze({
  dashboard: Object.freeze(["finances", "all", "ruk", "age", "living", "poverty"]),
  outlook: Object.freeze(["living", "poverty", "forecast"]),
});

export function bootView({ search, hash }) {
  const params = new URLSearchParams(search);
  if (hash === "#deciles") return "dashboard:all";
  const asked = params.get("tab");
  const tab = BOOT_TABS.includes(asked) ? asked : "dashboard";
  const subs = BOOT_SUBS[tab];
  if (!subs) return tab;
  const sub = params.get("sub");
  return `${tab}:${subs.includes(sub) ? sub : subs[0]}`;
}

/** The same rule, run in <head> before the first paint. */
export const BOOT_VIEW_SCRIPT =
  "(function(){try{" +
  `var T=${JSON.stringify(BOOT_TABS)},S=${JSON.stringify(BOOT_SUBS)};` +
  "var l=window.location,p=new URLSearchParams(l.search),v;" +
  'if(l.hash==="#deciles")v="dashboard:all";else{' +
  'var t=T.indexOf(p.get("tab"))>=0?p.get("tab"):"dashboard",s=S[t];' +
  'if(!s)v=t;else{var r=p.get("sub");v=t+":"+(s.indexOf(r)>=0?r:s[0]);}}' +
  'document.documentElement.setAttribute("data-boot-view",v);' +
  "}catch(e){}})();";
