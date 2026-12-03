// Draws public/assets/scottish-budget-2027-28-og.png, the page's Open Graph
// and Twitter card image (src/lib/release.mjs), once:
//   bun scripts/og-image.jsx public/assets/scottish-budget-2027-28-og.png
// As the Milburn review dashboard's scripts/og-image.jsx. Colours from the chart theme.
import { ImageResponse } from "next/og";
import { writeFileSync } from "node:fs";
import { CHART_COLOURS } from "../src/utils/chartTheme.js";
const C = CHART_COLOURS;
const res = new ImageResponse(
  <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 80px", background: C.surface, borderTop: `24px solid ${C.gain}` }}>
    <div style={{ display: "flex", fontSize: 36, color: C.gainText }}>PolicyEngine UK</div>
    <div style={{ display: "flex", flexDirection: "column" }}>
      <div style={{ display: "flex", fontSize: 84, lineHeight: 1.1, color: C.ink }}>Scottish Budget 2027-28</div>
      <div style={{ display: "flex", marginTop: 28, fontSize: 34, lineHeight: 1.35, color: C.text }}>Costs of the measures, effects on households by income and age, and Scottish income tax beside the rest of the UK</div>
    </div>
  </div>,
  { width: 1200, height: 630 },
);
writeFileSync(process.argv[2], Buffer.from(await res.arrayBuffer()));
