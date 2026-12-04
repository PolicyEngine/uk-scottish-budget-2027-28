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
from template_registry import TEMPLATE

from scottish_budget import national, pipeline, publication, reforms, sign_off
from scottish_budget.calculator import calculator_measures
from scottish_budget.models import Reform
from scottish_budget.national import summarise
from scottish_budget.reforms import Measure
from scottish_budget.years import POLICY_YEARS

# A structural measure with nothing to run yet, as new_band_before_higher is
# in the template before its modifier is written. Kept here, with the frozen
# template, so these tests do not depend on what G1 leaves in the registry.
WAITING = Measure(
    reform=Reform(
        id="new_band_before_higher",
        name="New band before the higher rate",
        description="A new band between the intermediate and higher rates.",
    ),
    route="dashboard-structural",
    cause="formula",
    likelihood="low",
    topic="income_tax",
    basis_note="",
    placeholder_sign=1,
)


@pytest.fixture(autouse=True)
def frozen_registry(template, monkeypatch):
    """The frozen template registry (``conftest.template``) with the
    waiting structural measure, in place of the live registry: G1 deletes
    and fills live measures, and these tests are about the rule."""
    _registry(monkeypatch, (*TEMPLATE, WAITING))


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
            "policyengine": "6.22.0",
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


HELD = "Our estimate is still being checked."


@pytest.fixture
def held(monkeypatch):
    """The SCP rise held out of the file, with the sign-off switch off."""
    monkeypatch.setattr(sign_off, "REQUIRED", False)
    _registry(
        monkeypatch,
        _real(scp_increase={"held": HELD}, starter_basic_thresholds={}),
    )
    return reforms.measure("scp_increase")


def test_a_held_measure_is_left_out_of_every_run(held, tmp_path):
    kept = ["starter_basic_thresholds"]
    assert [m.id for m in reforms.computable()] == kept
    assert [m.id for m in reforms.publishable()] == kept
    for provisional in (True, False):
        package = pipeline.package_measures(provisional)
        assert [m.id for m in package] == kept
    assert [m.id for m in calculator_measures("published")] == kept
    for run in (pipeline.run_one, pipeline.run_councils):
        with pytest.raises(pipeline.CombineError, match="held out"):
            run(held.id, out_dir=tmp_path)


@pytest.mark.parametrize("has_run", [True, False])
def test_a_held_measure_is_listed_with_its_reason_and_no_figure(
    held, tmp_path, has_run
):
    """With a run from before it was held, or none: a ledger row, which the
    page, the release check and the briefing list with its reason."""
    _write_day(tmp_path, reforms.computable())
    if has_run:
        (tmp_path / f"{held.id}.json").write_text(
            json.dumps(_partial(held.id, pipeline.partial_fingerprint(held)))
        )
    results, receipt = pipeline.combine(
        out_dir=tmp_path, with_households=False
    )
    row = next(r for r in results["measures"] if r["id"] == held.id)
    assert row["status"] == row["route"] == "ledger"
    assert row["route_label"] == "Recorded, not modelled"
    assert row["reason"] == HELD
    assert row["budgetary_impact"] is None
    assert receipt["measures_scored"] == ["starter_basic_thresholds"]
    assert held.id not in receipt["placeholders_dropped"]


@pytest.fixture
def population_held(monkeypatch):
    """The SCP rise held from the population results only."""
    monkeypatch.setattr(sign_off, "REQUIRED", False)
    _registry(
        monkeypatch,
        _real(
            scp_increase={"population_held": HELD}, starter_basic_thresholds={}
        ),
    )
    return reforms.measure("scp_increase")


def test_a_measure_held_from_the_population_stays_in_the_calculator(
    population_held, tmp_path
):
    """No population figure, package or council run of it in the file, but
    it is computable and the calculator, the examples and their service
    (``calculator_measures``) have it."""
    both = ["starter_basic_thresholds", "scp_increase"]
    assert sorted(m.id for m in reforms.computable()) == sorted(both)
    assert [m.id for m in reforms.publishable()] == [
        "starter_basic_thresholds"
    ]
    for provisional in (True, False):
        package = pipeline.package_measures(provisional)
        assert [m.id for m in package] == ["starter_basic_thresholds"]
    assert sorted(m.id for m in calculator_measures("published")) == sorted(
        both
    )
    assert pipeline._status(population_held) == ("held", HELD)

    _write_day(tmp_path, [reforms.measure("starter_basic_thresholds")])
    (tmp_path / "scp_increase.json").write_text(
        json.dumps(
            _partial(
                "scp_increase",
                pipeline.partial_fingerprint(population_held),
            )
        )
    )
    results, receipt = pipeline.combine(
        out_dir=tmp_path, with_households=False
    )
    row = next(r for r in results["measures"] if r["id"] == "scp_increase")
    assert row["status"] == "held" and row["route"] == "dashboard-param"
    assert row["reason"] == HELD and row["budgetary_impact"] is None
    assert receipt["measures_scored"] == ["starter_basic_thresholds"]
    assert receipt["measures_held"] == ["scp_increase"]
    for table in publication.FIGURE_TABLES:
        assert all(
            r.get("measure_id") != "scp_increase" for r in results[table]
        ), table


def test_the_household_rows_apply_a_population_held_measure(
    population_held, tmp_path, monkeypatch
):
    """The examples and the curves are given it too, in registry order."""
    seen = {}

    def rows(measures, calculate=None):
        seen["examples"] = [m.id for m in measures]
        return []

    def curves(measures, curve=None):
        seen["curves"] = [m.id for m in measures]
        return [], []

    monkeypatch.setattr(pipeline, "household_rows", rows)
    monkeypatch.setattr(pipeline, "income_tax_curve_tables", curves)
    monkeypatch.setattr(pipeline, "check_engine", lambda: None)
    monkeypatch.setattr(pipeline, "what_changes_rows", lambda m, p=None: {})
    _write_day(tmp_path, [reforms.measure("starter_basic_thresholds")])
    pipeline.combine(out_dir=tmp_path, calculate=object(), curve=object())
    order = [
        m.id
        for m in reforms.MEASURES
        if m.id in ("starter_basic_thresholds", "scp_increase")
    ]
    assert seen["examples"] == seen["curves"] == order


def test_a_held_row_with_a_figure_or_no_reason_is_refused(
    population_held, tmp_path
):
    _write_day(tmp_path, [reforms.measure("starter_basic_thresholds")])
    results, _ = pipeline.combine(out_dir=tmp_path, with_households=False)
    row = next(r for r in results["measures"] if r["id"] == "scp_increase")
    for change, message in (
        ({"reason": ""}, "held with no reason"),
        ({"budgetary_impact": [{"year": 2027}]}, "held but has a figure"),
    ):
        bad = {
            **results,
            "measures": [
                {**m, **(change if m["id"] == "scp_increase" else {})}
                for m in results["measures"]
            ],
        }
        with pytest.raises(publication.PublicationError, match=message):
            publication.validate_results(bad)
    bad = dict(results)
    bad["decile_impact"] = [{"measure_id": "scp_increase", "year": 2027}]
    with pytest.raises(publication.PublicationError, match="held but in"):
        publication.validate_results(bad)
    assert row["status"] == "held"


def test_a_package_that_covers_a_held_measure_is_refused(held, tmp_path):
    """The package run of G2 still has it: the final file needs another."""
    _write_day(tmp_path, [reforms.measure("starter_basic_thresholds"), held])
    with pytest.raises(pipeline.CombineError, match="other measures"):
        pipeline.combine(out_dir=tmp_path, with_households=False)


def test_a_run_that_changes_nobody_is_written_and_flagged(
    monkeypatch, tmp_path, capsys
):
    """Flagged, not refused (Max's review of #36): values left at current
    law at G1 are the usual cause, but a real measure that small still has
    figures, and refusing it would stop the final file."""
    from scottish_budget import cli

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
    code = cli.main(
        [
            "generate",
            "--reforms",
            "starter_basic_thresholds",
            "--partial-dir",
            str(tmp_path),
        ]
    )
    assert code == 0
    written = json.loads(
        (tmp_path / "starter_basic_thresholds.json").read_text()
    )
    assert pipeline.changes_nobody(written)
    assert "changes no Scottish household" in capsys.readouterr().err

    monkeypatch.setattr(
        national,
        "run_measure",
        lambda measure, dataset_path=None: {
            "measure_id": measure.id,
            "any_change": {"2027": False, "2028": True},
        },
    )
    path = pipeline.run_one("starter_basic_thresholds", out_dir=tmp_path)
    assert not pipeline.changes_nobody(json.loads(path.read_text()))
    # Partials from before the flag existed carry no ``any_change``.
    assert not pipeline.changes_nobody({"budgetary_impact": []})


def test_a_baseline_only_measure_says_why_it_is_not_run(monkeypatch):
    """The package run and the example households score against current
    law, so a measure that changes only its baseline is not run, and its
    reason says so (Max's review of #36)."""
    path = "gov.hmrc.income_tax.rates.scotland.rates[1].rate"
    m = reforms.measure("starter_basic_thresholds")
    baseline_only = dataclasses.replace(
        m,
        placeholder=False,
        reform=m.reform.model_copy(
            update={
                "parameter_changes": {},
                "baseline_parameter_changes": {path: {"2027": 0.2}},
            }
        ),
    )
    reason = reforms.not_computable_reason(baseline_only)
    assert "only its baseline" in reason
    assert pipeline._status(baseline_only) == (
        "pending",
        "Not run: the measure changes only its baseline.",
    )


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
        "is_hbai_dependent_child": np.tile([False, True], n),
        "hbai_person_type": np.tile(["WORKING_AGE_ADULT", "CHILD"], n),
        "in_relative_poverty_bhc": np.zeros(2 * n),
        "in_relative_poverty_ahc": np.zeros(2 * n),
    }


def test_summarise_says_whether_anyone_moves_by_more_than_a_pound():
    base = {y: _frame() for y in POLICY_YEARS}
    same = summarise("m", base, base)
    assert same["any_change"] == {str(y): False for y in POLICY_YEARS}
    pennies = {y: _frame(change=0.5) for y in POLICY_YEARS}
    assert not any(summarise("m", base, pennies)["any_change"].values())
    gain = {y: _frame(change=50.0) for y in POLICY_YEARS}
    assert all(summarise("m", base, gain)["any_change"].values())


def test_empty_values_are_not_a_baseline_change():
    """Both dicts empty: nothing to run, and nothing in the baseline either
    (Max's second review of #36)."""
    m = reforms.measure("starter_basic_thresholds")
    empty = dataclasses.replace(
        m,
        placeholder=False,
        reform=m.reform.model_copy(
            update={"parameter_changes": {}, "baseline_parameter_changes": {}}
        ),
    )
    assert reforms.not_computable_reason(empty) == (
        "it has no parameter values and no modifier yet"
    )
    assert pipeline._status(empty) == (
        "pending",
        "Not run yet: no parameter values or modifier.",
    )


def test_a_baseline_modifier_alone_is_not_run(monkeypatch):
    """A custom baseline with nothing on the reform side: the package run
    and the example households score against current law, so it is not
    run (before, ``is_structural`` counted the baseline modifier)."""
    m = reforms.measure("starter_basic_thresholds")
    baseline_only = dataclasses.replace(
        m,
        placeholder=False,
        reform=m.reform.model_copy(
            update={
                "parameter_changes": {},
                "baseline_simulation_modifier": lambda sim: sim,
            }
        ),
    )
    assert "only its baseline" in reforms.not_computable_reason(baseline_only)
    # In the registry, so computable() is asked about this copy
    _registry(
        monkeypatch,
        tuple(baseline_only if x.id == m.id else x for x in reforms.MEASURES),
    )
    assert baseline_only.id not in [x.id for x in reforms.computable()]


def test_a_council_run_follows_the_same_rule(monkeypatch, tmp_path):
    """``run_councils`` refuses what ``run_one`` refuses, so council and
    national runs follow one rule (the council session's note on #36)."""
    _registry(
        monkeypatch,
        _real(new_band_before_higher={}, starter_basic_thresholds={}),
    )
    with pytest.raises(pipeline.CombineError, match="no modifier yet"):
        pipeline.run_councils("new_band_before_higher", out_dir=tmp_path)
