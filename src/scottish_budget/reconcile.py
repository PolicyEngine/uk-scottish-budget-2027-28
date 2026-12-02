"""G3: join our figures to the official costings and flag the gaps.

The official file is a CSV with one row per measure and fiscal year:
``measure_id, year, official_value_bn, official_post_behavioural_bn,
official_source, basis, reason, cause``. ``year`` is the first calendar
year of the fiscal year (2027 for 2027-28). Values are £bn, negative a
cost. ``official_value_bn`` is the figure reconciled: the Commission's
static costing where it publishes one (each tax measure), else its single
figure (social security). ``official_post_behavioural_bn``, its figure
after behaviour, is shown beside ours on the page and never reconciled;
blank where there is none.

Every row must name a registry measure and a policy year, or the command
fails. A gap over ``THRESHOLD`` (10%) needs a written reason and a cause
class; rows that lack one are flagged and the command exits non-zero, so
G3 is not passed until every flagged gap has a reason. The final
``combine`` refuses such a gap too (``pipeline.check_reconciled``).

Cause guidance (docs/RUNBOOK.md, "Gap reasons at G3"): a gap against a
costing that includes behaviour (one with no static figure), or a grant
to councils, is ``basis``; take-up or caseload (``data_calibration``)
applies only where the costing has no behaviour in it.
"""

import csv
import math
from pathlib import Path

from scottish_budget.national import COST_DECIMALS
from scottish_budget.reforms import CAUSES, MEASURES
from scottish_budget.years import POLICY_YEARS

THRESHOLD = 0.10
COLUMNS = (
    "measure_id",
    "year",
    "official_value_bn",
    "official_post_behavioural_bn",
    "official_source",
    "basis",
    "reason",
    "cause",
)
OUT_COLUMNS = (
    "measure_id",
    "year",
    "our_value_bn",
    "official_value_bn",
    "gap_bn",
    "gap_pct",
    "basis",
    "reason",
    "cause",
    "flag",
)


class ReconcileError(ValueError):
    pass


def read_official(path) -> list[dict]:
    # utf-8-sig: Excel's "CSV UTF-8" starts the file with a byte-order mark
    try:
        with open(path, newline="", encoding="utf-8-sig") as handle:
            reader = csv.DictReader(handle)
            rows, lines = [], []
            for row in reader:
                rows.append(row)
                # The file's own line, as DictReader skips blank lines
                lines.append(reader.line_num)
    except UnicodeDecodeError as error:
        # Excel's plain "CSV" writes a £, a dash or a curly quote in the
        # machine's own encoding
        raise ReconcileError(
            f"{path} is not UTF-8 (byte {error.start}): save it as "
            '"CSV UTF-8", then run this again'
        ) from error
    known = {m.id for m in MEASURES}
    problems = []
    for i, row in zip(lines, rows):
        if row.get("measure_id") not in known:
            problems.append(
                f"line {i}: unknown measure {row.get('measure_id')!r}"
            )
        try:
            # A short row leaves its missing cells None
            year = int((row.get("year") or "").strip())
        except ValueError:
            year = None
        if year not in POLICY_YEARS:
            problems.append(
                f"line {i}: year {row.get('year')!r} not a policy year"
            )
        cause = (row.get("cause") or "").strip()
        if cause and cause not in CAUSES:
            problems.append(f"line {i}: unknown cause {cause!r}")
        value = (row.get("official_value_bn") or "").strip()
        try:
            if value and not math.isfinite(float(value)):
                raise ValueError(value)
        except ValueError:
            problems.append(
                f"line {i}: official_value_bn {value!r} is not a number "
                "(a figure copied from a PDF may carry a typographic minus "
                "sign or a thousands separator: type it plainly)"
            )
    if problems:
        raise ReconcileError("; ".join(problems))
    _check_after_behaviour(rows, lines)
    return rows


def _check_after_behaviour(rows: list[dict], lines=None) -> None:
    """Refuse an official figure that is not a plain, finite number.

    The figure compared is official_value_bn: the Commission's static
    costing for a tax measure, or its one figure for social security. Its
    figure after behaviour (official_post_behavioural_bn, optional) only
    rides beside it, so a row with that alone would leave reconcile nothing
    to compare and still pass. A figure copied from a PDF may carry a
    typographic minus or a thousands separator, and "nan" or "inf" would
    pass float(). Each is refused here, naming its line, before G3 can pass
    on it.
    """
    problems = []
    seen = {}
    lines = lines or range(2, len(rows) + 2)
    for i, row in zip(lines, rows):
        # The year as read_official reads it, so "2027" and "+2027" are one year
        try:
            year = int((row.get("year") or "").strip())
        except ValueError:
            year = (row.get("year") or "").strip()
        key = (row.get("measure_id"), year)
        if key in seen:
            problems.append(
                f"line {i}: {key[0]} {key[1]} appears twice (also line "
                f"{seen[key]}): one row per measure and year"
            )
        seen.setdefault(key, i)
        for column in ("official_value_bn", "official_post_behavioural_bn"):
            text = (row.get(column) or "").strip()
            if not text:
                continue
            try:
                number = float(text)
            except ValueError:
                number = None
            if number is None or not math.isfinite(number):
                problems.append(
                    f"line {i}: {column} {text!r} is not a number (type "
                    "it plainly: a hyphen for minus, no thousands "
                    "separator)"
                )
        after = (row.get("official_post_behavioural_bn") or "").strip()
        if after and not (row.get("official_value_bn") or "").strip():
            problems.append(
                f"line {i}: official_post_behavioural_bn without "
                "official_value_bn (the figure compared: the static "
                "costing, or the Commission's one figure)"
            )
    if problems:
        raise ReconcileError("; ".join(problems))


def _ours(results: dict) -> dict[tuple[str, int], dict]:
    out = {}
    for m in results.get("measures", []):
        for f in m.get("budgetary_impact") or []:
            out[(m["id"], f["year"])] = f
    return out


def reconcile(results: dict, official: list[dict]) -> list[dict]:
    ours = _ours(results)
    rows = []
    for row in official:
        key = (row["measure_id"], int(row["year"]))
        figure = ours.get(key) or {}
        our = figure.get("value_bn")
        # A short row leaves its missing cells None
        value = (row.get("official_value_bn") or "").strip()
        theirs = float(value) if value else None
        gap = gap_pct = None
        flag = ""
        if figure.get("withheld"):
            # Below the floor: no figure of ours to set beside theirs.
            flag = f"ours withheld: {figure['withheld']}"
        elif our is None or theirs is None:
            flag = "no figure to compare"
        else:
            # To the precision our costs are kept at (£0.1m): rounded to
            # £1m first, a £1.5m gap on an £18m costing read as £2m and
            # 11%, over the threshold, when it is 8%.
            gap = round(our - theirs, COST_DECIMALS)
            if theirs:
                gap_pct = round(100 * gap / abs(theirs), 1)
            big = (
                abs(gap) > THRESHOLD * abs(theirs) if theirs else abs(gap) > 0
            )
            if big and not (row.get("reason") and row.get("cause")):
                flag = "gap over 10% without a reason and cause"
        rows.append(
            {
                "measure_id": key[0],
                "year": key[1],
                "our_value_bn": our,
                "official_value_bn": theirs,
                "gap_bn": gap,
                "gap_pct": gap_pct,
                "basis": row.get("basis") or "",
                "reason": row.get("reason") or "",
                "cause": row.get("cause") or "",
                "flag": flag,
            }
        )
    return rows


def write_rows(rows: list[dict], path) -> Path:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=OUT_COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    return path


def unreasoned(rows: list[dict]) -> list[dict]:
    return [r for r in rows if r["flag"].startswith("gap over")]
