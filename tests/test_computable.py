"""One rule for what is computed (review of #28 at db1be33, item 2).

The file's status (``pipeline._status``), the package run
(``reforms.computable``) and a single run (``pipeline.run_one``) all follow
``reforms.not_computable_reason``, so a measure that leaves placeholder
before it has anything to run, or that a data limit blocks, is never run,
never priced at £0 and never makes ``combine`` refuse the package."""

import dataclasses
import json

import numpy as np
import pytest

from scottish_budget import national, pipeline, reforms
from scottish_budget.national import summarise
from scottish_budget.years import POLICY_YEARS


def _registry(monkeypatch, measures):
    by_id = {m.id: m for m in measures}
    monkeypatch.setattr(reforms, "MEASURES", measures)
    monkeypatch.setattr(reforms, "_BY_ID", by_id)
    monkeypatch.setattr(pipeline, "MEASURES", measures)
    monkeypatch.setattr(pipeline, "measure", lambda i: by_id[i])


def _real(**changes):
    """The registry with these measures out of placeholder (and changed)."""
    return tuple(
        dataclasses.replace(m, placeholder=False, **changes.get(m.id, {}))
        if m.id in changes
        else m
        for m in reforms.MEASURES
    )


def _partial(measure_id, fingerprint):
    return {
        "measure_id": measure_id,
        "fingerprint": fingerprint,
        "budgetary_impact": [
            {
                "year": y,
                "label": str(y),
                "value_bn": -0.1,
                "survey_households": "30+",
            }
            for y in POLICY_YEARS
        ],
        "decile_impact": [],
        "winners_losers": [],
        "poverty": [],
        "versions": {
            "policyengine": "6.20.3",
            "policyengine-uk": "2.179.2",
            "policyengine-core": "3.34.10",
        },
        "provenance": {
            "runtime_dataset": pipeline.DATA_BUILD.id,
            "runtime_dataset_sha256": pipeline.DATA_BUILD.sha256,
        },
    }


def _write_day(tmp_path, scored):
    for m in scored:
        (tmp_path / f"{m.id}.json").write_text(
            json.dumps(_partial(m.id, pipeline.partial_fingerprint(m)))
        )
    package = _partial("package", pipeline.package_fingerprint(scored))
    package["measures"] = [m.id for m in scored]
    package["council_tax_bands"] = []
    package["scotland_vs_rest_of_uk"] = []
    (tmp_path / "package.json").write_text(json.dumps(package))


def test_a_structural_measure_waiting_for_its_modifier(monkeypatch, tmp_path):
    """G1 takes new_band_before_higher out of placeholder before its
    modifier is written: it is pending, left out of the package, refused
    by run_one, and combine still accepts the day's package."""
    _registry(
        monkeypatch,
        _real(new_band_before_higher={}, starter_basic_thresholds={}),
    )
    m = reforms.measure("new_band_before_higher")
    assert not m.reform.parameter_changes
    assert not m.reform.is_structural()
    assert pipeline._status(m)[0] == "pending"
    assert [x.id for x in reforms.computable()] == ["starter_basic_thresholds"]
    with pytest.raises(pipeline.CombineError, match="no modifier yet"):
        pipeline.run_one("new_band_before_higher", out_dir=tmp_path)

    _write_day(tmp_path, reforms.computable())
    results, _ = pipeline.combine(
        provisional=True, out_dir=tmp_path, with_households=False
    )
    row = next(
        r for r in results["measures"] if r["id"] == "new_band_before_higher"
    )
    assert row["status"] == "pending"
    assert row["budgetary_impact"] is None


def test_a_blocking_data_limit_keeps_a_measure_out_of_every_run(
    monkeypatch, tmp_path
):
    _registry(
        monkeypatch,
        _real(
            scp_increase={"data_limits": ("adp_carried_as_pip",)},
            starter_basic_thresholds={},
        ),
    )
    m = reforms.measure("scp_increase")
    assert pipeline._status(m)[0] == "not-computable"
    assert "scp_increase" not in [x.id for x in reforms.computable()]
    assert "scp_increase" not in [
        x.id for x in pipeline.package_measures(provisional=True)
    ]
    with pytest.raises(pipeline.CombineError, match="data limit"):
        pipeline.run_one("scp_increase", out_dir=tmp_path)

    _write_day(tmp_path, reforms.computable())
    results, _ = pipeline.combine(
        provisional=True, out_dir=tmp_path, with_households=False
    )
    row = next(r for r in results["measures"] if r["id"] == "scp_increase")
    assert (
        row["status"] == "not-computable" and row["budgetary_impact"] is None
    )


def test_run_one_refuses_a_run_that_changes_nobody(monkeypatch, tmp_path):
    _registry(monkeypatch, _real(starter_basic_thresholds={}))
    monkeypatch.setattr(pipeline, "installed_versions", lambda: {})
    monkeypatch.setattr(
        national,
        "run_measure",
        lambda measure, dataset_path=None: {
            "measure_id": measure.id,
            "any_change": {str(y): False for y in POLICY_YEARS},
        },
    )
    with pytest.raises(pipeline.CombineError, match="changes no Scottish"):
        pipeline.run_one("starter_basic_thresholds", out_dir=tmp_path)
    assert not (tmp_path / "starter_basic_thresholds.json").exists()

    monkeypatch.setattr(
        national,
        "run_measure",
        lambda measure, dataset_path=None: {
            "measure_id": measure.id,
            "any_change": {"2027": False, "2028": True},
        },
    )
    path = pipeline.run_one("starter_basic_thresholds", out_dir=tmp_path)
    assert path.exists()


def _frame(n=400, change=0.0):
    rows = np.arange(n, dtype=float)
    return {
        "in_scotland": rows % 2 == 0,
        "person_in_scotland": np.repeat(rows % 2 == 0, 2),
        "survey_household": np.arange(n),
        "person_survey_household": np.repeat(np.arange(n), 2),
        "household_weight": np.full(n, 100.0),
        "person_weight": np.full(2 * n, 100.0),
        "household_net_income": 20_000 + 100 * rows + change,
        "equiv_household_net_income": 20_000 + 100 * rows,
        "household_count_people": np.full(n, 2.0),
        "is_child": np.tile([False, True], n),
        "in_poverty_bhc": np.zeros(2 * n),
        "in_poverty_ahc": np.zeros(2 * n),
    }


def test_summarise_says_whether_anyone_moves_by_more_than_a_pound():
    base = {y: _frame() for y in POLICY_YEARS}
    same = summarise("m", base, base)
    assert same["any_change"] == {str(y): False for y in POLICY_YEARS}
    pennies = {y: _frame(change=0.5) for y in POLICY_YEARS}
    assert not any(summarise("m", base, pennies)["any_change"].values())
    gain = {y: _frame(change=50.0) for y in POLICY_YEARS}
    assert all(summarise("m", base, gain)["any_change"].values())
