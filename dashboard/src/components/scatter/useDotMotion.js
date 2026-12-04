import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { GLIDE_MOTION_MS, glideTransition, prefersReducedMotion } from "../../utils/chartMotion";

// A frame past the glide, so the tidying never cuts its end short
const SETTLE_MS = GLIDE_MOTION_MS + 50;

const still = (dots, run, step) => ({ dots, run, step, offsets: null, leaving: [] });

/**
 * The next motion when the dots change. Within one run (the same selection
 * of policies), each dot whose identity was drawn before gets the offset
 * from where it was to where it is now, in px, and the dots drawn before
 * that are gone stay as `leaving`, to fade out where they were. Another run,
 * or prefers-reduced-motion, redraws at once.
 */
function nextMotion(motion, dots, run, place) {
  const step = motion.step + 1;
  if (run !== motion.run || prefersReducedMotion()) return still(dots, run, step);
  const ids = new Set(dots.map((dot) => dot.id));
  const before = new Map([...motion.dots, ...motion.leaving].map((dot) => [dot.id, dot]));
  const offsets = new Map();
  for (const dot of dots) {
    const was = before.get(dot.id);
    if (!was) continue;
    const [from, to] = [place(was), place(dot)];
    offsets.set(dot.id, [from.x - to.x, from.y - to.y]);
  }
  const leaving = [...before.values()].filter((dot) => !ids.has(dot.id));
  return { dots, run, step, offsets, leaving };
}

/**
 * Where an element is in its motion: the translate of a glide under way, and
 * its opacity, or null at rest (no motion set on it).
 */
function underWay(element) {
  if (!element.style.transition) return null;
  const style = window.getComputedStyle(element);
  const match = /^matrix\(([^)]+)\)$/.exec(style.transform ?? "");
  const values = match ? match[1].split(",").map(Number) : [];
  const moved = values.length === 6 && values.every(Number.isFinite);
  return { x: moved ? values[4] : 0, y: moved ? values[5] : 0, opacity: style.opacity };
}

/**
 * An element back at rest: where and as React draws it (React sets no style
 * on a dot). A glide still running is stopped, not left to end: dropping
 * the style alone would let it carry on, since it ends where React draws.
 */
function rest(element) {
  if (!element.hasAttribute("style")) return;
  for (const animation of element.getAnimations?.() ?? []) animation.cancel();
  element.removeAttribute("style");
}

const moves = ([dx, dy]) => Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5;

/**
 * The household scatter's dots moving when the year changes, instead of
 * jumping. Each dot carries its identity across the run's years
 * (scatterData.identifyDots); React keeps one element per identity, drawn at
 * its new place, and this sets the motion on it: the element starts at its
 * old place (a translate back to it) and a CSS transform transition takes
 * it to the new one (GLIDE_MOTION_MS, eased in and out), so the browser
 * draws the frames, not JavaScript. A dot only the new year has fades in; a
 * dot only the old year had stays where it was, out of reach and out of the
 * downloads (data-export="skip"), while it fades out. A change caught
 * under way starts from wherever each dot is. Then the motion is cleared,
 * so at rest every dot is exactly as React draws it (cx and cy at its
 * place), and the image downloads draw the dots where they end.
 *
 * Another selection of policies is another run: its groups are not the
 * last run's, so it is redrawn at once, with no motion. Nothing moves on
 * first render, or with prefers-reduced-motion (the dots jump straight to
 * their new places). Timed with setTimeout, not transitionend, which a
 * transition that never runs never fires.
 *
 * @param {Array<{id: string}>} dots - The year's dots, in drawing order
 * @param {string} run - The run drawn: one policy's id, or the package
 * @param {(dot: Object) => {x: number, y: number}} place - A dot's place on the plot, in px
 * @returns {{groupRef: {current: SVGGElement|null}, leaving: Array<Object>}} The
 *   dots' group (each dot in it marked data-dot, a leaving one data-leaving),
 *   and the dots fading out
 */
export default function useDotMotion(dots, run, place) {
  const groupRef = useRef(null);
  const [motion, setMotion] = useState(() => still(dots, run, 0));
  // The dots changed: set the motion before this render is drawn, so the
  // leaving dots never leave the page for a frame
  if (motion.dots !== dots || motion.run !== run) setMotion(nextMotion(motion, dots, run, place));

  useLayoutEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const elements = [...group.querySelectorAll("[data-dot]")];
    const transition = motion.offsets ? glideTransition("transform", "opacity") : undefined;
    if (!transition) {
      elements.forEach(rest);
      return;
    }
    const glides = [];
    const entering = [];
    const resumed = [];
    const leaving = [];
    for (const element of elements) {
      if (element.hasAttribute("data-leaving")) {
        leaving.push(element);
        continue;
      }
      const offset = motion.offsets.get(element.getAttribute("data-dot"));
      if (!offset) entering.push(element);
      else if (moves(offset)) glides.push({ element, offset, from: underWay(element) });
      // In the same place: a dot at rest stays so, a glide or fade under way
      // carries on, and a dot that was fading out fades back in
      else if (element.hasAttribute("style")) resumed.push(element);
    }
    // First, each moving dot at once where it is now (its old place, or
    // where its last glide had got to), and each new dot clear
    for (const { element, offset, from } of glides) {
      element.style.transition = "none";
      element.style.transform = `translate(${offset[0] + (from?.x ?? 0)}px, ${offset[1] + (from?.y ?? 0)}px)`;
      element.style.opacity = from?.opacity ?? "";
    }
    for (const element of entering) {
      element.style.transition = "none";
      element.style.opacity = "0";
    }
    // One style flush, so each transition starts from there
    void group.getBoundingClientRect();
    // Then every dot on its way: to its new place, in, or out
    for (const element of [...glides.map((glide) => glide.element), ...entering, ...resumed]) {
      element.style.transition = transition;
      element.style.transform = "";
      element.style.opacity = "";
    }
    for (const element of leaving) {
      element.style.transition = transition;
      element.style.opacity = "0";
    }
  }, [motion]);

  // Once the motion is over: the leaving dots go, and the rest are at rest
  useEffect(() => {
    if (!motion.offsets) return undefined;
    const { step } = motion;
    const timer = setTimeout(
      () => setMotion((current) => (current.step === step ? still(current.dots, current.run, step + 1) : current)),
      SETTLE_MS,
    );
    return () => clearTimeout(timer);
  }, [motion]);

  return { groupRef, leaving: motion.leaving };
}
