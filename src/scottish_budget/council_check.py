"""The disclosure check of a results file's council table, council by
council, for the integrator to read before release
(``scottish-budget council-check``). Kept apart from ``councils.py``, whose
code every partial's fingerprint reads, so a change here re-runs nothing."""

from scottish_budget.national import PARTNER
from scottish_budget.publication import BAND_MOST, COUNCILS

# A council's mark when it is not shown.
HIDDEN = ("withheld (under the floor)", "withheld (partner)", "missing")


def _year_label(year) -> str:
    return f"{year}-{str(year + 1)[-2:]}"


def council_check(results: dict) -> str:
    """The disclosure check of a results file's council table, council by
    council, as Markdown for the integrator to read before release.

    It shows what the file publishes and nothing more: each cell's band of
    survey households, or that it is withheld and why (under the floor, or
    as a partner so subtraction cannot recover a withheld council). No
    count is shown, so the check can be read wherever the file can."""
    cells = results.get("council_impact", [])
    meta = results.get("meta", {})
    columns = sorted({(c["measure_id"], c["year"]) for c in cells})
    by_key = {
        (c["council_code"], c["measure_id"], c["year"]): c for c in cells
    }

    def mark(cell):
        if cell is None:
            return "missing"
        if cell.get("withheld") == PARTNER:
            return "withheld (partner)"
        if cell.get("withheld"):
            return "withheld (under the floor)"
        band = cell.get("survey_households")
        # Only a published band, never what a malformed file holds there.
        return band if band in BAND_MOST else "not a band"

    lines = [
        "# Council results: disclosure check",
        "",
        f"- Results status: {meta.get('status')}; local-area file: "
        f"{meta.get('local_area_dataset')}.",
        f"- Floor: {meta.get('disclosure_floor')} survey households whose "
        "net income changes by more than £1, in every council cell. A "
        "withheld council's partner is withheld with it, so the councils "
        "cannot be subtracted from Scotland's figure. At G1 no measure "
        "contains another's changes, so one measure's cells cannot give "
        "back another's. Differences between a measure's years are not "
        "checked.",
        "- Council results are per measure. The package is not published by "
        "council: beside the measures' cells, its cell less the other "
        "measures' would give back a withheld one.",
        "- Survey households appear only as bands (<10, 10–29, 30+).",
        "",
    ]
    if not columns:
        return "\n".join([*lines, "No council cells in this file.", ""])
    lines += [
        "| Measure | Year | Shown | Under the floor | Partners | Missing |",
        "|---|---|---|---|---|---|",
    ]
    for measure_id, year in columns:
        marks = [
            mark(by_key.get((code, measure_id, year))) for code, _ in COUNCILS
        ]
        lines.append(
            f"| {measure_id} | {_year_label(year)} | "
            f"{sum(m not in HIDDEN for m in marks)} | "
            f"{marks.count('withheld (under the floor)')} | "
            f"{marks.count('withheld (partner)')} | "
            f"{marks.count('missing')} |"
        )
    lines += [
        "",
        "| Council | Code | "
        + " | ".join(f"{m} {_year_label(y)}" for m, y in columns)
        + " |",
        "|---|---|" + "---|" * len(columns),
    ]
    for code, name in COUNCILS:
        lines.append(
            f"| {name} | `{code}` | "
            + " | ".join(mark(by_key.get((code, m, y))) for m, y in columns)
            + " |"
        )
    return "\n".join(lines) + "\n"
