"""Scaled-down publication layer: disclosure floors, validation, manifest.

The figures come from UKDS-licensed survey microdata, so public files
carry no record identifiers or weights, and a figure resting on too few
survey households is withheld (published as null with a reason, never as
0): a decile, council tax band or council cell below ``DISCLOSURE_FLOOR``,
and a Scotland-wide figure below ``HEADLINE_FLOOR``. Both are 3, CD171's absolute
floor (María's ruling of 29 October 2026), set in one file,
``dashboard/src/lib/disclosureFloors.json``, which the pipeline and both
public-data guards read. The Scotland-wide figures are each measure's cost and the
package's winners and losers, child poverty and Scotland against the rest
of the UK. The floors count the distinct survey households a figure rests
on (``national.survey_households``), never Microcosm rows, several of
which share a survey household (#22). That count is never published
exactly, since one count can be subtracted from another: a figure shows
its band (``survey_households``: ``<10``, ``10–29`` or ``30+``, the bands
``policyengine.disclosure`` uses). ``n_records`` counts rows and sets
nothing. Council cells (``council_impact``) key on the 32 codes in
``dashboard/src/lib/scottishCouncils.json``, the only area codes a public
file may carry. They are per measure, never for the package: beside the
measures' cells, the package's cell in a council less the other measures'
would give back a withheld one.
"""

import hashlib
import json
import math
from pathlib import Path

from scottish_budget import sign_off
from scottish_budget.years import POLICY_YEARS

ROOT = Path(__file__).resolve().parents[2]
FLOORS_FILE = ROOT / "dashboard" / "src" / "lib" / "disclosureFloors.json"
_FLOORS = json.loads(FLOORS_FILE.read_text())
DISCLOSURE_FLOOR = _FLOORS["disclosure_floor"]
HEADLINE_FLOOR = _FLOORS["headline_floor"]
# Scotland's 32 councils (ONS codes and names): the one list of area codes a
# public file may carry. The council table keys on it, and both public-data
# guards read the same file.
COUNCILS_FILE = ROOT / "dashboard" / "src" / "lib" / "scottishCouncils.json"
COUNCILS = tuple(
    (c["code"], c["name"])
    for c in json.loads(COUNCILS_FILE.read_text())["councils"]
)
COUNCIL_NAMES = dict(COUNCILS)
BAND_UNDER_10, BAND_10_TO_29, BAND_30_PLUS = "<10", "10–29", "30+"
# The most survey households a figure in each band can rest on: a shown
# figure's band must reach its floor.
BAND_MOST = {
    BAND_UNDER_10: 9,
    BAND_10_TO_29: 29,
    BAND_30_PLUS: float("inf"),
}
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
FLOORED_TABLES = (
    "decile_impact",
    "council_tax_bands",
    "council_impact",
    "age_impact",
    "growth_effect",
    "income_distribution",
)
# Scotland-wide figures whose value key is ``value`` (the Gini's change).
HEADLINE_VALUE_TABLES = ("gini_change",)
# The household scatter: a cell is shown with its band or is not in the
# table at all, so every row needs a band at or above the floor.
SCATTER_TABLE = "household_scatter"
# The fields of a council row: nothing else may ride along on one.
COUNCIL_FIELDS = (
    "measure_id",
    "year",
    "council_code",
    "council_name",
    "avg_change_gbp",
    "pct_change",
    "survey_households",
    "withheld",
)
HEADLINE_TABLES = ("winners_losers", "poverty", "scotland_vs_rest_of_uk")

FORBIDDEN_KEYS = frozenset(
    {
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
    "held",
)
RESULT_STATUSES = ("pre-release template", "provisional", "published")
# The tables that hold a measure's own figures for the population.
FIGURE_TABLES = (
    "decile_impact",
    "council_impact",
    "age_impact",
    "gini_change",
    "growth_effect",
    "household_scatter",
    "poverty",
)


class PublicationError(ValueError):
    pass


def support_band(n: int) -> str:
    """The published band for a figure on ``n`` survey households."""
    if n >= 30:
        return BAND_30_PLUS
    return BAND_10_TO_29 if n >= 10 else BAND_UNDER_10


def _is_count(n) -> bool:
    return isinstance(n, int) and not isinstance(n, bool)


def withhold(item: dict, keys, reason: str) -> dict:
    """``item`` with its ``keys`` and band null, its exact count dropped,
    and the reason it is withheld."""
    item = {k: v for k, v in item.items() if k != "n_survey_households"}
    for key in keys:
        if key in item:
            item[key] = None
    item["survey_households"] = None
    item["withheld"] = reason
    return item


def apply_floor(
    cells: list[dict], floor: int = DISCLOSURE_FLOOR, keys=VALUE_KEYS
):
    """Withhold each item resting on fewer than ``floor`` survey
    households, or with no count; show the rest with their band.

    Items come with their exact count (``n_survey_households``, never
    published) and leave with a band or withheld. An item already withheld
    (a partner, ``national.remainder_partners``) is kept as it is. Cells
    take the defaults; Scotland-wide figures take ``HEADLINE_FLOOR`` and
    ``HEADLINE_KEYS``."""
    out = []
    for cell in cells:
        if "withheld" in cell:
            out.append(cell)
            continue
        n = cell.get("n_survey_households")
        if not _is_count(n):
            out.append(withhold(cell, keys, "no survey-household count"))
        elif n < floor:
            reason = "fewer than %d survey households" % floor
            out.append(withhold(cell, keys, reason))
        else:
            cell = {
                k: v for k, v in cell.items() if k != "n_survey_households"
            }
            cell["survey_households"] = support_band(n)
            out.append(cell)
    return out


def _floor_problem(where, item, floor, keys):
    if "n_survey_households" in item:
        return f"{where}: an exact survey-household count (publish a band)"
    band = item.get("survey_households")
    if band is not None and (
        not isinstance(band, str) or band not in BAND_MOST
    ):
        # Not echoed: a malformed band may be an exact count.
        return f"{where}: survey_households is not a survey-household band"
    if any(item.get(key) is not None for key in keys):
        if band is None:
            return (
                f"{where}: no survey-household band (made before survey "
                "households were counted: re-run it)"
            )
        if BAND_MOST[band] < floor:
            return f"{where}: below the disclosure floor"
    return None


def council_problems(results: dict) -> list[str]:
    """Council rows on a code or name not in ``scottishCouncils.json``; a
    measure without one row for each of the 32 councils in each policy year
    and no other (a council missing from the map is never silent); rows for
    the package, which beside the measures' rows would give back a withheld
    cell by subtraction; rows for a measure with no figures; a council
    table without a measure that has figures, which the map would add up
    as nothing; a row neither shown in full nor withheld with a reason; and
    council rows without the local-area file they come from."""
    cells = results.get("council_impact", [])
    meta = results.get("meta", {})
    problems, seen = [], {}
    if cells and not meta.get("local_area_dataset"):
        problems.append("meta.local_area_dataset missing beside council rows")
    if (
        cells
        and not meta.get("placeholder")
        and not meta.get("local_area_dataset_sha256")
    ):
        problems.append(
            "meta.local_area_dataset_sha256 missing beside council rows"
        )
    if any(
        str(cell.get("measure_id") or "").strip().lower() == "package"
        for cell in cells
    ):
        problems.append(
            "council_impact: rows for the package (beside the measures' "
            "rows, the package's would give back a withheld cell by "
            "subtraction)"
        )
    for cell in cells:
        code = cell.get("council_code")
        where = (
            f"council_impact {cell.get('measure_id')}/{code}/"
            f"{cell.get('year')}"
        )
        extra = sorted(set(cell) - set(COUNCIL_FIELDS))
        if extra:
            problems.append(f"{where}: unexpected field {extra[0]}")
        if not isinstance(cell.get("measure_id"), str) or not isinstance(
            cell.get("year"), int
        ):
            problems.append(f"{where}: measure_id or year of the wrong type")
            continue
        if not isinstance(code, str) or code not in COUNCIL_NAMES:
            problems.append(f"{where}: not a council in scottishCouncils.json")
            continue
        if cell.get("council_name") != COUNCIL_NAMES[code]:
            problems.append(
                f"{where}: named {cell.get('council_name')!r}, not "
                f"{COUNCIL_NAMES[code]!r}"
            )
        shown = [k for k in VALUE_KEYS if cell.get(k) is not None]
        reason = cell.get("withheld")
        if reason is not None and not (
            isinstance(reason, str) and reason.strip()
        ):
            problems.append(f"{where}: withheld without a reason")
        elif reason is not None:
            if shown:
                problems.append(f"{where}: withheld but shows {shown[0]}")
            if cell.get("survey_households") is not None:
                problems.append(f"{where}: a band on a withheld row")
        elif sorted(shown) != sorted(("avg_change_gbp", "pct_change")):
            problems.append(
                f"{where}: neither shown in full nor withheld with a reason"
            )
        key = (cell.get("measure_id"), cell.get("year"))
        seen.setdefault(key, []).append(code)
    years = {}
    for (measure_id, year), codes in seen.items():
        years.setdefault(measure_id, set()).add(year)
        if sorted(codes) != sorted(COUNCIL_NAMES):
            problems.append(
                f"council_impact {measure_id}/{year}: {len(codes)} rows, "
                f"not one for each of the {len(COUNCIL_NAMES)} councils"
            )
    for measure_id, got in years.items():
        if got != set(POLICY_YEARS):
            problems.append(
                f"council_impact {measure_id}: years "
                f"{sorted(got, key=str)}, not {list(POLICY_YEARS)}"
            )
    with_figures = {
        m.get("id")
        for m in results.get("measures", [])
        if m.get("budgetary_impact") is not None
    }
    without = sorted(set(years) - with_figures - {"package"}, key=str)
    if without:
        problems.append(
            f"council_impact: rows for {', '.join(map(str, without))}, which "
            "has no figures"
        )
    if cells:
        left_out = [
            m.get("id")
            for m in results.get("measures", [])
            if m.get("id") in with_figures and m.get("id") not in years
        ]
        if left_out:
            problems.append(
                f"council_impact: no rows for {', '.join(map(str, left_out))}, "
                "which have figures (the map would add them up as nothing)"
            )
    return problems


def floor_problems(results: dict) -> list[str]:
    """Figures that break their floor: a value with no survey-household
    band (made before #22) or a band under the floor, an exact count, or
    something that is not a band. Cells take ``DISCLOSURE_FLOOR``; each
    measure's cost and the package's Scotland-wide tables take
    ``HEADLINE_FLOOR``. The floors are the code's: a file cannot lower its
    own."""
    meta = results.get("meta", {})
    cell_floor, headline_floor = DISCLOSURE_FLOOR, HEADLINE_FLOOR
    checks, problems = [], []
    for key, floor in (
        ("disclosure_floor", cell_floor),
        ("headline_floor", headline_floor),
    ):
        if key in meta and meta[key] != floor:
            problems.append(f"meta.{key} is {meta[key]!r}, not {floor}")
    for table in FLOORED_TABLES:
        for cell in results.get(table, []):
            where = "{} cell {}/{}/{}".format(
                table,
                cell.get("measure_id"),
                cell.get(
                    "decile",
                    cell.get(
                        "band", cell.get("council_code", cell.get("age_band"))
                    ),
                ),
                cell.get("year"),
            )
            checks.append((where, cell, cell_floor, VALUE_KEYS))
    for table in HEADLINE_VALUE_TABLES:
        for row in results.get(table, []):
            where = f"{table} {row.get('measure_id')} {row.get('year')} {row.get('basis')}"
            checks.append((where, row, headline_floor, VALUE_KEYS))
    for row in results.get(SCATTER_TABLE, []):
        where = "{} cell {}/{}/{}/{}".format(
            SCATTER_TABLE,
            row.get("measure_id"),
            row.get("year"),
            row.get("income_band"),
            row.get("change_band"),
        )
        if "withheld" in row or row.get("households") is None:
            problems.append(
                f"{where}: a cell under the floor is left out of the table, "
                "never written as a row"
            )
        checks.append((where, row, cell_floor, ("households",)))
    for m in results.get("measures", []):
        for figure in m.get("budgetary_impact") or []:
            where = f"measure {m.get('id')} {figure.get('year')} cost"
            checks.append((where, figure, headline_floor, HEADLINE_KEYS))
    for table in HEADLINE_TABLES:
        for row in results.get(table, []):
            side = row.get("basis") or row.get("scenario") or ""
            where = f"{table} {row.get('year')} {side}".rstrip()
            checks.append((where, row, headline_floor, HEADLINE_KEYS))
    problems += [p for p in (_floor_problem(*c) for c in checks) if p]
    return problems


def _scalars(obj, path="$"):
    """Every value that is not a dict or list, with where it is."""
    if isinstance(obj, dict):
        for key, value in obj.items():
            yield from _scalars(value, f"{path}.{key}")
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            yield from _scalars(value, f"{path}[{i}]")
    else:
        yield path, obj


def _walk_keys(obj, path="$"):
    if isinstance(obj, dict):
        for key, value in obj.items():
            yield f"{path}.{key}", key
            yield from _walk_keys(value, f"{path}.{key}")
    elif isinstance(obj, list):
        for i, value in enumerate(obj):
            yield from _walk_keys(value, f"{path}[{i}]")


def baseline_problems(m: dict) -> list[str]:
    """A row decided before the statement (``in_baseline``) is in every
    simulation's baseline, so it names where it was decided (``origin``, a
    key of ``reforms.ORIGINS``, with its ``origin_label``) and carries no
    figure. A row the statement announces has no origin."""
    from scottish_budget.reforms import ORIGINS

    where = f"measure {m.get('id')}"
    origin, label = m.get("origin"), m.get("origin_label")
    if not m.get("in_baseline"):
        if origin is not None or label is not None:
            return [f"{where}: an origin on a row not in the baseline"]
        return []
    problems = []
    if origin not in ORIGINS:
        problems.append(f"{where}: baseline row without a known origin")
    elif label != ORIGINS[origin]:
        problems.append(f"{where}: origin_label is not {ORIGINS[origin]!r}")
    if m.get("budgetary_impact") is not None:
        problems.append(f"{where}: a baseline row with a figure")
    return problems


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
        if key == "n_records":
            problems.append(f"{where}: a Microcosm row count (not published)")
    for where, value in _scalars(results):
        if isinstance(value, float) and not math.isfinite(value):
            problems.append(f"{where}: not a finite number")
    for table, rows in results.items():
        if table == "council_impact":
            continue
        for where, key in _walk_keys(rows, f"$.{table}"):
            if key in ("council_code", "council_name"):
                problems.append(
                    f"{where}: a council row outside council_impact"
                )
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
        if status == "held":
            # Modelled, but with no population results: no figure of its
            # own anywhere in the file, and a public reason.
            if m.get("budgetary_impact") is not None:
                problems.append(f"measure {m['id']}: held but has a figure")
            if not m.get("reason"):
                problems.append(f"measure {m['id']}: held with no reason")
            for table in FIGURE_TABLES:
                if any(
                    r.get("measure_id") == m.get("id")
                    for r in results.get(table, [])
                ):
                    problems.append(f"measure {m['id']}: held but in {table}")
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
        problems += baseline_problems(m)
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
        "council_impact",
        "age_impact",
        "gini_change",
        "growth_effect",
        SCATTER_TABLE,
    ):
        for cell in results.get(table, []):
            measure_id = cell.get("measure_id")
            if not isinstance(measure_id, str) or measure_id not in ids:
                problems.append(
                    f"{table}: unknown measure {cell.get('measure_id')!r}"
                )
    problems += council_problems(results)
    problems += floor_problems(results)
    if problems:
        raise PublicationError("; ".join(problems))


def results_text(results: dict) -> str:
    """results.json exactly as it is written: UTF-8, and no NaN or
    infinity (``allow_nan=False`` refuses one)."""
    return (
        json.dumps(results, indent=2, ensure_ascii=False, allow_nan=False)
        + "\n"
    )


def manifest(results: dict) -> dict:
    """The SHA-256 of results.json as written (what ``shasum -a 256``
    prints for the file), for the G0/G5 clock table."""
    body = results_text(results)
    return {
        "sha256": hashlib.sha256(body.encode()).hexdigest(),
        "placeholder": bool(results.get("meta", {}).get("placeholder")),
        "measures": len(results.get("measures", [])),
    }
