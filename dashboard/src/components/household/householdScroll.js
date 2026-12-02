// Bringing into view what a press on the Household calculator opened (the
// form, or a household's result), as the Autumn Budget 2026 dashboard's
// HouseholdCalculator.jsx does: below the sticky bars, smoothly unless the
// reader asks for reduced motion, with the focus on it.
import { STICKY_GAP, scrollBelowBars, smoothUnlessReduced, stickyBottom } from "../../utils/pageScroll";

// How long the page is watched for a change in height after a landing (ms)
const FOLLOW_MS = 1500;

/**
 * Scroll so `target` sits below the sticky bars, and again while the page
 * changes height: the cards above it are folding and it has yet to grow,
 * so a single scroll would stop short or go past it. (AB asks again for a
 * result only; its form lands the same way here.) Returns what stops it.
 */
function bringIntoView(target) {
  const behavior = smoothUnlessReduced();
  scrollBelowBars(target, { behavior });
  const page = document.documentElement;
  let height = page.scrollHeight;
  const until = performance.now() + FOLLOW_MS;
  let frame = requestAnimationFrame(function follow() {
    if (!target.isConnected || performance.now() > until) return;
    if (page.scrollHeight !== height) {
      height = page.scrollHeight;
      if (Math.abs(target.getBoundingClientRect().top - (stickyBottom() + STICKY_GAP)) > 1) scrollBelowBars(target, { behavior });
    }
    frame = requestAnimationFrame(follow);
  });
  return () => cancelAnimationFrame(frame);
}

/** The form: the focus in its first box, without the focus itself moving the page. */
function landOnForm(form) {
  // A preview's boxes are disabled: its first control then
  const first = form.querySelector("input:not(:disabled), select:not(:disabled)") ?? form.querySelector("button:not(:disabled)");
  first?.focus({ preventScroll: true });
  return bringIntoView(form);
}

/**
 * A result: the focus on its region (`focus`), or only when it has been
 * lost (Calculate is disabled while it runs, which drops keyboard focus to
 * the page's start: WCAG 2.4.3). The region starts with the result's
 * heading. No scroll when its top is already in the top third of the screen.
 */
function landOnResult(region, focus) {
  const held = document.activeElement;
  if (focus || !held || held === document.body || held.disabled) {
    // Not a control: the focus reaches it only from here
    region.setAttribute("tabindex", "-1");
    region.focus({ preventScroll: true });
  }
  const { top } = region.getBoundingClientRect();
  if (top >= stickyBottom() + STICKY_GAP - 1 && top <= window.innerHeight / 3) return () => {};
  return bringIntoView(region);
}

/**
 * Land on what a press opened inside `layout` (the form's and the results'
 * container): `on` is "form" or "result". Returns what stops it.
 *
 * @param {HTMLElement|null} layout
 * @param {{ on: "form"|"result", focus?: boolean }} landing
 */
export function land(layout, { on, focus = false }) {
  const target = layout?.querySelector(on === "form" ? "form" : ".household-results");
  if (!target) return () => {};
  return on === "form" ? landOnForm(target) : landOnResult(target, focus);
}
