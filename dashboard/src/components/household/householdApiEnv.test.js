import { describe, expect, it } from "vitest";
import { householdApiEnvProblems } from "../../../scripts/household-api-env.mjs";

const URL = "https://scottish-budget-api-2027-abc123-ew.a.run.app/api/household-impact";

describe("the build's household calculator address", () => {
  it("builds without one outside Vercel's production, as a preview", () => {
    expect(householdApiEnvProblems({})).toEqual([]);
    expect(householdApiEnvProblems({ VERCEL_ENV: "preview" })).toEqual([]);
  });

  it("refuses a production build without one, unless switched off on purpose", () => {
    expect(householdApiEnvProblems({ VERCEL_ENV: "production" })).toHaveLength(1);
    expect(householdApiEnvProblems({ VERCEL_ENV: "production", HOUSEHOLD_CALCULATOR: "off" })).toEqual([]);
    expect(householdApiEnvProblems({ VERCEL_ENV: "production", NEXT_PUBLIC_HOUSEHOLD_API_URL: URL })).toEqual([]);
  });

  it("takes the route's full address, https or a local one", () => {
    expect(householdApiEnvProblems({ NEXT_PUBLIC_HOUSEHOLD_API_URL: "http://localhost:8010/api/household-impact" })).toEqual([]);
    for (const wrong of [
      "https://example.run.app",
      `${URL}/`,
      `${URL}?x=1`,
      "http://example.run.app/api/household-impact",
      "not a url",
    ]) {
      expect(householdApiEnvProblems({ NEXT_PUBLIC_HOUSEHOLD_API_URL: wrong })).not.toEqual([]);
    }
  });

  it("refuses, in production, an address visitors could not reach or the page should not publish", () => {
    for (const local of [
      "http://localhost:8010/api/household-impact",
      "http://127.0.0.1:8010/api/household-impact",
      "https://localhost/api/household-impact",
    ]) {
      expect(householdApiEnvProblems({ VERCEL_ENV: "production", NEXT_PUBLIC_HOUSEHOLD_API_URL: local }), local).not.toEqual([]);
    }
    const withPassword = URL.replace("https://", "https://user:secret@");
    expect(householdApiEnvProblems({ NEXT_PUBLIC_HOUSEHOLD_API_URL: withPassword })).not.toEqual([]);
    // Off means no form: an address alongside it is a mistake
    expect(householdApiEnvProblems({ VERCEL_ENV: "production", HOUSEHOLD_CALCULATOR: "off", NEXT_PUBLIC_HOUSEHOLD_API_URL: URL })).not.toEqual([]);
  });
});
