import csv
from pathlib import Path

import pytest
from template_registry import TEMPLATE_IDS

from scottish_budget.pipeline import placeholder_results
from scottish_budget.reconcile import (
    ReconcileError,
    read_official,
    reconcile,
    unreasoned,
)
from scottish_budget.reforms import MEASURES
from scottish_budget.years import POLICY_YEARS

ROOT = Path(__file__).resolve().parents[1]
EXPECTED = ROOT / "data_inputs" / "expected_effects.csv"


def _write(tmp_path, rows):
    path = tmp_path / "official.csv"
    with open(path, "w", newline="") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=[
                "measure_id",
                "year",
                "official_value_bn",
                "official_source",
                "basis",
                "reason",
                "cause",
            ],
        )
        writer.writeheader()
        writer.writerows(rows)
    return path


def test_every_expected_effect_names_a_measure_and_a_policy_year(
    monkeypatch,
):
    # The expectations were written for the template; G1 may delete some
    # of its entries, so they are read against the template's ids too.
    from types import SimpleNamespace

    from scottish_budget import reconcile as module

    ids = {m.id for m in MEASURES} | set(TEMPLATE_IDS)
    with open(EXPECTED, newline="") as handle:
        for row in csv.DictReader(handle):
            assert row["measure_id"] in ids, row
            assert int(row["year"]) in POLICY_YEARS, row
    monkeypatch.setattr(
        module, "MEASURES", tuple(SimpleNamespace(id=i) for i in sorted(ids))
    )
    read_official(EXPECTED)


def test_unknown_ids_and_years_fail(tmp_path):
    path = _write(tmp_path, [{"measure_id": "nope", "year": "2035"}])
    with pytest.raises(ReconcileError, match="unknown measure.*not a policy"):
        read_official(path)


def test_big_gaps_need_a_reason_and_cause(tmp_path, template):
    results = placeholder_results()
    row = next(
        m for m in results["measures"] if m["id"] == "starter_basic_thresholds"
    )
    ours = row["budgetary_impact"][0]["value_bn"]
    official = [
        {
            "measure_id": "starter_basic_thresholds",
            "year": "2027",
            "official_value_bn": str(ours * 2),
        },
        {
            "measure_id": "starter_basic_thresholds",
            "year": "2028",
            "official_value_bn": str(row["budgetary_impact"][1]["value_bn"]),
        },
    ]
    rows = reconcile(results, read_official(_write(tmp_path, official)))
    assert [r["year"] for r in unreasoned(rows)] == [2027]
    official[0].update(
        reason="behaviour in the official figure", cause="basis"
    )
    rows = reconcile(results, read_official(_write(tmp_path, official)))
    assert unreasoned(rows) == []


def test_a_small_measures_gap_is_not_rounded_over_the_threshold(
    tmp_path, template
):
    """Ours at £19.5m against £18m is a gap of £1.5m, 8.3%: under the
    threshold. Rounded to £1m first it read £2m and 11.1%, and was flagged."""
    results = placeholder_results()
    row = next(
        m for m in results["measures"] if m["id"] == "starter_basic_thresholds"
    )
    for figure in row["budgetary_impact"]:
        if figure["year"] == 2027:
            figure["value_bn"] = -0.0195
        if figure["year"] == 2028:
            figure["value_bn"] = -0.0113
    official = [
        {
            "measure_id": "starter_basic_thresholds",
            "year": "2027",
            "official_value_bn": "-0.018",
        },
        {
            "measure_id": "starter_basic_thresholds",
            "year": "2028",
            "official_value_bn": "-0.011",
        },
    ]
    rows = reconcile(results, read_official(_write(tmp_path, official)))
    assert unreasoned(rows) == []
    assert [(r["gap_bn"], r["gap_pct"]) for r in rows] == [
        (-0.0015, -8.3),
        (-0.0003, -2.7),
    ]


def test_a_withheld_figure_is_flagged_not_compared(tmp_path, template):
    results = placeholder_results()
    row = next(
        m for m in results["measures"] if m["id"] == "starter_basic_thresholds"
    )
    next(f for f in row["budgetary_impact"] if f["year"] == 2027).update(
        value_bn=None,
        survey_households=None,
        withheld="fewer than 3 survey households",
    )
    official = [
        {
            "measure_id": "starter_basic_thresholds",
            "year": "2027",
            "official_value_bn": "-0.5",
        }
    ]
    (got,) = reconcile(results, read_official(_write(tmp_path, official)))
    assert got["flag"] == "ours withheld: fewer than 3 survey households"
    assert got["our_value_bn"] is None and got["gap_bn"] is None
    assert unreasoned([got]) == []


def test_a_value_that_is_not_a_number_is_named(tmp_path):
    """A figure copied from a PDF with a typographic minus sign is refused
    with the line it is on, not a traceback (review of #28)."""
    path = _write(
        tmp_path,
        [
            {
                "measure_id": "starter_basic_thresholds",
                "year": "2027",
                "official_value_bn": "−0.5",
            }
        ],
    )
    with pytest.raises(ReconcileError, match="line 2: official_value_bn"):
        read_official(path)


@pytest.mark.parametrize("value", ["nan", "NaN", "inf", "-Infinity"])
def test_a_value_that_is_not_finite_is_refused(tmp_path, value):
    path = _write(
        tmp_path,
        [
            {
                "measure_id": "starter_basic_thresholds",
                "year": "2027",
                "official_value_bn": value,
            }
        ],
    )
    with pytest.raises(ReconcileError, match="is not a number"):
        read_official(path)
