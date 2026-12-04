import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The committed setting as it is (the other tests run with every view published)
const SETTING = JSON.parse(readFileSync(resolve(process.cwd(), "src/lib/publishedViews.json"), "utf8"));

async function withPhase(phase, phases = SETTING.phases) {
  vi.resetModules();
  vi.doMock("./publishedViews.json", () => ({ default: { published: phase, phases } }));
  return import("./publishedViews.mjs");
}

describe("the published views", () => {
  beforeEach(() => vi.doUnmock("./publishedViews.json"));

  it("names a phase the setting has, and each phase's views are the page's", () => {
    expect(Object.keys(SETTING.phases)).toContain(SETTING.published);
    const all = SETTING.phases.everything;
    for (const [phase, views] of Object.entries(SETTING.phases)) {
      expect(Object.keys(views).length, phase).toBeGreaterThan(0);
      for (const [view, subs] of Object.entries(views)) {
        expect(Object.keys(all), `${phase} ${view}`).toContain(view);
        expect(all[view], `${phase} ${view}`).toEqual(expect.arrayContaining(subs));
        // A view with sub-tabs shows one at least; one without has none
        expect(subs.length > 0, `${phase} ${view}`).toBe(all[view].length > 0);
      }
    }
  });

  it("everything is every view and sub-tab the page has", async () => {
    const { ALL_VIEWS, PUBLISHED_TABS } = await withPhase("everything");
    // The page as it is with every view published
    const { VIEWS } = await import("../components/Dashboard.jsx");
    const { POPULATION_SUB_TABS } = await import("../components/PopulationImpactView.jsx");
    const { SKELETON_SUB_TABS } = await import("../components/publication/ViewSkeleton.jsx");
    expect(Object.keys(ALL_VIEWS)).toEqual(VIEWS.map((view) => view.value));
    expect(PUBLISHED_TABS).toEqual(VIEWS.map((view) => view.value));
    expect(ALL_VIEWS.dashboard).toEqual(POPULATION_SUB_TABS.map((tab) => tab.value));
    expect(ALL_VIEWS.outlook).toEqual(SKELETON_SUB_TABS.outlook.map((tab) => tab.value));
  });

  it("phase 1 is the calculator, Forecast changes and Policies, with no population result", async () => {
    const views = await withPhase("phase-1");
    expect(views.PUBLISHED_TABS).toEqual(["policies", "household", "outlook"]);
    expect(views.DEFAULT_TAB).toBe("policies");
    expect(views.publishedSubs("outlook")).toEqual(["forecast"]);
    expect(views.isPublished("outlook", "living")).toBe(false);
    expect(views.isPublished("dashboard")).toBe(false);
    expect(views.isPublished("methodology")).toBe(false);
    expect(views.publishedSubs("dashboard")).toEqual([]);
    expect(views.POPULATION_PUBLISHED).toBe(false);
    expect(views.EVERYTHING_PUBLISHED).toBe(false);
  });

  it("one word brings the rest back", async () => {
    const views = await withPhase("everything");
    // Policies first, and so the tab the page opens on
    expect(views.PUBLISHED_TABS[0]).toBe("policies");
    expect(views.DEFAULT_TAB).toBe("policies");
    expect(views.POPULATION_PUBLISHED).toBe(true);
    expect(views.EVERYTHING_PUBLISHED).toBe(true);
    expect(views.publishedSubs("outlook")).toEqual(["living", "poverty", "forecast"]);
    // A name that is not a view is not published, whatever it is
    expect(views.isPublished("constructor")).toBe(false);
    expect(views.isPublished("toString")).toBe(false);
  });
});
