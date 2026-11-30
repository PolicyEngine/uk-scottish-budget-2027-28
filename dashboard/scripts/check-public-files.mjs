// Build-time guard on public/data (the JavaScript twin of
// scripts/check_public_data.py). Fails the build if a public file carries
// record identifiers or weights; a value resting on too few survey
// households (n_survey_households: 10 for a decile or band cell, 3 for a
// Scotland-wide figure; n_records counts Microcosm rows, several to a
// survey household, #22), a value with no such count, or a count below its
// floor; or area codes; or if results.json is a placeholder file without
// its placeholder flag and notice.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const FLOOR = 10; // decile and council tax band cells
const HEADLINE_FLOOR = 3; // Scotland-wide figures
const FORBIDDEN = new Set(["household_id", "person_id", "benunit_id", "household_weight", "person_weight", "benunit_weight", "weight"]);
const AREA_CODE = /\b(S12|S14|S16|S01|E14|W07|N06)\d{6}\b/;
const VALUE_KEYS = ["avg_change_gbp", "pct_change", "value"];
const HEADLINE_KEYS = [
  "value_bn",
  "gain_share",
  "lose_share",
  "baseline_rate",
  "reform_rate",
  "change_count",
  "share_paying_less",
  "share_paying_more",
  "taxpayers",
];
const dir = new URL("../public/data/", import.meta.url).pathname;
const problems = [];

function walk(obj, where) {
  if (Array.isArray(obj)) return obj.forEach((v, i) => walk(v, `${where}[${i}]`));
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN.has(k.toLowerCase())) problems.push(`${where}.${k}: identifier or weight`);
      walk(v, `${where}.${k}`);
    }
    const headline = HEADLINE_KEYS.some((k) => k in obj);
    if (headline || "n_records" in obj || "n_survey_households" in obj) {
      const [floor, keys] = headline ? [HEADLINE_FLOOR, HEADLINE_KEYS] : [FLOOR, VALUE_KEYS];
      const n = Number.isInteger(obj.n_survey_households) ? obj.n_survey_households : null;
      const shown = keys.filter((k) => obj[k] !== null && obj[k] !== undefined);
      if (shown.length && n === null) problems.push(`${where}.${shown[0]}: value with no survey-household count`);
      else if (n !== null && n < floor)
        problems.push(
          shown.length
            ? `${where}.${shown[0]}: value resting on ${n} survey households, under the floor of ${floor}`
            : `${where}.n_survey_households: a count under the floor of ${floor}`,
        );
    }
  }
}

function files(root) {
  return readdirSync(root).flatMap((name) => {
    const p = join(root, name);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

for (const file of files(dir)) {
  const text = readFileSync(file, "utf8");
  if (AREA_CODE.test(text)) problems.push(`${file}: area codes present`);
  if (file.endsWith(".json")) {
    const data = JSON.parse(text);
    walk(data, file);
    if (file.endsWith("results.json")) {
      const anyPlaceholder = (data.measures ?? []).some((m) => m.placeholder);
      if (anyPlaceholder && !(data.meta?.placeholder && /placeholder/i.test(data.meta?.notice ?? ""))) {
        problems.push(`${file}: placeholder measures without the placeholder flag and notice`);
      }
    }
  } else if (!file.endsWith(".csv") && !file.endsWith(".gitkeep")) {
    problems.push(`${file}: only .json and .csv are allowed`);
  }
}

for (const p of problems) console.error(p);
console.log(`${problems.length} problem(s) in public/data`);
process.exit(problems.length ? 1 : 0);
