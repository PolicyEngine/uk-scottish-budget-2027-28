#!/usr/bin/env python3
"""Guard the public data folder (scaled down from the Autumn Budget repo).

The repository is public and the figures come from UKDS-licensed survey
microdata. This fails if any file under dashboard/public/data:

1. carries a record identifier or a weight (by key name);
2. carries a value resting on too few survey households: a decile or
   council tax band cell below 10, or a Scotland-wide figure (a cost, a
   share, a poverty rate or count) below 3; or a value counted in rows
   only. ``n_survey_households`` counts distinct survey households, and
   ``n_records`` Microcosm rows, several to a survey household (#22). A
   count below its floor is never shown;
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

FLOOR = 10  # decile and council tax band cells
HEADLINE_FLOOR = 3  # Scotland-wide figures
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
COUNT_KEYS = ("n_records", "n_survey_households")


def _kind(keys):
    """``(floor, value keys)`` for an item with these keys, or None if it
    is not a figure from the microdata: a Scotland-wide figure carries a
    headline key, a cell a count."""
    if any(key in keys for key in HEADLINE_KEYS):
        return HEADLINE_FLOOR, HEADLINE_KEYS
    if any(key in keys for key in COUNT_KEYS):
        return FLOOR, VALUE_KEYS
    return None


def _floor(n, shown, where, floor):
    """Problems with a figure: ``n`` is its survey-household count (None
    if absent) and ``shown`` the value keys that hold a value."""
    if shown and n is None:
        return [
            f"{where}.{shown[0]}: value with no survey-household count "
            "(rows are not survey households)"
        ]
    if n is not None and n < floor:
        if shown:
            return [
                f"{where}.{shown[0]}: value resting on {n} survey "
                f"households, under the floor of {floor}"
            ]
        return [
            f"{where}.n_survey_households: a count under the floor of {floor}"
        ]
    return []


def _walk(obj, where, problems):
    if isinstance(obj, dict):
        for key, value in obj.items():
            if str(key).lower() in FORBIDDEN:
                problems.append(f"{where}.{key}: identifier or weight")
            _walk(value, f"{where}.{key}", problems)
        kind = _kind(obj)
        if kind:
            floor, keys = kind
            n = obj.get("n_survey_households")
            n = n if isinstance(n, int) else None
            shown = [key for key in keys if obj.get(key) is not None]
            problems += _floor(n, shown, where, floor)
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            _walk(value, f"{where}[{i}]", problems)


def check_file(path: Path) -> list[str]:
    problems = []
    text = path.read_text(encoding="utf-8")
    if AREA_CODE.search(text):
        problems.append(f"{path}: area codes present")
    if LOCAL_PATH.search(text):
        problems.append(f"{path}: a local directory path")
    if path.suffix == ".json":
        _walk(json.loads(text), str(path), problems)
    elif path.suffix == ".csv":
        reader = csv.DictReader(text.splitlines())
        for field in reader.fieldnames or []:
            if field.lower() in FORBIDDEN:
                problems.append(f"{path}: column {field}")
        kind = _kind(reader.fieldnames or [])
        for i, row in enumerate(reader if kind else []):
            floor, keys = kind
            n = row.get("n_survey_households") or ""
            shown = [k for k in keys if row.get(k) not in (None, "")]
            problems += _floor(
                int(n) if n.isdigit() else None,
                shown,
                f"{path} row {i}",
                floor,
            )
    else:
        problems.append(f"{path}: only .json and .csv are allowed")
    return problems


def check_folder(folder: Path) -> list[str]:
    problems = []
    for path in sorted(folder.rglob("*")):
        if path.is_file() and path.name != ".gitkeep":
            problems.extend(check_file(path))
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
