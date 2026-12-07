// Draws the page's Open Graph and Twitter card image (src/lib/release.mjs
// OG_CARD: its file in public/assets and its line, for the published views),
// once a phase:
//   bun scripts/og-image.jsx
// As the Milburn review dashboard's scripts/og-image.jsx. Colours from the chart theme.
import { ImageResponse } from "next/og";
import { readFileSync, writeFileSync } from "node:fs";
import { OG_CARD } from "../src/lib/release.mjs";
import { CHART_COLOURS } from "../src/utils/chartTheme.js";
const C = CHART_COLOURS;
const logoPath = new URL("../public/assets/logos/policyengine-teal.png", import.meta.url);
const logoDataUri = `data:image/png;base64,${readFileSync(logoPath).toString("base64")}`;
const res = new ImageResponse(
  <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 80px", background: C.surface, borderTop: `24px solid ${C.gain}` }}>
    <div style={{ display: "flex", alignItems: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoDataUri} width={250} height={52} alt="PolicyEngine" />
    </div>
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 84, lineHeight: 1.1, color: C.ink }}>Scottish Budget 2027-28</div>
      <div style={{ display: "flex", marginTop: 28, fontSize: 34, lineHeight: 1.35, color: C.text }}>{OG_CARD.line}</div>
    </div>
  </div>,
  { width: 1200, height: 630 },
);
writeFileSync(new URL(`../public/assets/${OG_CARD.file}`, import.meta.url), Buffer.from(await res.arrayBuffer()));
