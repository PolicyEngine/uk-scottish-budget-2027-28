import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// One colour template (docs/COLOURS.md), as on the Autumn Budget 2026
// dashboard (its src/colourGuard.test.js): colour literals live only in the
// tokens (app/globals.css's :root and @theme blocks) and their JS mirror
// (src/utils/chartTheme.js). Everything else takes a token: var(--c-...) in
// CSS, CHART_COLOURS or a catalogue measure's colour in JS. This guard
// reads with patterns, not a parser: hex values, rgb()/hsl() and, in CSS
// colour properties, named colours. A mask's colour is only its alpha, so
// mask declarations are allowed.

const ROOT = resolve(__dirname, "..");
const HEX = /(?:#|%23)(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g;
const COLOUR_FUNCTION = /\b(?:rgba?|hsla?|hwb|oklab|oklch)\(\s*[-\d.]/g;
const NAMED = /(?<![\w-])(?:white|black|red|green|blue|grey|gray|orange|yellow|purple|teal|navy|silver)(?![\w-])/;
const COLOUR_PROPERTY =
  /^(?:colou?r|background(?:-color)?|border(?:-[a-z-]+)?|outline(?:-color)?|box-shadow|text-shadow|fill|stroke|stop-color|caret-color|accent-color|text-decoration(?:-color)?|--[\w-]+)$/i;

/** Literal colours in a piece of text (a pure-digit #2616 is an issue number). */
function literals(text) {
  const found = [];
  for (const match of text.matchAll(HEX)) {
    const digits = match[0].replace(/^(#|%23)/, "");
    if (/^\d+$/.test(digits) && digits.length !== 3 && digits.length !== 6) continue;
    if (match.index > 0 && text[match.index - 1] === "&") continue;
    found.push(match[0]);
  }
  for (const match of text.matchAll(COLOUR_FUNCTION)) found.push(match[0]);
  return found;
}

/** Violations in a CSS file; in the token file, :root and @theme blocks may hold literals. */
export function scanCss(css, { tokensAllowed = false } = {}) {
  const out = [];
  const lines = css.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " ")).split("\n");
  let depth = 0;
  let tokenDepth = null;
  lines.forEach((line, index) => {
    const opens = (line.match(/\{/g) || []).length;
    const closes = (line.match(/\}/g) || []).length;
    if (tokenDepth === null && /(?:^|[\s,])(?::root|@theme)\b[^{]*\{/.test(line)) tokenDepth = depth;
    const inTokens = tokensAllowed && tokenDepth !== null;
    const declaration = line.match(/^\s*([\w-]+)\s*:\s*(.+)$/);
    if (!inTokens && declaration && !/^(?:-webkit-)?mask/.test(declaration[1])) {
      const [, property, value] = declaration;
      const found = literals(value);
      if (COLOUR_PROPERTY.test(property) && NAMED.test(value.replace(/url\([^)]*\)/g, ""))) found.push(value.match(NAMED)[0]);
      for (const f of found) out.push({ line: index + 1, found: f });
    }
    depth += opens - closes;
    if (tokenDepth !== null && depth <= tokenDepth) tokenDepth = null;
  });
  return out;
}

/** Violations in a JS/JSX file: colour literals in strings, and fill=/stroke= literals. */
export function scanJs(source) {
  const out = [];
  const lines = source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "))
    .split("\n")
    .map((line) => line.replace(/(^|[^:"'`])\/\/.*$/, "$1"));
  lines.forEach((line, index) => {
    for (const string of line.match(/"[^"]*"|'[^']*'|`[^`]*`/g) ?? []) {
      for (const f of literals(string)) out.push({ line: index + 1, found: f });
    }
    for (const attr of line.match(/\b(?:fill|stroke)="[^"]*"/g) ?? []) {
      // A value built in a template (fill="${colour}") takes a token there
      if (/\$\{/.test(attr)) continue;
      if (!/"(?:none|currentColor|transparent|inherit|url\([^)]*\))"/.test(attr)) out.push({ line: index + 1, found: attr });
    }
  });
  return out;
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "node_modules" ? [] : files(path);
    return [path];
  });
}

/** Every literal outside the token files, as "file:line found". */
export function findColourViolations(root) {
  const out = [];
  for (const path of [...files(join(root, "src")), ...files(join(root, "app"))]) {
    const rel = relative(root, path);
    if (rel === "src/utils/chartTheme.js" || rel === "src/colourGuard.test.js") continue;
    const text = readFileSync(path, "utf8");
    let found = [];
    if (path.endsWith(".css")) found = scanCss(text, { tokensAllowed: rel === "app/globals.css" });
    else if (/\.(js|jsx|mjs)$/.test(path)) found = scanJs(text);
    for (const f of found) out.push(`${rel}:${f.line} ${f.found}`);
  }
  return out;
}

describe("colour guard", () => {
  it("finds no colour literal outside the token files", () => {
    const violations = findColourViolations(ROOT);
    expect(violations, `Use a --c-* token (CSS) or CHART_COLOURS (JS); see docs/COLOURS.md:\n  ${violations.join("\n  ")}`).toEqual([]);
  });

  it("catches hex, rgb() and named colours in CSS, but not tokens or masks", () => {
    const css = [
      ":root { --c-gain: #319795; }",
      ".a { color: #fff; }",
      ".b { box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1); }",
      ".c { background: white; white-space: nowrap; }",
      ".d { color: var(--c-gain); border-color: transparent; fill: currentColor; }",
      ".e { mask-image: linear-gradient(black, transparent); }",
    ].join("\n");
    // One declaration a line, as the files are written
    const split = css.replace(/\{ /g, "{\n").replace(/; \}/g, ";\n}");
    expect(scanCss(split, { tokensAllowed: true }).map((v) => v.found)).toEqual(["#fff", "rgba(0", "white"]);
    expect(scanCss(split).map((v) => v.found)).toContain("#319795");
  });

  it("reads JS strings and JSX attributes, not comments or issue numbers", () => {
    const js = [
      'const a = "#D97706";',
      "// #fff in a comment",
      'const b = { label: "policyengine-uk #2616" };',
      'const c = <rect fill="#319795" />;',
      'const d = <path stroke="currentColor" fill="none" />;',
    ].join("\n");
    expect(scanJs(js).map((v) => v.line)).toEqual([1, 4, 4]);
  });
});
