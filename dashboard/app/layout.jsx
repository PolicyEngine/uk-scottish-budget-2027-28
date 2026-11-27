import { PolicyEngineShell } from "@policyengine/ui-kit/layout";
import "@policyengine/ui-kit/styles.css";
import localFont from "next/font/local";
import PreReleaseBanner from "../src/components/PreReleaseBanner";
import { siteMetadata } from "../src/lib/release.mjs";
import SiteFooter from "../src/components/SiteFooter";
import { SITE_HEADER_STYLES, SITE_NAV_ITEMS } from "../src/utils/siteNav";

import "./globals.css";
// The PolicyEngine tokens (--pe-color-* and the rest), bundled with the
// page, as on the Autumn Budget 2026 dashboard.
import "@policyengine/ui-kit/legacy/tokens.css";
import "./fonts.css";
import "./siteHeader.css";

// Inter, committed with the page (fonts/: the variable face, Latin subset;
// SIL Open Font License in fonts/OFL.txt), so no font is fetched from a
// third party.
const inter = localFont({
  src: "./fonts/inter-latin-variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-inter",
  adjustFontFallback: "Arial",
});

// Pre-release title and robots noindex until the release switch
// (src/lib/release.mjs) is set at G4 on the day.
export const metadata = siteMetadata();

export const viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en-GB" className={inter.variable}>
      <body>
        <PreReleaseBanner />
        <PolicyEngineShell
          country="uk"
          showFooter={false}
          headerProps={{ navItems: SITE_NAV_ITEMS, styles: SITE_HEADER_STYLES }}
        >
          {children}
          <SiteFooter />
        </PolicyEngineShell>
      </body>
    </html>
  );
}
