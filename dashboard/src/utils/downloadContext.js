import { createContext, createElement, useContext } from "react";

/**
 * What a downloaded chart says it shows beyond its own card: the policies
 * selected in the band ("All 9 policies", or their names; null on a view
 * the selection does not drive), the provisional label while the figures
 * are provisional, and the policies whose population results are under
 * review (`notIncluded`), which no figure on a population card has. App
 * provides it per view; ChartDownloadMenu reads it into the file's frame
 * (exportFrame).
 */
export const DownloadContext = createContext({ policies: null, provisional: null, notIncluded: null });

export const useDownloadContext = () => useContext(DownloadContext);

/** What a card from the package run shows, whatever the band's selection. */
export const PACKAGE_POLICIES = "Every measure together (one run of the whole package)";

/**
 * Around a card that shows the package run (winners and losers, council tax
 * bands, poverty, Scotland against the rest of the UK): its downloads
 * say so, not the policies selected in the band, which it does not follow.
 * `households`: a card of hand-built households, which have the policies
 * held from the population results too, so its downloads name none left out.
 */
export function PackageDownloads({ children, households = false }) {
  const context = useDownloadContext();
  const notIncluded = households ? null : context.notIncluded;
  return createElement(DownloadContext.Provider, { value: { ...context, policies: PACKAGE_POLICIES, notIncluded } }, children);
}

/**
 * Around figures another body publishes (the Scottish Fiscal Commission's
 * forecasts): their downloads name no policies and carry no provisional
 * label, since neither the selection nor our results' status touches them.
 */
export function PublishedDownloads({ children }) {
  return createElement(DownloadContext.Provider, { value: { policies: null, provisional: null, notIncluded: null } }, children);
}

/** "Not included: Alpha rise (results under review)", or null with no policy held from the population results. */
export function notIncludedLabel(held) {
  if (!held.length) return null;
  return `Not included: ${held.map((measure) => measure.name).join(", ")} (results under review)`;
}

/** "All 9 policies", one policy's name, or the names joined. */
export function policiesLabel(selectedIds, policies) {
  if (!selectedIds?.length) return null;
  if (selectedIds.length === policies.length && policies.length > 1) return `All ${policies.length} policies`;
  const names = selectedIds.map((id) => policies.find((policy) => policy.id === id)?.name ?? id);
  return names.length === 1 ? names[0] : `${names.length} of ${policies.length} policies: ${names.join(", ")}`;
}

/**
 * The Options choices of the card a download menu sits in, as its pills
 * read: from the menu up to the largest element that holds no other
 * download menu (the card), its control bars' text. Read when a download
 * runs, so it is what the reader sees.
 */
export function cardSelection(menuNode) {
  if (!menuNode) return "";
  let card = menuNode;
  while (
    card.parentElement &&
    !card.parentElement.matches(".tab-panel, .results-container, body") &&
    card.parentElement.querySelectorAll(".chart-download").length <= 1
  ) {
    card = card.parentElement;
  }
  const parts = [];
  card.querySelectorAll(".control-bar").forEach((bar) => {
    bar.querySelectorAll(":scope > *").forEach((child) => {
      const summary = child.querySelector?.(".control-bar-summary");
      const text = (summary ?? child).textContent.replace(/\s+/g, " ").trim();
      if (text) parts.push(text);
    });
  });
  return parts.join(" · ");
}
