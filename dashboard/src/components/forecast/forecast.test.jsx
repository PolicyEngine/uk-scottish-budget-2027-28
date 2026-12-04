import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DownloadContext } from "../../utils/downloadContext";
import published from "../../../public/data/sfc_forecasts.json";
import ForecastChangesPanel from "./ForecastChangesPanel";
import { forecastHref } from "../ForecastLink";
import {
  CARD_ORDER,
  NOT_SHOWN,
  SERIES_INFO,
  forecastCsv,
  forecastPair,
  forecastRows,
  forecastSentence,
  formatPct,
  orderedSeries,
} from "./forecastData";

afterEach(cleanup);

// Synthetic forecasts in the file's shape (scripts/sfc_forecasts.py), not
// the Commission's figures
const SERIES = [
  { key: "unemployment_rate", label: "Unemployment rate", measure: "level" },
  { key: "gdp", label: "GDP", measure: "growth" },
];
const JANUARY = {
  label: "January 2026",
  outturn_year: "2025-26",
  url: "https://example.test/january",
  figures: { gdp: [1.5, 1.25, 1.0, null], unemployment_rate: [4.0, 4.25, 4.25, null] },
};
const DECEMBER = {
  label: "December 2026",
  outturn_year: null,
  url: "https://example.test/december",
  figures: { gdp: [null, 1.75, -0.25, 2.0], unemployment_rate: [null, 4.5, 4.25, 4.0] },
};
const BASE = {
  source: "Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts",
  table: "Headline economy forecasts",
  years: ["2025-26", "2026-27", "2027-28", "2028-29"],
  series: SERIES,
};
const BEFORE = { ...BASE, forecasts: [JANUARY], pending: "December 2026" };
const AFTER = { ...BASE, forecasts: [JANUARY, DECEMBER] };
const META = { forecast: { vintage: "OBR EFO October 2026" } };

describe("forecast data", () => {
  it("writes one decimal place with a true minus, and a dash for none", () => {
    expect(formatPct(1.25)).toBe("1.3%");
    expect(formatPct(-0.2853)).toBe("−0.3%");
    expect(formatPct(-0.04)).toBe("0.0%");
    expect(formatPct(null)).toBe("—");
  });

  it("compares the new forecast with the one before, or holds the one before until the new one comes", () => {
    expect(forecastPair(BEFORE)).toMatchObject({ earlier: { label: "January 2026" }, latest: null, pending: "December 2026" });
    expect(forecastPair(AFTER)).toMatchObject({ earlier: { label: "January 2026" }, latest: { label: "December 2026" }, pending: null });
    expect(forecastPair(null)).toEqual({ earlier: null, latest: null, pending: null });
  });

  it("puts the cards in a fixed order, prices and pay first", () => {
    expect(orderedSeries(AFTER).map((s) => s.key)).toEqual(["gdp", "unemployment_rate"]);
    // GDP is real GDP on the page, and employment is not drawn (María Juaristi, 4 December 2026)
    expect(orderedSeries(AFTER).find((s) => s.key === "gdp").label).toBe("Real GDP");
    const withJobs = { ...AFTER, series: [...AFTER.series, { key: "employment", label: "Employment", measure: "growth" }] };
    expect(orderedSeries(withJobs).map((s) => s.key)).toEqual(["gdp", "unemployment_rate"]);
    expect(CARD_ORDER.indexOf("cpi_inflation")).toBe(0);
  });

  it("aligns each forecast on the financial years and keeps a year either covers", () => {
    expect(forecastRows(AFTER, "gdp")).toEqual([
      { year: "2025-26", earlier: 1.5, latest: null },
      { year: "2026-27", earlier: 1.25, latest: 1.75 },
      { year: "2027-28", earlier: 1.0, latest: -0.25 },
      { year: "2028-29", earlier: null, latest: 2.0 },
    ]);
    expect(forecastRows(BEFORE, "gdp")).toHaveLength(3);
  });

  it("says the chosen year's figure in each forecast", () => {
    const gdp = SERIES[1];
    expect(forecastSentence(AFTER, gdp, "2027-28")).toBe(
      "GDP, 2027-28: −0.3% in the December 2026 forecast, against 1.0% in January 2026.",
    );
    expect(forecastSentence(AFTER, SERIES[0], "2027-28")).toBe(
      "Unemployment rate, 2027-28: 4.3% in the December 2026 forecast, the same as in January 2026.",
    );
    expect(forecastSentence(BEFORE, gdp, "2027-28")).toBe("GDP, 2027-28: 1.0% in the January 2026 forecast.");
    // Figures that only round alike are not "the same"
    const rounded = { ...AFTER, forecasts: [JANUARY, { ...DECEMBER, figures: { ...DECEMBER.figures, unemployment_rate: [null, 4.5, 4.29, 4.0] } }] };
    expect(forecastSentence(rounded, SERIES[0], "2027-28")).toBe(
      "Unemployment rate, 2027-28: 4.3% in the December 2026 forecast and in January 2026, each rounded to one decimal place.",
    );
    // A year outside the table falls back to the first both cover
    expect(forecastSentence(AFTER, gdp, "2035-36")).toContain("GDP, 2026-27");
  });

  it("downloads a column per forecast, to one decimal place, with the outturn year noted", () => {
    const lines = forecastCsv(AFTER, SERIES[1]).replace(/^﻿/, "").split("\r\n");
    expect(lines[0]).toBe("# GDP: Scottish Fiscal Commission forecasts");
    expect(lines[1]).toContain("Annual growth (%); financial years");
    expect(lines[2]).toBe("Financial year,January 2026 forecast (%),December 2026 forecast (%)");
    expect(lines[5]).toBe("2027-28,1.0,-0.3");
    expect(lines.some((l) => l.includes("2025-26 is outturn"))).toBe(true);
  });
});

describe("the Forecast changes panel", () => {
  it("draws a card per series with both forecasts, a key and a table", () => {
    render(<ForecastChangesPanel forecasts={AFTER} meta={META} yearLabel="2027-28" />);
    const panel = screen.getByTestId("forecast-changes");
    expect(within(panel).getByRole("heading", { name: /January 2026 and December 2026 forecasts/ })).toBeTruthy();
    expect(panel.textContent).toMatch(/Our figures use the OBR's October 2026 forecast( \(opens in a new tab\))?, not these\./);
    const gdp = screen.getByTestId("forecast-card-gdp");
    expect(gdp.textContent).toContain("GDP, 2027-28: −0.3% in the December 2026 forecast, against 1.0% in January 2026.");
    expect(within(gdp).getByText("January 2026 forecast")).toBeTruthy();
    expect(within(gdp).getByText("December 2026 forecast")).toBeTruthy();
    fireEvent.click(within(gdp).getByRole("radio", { name: "Show as table" }));
    // One choice for every card
    const tables = screen.getAllByTestId("forecast-table");
    expect(tables).toHaveLength(2);
    const header = within(tables[0]).getAllByRole("columnheader").map((th) => th.textContent);
    expect(header).toEqual(["Financial year", "January 2026 forecast", "December 2026 forecast"]);
    const row = within(tables[0]).getByRole("rowheader", { name: "2025-26" }).closest("tr");
    // GDP comes first: January's 2025-26 figure, none in December's
    expect(row.textContent).toBe("2025-261.5%—");
  });

  it("says the December forecast comes on the day while only January's is in", () => {
    render(<ForecastChangesPanel forecasts={BEFORE} meta={META} yearLabel="2027-28" />);
    const panel = screen.getByTestId("forecast-changes");
    expect(panel.textContent).toContain("Its December 2026 forecast, published with the Budget on 3 December, goes beside it.");
    expect(within(screen.getByTestId("forecast-card-gdp")).getByText("December 2026 forecast: added on 3 December")).toBeTruthy();
    expect(screen.queryByText("December 2026 forecast")).toBeNull();
  });

  it("downloads the Commission's figures without our results' provisional label or the policies selected", async () => {
    const files = [];
    const spy = vi.spyOn(URL, "createObjectURL").mockImplementation((blob) => {
      files.push(blob);
      return "blob:forecast";
    });
    try {
      render(
        <DownloadContext.Provider value={{ policies: "All 9 policies", provisional: "Pre-release template: placeholder figures" }}>
          <ForecastChangesPanel forecasts={AFTER} meta={META} yearLabel="2027-28" />
        </DownloadContext.Provider>,
      );
      const card = screen.getByTestId("forecast-card-gdp");
      fireEvent.click(within(card).getByRole("button", { name: /^Download chart/ }));
      fireEvent.click(within(card).getByRole("button", { name: /CSV/ }));
      await vi.waitFor(() => expect(files).toHaveLength(1));
      const text = await files[0].text();
      expect(text).toContain("GDP");
      expect(text).not.toMatch(/placeholder|All 9 policies/i);
    } finally {
      spy.mockRestore();
    }
  });

  it("says it is pending, never an empty chart, without the file", () => {
    render(<ForecastChangesPanel forecasts={null} meta={META} />);
    expect(screen.queryByTestId("forecast-card-gdp")).toBeNull();
    expect(screen.getByTestId("forecast-changes").textContent).toContain("economy forecasts");
  });
});

describe("the published file", () => {
  it("has a card for every series and a figure or none for every year", () => {
    for (const s of published.series.filter((s) => !NOT_SHOWN.includes(s.key))) expect(SERIES_INFO[s.key], s.key).toBeTruthy();
    for (const f of published.forecasts) {
      expect(Object.keys(f.figures).sort()).toEqual(published.series.map((s) => s.key).sort());
      for (const values of Object.values(f.figures)) {
        expect(values).toHaveLength(published.years.length);
        for (const v of values) expect(v === null || Number.isFinite(v)).toBe(true);
      }
    }
  });

  it("holds January 2026, and December 2026 beside it once published", () => {
    expect(published.forecasts[0].label).toBe("January 2026");
    // January alone: December still to come, or released without it (pending removed)
    if (published.forecasts.length === 1) expect([undefined, "December 2026"]).toContain(published.pending);
    else expect(published.forecasts.at(-1).label).toBe("December 2026");
  });
});

describe("the link to our own forecast", () => {
  it("goes to the file's address, else the OBR's October page for that forecast only", () => {
    expect(forecastHref({ vintage: "Another forecast", source_url: "https://example.test/forecast" })).toBe("https://example.test/forecast");
    expect(forecastHref({ vintage: "OBR EFO October 2026" })).toMatch(/obr\.uk/);
    expect(forecastHref(null)).toMatch(/obr\.uk/);
    expect(forecastHref({ vintage: "Another forecast" })).toBeNull();
  });
});
