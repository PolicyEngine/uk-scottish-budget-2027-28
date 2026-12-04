#!/usr/bin/env python3
"""Guard the public data folder (scaled down from the Autumn Budget repo).

The repository is public and the figures come from UKDS-licensed survey
microdata. This fails if any file under dashboard/public/data:

1. carries a record identifier or a weight (by key name);
2. carries a figure that breaks the survey-household floor: a value whose
   band (``survey_households``: ``<10``, ``10–29`` or ``30+``) cannot
   reach its floor (the floors for decile and council tax band cells and
   for Scotland-wide costs, shares and poverty rates and counts, from
   ``dashboard/src/lib/disclosureFloors.json``; ``check_folder`` takes
   others), a value with no band, an exact survey-household count, or
   something that is not a band. Survey households, not Microcosm rows
   (``n_records``), several of which share one (#22). Any value key makes
   an item a figure;
3. carries an area code (an ONS code: E, K, L, M, N, S or W and eight
   digits, in either case, such as a council, ward, constituency or data
   zone) other than the 32 council codes of the reviewed
   reference-geography file, ``dashboard/src/lib/scottishCouncils.json``;
   one of those anywhere but in the ``council_code`` field of a figure, or
   a council's name anywhere but in ``council_name``; or a council row (one
   with ``council_code`` or ``council_name``) that is not a cell: only the
   council row fields, a ``measure_id`` that is not the package's (which
   beside the measures' rows would give back a withheld one), one of the 32
   codes with its own name, and a value with a band that reaches the cell
   floor or withheld with a reason and no value;
4. is not JSON (NaN and Infinity included) or CSV, or is a CSV with more
   cells in a row than columns;
5. is a results.json with population results while the published views
   hide them (``dashboard/src/lib/publishedViews.json``): hiding a tab does
   not hide its data.

Usage: python scripts/check_public_data.py [folder]
"""

import csv
import io
import json
import re
import sys
from pathlib import Path

# The floors, from the one file the pipeline and the JavaScript twin read.
FLOORS = json.loads(
    (
        Path(__file__).resolve().parents[1]
        / "dashboard/src/lib/disclosureFloors.json"
    ).read_text()
)
FLOOR = FLOORS["disclosure_floor"]  # decile, band and council cells
HEADLINE_FLOOR = FLOORS["headline_floor"]  # Scotland-wide figures
# The only area codes a public file may carry: Scotland's 32 councils, from
# the reviewed reference-geography file the pipeline and the JavaScript twin
# read.
COUNCIL_NAMES = {
    c["code"]: c["name"]
    for c in json.loads(
        (
            Path(__file__).resolve().parents[1]
            / "dashboard/src/lib/scottishCouncils.json"
        ).read_text()
    )["councils"]
}
COUNCIL_CODES = frozenset(COUNCIL_NAMES)
COUNCIL_KEY = "council_code"
NAME_KEY = "council_name"
# A row with either key is a council row, and holds these fields only.
COUNCIL_FIELDS = (
    "measure_id",
    "year",
    COUNCIL_KEY,
    NAME_KEY,
    "avg_change_gbp",
    "pct_change",
    "survey_households",
    "withheld",
)
# The bands a figure's survey households are published in (an exact count
# never is), with the most a figure in each can rest on: a shown figure's
# band must reach its floor.
BAND_MOST = {"<10": 9, "10–29": 29, "30+": float("inf")}
FORBIDDEN = {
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
}
# Any ONS area code, in either case: the country's letter (K for the UK and
# Great Britain, L and M for the Channel Islands and the Isle of Man) and
# eight digits, not inside a longer run of letters and digits (an underscore
# or an accent beside it does not hide it). ASCII classes only, so the
# JavaScript twin matches the same text.
AREA_CODE = re.compile(
    r"(?<![A-Za-z0-9])[EKLMNSWeklmnsw][0-9]{8}(?![A-Za-z0-9])"
)
# A local directory (a home folder, temp dir or drive) where a path starts:
# public files name local files relative to the repository. Inside a URL
# or a longer relative path the same letters are not a local directory.
LOCAL_PATH = re.compile(
    r"(?:^|[^\w.\-/])"
    r"(?:~/|/Users/|/home/|/root/|/private/|/tmp/|/var/folders/|/Volumes/)"
    r"|file://"
    r"|\b[A-Za-z]:\\{1,2}[A-Za-z0-9]"
)
VALUE_KEYS = (
    "avg_change_gbp",
    "pct_change",
    "value",
    # Scotland and the rest of the UK (scottish_budget/ruk.py)
    "better_off_share",
    "worse_off_share",
    "avg_difference_gbp",
    "pct_difference",
    "people_in_band",
)
HEADLINE_KEYS = (
    "value_bn",
    "gain_share",
    "lose_share",
    "baseline_rate",
    "reform_rate",
    "change_count",
    "share_paying_less",
    "share_paying_more",
    "taxpayers",
)
FIGURE_KEYS = ("n_records", "survey_households", "n_survey_households")
# A council row is a cell whatever else it carries: any value on it needs a
# band that reaches the cell floor.
COUNCIL_VALUE_KEYS = (*VALUE_KEYS, *HEADLINE_KEYS)


def _kind(keys, floors):
    """``(floor, value keys)`` for an item with these keys, or None if it
    is not a figure from the microdata. A Scotland-wide figure carries a
    headline key; anything else with a value or count key is a cell."""
    if any(key in keys for key in HEADLINE_KEYS):
        return floors["headline_floor"], HEADLINE_KEYS
    if any(key in keys for key in (*VALUE_KEYS, *FIGURE_KEYS)):
        return floors["disclosure_floor"], VALUE_KEYS
    return None


def _figure(get, keys, where, kind):
    """Problems with one figure. ``get(key)`` reads a field (None when
    absent or empty), ``keys`` are its fields, ``kind`` its floor and value
    keys. The JavaScript twin applies the same rule."""
    floor, value_keys = kind
    if "n_survey_households" in keys:
        return [
            f"{where}.n_survey_households: an exact survey-household count "
            "(publish a band)"
        ]
    band = get("survey_households")
    if band is not None and (
        not isinstance(band, str) or band not in BAND_MOST
    ):
        return [f"{where}.survey_households: not a band"]
    shown = [key for key in value_keys if get(key) is not None]
    if shown and band is None:
        return [f"{where}.{shown[0]}: value with no survey-household band"]
    if shown and BAND_MOST[band] < floor:
        return [
            f"{where}.{shown[0]}: value on a band under the floor of {floor}"
        ]
    return []


def _not_json(name):
    raise ValueError(f"{name} is not a JSON number")


def _strings(obj):
    """Every key and string in parsed JSON: an escape in the file (such as
    ``\\u0053``) cannot hide an area code from these."""
    if isinstance(obj, dict):
        for key, value in obj.items():
            yield str(key)
            yield from _strings(value)
    elif isinstance(obj, list):
        for value in obj:
            yield from _strings(value)
    elif isinstance(obj, str):
        yield obj


def _has_council_code(text) -> bool:
    return any(
        m.group(0) in COUNCIL_CODES for m in AREA_CODE.finditer(str(text))
    )


OUTSIDE = f"a council code outside {COUNCIL_KEY}"
PACKAGE_ROW = "a council row for the package"


NAME_OUTSIDE = f"a council name outside {NAME_KEY}"


def _is_package(measure_id) -> bool:
    return str(measure_id or "").strip().lower() == "package"


def _is_council_name(text) -> bool:
    return str(text) in COUNCIL_NAMES.values()


def _council_row(get, keys, where, floors):
    """Problems with one council row: it must be a cell on one of the 32
    codes, shown with a band or withheld with a reason, and not the
    package's. ``get(key)`` reads a field (None when absent or empty). The
    JavaScript twin applies the same rule."""
    problems = _figure(
        get, keys, where, (floors["disclosure_floor"], COUNCIL_VALUE_KEYS)
    )
    code, name = get(COUNCIL_KEY), get(NAME_KEY)
    if not isinstance(code, str) or code not in COUNCIL_CODES:
        problems.append(
            f"{where}.{COUNCIL_KEY}: not one of the 32 council codes"
        )
    elif name is not None and name != COUNCIL_NAMES[code]:
        problems.append(f"{where}.{NAME_KEY}: not the name of its code")
    if not str(get("measure_id") or "").strip():
        problems.append(f"{where}: council row without a measure_id")
    shown = [key for key in COUNCIL_VALUE_KEYS if get(key) is not None]
    reason = get("withheld")
    if reason is not None:
        if not (isinstance(reason, str) and reason.strip()):
            problems.append(f"{where}.withheld: not a reason")
        if get("survey_households") is not None:
            problems.append(
                f"{where}.survey_households: a band on a withheld council row"
            )
        if shown:
            problems.append(
                f"{where}.{shown[0]}: a value on a withheld council row"
            )
    elif not shown:
        problems.append(f"{where}: council row that is not a figure")
    if _is_package(get("measure_id")):
        problems.append(f"{where}: {PACKAGE_ROW}")
    return problems


def _walk(obj, where, problems, floors, key=None):
    if isinstance(obj, dict):
        for k, value in obj.items():
            if str(k).lower() in FORBIDDEN:
                problems.append(f"{where}.{k}: identifier or weight")
            if _has_council_code(k):
                problems.append(f"{where}.{k}: {OUTSIDE}")
            if _is_council_name(k):
                problems.append(f"{where}.{k}: {NAME_OUTSIDE}")
            _walk(value, f"{where}.{k}", problems, floors, k)
        if COUNCIL_KEY in obj or NAME_KEY in obj:
            problems += [
                f"{where}.{k}: not a council row field"
                for k in obj
                if k not in COUNCIL_FIELDS
            ]
            problems += _council_row(obj.get, obj, where, floors)
        elif kind := _kind(obj, floors):
            problems += _figure(obj.get, obj, where, kind)
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            _walk(value, f"{where}[{i}]", problems, floors)
    elif isinstance(obj, str):
        if key != COUNCIL_KEY and _has_council_code(obj):
            problems.append(f"{where}: {OUTSIDE}")
        if key != NAME_KEY and _is_council_name(obj):
            problems.append(f"{where}: {NAME_OUTSIDE}")


def check_file(path: Path, floors=None) -> list[str]:
    """Problems in one public file, against ``floors`` (``disclosure_floor``
    and ``headline_floor``; the floors file's when not given)."""
    floors = floors or FLOORS
    problems = []
    text = path.read_text(encoding="utf-8")
    data, parsed, repeated = None, False, []

    def pairs(items):
        # Parsing keeps a repeated key's last value only, so what it hid
        # (a code, or a value under a withheld row) would go unseen.
        keys = [key for key, _ in items]
        if len(set(keys)) < len(keys):
            repeated.append(True)
        return dict(items)

    if path.suffix == ".json":
        try:
            data = json.loads(
                text, parse_constant=_not_json, object_pairs_hook=pairs
            )
            parsed = True
        except ValueError:
            # NaN and Infinity too: JSON has no such numbers, and the
            # JavaScript twin cannot read them.
            problems.append(f"{path}: not valid JSON")
    if repeated:
        problems.append(f"{path}: a repeated JSON key")
    texts = list(_strings(data)) if parsed else [text]
    codes = {
        m.group(0) for t in texts for m in AREA_CODE.finditer(t)
    } - COUNCIL_CODES
    if codes:
        problems.append(f"{path}: area codes present ({min(codes)})")
    # The raw text and, for JSON, the strings as parsed (an escaped slash
    # such as \/Users\/ is a slash once read).
    if any(LOCAL_PATH.search(t) for t in [text, *(texts if parsed else [])]):
        problems.append(f"{path}: a local directory path")
    if path.suffix == ".json":
        if parsed:
            _walk(data, str(path), problems, floors)
    elif path.suffix == ".csv":
        # Lines end at \n or \r only, as in the JavaScript twin: U+2028
        # and the like stay inside a cell.
        # A leading byte-order mark dropped, as in the JavaScript twin
        reader = csv.DictReader(
            io.StringIO(text.removeprefix("\ufeff"), newline="")
        )
        for field in reader.fieldnames or []:
            if field.lower() in FORBIDDEN:
                problems.append(f"{path}: column {field}")
            if _has_council_code(field):
                problems.append(f"{path}: column {field}: {OUTSIDE}")
            if _is_council_name(field):
                problems.append(f"{path}: column {field}: {NAME_OUTSIDE}")
        fields = reader.fieldnames or []
        kind = _kind(fields, floors)
        council = COUNCIL_KEY in fields or NAME_KEY in fields
        if council:
            problems += [
                f"{path}: column {field}: not a council row field"
                for field in fields
                if field not in COUNCIL_FIELDS
            ]
        for i, row in enumerate(reader):
            # Cells past the header (csv puts them under None).
            if None in row:
                problems.append(f"{path} row {i}: more cells than columns")
            problems += [
                f"{path} row {i}.{field}: {OUTSIDE}"
                for field, value in row.items()
                if field is not None
                and field != COUNCIL_KEY
                and _has_council_code(value or "")
            ]
            problems += [
                f"{path} row {i}.{field}: {NAME_OUTSIDE}"
                for field, value in row.items()
                if field is not None
                and field != NAME_KEY
                and _is_council_name(value or "")
            ]

            def get(key, row=row):
                return row.get(key) or None

            if council:
                problems += _council_row(
                    get, fields, f"{path} row {i}", floors
                )
            elif kind:
                problems += _figure(get, fields, f"{path} row {i}", kind)
    else:
        problems.append(f"{path}: only .json and .csv are allowed")
    return problems


def check_folder(folder: Path, floors=None, published=None) -> list[str]:
    problems = []
    for path in sorted(folder.rglob("*")):
        if path.is_file() and path.name != ".gitkeep":
            problems.extend(check_file(path, floors))
            problems.extend(withheld_value_problems(path))
            problems.extend(identifier_key_problems(path))
            problems.extend(hidden_population_problems(path, published))
            problems.extend(hidden_council_problems(path))
    return problems


# The tables that rest on survey data or on a population run: all empty in
# a file made without them (scottish_budget/pipeline.py, calculator_only).
POPULATION_TABLES = (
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
    "ruk_better_off",
    "ruk_income_histogram",
)
VIEWS_FILE = (
    Path(__file__).resolve().parents[1]
    / "dashboard/src/lib/publishedViews.json"
)


def population_published() -> bool:
    """Whether the committed setting publishes the population results."""
    setting = json.loads(VIEWS_FILE.read_text(encoding="utf-8"))
    return "dashboard" in setting["phases"][setting["published"]]


def councils_published() -> bool:
    """Whether the committed setting shows the council results: All
    households, without its By area section in ``hidden_sections``."""
    setting = json.loads(VIEWS_FILE.read_text(encoding="utf-8"))
    views = setting["phases"][setting["published"]]
    return "all" in views.get("dashboard", []) and "by-area" not in (
        setting.get("hidden_sections", [])
    )


def hidden_council_problems(path: Path, published=None) -> list[str]:
    """Council results in a results.json while the page hides them
    (``published`` False; the committed setting's when left out): a
    council_impact row, or the local-area file named in its meta. The
    JavaScript twin (check-public-files.mjs) has the same rule."""
    if path.name != "results.json":
        return []
    if councils_published() if published is None else published:
        return []
    data = _read_json(path)
    if not isinstance(data, dict) or data.get("meta", {}).get("placeholder"):
        return []
    hidden = "while the page hides the council results"
    problems = []
    if data.get("council_impact"):
        problems.append(f"{path}: council_impact has rows {hidden}")
    if data.get("meta", {}).get("local_area_dataset"):
        problems.append(f"{path}: meta names the local-area file {hidden}")
    return problems


def hidden_population_problems(path: Path, published=None) -> list[str]:
    """Population results in a results.json whose views are hidden
    (``published`` False; the committed setting's when left out): a row of
    one of their tables, a measure's figure, or a caveat, which states what
    the survey data hold. The pre-release file's are illustrations. The
    JavaScript twin (check-public-files.mjs) has the same rule."""
    if path.name != "results.json":
        return []
    if population_published() if published is None else published:
        return []
    data = _read_json(path)
    if not isinstance(data, dict) or data.get("meta", {}).get("placeholder"):
        return []
    hidden = "while the published views hide the population results"
    problems = [
        f"{path}: {table} has rows {hidden}"
        for table in POPULATION_TABLES
        if data.get(table)
    ]
    for m in data.get("measures", []):
        if m.get("budgetary_impact") is not None:
            problems.append(
                f"{path}: measure {m.get('id')} has figures {hidden}"
            )
        if m.get("caveats"):
            problems.append(
                f"{path}: measure {m.get('id')} has caveats on the survey "
                f"data {hidden}"
            )
    return problems


def _read_json(path: Path):
    """A public JSON file's contents, or None where check_file already
    refuses it as invalid."""
    try:
        return json.loads(path.read_text())
    except ValueError:
        return None


# A survey record's identifier under any prefix (source_household_id,
# donor_person_id): FORBIDDEN names the bare keys only
ID_KEY = re.compile(r"(^|_)(household|person|benunit)_id$", re.I)


def identifier_key_problems(path: Path) -> list[str]:
    """Keys naming a survey record's identifier, in JSON objects or a CSV
    header. The JavaScript twin (check-public-files.mjs) has the same
    rule."""
    problems = []

    # A name on the guards' own list is check_file's to refuse, unless the
    # header is not the first row check_file reads (under "#" lines)
    def check(key, where, everything=False):
        listed = key.lower() in FORBIDDEN
        if ID_KEY.search(key) and not listed:
            problems.append(f"{where}.{key}: identifier")
        elif everything and listed:
            problems.append(
                f'{where}.{key}: identifier or weight under "#" lines'
            )

    if path.suffix == ".json":

        def visit(obj, where):
            if isinstance(obj, list):
                for i, value in enumerate(obj):
                    visit(value, f"{where}[{i}]")
            elif isinstance(obj, dict):
                for key, value in obj.items():
                    check(key, where)
                    visit(value, f"{where}.{key}")

        visit(_read_json(path), str(path))
    elif path.suffix == ".csv":
        # The header as check_file's reader reads it (lines end at \n or
        # \r only), under any "#" lines
        text = path.read_text(encoding="utf-8").removeprefix("\ufeff")
        rows = [
            r
            for r in csv.reader(io.StringIO(text, newline=""))
            if r and r != [""]
        ]
        at = next(
            (i for i, r in enumerate(rows) if not r[0].startswith("#")),
            None,
        )
        for key in rows[at] if at is not None else []:
            check(key.strip(), str(path), everything=at > 0)
    return problems


def withheld_value_problems(path: Path) -> list[str]:
    """A withheld item (a ``withheld`` reason) must carry no figure.

    A page that trusted the reason alone could still draw the value. Every
    JSON file; the JavaScript twin (check-public-files.mjs) has the same
    rule.
    """
    if path.suffix != ".json":
        return []
    keys = (*VALUE_KEYS, *HEADLINE_KEYS)
    problems = []

    def visit(obj, where):
        if isinstance(obj, list):
            for i, value in enumerate(obj):
                visit(value, f"{where}[{i}]")
        elif isinstance(obj, dict):
            # A council row has its own rule in check_file
            council = "council_code" in obj or "council_name" in obj
            # A reason present (anything but None, False or ""), as the
            # JavaScript twin reads it
            withheld = "withheld" in obj and obj["withheld"] not in (
                None,
                False,
                "",
            )
            if withheld and not council:
                shown = [k for k in keys if obj.get(k) is not None]
                if shown:
                    problems.append(
                        f"{where}.{shown[0]}: withheld, yet it carries a "
                        "figure"
                    )
            for key, value in obj.items():
                visit(value, f"{where}.{key}")

    visit(_read_json(path), str(path))
    return problems


def main(argv=None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    folder = Path(argv[0] if argv else "dashboard/public/data")
    problems = check_folder(folder)
    for problem in problems:
        print(problem, file=sys.stderr)
    print(f"{len(problems)} problem(s) in {folder}")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
