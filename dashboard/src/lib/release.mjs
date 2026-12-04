// The release switch: one build-time flag for everything that keeps the
// page private before the Budget. A build is released only with
// NEXT_PUBLIC_RELEASE=1, set on 3 December after the go-ahead
// (docs/RUNBOOK.md, "On the day", step 6). Released, the page drops the banner, the robots
// noindex meta, the X-Robots-Tag header and the pre-release title together;
// otherwise all four stay. A drill build (NEXT_PUBLIC_MOCK) is never
// released, so setting both fails the build, and check-public-files.mjs
// refuses a released build whose results.json isn't the published file.
// A released page also says where it lives (canonical) and what a link
// preview shows (Open Graph and Twitter), from its title and description.
// The card image is drawn by scripts/og-image.jsx and given in full under the
// base path. The description and the card say what the published views show
// (publishedViews.json), so both follow the setting.
import basePathConfig from "./basePath.json" with { type: "json" };
import { POPULATION_PUBLISHED } from "./publishedViews.mjs";

// www.policyengine.org, where the app's zone route serves this page: the
// bare policyengine.org redirects there (307), and the site's sitemap and
// the other zones' canonicals (the Milburn review's) use it.
export const SITE_URL = "https://www.policyengine.org";
// The page's one address, whichever host serves it.
export const CANONICAL_URL = `${SITE_URL}${basePathConfig.basePath}`;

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

const RELEASED_TITLE = "Scottish Budget 2027-28 | PolicyEngine";
const RELEASED_DESCRIPTION = POPULATION_PUBLISHED
  ? "PolicyEngine's estimates of the measures in the Scottish Budget 2027-28: costs, effects on households by income and age, and who is better off in Scotland than under the rest of the UK's rules."
  : "PolicyEngine's household calculator for the Scottish Budget 2027-28, with example households; the Budget's policies; and the Scottish Fiscal Commission's economy forecasts.";

// The link preview's card, 1200 by 630: its name in public/assets, and its
// one line (scripts/og-image.jsx).
export const OG_CARD = POPULATION_PUBLISHED
  ? {
      file: "scottish-budget-2027-28-og.png",
      line: "Costs of the measures, effects on households by income and age, and who is better off in Scotland than in the rest of the UK",
    }
  : {
      file: "scottish-budget-2027-28-og-phase-1.png",
      line: "Household calculator, the Budget's policies and the Scottish Fiscal Commission's economy forecasts",
    };
export const OG_IMAGE = {
  url: `${CANONICAL_URL}/assets/${OG_CARD.file}`,
  width: 1200,
  height: 630,
  alt: "Scottish Budget 2027-28. PolicyEngine UK",
};

export const RELEASED_METADATA = {
  title: RELEASED_TITLE,
  description: RELEASED_DESCRIPTION,
  alternates: { canonical: CANONICAL_URL },
  openGraph: {
    type: "website",
    siteName: "PolicyEngine",
    locale: "en_GB",
    url: CANONICAL_URL,
    title: RELEASED_TITLE,
    description: RELEASED_DESCRIPTION,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: RELEASED_TITLE,
    description: RELEASED_DESCRIPTION,
    images: [OG_IMAGE],
  },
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
