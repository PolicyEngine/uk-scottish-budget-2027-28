// The release switch: one build-time flag for everything that keeps the
// page private before the Budget. A build is released only with
// NEXT_PUBLIC_RELEASE=1, set on 3 December after the reviewer's go-ahead
// (docs/RUNBOOK.md, "On the day", step 6). Released, the page drops the banner, the robots
// noindex meta, the X-Robots-Tag header and the pre-release title together;
// otherwise all four stay. A drill build (NEXT_PUBLIC_MOCK) is never
// released, so setting both fails the build, and check-public-files.mjs
// refuses a released build whose results.json isn't the published file.
// Open Graph, Twitter and canonical tags are still to add before release.

export function isReleased(
  release = process.env.NEXT_PUBLIC_RELEASE,
  mock = process.env.NEXT_PUBLIC_MOCK,
) {
  const released = release === "1";
  if (released && mock && mock !== "0") {
    throw new Error(
      "NEXT_PUBLIC_RELEASE and NEXT_PUBLIC_MOCK are both set: a drill build is never released.",
    );
  }
  return released;
}

export const PRE_RELEASE_METADATA = {
  title: "Scottish Budget 2027-28 (pre-release template) | PolicyEngine",
  description:
    "Pre-release template of the PolicyEngine dashboard for the Scottish Budget 2027-28. All figures are placeholders.",
  robots: { index: false, follow: false, nocache: true },
};

export const RELEASED_METADATA = {
  title: "Scottish Budget 2027-28 | PolicyEngine",
  description:
    "PolicyEngine's estimates of the measures in the Scottish Budget 2027-28: costs, effects on households by income and age, and Scottish income tax beside the rest of the UK's.",
};

export function siteMetadata(released = isReleased()) {
  return released ? RELEASED_METADATA : PRE_RELEASE_METADATA;
}

export function robotsHeaders(released = isReleased()) {
  return released
    ? []
    : [
        {
          source: "/:path*",
          headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
        },
      ];
}
