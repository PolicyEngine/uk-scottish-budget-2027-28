// Build-time check of the household calculator's address, as the Autumn
// Budget 2026 dashboard's scripts/household-api-env.mjs.
// NEXT_PUBLIC_HOUSEHOLD_API_URL is baked into the page when it is built
// (src/components/household/householdApi.js): the service's URL followed
// by /api/household-impact, with no trailing slash. A value in any other
// form fails the build. A Vercel production build fails without one, so a
// deploy never ships the form as a preview by accident; set
// HOUSEHOLD_CALCULATOR=off, with no address, to ship it so on purpose (and
// to take the form down: docs/HOUSEHOLD_API.md). A production build also
// refuses an address on this computer, which every visitor would fail to
// reach, and one carrying a user name or password, which the page would
// publish.
import { fileURLToPath } from "node:url";

const ROUTE = "/api/household-impact";

/** The problems with the build's environment, empty when it may build. */
export function householdApiEnvProblems(env) {
  const url = (env.NEXT_PUBLIC_HOUSEHOLD_API_URL ?? "").trim();
  if (!url) {
    if (env.VERCEL_ENV === "production" && env.HOUSEHOLD_CALCULATOR !== "off") {
      return [
        "NEXT_PUBLIC_HOUSEHOLD_API_URL is not set for this production build: set it to the household API's URL followed by " +
          `${ROUTE}, or set HOUSEHOLD_CALCULATOR=off to ship the form as a preview.`,
      ];
    }
    return [];
  }
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return ["NEXT_PUBLIC_HOUSEHOLD_API_URL is not a URL"];
  }
  const problems = [];
  const production = env.VERCEL_ENV === "production";
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) || parsed.hostname.endsWith(".localhost");
  if (env.HOUSEHOLD_CALCULATOR === "off") {
    problems.push("HOUSEHOLD_CALCULATOR=off, but NEXT_PUBLIC_HOUSEHOLD_API_URL is set: unset it to ship the form as a preview");
  }
  if (parsed.username || parsed.password) {
    problems.push("NEXT_PUBLIC_HOUSEHOLD_API_URL must not carry a user name or password: the page publishes it");
  }
  if (production && local) {
    problems.push("NEXT_PUBLIC_HOUSEHOLD_API_URL points at this computer: a production build needs the deployed service's address");
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && local)) {
    problems.push("NEXT_PUBLIC_HOUSEHOLD_API_URL must use https (http only for localhost)");
  }
  if (!parsed.pathname.endsWith(ROUTE) || url.endsWith("/") || parsed.search || parsed.hash) {
    problems.push(`NEXT_PUBLIC_HOUSEHOLD_API_URL must end with ${ROUTE}, with no trailing slash or query`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = householdApiEnvProblems(process.env);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exit(1);
}
