// The page's sticky bars, as on the Autumn Budget 2026 dashboard (its
// App.jsx, ported as hooks): the PolicyEngine site nav that scrolls away
// and slides back in from the window's top edge, the view tabs that turn
// compact once stuck under the title band, and the band that tucks away on
// a phone on its side. globals.css draws each state (data-site-nav-shown
// on <html>, data-tabs-stuck and data-band-hidden on .app).
import { useEffect, useState } from "react";
import {
  createBandIntent,
  createSiteNavIntent,
  isProgrammaticScroll,
  isTouchOnly,
  LANDSCAPE_PHONE_QUERY,
  pointerWantsSiteNav,
  SITE_NAV_DWELL_MS,
} from "../utils/pageScroll";

// The ui-kit shell's sticky site nav, as globals.css selects it to hide it
// until the pointer reaches the window's top (@policyengine/ui-kit 0.12.0). Kept in step with globals.css.
export const SHELL_STICKY_NAV_SELECTOR = '.min-h-screen.flex.flex-col > div:first-child[style*="sticky"]';
// Once shown, the site nav stays this long (unless the reader scrolls down),
// and hides this long after the pointer or focus leaves it.
export const SITE_NAV_MIN_MS = 1500;
export const SITE_NAV_LEAVE_MS = 750;

/** The site nav's reveal at the window's top edge (see the comment inside). */
export function useSiteNavReveal() {
  // The site nav is in the page's flow at its top (globals.css), so it is
  // in view on load above the title band and a scroll down takes it away
  // with the page. Scrolling never brings it back: once it has scrolled
  // away it slides in above the band when the pointer rests at the top
  // edge of the window (SITE_NAV_EDGE_PX for SITE_NAV_DWELL_MS:
  // utils/pageScroll pointerWantsSiteNav), or when the reader tabs into it
  // (globals.css: data-site-nav-shown on <html>, --site-nav-height; the
  // band and tab rows move down under it, so it never covers the Year and
  // Policies pills; the slide is instant under reduced motion). Once in, it stays
  // SITE_NAV_MIN_MS, and while the pointer or focus is in it or one of its
  // menus is open, then hides SITE_NAV_LEAVE_MS after they leave. Any
  // scroll down by the reader hides it at once (unless it is in use), and
  // within its own height of the page's top it goes back to its place in
  // the flow. A touch-only device has no pointer to bring it in with: there
  // it shows only while the page is at its very top (createSiteNavIntent).
  useEffect(() => {
    const root = document.documentElement;
    const nav = document.querySelector(SHELL_STICKY_NAV_SELECTOR);
    const measure = () => {
      if (nav) root.style.setProperty("--site-nav-height", `${nav.offsetHeight}px`);
    };
    measure();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (nav) resize?.observe(nav);
    const intent = createSiteNavIntent({ y: window.scrollY });
    let frame = 0;
    let shownAt = 0;
    let timer = 0;
    // The pointer resting at the window's top edge, before the nav shows
    let edgeTimer = 0;
    let pointerIn = false;
    let touchY = null;
    // Touch-only, at the page's very top: shown for as long as it stays there
    let pinned = false;
    const isShown = () => root.hasAttribute("data-site-nav-shown");
    // The ui-kit menus (About, country) put a full-window overlay with
    // role="presentation" inside the nav while they are open
    const holds = () =>
      !!nav &&
      (pointerIn ||
        pinned ||
        nav.contains(document.activeElement) ||
        !!nav.querySelector('[role="presentation"]'));
    const clear = () => {
      if (timer) window.clearTimeout(timer);
      timer = 0;
    };
    const hideAfter = (delay) => {
      if (!isShown()) return;
      clear();
      const wait = Math.max(delay, shownAt + SITE_NAV_MIN_MS - Date.now());
      timer = window.setTimeout(() => {
        timer = 0;
        if (holds()) hideAfter(SITE_NAV_LEAVE_MS);
        else root.removeAttribute("data-site-nav-shown");
      }, wait);
    };
    const show = () => {
      clear();
      shownAt = Date.now();
      root.setAttribute("data-site-nav-shown", "");
      hideAfter(SITE_NAV_MIN_MS);
    };
    const hideNow = () => {
      if (!isShown() || holds()) return;
      clear();
      root.removeAttribute("data-site-nav-shown");
    };
    const follow = (what) => {
      if (what === "show") show();
      else if (what === "hide") hideNow();
    };
    const check = () => {
      frame = 0;
      const y = window.scrollY;
      // A scroll the page made (utils/pageScroll) is not the reader's: it
      // never hides the nav. Near the page's top the nav is hidden, so the
      // top looks as it does on load (unless the pointer or focus is in
      // it), whoever scrolled; on a touch-only device it is in only at the
      // very top
      const top = nav?.offsetHeight || 0;
      const programmatic = isProgrammaticScroll(y);
      const touchOnly = isTouchOnly();
      pinned = touchOnly && y <= 0;
      follow(intent.scroll(y, performance.now(), { programmatic, top, touchOnly }));
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    // The reader's own scrolling input, and which way it goes
    const onWheel = (event) => {
      if (event.ctrlKey || !event.deltaY) return;
      follow(intent.input("wheel", event.deltaY < 0 ? "up" : "down", performance.now()));
    };
    const KEYS_UP = new Set(["ArrowUp", "PageUp", "Home"]);
    const KEYS_DOWN = new Set(["ArrowDown", "PageDown", "End"]);
    const onKey = (event) => {
      // Keys typed into a field, or moving a slider, do not scroll the page
      if (event.target instanceof Element && event.target.closest("input, textarea, select, [contenteditable]")) return;
      const up = KEYS_UP.has(event.key) || (event.key === " " && event.shiftKey);
      const down = KEYS_DOWN.has(event.key) || (event.key === " " && !event.shiftKey);
      if (up || down) follow(intent.input("key", up ? "up" : "down", performance.now()));
    };
    const onTouchStart = (event) => {
      touchY = event.touches[0]?.clientY ?? null;
    };
    // A finger moving down the screen scrolls the page up
    const onTouchMove = (event) => {
      const y = event.touches[0]?.clientY;
      if (y === undefined || touchY === null || y === touchY) return;
      follow(intent.input("touch", y > touchY ? "up" : "down", performance.now()));
      touchY = y;
    };
    // Held on the window's scrollbar (right of the page's content box)
    const onPointerDown = (event) => {
      if (event.clientX >= root.clientWidth) intent.input("drag", "hold", performance.now());
    };
    const onPointerUp = () => intent.input("drag", "release", performance.now());
    const onPointer = (event) => {
      // A tap's emulated mouse events do not count on a touch-only device
      if (isTouchOnly()) return;
      // Over the nav, or over the title band it pushes down (the Year and
      // Policies pills), so the band never jumps back from under the pointer
      const bandHeight = document.querySelector(".title-row")?.offsetHeight ?? 0;
      const over =
        !!nav &&
        isShown() &&
        ((event.target instanceof Node && nav.contains(event.target)) ||
          event.clientY <= nav.offsetHeight + bandHeight);
      if (pointerWantsSiteNav(event.clientY)) {
        if (isShown()) {
          pointerIn = true;
          show();
        } else if (!edgeTimer) {
          edgeTimer = window.setTimeout(() => {
            edgeTimer = 0;
            pointerIn = true;
            show();
          }, SITE_NAV_DWELL_MS);
        }
        return;
      }
      if (edgeTimer) {
        window.clearTimeout(edgeTimer);
        edgeTimer = 0;
      }
      if (over) {
        if (!pointerIn) clear();
        pointerIn = true;
      } else if (pointerIn) {
        pointerIn = false;
        hideAfter(SITE_NAV_LEAVE_MS);
      }
    };
    // The pointer leaving the window (toward the tabs and address bar)
    // before the rest is up: the nav does not open behind it (HDR1)
    const onPointerOut = (event) => {
      if (event.relatedTarget || !edgeTimer) return;
      window.clearTimeout(edgeTimer);
      edgeTimer = 0;
    };
    const onFocusIn = () => show();
    const onFocusOut = (event) => {
      if (!(nav && event.relatedTarget instanceof Node && nav.contains(event.relatedTarget))) {
        hideAfter(SITE_NAV_LEAVE_MS);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("keydown", onKey);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("mousemove", onPointer, { passive: true });
    document.addEventListener("mouseout", onPointerOut, { passive: true });
    nav?.addEventListener("focusin", onFocusIn);
    nav?.addEventListener("focusout", onFocusOut);
    // On a touch-only device the nav is in at the page's top from the start
    check();
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("wheel", onWheel);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("mousemove", onPointer);
      document.removeEventListener("mouseout", onPointerOut);
      nav?.removeEventListener("focusin", onFocusIn);
      nav?.removeEventListener("focusout", onFocusOut);
      if (frame) window.cancelAnimationFrame(frame);
      if (edgeTimer) window.clearTimeout(edgeTimer);
      clear();
      resize?.disconnect();
      root.removeAttribute("data-site-nav-shown");
      root.style.removeProperty("--site-nav-height");
    };
  }, []);
}

/**
 * Whether the view tabs have stuck under the title band: their sentinel
 * (just above them) has gone under the band.
 */
export function useTabsStuck(tabsSentinelRef, appRef) {
  const [tabsStuck, setTabsStuck] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      frame = 0;
      const sentinel = tabsSentinelRef.current;
      const app = appRef.current;
      if (!sentinel || !app) return;
      const style = getComputedStyle(app);
      const band =
        (parseFloat(style.getPropertyValue("--nav-offset")) || 0) +
        (parseFloat(style.getPropertyValue("--title-row-height")) || 0);
      setTabsStuck(sentinel.getBoundingClientRect().top < band - 1);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [tabsSentinelRef, appRef]);
  return tabsStuck;
}

/** On a phone on its side: whether the title band is tucked away. */
export function useBandHidden(titleSentinelRef) {
  const [bandHidden, setBandHidden] = useState(false);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia(LANDSCAPE_PHONE_QUERY);
    const intent = createBandIntent({ y: window.scrollY });
    let frame = 0;
    const check = () => {
      frame = 0;
      const y = window.scrollY;
      if (!query.matches) {
        intent.scroll(y, { held: true });
        setBandHidden(false);
        return;
      }
      const sentinel = titleSentinelRef.current;
      const band = document.querySelector(".title-row");
      // The band's own place: until the page has scrolled past it, it is
      // not stuck, so there is nothing to tuck away
      const top = sentinel ? sentinel.getBoundingClientRect().top + y + (band?.offsetHeight ?? 0) : 0;
      const held =
        !!band &&
        (band.contains(document.activeElement) || !!band.querySelector('[aria-expanded="true"]'));
      const next = intent.scroll(y, { top, held, programmatic: isProgrammaticScroll(y) });
      if (next !== null) setBandHidden(next);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    query.addEventListener?.("change", onScroll);
    // A pill opened from the tucked band's edge brings it back
    document.addEventListener("focusin", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      query.removeEventListener?.("change", onScroll);
      document.removeEventListener("focusin", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [titleSentinelRef]);
  return bandHidden;
}
