import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import results from "../public/data/results.json";
import Dashboard from "./components/Dashboard";
import { BOOT_SUBS, BOOT_TABS } from "./utils/bootView";

// The committed public file, at whatever stage it is: the pre-release
// template before the day, provisional figures at G2, the final file after.
// Every other test reads the frozen template copy (src/test/), so these are
// the only tests that move with the file: a failure here on the day is a
// real fault in the page, not a test that expected placeholder figures.
const addresses = BOOT_TABS.flatMap((tab) => (BOOT_SUBS[tab] ? BOOT_SUBS[tab].map((sub) => `?tab=${tab}&sub=${sub}`) : [`?tab=${tab}`]));

afterEach(cleanup);

describe("the committed results.json on the page", () => {
  it.each(addresses)("draws %s with no broken figure", (address) => {
    window.history.replaceState(null, "", `/${address}`);
    render(<Dashboard data={results} />);
    const text = document.body.textContent;
    expect(text.length).toBeGreaterThan(200);
    expect(text).not.toMatch(/\bNaN\b|\bundefined\b|\[object Object\]|Infinity/);
  });

  it("names every measure in the file on the Policies view", () => {
    window.history.replaceState(null, "", "/?tab=policies");
    render(<Dashboard data={results} />);
    const text = document.body.textContent;
    for (const measure of results.measures) expect(text, measure.id).toContain(measure.name);
  });

  it("never calls a model run's figures placeholders", () => {
    if (results.meta.placeholder) return;
    for (const address of addresses) {
      window.history.replaceState(null, "", `/${address}`);
      render(<Dashboard data={results} />);
      expect(document.body.textContent, address).not.toMatch(/placeholder/i);
      cleanup();
    }
  });
});
