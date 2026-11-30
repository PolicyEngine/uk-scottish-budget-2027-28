"""Scaled-down publication layer: disclosure floor, validation, manifest.

The figures come from UKDS-licensed survey microdata, so public files
carry no record identifiers or weights, and any cell resting on fewer than
``DISCLOSURE_FLOOR`` survey households is withheld (published as null with
a reason, never as 0). A cell's ``n_survey_households`` counts distinct
survey households (``national.survey_households``); ``n_records`` counts
Microcosm rows, several to a survey household, and sets nothing (#22).
"""

import hashlib
import json

from scottish_budget import sign_off

DISCLOSURE_FLOOR = 10
VALUE_KEYS = ("avg_change_gbp", "pct_change", "value")
FLOORED_TABLES = ("decile_impact", "council_tax_bands")

FORBIDDEN_KEYS = frozenset(
    {
        "household_id",
        "person_id",
        "benunit_id",
        "household_weight",
        "person_weight",
        "benunit_weight",
        "weight",
    }
)

REQUIRED_META = (
    "status",
    "placeholder",
    "policyengine",
    "policyengine_uk",
    "dataset",
    "basis",
    "years",
    "disclosure_floor",
)
REQUIRED_MEASURE = (
    "id",
    "name",
    "description",
    "route",
    "cause",
    "topic",
    "status",
    "placeholder",
    "publish",
    "budgetary_impact",
)
STATUSES = (
    "placeholder",
    "provisional",
    "published",
    "not-computable",
    "ledger",
    "pending",
)
RESULT_STATUSES = ("pre-release template", "provisional", "published")


class PublicationError(ValueError):
    pass


def apply_floor(cells: list[dict], floor: int = DISCLOSURE_FLOOR):
    """Withhold cells resting on fewer than ``floor`` survey households:
    values become None and the count is dropped, so no count below the
    floor is published. A cell without a survey-household count is
    withheld too."""
    out = []
    for cell in cells:
        cell = dict(cell)
        n = cell.get("n_survey_households")
        if n is None or n < floor:
            for key in VALUE_KEYS:
                if key in cell:
                    cell[key] = None
            cell["n_survey_households"] = None
            cell["withheld"] = (
                "no survey-household count"
                if n is None
                else "fewer than %d survey households" % floor
            )
        out.append(cell)
    return out


def floor_problems(results: dict) -> list[str]:
    """Cells in the floored tables that break the survey-household floor:
    a value on a cell below it or with no survey-household count (a
    partial made before #22), or a count below it shown at all."""
    floor = results.get("meta", {}).get("disclosure_floor", DISCLOSURE_FLOOR)
    problems = []
    for table in FLOORED_TABLES:
        for cell in results.get(table, []):
            where = "{} cell {}/{}/{}".format(
                table,
                cell.get("measure_id"),
                cell.get("decile", cell.get("band")),
                cell.get("year"),
            )
            n = cell.get("n_survey_households")
            shown = any(cell.get(key) is not None for key in VALUE_KEYS)
            if shown and not isinstance(n, int):
                problems.append(
                    f"{where}: no survey-household count (made before "
                    "survey households were counted: re-run the measure)"
                )
            elif isinstance(n, int) and n < floor:
                problems.append(
                    f"{where}: below the disclosure floor"
                    if shown
                    else f"{where}: a count below the disclosure floor"
                )
    return problems


def _walk_keys(obj, path="$"):
    if isinstance(obj, dict):
        for key, value in obj.items():
            yield f"{path}.{key}", key
            yield from _walk_keys(value, f"{path}.{key}")
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            yield from _walk_keys(value, f"{path}[{i}]")


def validate_results(results: dict) -> None:
    """Raise PublicationError if results.json breaks the schema or rules."""
    problems = []
    meta = results.get("meta", {})
    for key in REQUIRED_META:
        if key not in meta:
            problems.append(f"meta.{key} missing")
    for where, key in _walk_keys(results):
        if key.lower() in FORBIDDEN_KEYS:
            problems.append(f"{where}: record identifier or weight")
    for m in results.get("measures", []):
        for key in REQUIRED_MEASURE:
            if key not in m:
                problems.append(f"measure {m.get('id')}: {key} missing")
        status = m.get("status")
        if status not in STATUSES:
            problems.append(f"measure {m.get('id')}: bad status {status!r}")
        if status == "not-computable":
            if m.get("budgetary_impact") is not None:
                problems.append(
                    f"measure {m['id']}: not computable but has a figure"
                )
            if not m.get("reason"):
                problems.append(f"measure {m['id']}: no reason given")
        if m.get("publish") and m.get("placeholder"):
            problems.append(f"measure {m['id']}: placeholder marked publish")
        if (
            sign_off.REQUIRED
            and status == "published"
            and not m.get("publish")
        ):
            problems.append(f"measure {m['id']}: published without sign-off")
        if not meta.get("placeholder") and m.get("placeholder"):
            problems.append(
                f"measure {m['id']}: placeholder in a non-placeholder file"
            )
    if meta.get("status") not in RESULT_STATUSES:
        problems.append(f"meta.status {meta.get('status')!r} unknown")
    if meta.get("status") == "provisional" and any(
        m.get("status") == "published" for m in results.get("measures", [])
    ):
        problems.append("published measure in a provisional file")
    if not meta.get("placeholder") and not meta.get("dataset_sha256"):
        problems.append("meta.dataset_sha256 missing on a model file")
    ids = {m.get("id") for m in results.get("measures", [])} | {"package"}
    for table in (
        "decile_impact",
        "winners_losers",
        "poverty",
        "council_tax_bands",
    ):
        for cell in results.get(table, []):
            if cell.get("measure_id") not in ids:
                problems.append(
                    f"{table}: unknown measure {cell.get('measure_id')!r}"
                )
    problems += floor_problems(results)
    if problems:
        raise PublicationError("; ".join(problems))


def manifest(results: dict) -> dict:
    """SHA-256 of the canonical results, for the G0/G5 clock table."""
    body = json.dumps(results, sort_keys=True, separators=(",", ":"))
    return {
        "sha256": hashlib.sha256(body.encode()).hexdigest(),
        "placeholder": bool(results.get("meta", {}).get("placeholder")),
        "measures": len(results.get("measures", [])),
    }
