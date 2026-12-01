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
3. carries area codes (Scottish council S12, Scottish Parliament S16,
   UK constituency S14/E14/W07/N06, data zone S01), which would need a
   reviewed reference-geography file first;
4. is not JSON or CSV.

Usage: python scripts/check_public_data.py [folder]
"""

import csv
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
FLOOR = FLOORS["disclosure_floor"]  # decile and council tax band cells
HEADLINE_FLOOR = FLOORS["headline_floor"]  # Scotland-wide figures
# The bands a figure's survey households are published in (an exact count
# never is), with the most a figure in each can rest on: a shown figure's
# band must reach its floor.
BAND_MOST = {"<10": 9, "10–29": 29, "30+": float("inf")}
FORBIDDEN = {
    "household_id",
    "person_id",
    "benunit_id",
    "household_weight",
    "person_weight",
    "benunit_weight",
    "weight",
}
AREA_CODE = re.compile(r"\b(S12|S14|S16|S01|E14|W07|N06)\d{6}\b")
# A local directory (a home folder, temp dir or drive) where a path starts:
# public files name local files relative to the repository. Inside a URL
# or a longer relative path the same letters are not a local directory.
LOCAL_PATH = re.compile(
    r"(?:^|[^\w.\-/])"
    r"(?:~/|/Users/|/home/|/root/|/private/|/tmp/|/var/folders/|/Volumes/)"
    r"|file://"
    r"|\b[A-Za-z]:\\{1,2}[A-Za-z0-9]"
)
VALUE_KEYS = ("avg_change_gbp", "pct_change", "value")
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


def _walk(obj, where, problems, floors):
    if isinstance(obj, dict):
        for key, value in obj.items():
            if str(key).lower() in FORBIDDEN:
                problems.append(f"{where}.{key}: identifier or weight")
            _walk(value, f"{where}.{key}", problems, floors)
        kind = _kind(obj, floors)
        if kind:
            problems += _figure(obj.get, obj, where, kind)
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            _walk(value, f"{where}[{i}]", problems, floors)


def check_file(path: Path, floors=None) -> list[str]:
    """Problems in one public file, against ``floors`` (``disclosure_floor``
    and ``headline_floor``; the floors file's when not given)."""
    floors = floors or FLOORS
    problems = []
    text = path.read_text(encoding="utf-8")
    if AREA_CODE.search(text):
        problems.append(f"{path}: area codes present")
    if LOCAL_PATH.search(text):
        problems.append(f"{path}: a local directory path")
    if path.suffix == ".json":
        _walk(json.loads(text), str(path), problems, floors)
    elif path.suffix == ".csv":
        reader = csv.DictReader(text.splitlines())
        for field in reader.fieldnames or []:
            if field.lower() in FORBIDDEN:
                problems.append(f"{path}: column {field}")
        fields = reader.fieldnames or []
        kind = _kind(fields, floors)
        for i, row in enumerate(reader if kind else []):
            problems += _figure(
                lambda key, row=row: row.get(key) or None,
                fields,
                f"{path} row {i}",
                kind,
            )
    else:
        problems.append(f"{path}: only .json and .csv are allowed")
    return problems


def check_folder(folder: Path, floors=None) -> list[str]:
    problems = []
    for path in sorted(folder.rglob("*")):
        if path.is_file() and path.name != ".gitkeep":
            problems.extend(check_file(path, floors))
            problems.extend(withheld_value_problems(path))
            problems.extend(identifier_key_problems(path))
    return problems


# A survey record's identifier under any prefix (source_household_id,
# donor_person_id): FORBIDDEN names the bare keys only
ID_KEY = re.compile(r"(^|_)(household|person|benunit)_id$", re.I)


def identifier_key_problems(path: Path) -> list[str]:
    """Keys naming a survey record's identifier, in JSON objects or a CSV
    header. The JavaScript twin (check-public-files.mjs) has the same
    rule."""
    problems = []

    def check(key, where):
        if ID_KEY.search(key) and key.lower() not in FORBIDDEN:
            problems.append(f"{where}.{key}: identifier")

    if path.suffix == ".json":

        def visit(obj, where):
            if isinstance(obj, list):
                for i, value in enumerate(obj):
                    visit(value, f"{where}[{i}]")
            elif isinstance(obj, dict):
                for key, value in obj.items():
                    check(key, where)
                    visit(value, f"{where}.{key}")

        visit(json.loads(path.read_text()), str(path))
    elif path.suffix == ".csv":
        lines = path.read_text(encoding="utf-8-sig").splitlines()
        header = next(
            (ln for ln in lines if ln and not ln.startswith("#")), ""
        )
        for key in next(csv.reader([header]), []):
            check(key.strip(), str(path))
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
            if obj.get("withheld"):
                shown = [k for k in keys if obj.get(k) is not None]
                if shown:
                    problems.append(
                        f"{where}.{shown[0]}: withheld, yet it carries a "
                        "figure"
                    )
            for key, value in obj.items():
                visit(value, f"{where}.{key}")

    visit(json.loads(path.read_text()), str(path))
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
