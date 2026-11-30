"""Scaled-down publication layer: disclosure floors, validation, manifest.

The figures come from UKDS-licensed survey microdata, so public files
carry no record identifiers or weights, and a figure resting on too few
survey households is withheld (published as null with a reason, never as
0): a decile or council tax band cell below ``DISCLOSURE_FLOOR`` (10), and
a Scotland-wide figure below ``HEADLINE_FLOOR`` (3, CD171's absolute
floor). The Scotland-wide figures are each measure's cost and the
package's winners and losers, child poverty and Scotland against the rest
of the UK. ``n_survey_households`` counts the distinct survey households a
figure rests on (``national.survey_households``); ``n_records`` counts
Microcosm rows, several to a survey household, and sets nothing (#22).
"""

import hashlib
import json

from scottish_budget import sign_off

DISCLOSURE_FLOOR = 10
HEADLINE_FLOOR = 3
# The values each floor withholds.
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
FLOORED_TABLES = ("decile_impact", "council_tax_bands")
HEADLINE_TABLES = ("winners_losers", "poverty", "scotland_vs_rest_of_uk")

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
    "headline_floor",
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


def apply_floor(
    cells: list[dict], floor: int = DISCLOSURE_FLOOR, keys=VALUE_KEYS
):
    """Withhold each item resting on fewer than ``floor`` survey
    households: its ``keys`` become None and its count is dropped, so no
    count below the floor is published. An item without a survey-household
    count is withheld too. Cells take the defaults; Scotland-wide figures
    take ``HEADLINE_FLOOR`` and ``HEADLINE_KEYS``."""
    out = []
    for cell in cells:
        cell = dict(cell)
        n = cell.get("n_survey_households")
        if n is None or n < floor:
            for key in keys:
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


def _floor_problem(where, item, floor, keys):
    n = item.get("n_survey_households")
    shown = any(item.get(key) is not None for key in keys)
    if shown and not isinstance(n, int):
        return (
            f"{where}: no survey-household count (made before survey "
            "households were counted: re-run it)"
        )
    if isinstance(n, int) and n < floor:
        return (
            f"{where}: below the disclosure floor"
            if shown
            else f"{where}: a count below the disclosure floor"
        )
    return None


def floor_problems(results: dict) -> list[str]:
    """Figures that break their survey-household floor: a value below it
    or with no survey-household count (made before #22), or a count below
    it shown at all. Cells take the disclosure floor; each measure's cost
    and the package's Scotland-wide tables take the headline floor."""
    meta = results.get("meta", {})
    cell_floor = meta.get("disclosure_floor", DISCLOSURE_FLOOR)
    headline_floor = meta.get("headline_floor", HEADLINE_FLOOR)
    checks = []
    for table in FLOORED_TABLES:
        for cell in results.get(table, []):
            where = "{} cell {}/{}/{}".format(
                table,
                cell.get("measure_id"),
                cell.get("decile", cell.get("band")),
                cell.get("year"),
            )
            checks.append((where, cell, cell_floor, VALUE_KEYS))
    for m in results.get("measures", []):
        for figure in m.get("budgetary_impact") or []:
            where = f"measure {m.get('id')} {figure.get('year')} cost"
            checks.append((where, figure, headline_floor, HEADLINE_KEYS))
    for table in HEADLINE_TABLES:
        for row in results.get(table, []):
            side = row.get("basis") or row.get("scenario") or ""
            where = f"{table} {row.get('year')} {side}".rstrip()
            checks.append((where, row, headline_floor, HEADLINE_KEYS))
    return [p for p in (_floor_problem(*check) for check in checks) if p]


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
