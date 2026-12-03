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
// placeholder flag and notice; or, on a released build (NEXT_PUBLIC_RELEASE=1,
// src/lib/release.mjs), if results.json is anything but the final published
// file. checkFolder adds the checks after checkFile: withheld items carrying a
// figure, survey ids under any prefix, population results beside published
// views that hide them, and each public file's release check.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import FLOORS from "../src/lib/disclosureFloors.json" with { type: "json" };
import nextEnv from "@next/env";
import COUNCIL_LIST from "../src/lib/scottishCouncils.json" with { type: "json" };
import { OUTLOOK_PUBLISHED, POPULATION_PUBLISHED } from "../src/lib/publishedViews.mjs";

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
    if (key !== COUNCIL_KEY && hasCouncilCode(obj)) problems.push(`${where}: ${OUTSIDE}`);
    if (key !== NAME_KEY && isCouncilName(obj)) problems.push(`${where}: ${NAME_OUTSIDE}`);
  }
}

/** A CSV file's rows as arrays of cells, as Python's csv module reads them:
 * a quote opens a quoted field only at the field's start (elsewhere it is
 * kept), lines end at \n or \r, and blank lines are skipped. A leading
 * byte-order mark is dropped. */
function csvRows(text) {
  const lines = [];
  let row = [];
  let field = "";
  let quoted = false;
  let start = true;
  text = text.replace(/^\ufeff/, "");
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && start) {
      quoted = true;
      start = false;
    } else if (c === ",") {
      row.push(field);
      field = "";
      start = true;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      lines.push(row);
      row = [];
      field = "";
      start = true;
    } else {
      field += c;
      start = false;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    lines.push(row);
  }
  return lines.filter((r) => r.length > 1 || r[0] !== "");
}

/** Rows of a CSV file as objects, and the rows with more cells than columns (`wide`). */
function parseCsv(text) {
  const [fields = [], ...rest] = csvRows(text);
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
      if (process.env.NEXT_PUBLIC_RELEASE === "1" && (data.meta?.placeholder || anyPlaceholder || data.meta?.status !== "published")) {
        problems.push(`${file}: a released build needs the final results (status "${data.meta?.status}", placeholder ${Boolean(data.meta?.placeholder || anyPlaceholder)})`);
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
  return [...missingOutlookProblems(root), ...files(root).filter((p) => !p.endsWith(".gitkeep")).flatMap((p) => fileProblems(p, floors))];
}

function fileProblems(p, floors) {
  return [
    ...checkFile(p, floors),
    ...withheldValueProblems(p),
    ...identifierKeyProblems(p),
    ...hiddenPopulationProblems(p),
    ...hiddenOutlookProblems(p),
    ...releaseResultsProblems(p),
    ...releaseForecastProblems(p),
    ...releaseOutlookProblems(p),
  ];
}

/** A public JSON file's contents, or undefined where checkFile already refuses it as invalid. */
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
}

// A survey record's identifier under any prefix (donor_person_id): FORBIDDEN
// names the bare keys and the ones the guards already refuse
const ID_KEY = /(^|_)(household|person|benunit)_id$/i;

/** Keys that name a survey record's identifier, in a JSON file's objects or a CSV's header. */
export function identifierKeyProblems(file) {
  const problems = [];
  // A name on the guards' own list is checkFile's to refuse, unless the
  // header is not the first row checkFile reads (under "#" lines)
  const check = (key, where, all = false) => {
    const listed = FORBIDDEN.has(key.toLowerCase());
    if (ID_KEY.test(key) && !listed) problems.push(`${where}.${key}: identifier`);
    else if (all && listed) problems.push(`${where}.${key}: identifier or weight under "#" lines`);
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
    visit(readJson(file), file);
  } else if (file.endsWith(".csv")) {
    // The header as Python's csv module reads it, under any "#" lines
    const rows = csvRows(readFileSync(file, "utf8"));
    const at = rows.findIndex((r) => !r[0].startsWith("#"));
    for (const key of rows[at] ?? []) check(key.trim(), file, at > 0);
  }
  return problems;
}

/**
 * On a released build, results.json's rows must be final too, not only its
 * envelope. Each measure's status must be one a final combine writes
 * (src/scottish_budget/pipeline.py): published with figures; provisional
 * with none (computed, awaiting sign-off); held, with none and a reason
 * (modelled and in the household calculator, its population results under
 * review); not computable; recorded in the ledger; or pending because it
 * needs a model change first (route needs-pe-uk-first). A pending measure on any other route has not been run
 * (no parameter values yet, or a baseline change only), and anything else (a
 * placeholder, an unknown or miscased status) is refused. At least one
 * measure must be published, and the package tables, the example households
 * and the income tax curve filled (a final combine run without the package,
 * or with --no-households, would publish them empty).
 */
const FINAL_STATUSES = new Set(["published", "provisional", "held", "not-computable", "ledger", "pending"]);
// The tables that rest on survey data or on a population run: all empty in a
// file made without them (src/scottish_budget/pipeline.py, calculator_only).
const POPULATION_TABLES = [
  "decile_impact",
  "winners_losers",
  "poverty",
  "council_tax_bands",
  "scotland_vs_rest_of_uk",
  "council_impact",
  "age_impact",
  "gini_change",
  "growth_effect",
  "household_scatter",
  "income_distribution",
];

/**
 * While the published views hide the population results
 * (src/lib/publishedViews.json), results.json holds none, on any build:
 * hiding a tab does not hide its data, and the file is served and committed.
 * No table of them has a row, no measure a figure or a caveat (which states
 * what the survey data hold). The pre-release file's are illustrations. The
 * Python twin (scripts/check_public_data.py) has the same rule.
 */
export function hiddenPopulationProblems(file, published = POPULATION_PUBLISHED) {
  if (published || !file.endsWith("results.json")) return [];
  const data = readJson(file);
  if (!data || data.meta?.placeholder) return [];
  const hidden = "while the published views hide the population results";
  const problems = [];
  for (const table of POPULATION_TABLES) {
    if ((data[table] ?? []).length) problems.push(`${file}: ${table} has rows ${hidden}`);
  }
  for (const m of data.measures ?? []) {
    if (m.budgetary_impact !== null && m.budgetary_impact !== undefined) problems.push(`${file}: measure ${m.id} has figures ${hidden}`);
    if ((m.caveats ?? []).length) problems.push(`${file}: measure ${m.id} has caveats on the survey data ${hidden}`);
  }
  return problems;
}

/**
 * While no published view reads the current-law outlook
 * (src/lib/publishedViews.mjs, OUTLOOK_PUBLISHED), outlook.json is not in
 * public/data, on any build: every table in it is of Scotland's population,
 * and a file there is served whether or not a page loads it. The Python
 * twin (scripts/check_public_data.py) has the same rule.
 */
export function hiddenOutlookProblems(file, published = OUTLOOK_PUBLISHED) {
  if (published || basename(file) !== "outlook.json") return [];
  return [`${file}: the current-law outlook is served while no published view reads it (remove it; docs/RUNBOOK.md, Phase 1)`];
}

/**
 * The other way round: a released build whose published views read the
 * outlook needs the file in the folder, or Living standards and Poverty
 * would go out on placeholders (docs/RUNBOOK.md, Phase 1, bring the rest back).
 */
export function missingOutlookProblems(root, release = process.env.NEXT_PUBLIC_RELEASE === "1", published = OUTLOOK_PUBLISHED) {
  if (!release || !published || existsSync(join(root, "outlook.json"))) return [];
  return [`${join(root, "outlook.json")}: a released build whose views read the current-law outlook needs it (docs/RUNBOOK.md, Phase 1)`];
}

// The five figures of an example household
const HOUSEHOLD_FIGURES = [
  "baseline_net_income",
  "reform_net_income",
  "change",
  "rest_of_uk_net_income",
  "scotland_minus_rest_of_uk",
];

/**
 * A released results.json made without population results: every modelled
 * measure is held, with a reason, and in the calculator; and the example
 * households are filled, with those measures, in the Budget year and in
 * every year a measure is paid in before it. hiddenPopulationProblems has
 * refused any population result.
 */
function calculatorOnlyProblems(file, data) {
  const problems = [];
  const held = [];
  for (const m of data.measures ?? []) {
    const recorded = m.status === "ledger" || m.status === "not-computable" || (m.status === "pending" && m.route === "needs-pe-uk-first");
    if (m.status === "held" && !m.placeholder) {
      held.push(m);
      if (!m.reason) problems.push(`${file}: measure ${m.id} is held without a reason in a released build`);
      if (!m.calculator) problems.push(`${file}: measure ${m.id} is held but not in the calculator in a released build`);
    } else if (!recorded || m.placeholder) {
      problems.push(`${file}: measure ${m.id} is ${m.status}${m.placeholder ? " (placeholder)" : ""}, not held, in a released build without population results`);
    }
  }
  if (!held.length) problems.push(`${file}: no measure in the calculator in a released build`);
  const rows = data.households ?? [];
  if (!rows.length) problems.push(`${file}: households is empty: combine without --no-households`);
  const budgetYear = data.meta?.budget_year;
  const years = new Set([budgetYear, ...held.map((m) => m.first_year).filter((year) => year && year < budgetYear)]);
  const applied = held.map((m) => m.id).sort().join();
  for (const row of rows) {
    const where = `${file}: household ${row.id} ${row.year}`;
    if (!HOUSEHOLD_FIGURES.every((key) => typeof row[key] === "number")) problems.push(`${where} has no result`);
    if ((row.measures ?? []).map((m) => m.id).sort().join() !== applied) problems.push(`${where} does not apply the calculator's measures`);
  }
  for (const id of new Set(rows.map((row) => row.id))) {
    const of = new Set(rows.filter((row) => row.id === id).map((row) => row.year));
    for (const year of years) if (!of.has(year)) problems.push(`${file}: household ${id} has no result for ${year}`);
  }
  return problems;
}

/**
 * A released results.json. While the published views hide the population
 * results, only a file made without them passes (calculatorOnlyProblems).
 */
export function releaseResultsProblems(file, release = process.env.NEXT_PUBLIC_RELEASE === "1", published = POPULATION_PUBLISHED) {
  if (!release || !file.endsWith("results.json")) return [];
  const data = readJson(file);
  if (!data) return [];
  if (!published) return calculatorOnlyProblems(file, data);
  const problems = [];
  for (const m of data.measures ?? []) {
    const figures = Array.isArray(m.budgetary_impact);
    if (m.placeholder || !FINAL_STATUSES.has(m.status)) {
      problems.push(`${file}: measure ${m.id} is ${m.status}${m.placeholder ? " (placeholder)" : ""} in a released build`);
    } else if (m.status === "provisional" && figures) {
      problems.push(`${file}: measure ${m.id} is provisional but carries figures in a released build`);
    } else if (m.status === "held" && (figures || !m.reason)) {
      problems.push(`${file}: measure ${m.id} is held ${figures ? "but carries figures" : "without a reason"} in a released build`);
    } else if (m.status === "published" && !figures) {
      problems.push(`${file}: measure ${m.id} is published without figures in a released build`);
    } else if (m.status === "pending" && m.route !== "needs-pe-uk-first") {
      problems.push(`${file}: measure ${m.id} is pending but has not been run (route ${m.route}): give it its values and run it, or move it to the ledger`);
    }
  }
  const scored = (data.measures ?? []).some((m) => Array.isArray(m.budgetary_impact) && m.status === "published");
  if (!scored) problems.push(`${file}: no published measure in a released build`);
  else {
    for (const table of ["winners_losers", "poverty", "council_tax_bands", "scotland_vs_rest_of_uk"]) {
      if (!(data[table] ?? []).length) problems.push(`${file}: ${table} is empty: run the package before the final combine`);
    }
    for (const table of ["households", "income_tax_curve"]) {
      if (!(data[table] ?? []).length) problems.push(`${file}: ${table} is empty: combine without --no-households`);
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
    // A council row has its own rule in checkFile (withheld with a reason and no value)
    // Withheld: a reason present (anything but null, false or ""), as the Python twin reads it
    const withheld = "withheld" in obj && ![null, false, "", 0].includes(obj.withheld);
    if (withheld && !("council_code" in obj || "council_name" in obj)) {
      const shown = keys.filter((k) => obj[k] !== null && obj[k] !== undefined);
      if (shown.length) problems.push(`${where}.${shown[0]}: withheld, yet it carries a figure`);
    }
    for (const [k, v] of Object.entries(obj)) visit(v, `${where}.${k}`);
  };
  visit(readJson(file), file);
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
  const meta = readJson(file)?.meta ?? {};
  const problems = [];
  // Only the writer's real run: status "pre-measures outlook" with placeholder false
  // (src/scottish_budget/outlook.py); anything else, a test file included, is refused
  if (meta.placeholder !== false || meta.status !== "pre-measures outlook") {
    problems.push(`${file}: a released build needs the outlook from a real run (meta.status "pre-measures outlook", placeholder false)`);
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
  const data = readJson(file);
  if (!data?.pending) return [];
  return [
    `${file}: a released build needs the Commission's ${data.pending} forecast (run scripts/sfc_forecasts.py, or remove "pending" to release without it)`,
  ];
}

// Run as a script (node scripts/check-public-files.mjs), not imported by a test.
const here = import.meta.url.startsWith("file:") ? fileURLToPath(import.meta.url) : null;
if (here && process.argv[1] && resolve(process.argv[1]) === here) {
  // NEXT_PUBLIC_RELEASE as `next build` sees it: Next's own env loader, in
  // production mode, over the shell's environment. package.json runs this
  // with `node`, which reads no env file itself, as `next build` runs on
  // node: Bun's own loader (.env, .env.local and the NODE_ENV file, unless
  // a Bun that knows --no-env-file is told so) could set another value first.
  const { loadEnvConfig } = nextEnv;
  loadEnvConfig(fileURLToPath(new URL("../", import.meta.url)), false, { info: () => {}, error: console.error });
  const problems = checkFolder(fileURLToPath(new URL("../public/data/", import.meta.url)));
  for (const p of problems) console.error(p);
  console.log(`${problems.length} problem(s) in public/data`);
  process.exit(problems.length ? 1 : 0);
}
