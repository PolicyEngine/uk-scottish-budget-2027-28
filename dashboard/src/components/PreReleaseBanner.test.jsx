import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PreReleaseBanner, { bannerText, MOCK_TEXT, PRE_RELEASE_RESULTS_TEXT, PRE_RELEASE_TEXT } from "./PreReleaseBanner";
import basePathConfig from "../lib/basePath.json";
import { CANONICAL_URL, OG_IMAGE, isReleased, robotsHeaders, siteMetadata } from "../lib/release.mjs";

const root = resolve(__dirname, "../..");

describe("pre-release safeguards", () => {
  it("renders the pre-release banner by default", () => {
    render(<PreReleaseBanner />);
    // The committed results.json decides which notice: the template's, or a model run's under review
    expect(screen.getByTestId("pre-release-banner").textContent).toBe(bannerText());
    expect(screen.getByTestId("pre-release-banner").textContent).toMatch(/^Pre-release/);
  });

  it("a drill build's banner starts with MOCK", () => {
    expect(bannerText("1")).toBe(MOCK_TEXT);
    expect(MOCK_TEXT.startsWith("MOCK")).toBe(true);
    expect(bannerText(undefined, true)).toBe(PRE_RELEASE_TEXT);
    expect(bannerText("0", true)).toBe(PRE_RELEASE_TEXT);
    // A model run's results, not released yet: no "placeholder figures"
    expect(bannerText(undefined, false)).toBe(PRE_RELEASE_RESULTS_TEXT);
    expect(PRE_RELEASE_RESULTS_TEXT).not.toMatch(/placeholder/i);
    expect(bannerText("1", false)).toBe(MOCK_TEXT);
  });

  it("layout renders the banner on every page and takes its metadata from the switch", () => {
    const layout = readFileSync(resolve(root, "app/layout.jsx"), "utf8");
    expect(layout).toContain("<PreReleaseBanner />");
    expect(layout).toContain("export const metadata = siteMetadata();");
    const config = readFileSync(resolve(root, "next.config.mjs"), "utf8");
    expect(config).toContain("return robotsHeaders();");
  });

  it("is not released unless NEXT_PUBLIC_RELEASE is 1", () => {
    expect(isReleased(undefined, undefined)).toBe(false);
    expect(isReleased("0", undefined)).toBe(false);
    expect(isReleased("true", undefined)).toBe(false);
    expect(isReleased("1", undefined)).toBe(true);
    expect(isReleased("1", "0")).toBe(true);
  });

  it("a drill build is never released", () => {
    expect(() => isReleased("1", "1")).toThrow(/never released/);
  });

  it("before release: noindex meta, X-Robots-Tag noindex, pre-release title, banner", () => {
    const meta = siteMetadata(false);
    expect(meta.robots).toEqual({ index: false, follow: false, nocache: true });
    expect(meta.title).toMatch(/pre-release/);
    // Nothing to share or index before release.
    expect(meta.alternates).toBeUndefined();
    expect(meta.openGraph).toBeUndefined();
    expect(meta.twitter).toBeUndefined();
    expect(robotsHeaders(false)[0].headers).toEqual([{ key: "X-Robots-Tag", value: "noindex, nofollow" }]);
    render(<PreReleaseBanner released={false} />);
    expect(screen.getByTestId("pre-release-banner")).toBeTruthy();
  });

  it("released: no robots block, no header, no banner, final title", () => {
    const meta = siteMetadata(true);
    expect(meta.robots).toBeUndefined();
    expect(meta.title).not.toMatch(/pre-release|placeholder/i);
    expect(meta.description).not.toMatch(/pre-release|placeholder/i);
    expect(robotsHeaders(true)).toEqual([]);
    const { container } = render(<PreReleaseBanner released />);
    expect(container.innerHTML).toBe("");
  });

  it("released: the page's one address and what a link preview shows", () => {
    expect(CANONICAL_URL).toBe(`https://www.policyengine.org${basePathConfig.basePath}`);
    expect(CANONICAL_URL).toBe("https://www.policyengine.org/uk/budgets/scottish-2027-28");
    const meta = siteMetadata(true);
    expect(meta.alternates.canonical).toBe(CANONICAL_URL);
    expect(meta.openGraph.url).toBe(CANONICAL_URL);
    for (const tag of [meta.openGraph, meta.twitter]) {
      expect(tag.title).toBe(meta.title);
      expect(tag.description).toBe(meta.description);
      expect(tag.images).toEqual([OG_IMAGE]);
    }
  });
});
