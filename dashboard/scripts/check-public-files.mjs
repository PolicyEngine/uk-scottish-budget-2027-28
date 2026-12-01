// Build-time guard on public/data: the JavaScript twin of
// scripts/check_public_data.py, with the same rules (both run on the cases
// in tests/fixtures/public_data_cases.json). It fails if a public file
// carries record identifiers or weights; a figure that breaks the
// survey-household floor (a value whose band, survey_households "<10",
// "10–29" or "30+", cannot reach its floor, from src/lib/disclosureFloors.json:
// one for decile and council tax band cells, one for Scotland-wide figures,
// and checkFile and checkFolder take others; a value with no band; an exact
// survey-household count; or something that is not a band; #22); an area
// code (ONS: E, K, L, M, N, S or W and eight digits, in either case) other
// than the 32 councils of the reviewed reference-geography file
// (src/lib/scottishCouncils.json), one of those anywhere but in a figure's
// council_code, or a council's name anywhere but in council_name; a council
// row (one with council_code or council_name) that is not a cell: only the
// council row fields, a measure_id that is not the package's, one of the 32
// codes with its own name, and a value with a band that reaches the cell floor
// or withheld with a reason and no value; a local directory path; a file that
// is not valid JSON (NaN and Infinity included) or CSV, or a CSV row with more
// cells than columns; or, in results.json, placeholder measures without the
// placeholder flag and notice.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import FLOORS from "../src/lib/disclosureFloors.json" with { type: "json" };
import COUNCIL_LIST from "../src/lib/scottishCouncils.json" with { type: "json" };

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
const FORBIDDEN = new Set([
  "household_id",
  "source_household_id",
  "survey_household",
  "survey_household_id",
  "person_id",
  "benunit_id",
  "household_weight",
  "person_weight",
  "benunit_weight",
  "weight",
]);
// Any ONS area code, in either case: the country's letter (K for the UK and
// Great Britain, L and M for the Channel Islands and the Isle of Man) and eight
// digits, not inside a longer run of letters and digits (an underscore or an
// accent beside it does not hide it). ASCII classes, as in the Python twin.
const AREA_CODE = /(?<![A-Za-z0-9])[EKLMNSWeklmnsw][0-9]{8}(?![A-Za-z0-9])/g;
// The only area codes a public file may carry: Scotland's 32 councils, and
// only in a figure's council_code.
const COUNCIL_NAMES = new Map(COUNCIL_LIST.councils.map((c) => [c.code, c.name]));
const COUNCIL_CODES = new Set(COUNCIL_NAMES.keys());
const NAME_SET = new Set(COUNCIL_NAMES.values());
const COUNCIL_KEY = "council_code";
const NAME_KEY = "council_name";
// A row with either key is a council row, and holds these fields only.
const COUNCIL_FIELDS = new Set([
  "measure_id",
  "year",
  COUNCIL_KEY,
  NAME_KEY,
  "avg_change_gbp",
  "pct_change",
  "survey_households",
  "withheld",
]);
const NAME_OUTSIDE = `a council name outside ${NAME_KEY}`;
const isCouncilName = (text) => NAME_SET.has(String(text));
const OUTSIDE = `a council code outside ${COUNCIL_KEY}`;
// Beside the measures' rows, the package's council rows would give back a
// withheld one by subtraction.
const PACKAGE_ROW = "a council row for the package";
const isPackage = (measureId) => String(measureId ?? "").trim().toLowerCase() === "package";
const hasCouncilCode = (text) => (String(text).match(AREA_CODE) ?? []).some((code) => COUNCIL_CODES.has(code));

/** Every key and string in parsed JSON: an escape in the file (such as
 * \u0053) cannot hide an area code from these. */
function* strings(obj) {
  if (Array.isArray(obj)) for (const v of obj) yield* strings(v);
  else if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      yield k;
      yield* strings(v);
    }
  } else if (typeof obj === "string") yield obj;
}
// A local directory where a path starts (as in check_public_data.py).
const LOCAL_PATH =
  /(?:^|[^\w.\-/])(?:~\/|\/Users\/|\/home\/|\/root\/|\/private\/|\/tmp\/|\/var\/folders\/|\/Volumes\/)|file:\/\/|\b[A-Za-z]:\\{1,2}[A-Za-z0-9]/;
// A count of households written in any text (as in check_public_data.py):
// survey households are published only as bands, prose included.
const NUMBER_WORDS =
  "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty";
const HOUSEHOLD_COUNT = new RegExp(`(?<!fewer than )\\b(?:\\d[\\d,]*|${NUMBER_WORDS})\\s+(?:survey[\\s-]+)?households?\\b`, "i");
const COUNT_IN_TEXT = "a count of households in text (publish a band)";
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
// A council row is a cell whatever else it carries: any value on it needs a
// band that reaches the cell floor.
const COUNCIL_VALUE_KEYS = [...VALUE_KEYS, ...HEADLINE_KEYS];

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

/** Problems with one council row: it must be a cell on one of the 32 codes,
 * shown with a band or withheld with a reason, and not the package's. `get(key)`
 * is null when a field is absent or empty (as in check_public_data.py). */
function councilRow(get, keys, where, floors) {
  const problems = figure(get, keys, where, [floors.disclosure_floor, COUNCIL_VALUE_KEYS]);
  const code = get(COUNCIL_KEY);
  const name = get(NAME_KEY);
  if (!COUNCIL_CODES.has(code)) problems.push(`${where}.${COUNCIL_KEY}: not one of the 32 council codes`);
  else if (name !== null && name !== COUNCIL_NAMES.get(code)) problems.push(`${where}.${NAME_KEY}: not the name of its code`);
  if (!String(get("measure_id") ?? "").trim()) problems.push(`${where}: council row without a measure_id`);
  const shown = COUNCIL_VALUE_KEYS.filter((k) => get(k) !== null);
  const reason = get("withheld");
  if (reason !== null) {
    if (!(typeof reason === "string" && reason.trim())) problems.push(`${where}.withheld: not a reason`);
    if (get("survey_households") !== null) {
      problems.push(`${where}.survey_households: a band on a withheld council row`);
    }
    if (shown.length) problems.push(`${where}.${shown[0]}: a value on a withheld council row`);
  } else if (!shown.length) problems.push(`${where}: council row that is not a figure`);
  if (isPackage(get("measure_id"))) problems.push(`${where}: ${PACKAGE_ROW}`);
  return problems;
}

function walk(obj, where, problems, floors, key = null) {
  if (Array.isArray(obj)) return obj.forEach((v, i) => walk(v, `${where}[${i}]`, problems, floors));
  if (obj && typeof obj === "object") {
    for (const [k, v] of Object.entries(obj)) {
      if (FORBIDDEN.has(k.toLowerCase())) problems.push(`${where}.${k}: identifier or weight`);
      if (hasCouncilCode(k)) problems.push(`${where}.${k}: ${OUTSIDE}`);
      if (isCouncilName(k)) problems.push(`${where}.${k}: ${NAME_OUTSIDE}`);
      walk(v, `${where}.${k}`, problems, floors, k);
    }
    const keys = Object.keys(obj);
    const get = (key) => obj[key] ?? null;
    if (keys.includes(COUNCIL_KEY) || keys.includes(NAME_KEY)) {
      for (const k of keys) if (!COUNCIL_FIELDS.has(k)) problems.push(`${where}.${k}: not a council row field`);
      problems.push(...councilRow(get, keys, where, floors));
    } else {
      const k = kind(keys, floors);
      if (k) problems.push(...figure(get, keys, where, k));
    }
  } else if (typeof obj === "string") {
    if (HOUSEHOLD_COUNT.test(obj)) problems.push(`${where}: ${COUNT_IN_TEXT}`);
    if (key !== COUNCIL_KEY && hasCouncilCode(obj)) problems.push(`${where}: ${OUTSIDE}`);
    if (key !== NAME_KEY && isCouncilName(obj)) problems.push(`${where}: ${NAME_OUTSIDE}`);
  }
}

/** Rows of a CSV file as objects, with quoted fields, and the rows with more
 * cells than columns (`wide`). Blank lines are skipped, as Python's csv module
 * skips them. */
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
  return {
    fields,
    rows: rest.map((r) => Object.fromEntries(fields.map((f, j) => [f, r[j] ?? ""]))),
    wide: rest.flatMap((r, i) => (r.length > fields.length ? [i] : [])),
  };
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
/** Whether an object in `text`, which JSON.parse has read, repeats a key:
 * parsing keeps the last value only, so what it hid (a code, or a value under
 * a withheld row) would go unseen. Keys compare as parsed, escapes read. */
function hasRepeatedKey(text) {
  const open = []; // a Set of keys for each open object, null for an array
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const keys = open[open.length - 1];
      if (expectKey && keys) {
        const key = JSON.parse(text.slice(i, j + 1));
        if (keys.has(key)) return true;
        keys.add(key);
      }
      expectKey = false;
      i = j;
    } else if (c === "{") {
      open.push(new Set());
      expectKey = true;
    } else if (c === "[") {
      open.push(null);
      expectKey = false;
    } else if (c === "}" || c === "]") {
      open.pop();
      expectKey = false;
    } else if (c === ",") {
      expectKey = Boolean(open[open.length - 1]);
    }
  }
  return false;
}

export function checkFile(file, floors = FLOORS) {
  const problems = [];
  const text = readFileSync(file, "utf8");
  let data = null;
  let parsed = false;
  if (file.endsWith(".json")) {
    try {
      data = JSON.parse(text);
      parsed = true;
    } catch {
      // NaN and Infinity too: JSON has no such numbers.
      problems.push(`${file}: not valid JSON`);
    }
  }
  if (parsed && hasRepeatedKey(text)) problems.push(`${file}: a repeated JSON key`);
  const texts = parsed ? [...strings(data)] : [text];
  const codes = [...new Set(texts.flatMap((t) => t.match(AREA_CODE) ?? []))]
    .filter((code) => !COUNCIL_CODES.has(code))
    .sort();
  if (codes.length) problems.push(`${file}: area codes present (${codes[0]})`);
  // The raw text and, for JSON, the strings as parsed (an escaped slash such as
  // \/Users\/ is a slash once read).
  if ([text, ...(parsed ? texts : [])].some((t) => LOCAL_PATH.test(t))) {
    problems.push(`${file}: a local directory path`);
  }
  if (file.endsWith(".json")) {
    if (parsed) walk(data, file, problems, floors);
    if (parsed && file.endsWith("results.json")) {
      const anyPlaceholder = (data.measures ?? []).some((m) => m.placeholder);
      if (anyPlaceholder && !(data.meta?.placeholder && /placeholder/i.test(data.meta?.notice ?? ""))) {
        problems.push(`${file}: placeholder measures without the placeholder flag and notice`);
      }
    }
  } else if (file.endsWith(".csv")) {
    const { fields, rows, wide } = parseCsv(text);
    for (const f of fields) {
      if (FORBIDDEN.has(f.toLowerCase())) problems.push(`${file}: column ${f}`);
      if (hasCouncilCode(f)) problems.push(`${file}: column ${f}: ${OUTSIDE}`);
      if (isCouncilName(f)) problems.push(`${file}: column ${f}: ${NAME_OUTSIDE}`);
    }
    const k = kind(fields, floors);
    const council = fields.includes(COUNCIL_KEY) || fields.includes(NAME_KEY);
    if (council) for (const f of fields) if (!COUNCIL_FIELDS.has(f)) problems.push(`${file}: column ${f}: not a council row field`);
    rows.forEach((row, i) => {
      if (wide.includes(i)) problems.push(`${file} row ${i}: more cells than columns`);
      for (const [f, v] of Object.entries(row)) {
        if (f !== COUNCIL_KEY && hasCouncilCode(v)) problems.push(`${file} row ${i}.${f}: ${OUTSIDE}`);
      }
      for (const [f, v] of Object.entries(row)) {
        if (f !== NAME_KEY && isCouncilName(v)) problems.push(`${file} row ${i}.${f}: ${NAME_OUTSIDE}`);
      }
      for (const [f, v] of Object.entries(row)) {
        if (HOUSEHOLD_COUNT.test(v ?? "")) problems.push(`${file} row ${i}.${f}: ${COUNT_IN_TEXT}`);
      }
      const get = (key) => (row[key] === undefined || row[key] === "" ? null : row[key]);
      if (council) problems.push(...councilRow(get, fields, `${file} row ${i}`, floors));
      else if (k) problems.push(...figure(get, fields, `${file} row ${i}`, k));
    });
  } else {
    problems.push(`${file}: only .json and .csv are allowed`);
  }
  return problems;
}

export function checkFolder(root, floors = FLOORS) {
  return files(root)
    .filter((p) => !p.endsWith(".gitkeep"))
    .flatMap((p) => checkFile(p, floors));
}

// Run as a script (bun scripts/check-public-files.mjs), not imported by a test.
const here = import.meta.url.startsWith("file:") ? fileURLToPath(import.meta.url) : null;
if (here && process.argv[1] && resolve(process.argv[1]) === here) {
  const problems = checkFolder(fileURLToPath(new URL("../public/data/", import.meta.url)));
  for (const p of problems) console.error(p);
  console.log(`${problems.length} problem(s) in public/data`);
  process.exit(problems.length ? 1 : 0);
}
