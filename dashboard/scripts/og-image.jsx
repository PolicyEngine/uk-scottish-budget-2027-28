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
// Satori places a word by the sum of its letters' own widths but draws it with
// the font's kerning, so a kerned word ("Scottish", "effects", "off") comes out
// narrower than its slot and leaves a wide space after it. Drawing each letter
// on its own puts every letter where the layout put it. Words sit one Geist
// space (0.25 em) apart and wrap as whole words.
function EvenText({ text, style }) {
  return (
    <div style={{ display: "flex", flexWrap: "wrap", columnGap: style.fontSize * 0.25, ...style }}>
      {text.split(" ").map((word, i) => (
        <div key={i} style={{ display: "flex" }}>
          {Array.from(word, (letter, j) => <span key={j}>{letter}</span>)}
        </div>
      ))}
    </div>
  );
}
const logoPath = new URL("../public/assets/logos/policyengine-teal.png", import.meta.url);
const logoDataUri = `data:image/png;base64,${readFileSync(logoPath).toString("base64")}`;
const res = new ImageResponse(
  <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "72px 80px", background: C.surface, borderTop: `24px solid ${C.gain}` }}>
    <div style={{ display: "flex", alignItems: "center" }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logoDataUri} width={250} height={52} alt="PolicyEngine" />
    </div>
    <div style={{ display: "flex", flexDirection: "column" }}>
      <EvenText text="Scottish Budget 2027-28" style={{ fontSize: 84, lineHeight: 1.1, color: C.ink }} />
      <EvenText text={OG_CARD.line} style={{ marginTop: 28, fontSize: 34, lineHeight: 1.35, color: C.text }} />
    </div>
  </div>,
  { width: 1200, height: 630 },
);
writeFileSync(new URL(`../public/assets/${OG_CARD.file}`, import.meta.url), Buffer.from(await res.arrayBuffer()));
