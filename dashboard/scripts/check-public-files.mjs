// Build-time guard on public/data: the JavaScript twin of
// scripts/check_public_data.py, with the same rules (both run on the cases
// in tests/fixtures/public_data_cases.json). It fails if a public file
// carries record identifiers or weights; a figure that breaks the
// survey-household floor (a value whose band, survey_households "<10",
// "10–29" or "30+", cannot reach its floor, from src/lib/disclosureFloors.json:
// one for decile and council tax band cells, one for Scotland-wide figures,
// and checkFile and checkFolder take others; a value with no band; an exact
// survey-household count; or something that is not a band; #22); area
// codes; a local directory path; a file other than JSON or CSV; or, in
// results.json, placeholder measures without the placeholder flag and notice; or, on a released
// build (NEXT_PUBLIC_RELEASE=1, src/lib/release.mjs), if results.json is
// anything but the final published file.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import FLOORS from "../src/lib/disclosureFloors.json" with { type: "json" };

// The floors, from the one file the pipeline and scripts/check_public_data.py
// read: disclosure_floor for decile and council tax band cells, headline_floor
// for Scotland-wide figures.
// The bands a figure's survey households are published in (an exact count
// never is), with the most a figure in each can rest on: a shown figure's
// band must reach its floor.
const BAND_MOST = new Map([
  ["<10", 9],
  ["10–29", 29],
  ["30+", Infinity],
]);
const FORBIDDEN = new Set(["household_id", "person_id", "benunit_id", "household_weight", "person_weight", "benunit_weight", "weight"]);
const AREA_CODE = /\b(S12|S14|S16|S01|E14|W07|N06)\d{6}\b/;
// A local directory where a path starts (as in check_public_data.py).
const LOCAL_PATH =
  /(?:^|[^\w.\-/])(?:~\/|\/Users\/|\/home\/|\/root\/|\/private\/|\/tmp\/|\/var\/folders\/|\/Volumes\/)|file:\/\/|\b[A-Za-z]:\\{1,2}[A-Za-z0-9]/;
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
const FIGURE_KEYS = ["n_records", "survey_households", "n_survey_households"];

/** [floor, value keys] for an item with these keys, or null if it is not a
 * figure from the microdata. */
function kind(keys, floors) {
  const has = (k) => keys.includes(k);
  if (HEADLINE_KEYS.some(has)) return [floors.headline_floor, HEADLINE_KEYS];
  if ([...VALUE_KEYS, ...FIGURE_KEYS].some(has)) return [floors.disclosure_floor, VALUE_KEYS];
  return null;
}

/** Problems with one figure; `get(key)` is null when a field is absent or
 * empty. */
function figure(get, keys, where, [floor, valueKeys]) {
  if (keys.includes("n_survey_households")) {
    return [`${where}.n_survey_households: an exact survey-household count (publish a band)`];
  }
  const band = get("survey_households");
  if (band !== null && !(typeof band === "string" && BAND_MOST.has(band))) {
    return [`${where}.survey_households: not a band`];
  }
  const shown = valueKeys.filter((k) => get(k) !== null);
  if (shown.length && band === null) return [`${where}.${shown[0]}: value with no survey-household band`];
  if (shown.length && BAND_MOST.get(band) < floor) {
    return [`${where}.${shown[0]}: value on a band under the floor of ${floor}`];
  }
  return [];
}

function walk(obj, where, problems, floors) {
  if (Array.isArray(obj)) return obj.forEach((v, i) => walk(v, `${where}[${i}]`, problems, floors));
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN.has(k.toLowerCase())) problems.push(`${where}.${k}: identifier or weight`);
      walk(v, `${where}.${k}`, problems, floors);
    }
    const keys = Object.keys(obj);
    const k = kind(keys, floors);
    if (k) problems.push(...figure((key) => obj[key] ?? null, keys, where, k));
  }
}

/** Rows of a CSV file as objects, with quoted fields. Blank lines are
 * skipped, as Python's csv module skips them. */
function parseCsv(text) {
  const lines = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      lines.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    lines.push(row);
  }
  const [fields = [], ...rest] = lines.filter((r) => r.length > 1 || r[0] !== "");
  return { fields, rows: rest.map((r) => Object.fromEntries(fields.map((f, j) => [f, r[j] ?? ""]))) };
}

function files(root) {
  return readdirSync(root)
    .sort()
    .flatMap((name) => {
      const p = join(root, name);
      return statSync(p).isDirectory() ? files(p) : [p];
    });
}

/** Problems in one public file, against `floors` (disclosure_floor and
 * headline_floor; the floors file's when not given). */
export function checkFile(file, floors = FLOORS) {
  const problems = [];
  const text = readFileSync(file, "utf8");
  if (AREA_CODE.test(text)) problems.push(`${file}: area codes present`);
  if (LOCAL_PATH.test(text)) problems.push(`${file}: a local directory path`);
  if (file.endsWith(".json")) {
    const data = JSON.parse(text);
    walk(data, file, problems, floors);
    if (file.endsWith("results.json")) {
      const anyPlaceholder = (data.measures ?? []).some((m) => m.placeholder);
      if (anyPlaceholder && !(data.meta?.placeholder && /placeholder/i.test(data.meta?.notice ?? ""))) {
        problems.push(`${file}: placeholder measures without the placeholder flag and notice`);
      }
      if (process.env.NEXT_PUBLIC_RELEASE === "1" && (data.meta?.placeholder || anyPlaceholder || data.meta?.status !== "published")) {
        problems.push(`${file}: a released build needs the final results (status "${data.meta?.status}", placeholder ${Boolean(data.meta?.placeholder || anyPlaceholder)})`);
      }
    }
  } else if (file.endsWith(".csv")) {
    const { fields, rows } = parseCsv(text);
    for (const f of fields) if (FORBIDDEN.has(f.toLowerCase())) problems.push(`${file}: column ${f}`);
    const k = kind(fields, floors);
    if (k) {
      rows.forEach((row, i) => {
        const get = (key) => (row[key] === undefined || row[key] === "" ? null : row[key]);
        problems.push(...figure(get, fields, `${file} row ${i}`, k));
      });
    }
  } else {
    problems.push(`${file}: only .json and .csv are allowed`);
  }
  return problems;
}

export function checkFolder(root, floors = FLOORS) {
  return files(root)
    .filter((p) => !p.endsWith(".gitkeep"))
    .flatMap((p) => [
      ...checkFile(p, floors),
      ...withheldValueProblems(p),
      ...identifierKeyProblems(p),
      ...releaseResultsProblems(p),
      ...releaseForecastProblems(p),
      ...releaseOutlookProblems(p),
    ]);
}

// A survey record's identifier under any prefix (source_household_id,
// donor_person_id): FORBIDDEN names the bare keys only
const ID_KEY = /(^|_)(household|person|benunit)_id$/i;

/** Keys that name a survey record's identifier, in a JSON file's objects or a CSV's header. */
export function identifierKeyProblems(file) {
  const problems = [];
  const check = (key, where) => {
    if (ID_KEY.test(key) && !FORBIDDEN.has(key.toLowerCase())) problems.push(`${where}.${key}: identifier`);
  };
  if (file.endsWith(".json")) {
    const visit = (obj, where) => {
      if (Array.isArray(obj)) return obj.forEach((v, i) => visit(v, `${where}[${i}]`));
      if (!obj || typeof obj !== "object") return;
      for (const [k, v] of Object.entries(obj)) {
        check(k, where);
        visit(v, `${where}.${k}`);
      }
    };
    visit(JSON.parse(readFileSync(file, "utf8")), file);
  } else if (file.endsWith(".csv")) {
    const header = readFileSync(file, "utf8").replace(/^\ufeff/, "").split(/\r?\n/).find((line) => line && !line.startsWith("#")) ?? "";
    for (const key of header.split(",")) check(key.trim().replace(/^"|"$/g, ""), file);
  }
  return problems;
}

/**
 * On a released build, results.json's rows must be final too, not only its
 * envelope: no measure still placeholder (flag or status), pending or not
 * yet run, no provisional measure carrying figures, and the package tables
 * filled wherever a measure has figures (a final combine run without the
 * package would publish them empty).
 */
export function releaseResultsProblems(file, release = process.env.NEXT_PUBLIC_RELEASE === "1") {
  if (!release || !file.endsWith("results.json")) return [];
  const data = JSON.parse(readFileSync(file, "utf8"));
  const problems = [];
  for (const m of data.measures ?? []) {
    if (m.placeholder || ["placeholder", "pending", "not_yet_run"].includes(m.status)) {
      problems.push(`${file}: measure ${m.id} is ${m.status}${m.placeholder ? " (placeholder)" : ""} in a released build`);
    }
    if (m.status === "provisional" && Array.isArray(m.budgetary_impact)) {
      problems.push(`${file}: measure ${m.id} is provisional but carries figures in a released build`);
    }
  }
  const scored = (data.measures ?? []).some((m) => Array.isArray(m.budgetary_impact) && m.status === "published");
  if (scored) {
    for (const table of ["winners_losers", "poverty", "council_tax_bands", "scotland_vs_rest_of_uk"]) {
      if (!(data[table] ?? []).length) problems.push(`${file}: ${table} is empty: run the package before the final combine`);
    }
  }
  return problems;
}

/**
 * A withheld item (a `withheld` reason) must carry no figure: a page that
 * trusted the reason alone could still draw the value. In every JSON file;
 * the Python twin (scripts/check_public_data.py) has the same rule.
 */
export function withheldValueProblems(file) {
  if (!file.endsWith(".json")) return [];
  const problems = [];
  const keys = [...VALUE_KEYS, ...HEADLINE_KEYS];
  const visit = (obj, where) => {
    if (Array.isArray(obj)) return obj.forEach((v, i) => visit(v, `${where}[${i}]`));
    if (!obj || typeof obj !== "object") return;
    if (obj.withheld) {
      const shown = keys.filter((k) => obj[k] !== null && obj[k] !== undefined);
      if (shown.length) problems.push(`${where}.${shown[0]}: withheld, yet it carries a figure`);
    }
    for (const [k, v] of Object.entries(obj)) visit(v, `${where}.${k}`);
  };
  visit(JSON.parse(readFileSync(file, "utf8")), file);
  return problems;
}

/**
 * On a released build, the current-law outlook (outlook.json) must be a
 * real run's file on the same forecast as results.json: refused if it is
 * marked placeholder, synthetic or illustrative, or names no forecast or
 * another one (docs/RUNBOOK.md, Current-law outlook).
 */
export function releaseOutlookProblems(file, release = process.env.NEXT_PUBLIC_RELEASE === "1") {
  if (!release || !file.endsWith("outlook.json")) return [];
  const meta = JSON.parse(readFileSync(file, "utf8")).meta ?? {};
  const problems = [];
  const words = `${meta.status ?? ""} ${meta.notice ?? ""}`;
  if (meta.placeholder || /placeholder|synthetic|illustrative|\btest\b/i.test(words)) {
    problems.push(`${file}: a released build needs the outlook from a real run, not a placeholder or synthetic file`);
  }
  // results.json beside it, if there is one
  let ours;
  try {
    ours = JSON.parse(readFileSync(join(file, "..", "results.json"), "utf8")).meta?.forecast?.vintage;
  } catch {
    ours = undefined;
  }
  if (!meta.forecast?.vintage) problems.push(`${file}: a released build needs the outlook's forecast (meta.forecast)`);
  else if (ours && meta.forecast.vintage !== ours) {
    problems.push(`${file}: the outlook is on the ${meta.forecast.vintage} forecast, results.json on the ${ours} one`);
  }
  return problems;
}

/**
 * On a released build (NEXT_PUBLIC_RELEASE=1), the Scottish Fiscal
 * Commission's forecasts file must hold its new forecast: one still
 * `pending` would leave Forecast changes saying the forecast is yet to come
 * (scripts/sfc_forecasts.py fills it on the day; docs/RUNBOOK.md).
 */
export function releaseForecastProblems(file, release = process.env.NEXT_PUBLIC_RELEASE === "1") {
  if (!release || !file.endsWith("sfc_forecasts.json")) return [];
  const data = JSON.parse(readFileSync(file, "utf8"));
  if (!data.pending) return [];
  return [
    `${file}: a released build needs the Commission's ${data.pending} forecast (run scripts/sfc_forecasts.py, or remove "pending" to release without it)`,
  ];
}

/**
 * NEXT_PUBLIC_RELEASE as `next build` will see it: the environment first,
 * else the first of the env files Next loads for a production build that
 * sets it (.env.production.local, .env.local, .env.production, .env), so
 * the guard and the build agree however the flag is set.
 */
export function releaseFlagFromEnvFiles(dir) {
  for (const name of [".env.production.local", ".env.local", ".env.production", ".env"]) {
    let text;
    try {
      text = readFileSync(join(dir, name), "utf8");
    } catch {
      continue;
    }
    const match = text.match(/^\s*(?:export\s+)?NEXT_PUBLIC_RELEASE\s*=\s*["']?([^"'\r\n#]*)["']?/m);
    if (match) return match[1].trim();
  }
  return undefined;
}

// Run as a script (bun scripts/check-public-files.mjs), not imported by a test.
const here = import.meta.url.startsWith("file:") ? fileURLToPath(import.meta.url) : null;
if (here && process.argv[1] && resolve(process.argv[1]) === here) {
  if (process.env.NEXT_PUBLIC_RELEASE === undefined) {
    const fromFiles = releaseFlagFromEnvFiles(fileURLToPath(new URL("../", import.meta.url)));
    if (fromFiles !== undefined) process.env.NEXT_PUBLIC_RELEASE = fromFiles;
  }
  const problems = checkFolder(fileURLToPath(new URL("../public/data/", import.meta.url)));
  for (const p of problems) console.error(p);
  console.log(`${problems.length} problem(s) in public/data`);
  process.exit(problems.length ? 1 : 0);
}
