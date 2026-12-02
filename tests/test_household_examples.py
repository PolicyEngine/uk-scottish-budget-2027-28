"""An example household's full result without the engine: its shape, how
each measure's part and the interaction add up, the earnings sweep, and
the kept copy (a hit runs nothing; anything it rests on changing is a
miss). ``household.calculate`` is replaced by a stand-in whose figures are
arithmetic, never model output."""

import dataclasses
import json

import pytest
from calculator_helpers import same_household
from calculator_helpers import stand_in as service_stand_in

from scottish_budget import fingerprint, household_examples
from scottish_budget.calculator import (
    HouseholdImpactRequest,
    Runner,
    calculator_measures,
    household_impact,
)
from scottish_budget.household import (
    SCP_CLAIM_INPUT,
    UC_CLAIM_INPUT,
    earnings_grid,
    first_adult,
    presets,
)
from scottish_budget.household_examples import (
    DETAIL_FIELDS,
    detail_digest,
    example_detail,
    pending_detail,
)
from scottish_budget.measure_templates import threshold_change
from scottish_budget.models import Reform
from scottish_budget.reforms import SCP, Measure
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS

# The examples are for the Budget year; the registry holds however many
# policy years years.json lists
YEAR = BUDGET_YEAR
Y = str(YEAR)
# What the stand-in gives: net income rises 70p for each £1 of the first
# person's pay and £100 for each measure, and £7 more when two or more
# measures are in force together
TAKE_HOME = 0.7
EACH_MEASURE = 100.0
TOGETHER = 7.0


def a_measure(measure_id: str, weekly: float = 40.0, **fields) -> Measure:
    return Measure(
        reform=Reform(
            id=measure_id,
            name=f"Measure {measure_id}",
            parameter_changes=threshold_change(
                f"{SCP}.amount", {str(y): weekly for y in POLICY_YEARS}
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="high",
        topic="social_security",
        basis_note="",
        placeholder=False,
        publish=True,
        **fields,
    )


class StandIn:
    """A stand-in for ``household.calculate`` that records its runs."""

    def __init__(self):
        self.runs = []

    def __call__(
        self, situation, year, reforms=(), council_tax_bill=None, **wanted
    ):
        ids = [reform.id for reform in reforms]
        pay = next(iter(situation["people"].values())).get(
            "employment_income", {}
        )
        pay = pay.get(str(year), 0)
        self.runs.append(
            {
                "situation": situation,
                "measures": ids,
                "pay": pay,
                "bill": council_tax_bill,
                "programmes": bool(wanted.get("programmes")),
            }
        )
        net = 10_000.0 + TAKE_HOME * pay + EACH_MEASURE * len(ids)
        if len(ids) > 1:
            net += TOGETHER
        out = {"household_net_income": net, "income_tax": 0.0}
        if wanted.get("programmes"):
            out["programmes"] = [
                {
                    "id": "income_tax",
                    "label": "Income tax",
                    "kind": "tax",
                    "value": 0.3 * pay - EACH_MEASURE * len(ids),
                },
                {
                    "id": "tv_licence",
                    "label": "TV licence",
                    "kind": "tax",
                    "value": 0.0,
                },
                {
                    "id": "child_benefit",
                    "label": "Child benefit",
                    "kind": "benefit",
                    "value": 1_300.0,
                },
            ]
        return out


@pytest.fixture
def preset():
    return presets(YEAR)["single_25k"]


# --- The shape ----------------------------------------------------------


def test_a_detail_holds_the_contracts_fields(preset):
    one, two = a_measure("one"), a_measure("two")
    detail = example_detail(preset, [one, two], calculate=StandIn())
    assert tuple(detail) == DETAIL_FIELDS
    assert detail["measures"] == [
        {"id": "one", "name": "Measure one", "placeholder": False},
        {"id": "two", "name": "Measure two", "placeholder": False},
    ]
    # A tax or benefit the household has none of on either side is left out
    assert [row["id"] for row in detail["programmes"]] == [
        "income_tax",
        "child_benefit",
    ]
    tax = detail["programmes"][0]
    assert set(tax) == {"id", "label", "kind", "baseline", "reform", "change"}
    assert tax["kind"] == "tax"
    assert tax["change"] == round(tax["reform"] - tax["baseline"], 2) == -200
    assert [set(row) for row in detail["by_measure"]] == [
        {"id", "name", "change"}
    ] * 2
    assert isinstance(detail["interaction"], float)
    # Everything in it can be written to results.json as it is
    assert json.loads(json.dumps(detail, allow_nan=False)) == detail


def test_the_council_tax_is_the_examples_bill_as_the_service_gives_one(preset):
    detail = example_detail(preset, [a_measure("one")], calculate=StandIn())
    assert detail["council_tax"] == {
        "year_label": "2026-27",
        "bill": preset["council_tax"],
        "basis": "scotland",
        # One adult lives there
        "single_person_discount": 0.25,
        "exempt": False,
        "band": "C",
    }
    couple = presets(YEAR)["couple_two_children_uc"]
    of_two = example_detail(couple, [], calculate=StandIn())["council_tax"]
    assert of_two["single_person_discount"] == 0.0 and of_two["band"] == "B"
    # A preset with no bill has no council tax to describe
    no_bill = {k: v for k, v in preset.items() if k != "council_tax"}
    assert example_detail(no_bill, [], calculate=StandIn())["council_tax"] is (
        None
    )


def test_a_row_before_the_run_holds_every_field_as_null():
    assert pending_detail() == dict.fromkeys(DETAIL_FIELDS)


# --- Each measure's part -------------------------------------------------


def test_each_measure_and_the_interaction_add_up_to_the_change(preset):
    calculate = StandIn()
    detail = example_detail(
        preset, [a_measure("one"), a_measure("two")], calculate=calculate
    )
    assert detail["by_measure"] == [
        {"id": "one", "name": "Measure one", "change": EACH_MEASURE},
        {"id": "two", "name": "Measure two", "change": EACH_MEASURE},
    ]
    # The change (£207) less the measures' own parts (£100 each)
    assert detail["interaction"] == TOGETHER
    # Current law and the measures together, with their taxes and
    # benefits, then one run for each measure by itself, all at the
    # example's own pay
    first = calculate.runs[:4]
    assert [run["measures"] for run in first] == [
        [],
        ["one", "two"],
        ["one"],
        ["two"],
    ]
    assert [run["programmes"] for run in first] == [True, True, False, False]
    assert {run["pay"] for run in first} == {25_000}


def test_one_measure_is_its_own_effect_without_another_run(preset):
    calculate = StandIn()
    detail = example_detail(preset, [a_measure("one")], calculate=calculate)
    assert detail["by_measure"] == [
        {"id": "one", "name": "Measure one", "change": EACH_MEASURE}
    ]
    assert detail["interaction"] == 0
    # Current law and the measure with their taxes and benefits, then the
    # two sweeps: no run of the measure alone
    own_pay = [run for run in calculate.runs if run["programmes"]]
    assert len(own_pay) == 2
    assert len(calculate.runs) == 2 + 2 * len(earnings_grid())


def test_without_a_measure_nothing_changes_and_current_law_runs_once(preset):
    calculate = StandIn()
    hidden = a_measure("hidden", calculator=False)
    detail = example_detail(preset, [hidden], calculate=calculate)
    # A measure the calculator does not show is not applied
    assert detail["measures"] == [] and detail["by_measure"] == []
    assert detail["interaction"] == 0
    assert all(row["change"] == 0 for row in detail["programmes"])
    assert all(p["baseline"] == p["reform"] for p in detail["earnings_curve"])
    assert all(run["measures"] == [] for run in calculate.runs)
    assert len(calculate.runs) == 1 + len(earnings_grid())


def test_the_arithmetic_is_the_services(registry):
    # The same household through the service and as an example: the
    # measures, the taxes and benefits, each measure's part and the
    # interaction are the same, from the same stand-in.
    preset = presets(YEAR)["couple_two_children_uc"]
    measures = calculator_measures("provisional")
    assert len(measures) == 2

    def calculate(
        situation, year, reforms=(), council_tax_bill=None, **wanted
    ):
        return service_stand_in(
            {
                "situation": situation,
                "year": year,
                "measures": [reform.id for reform in reforms],
                "programmes": wanted.get("programmes", False),
                "council_tax": {"bill": council_tax_bill},
            }
        )

    detail = example_detail(preset, measures, calculate=calculate)
    answer = household_impact(
        HouseholdImpactRequest(
            year=YEAR, household=same_household(preset), include=["by_measure"]
        ),
        "provisional",
        Runner(run_one=service_stand_in),
    )
    for part in ("measures", "programmes", "by_measure", "interaction"):
        assert detail[part] == answer[part], part
    assert answer["interaction"] != 0
    assert set(answer["council_tax"]) <= set(detail["council_tax"])


# --- Across earnings -----------------------------------------------------


def test_the_curve_runs_from_nothing_to_150000_in_5000_steps(preset):
    detail = example_detail(
        preset, [a_measure("one"), a_measure("two")], calculate=StandIn()
    )
    curve = detail["earnings_curve"]
    assert [point["gross"] for point in curve] == list(
        range(0, 150_001, 5_000)
    )
    assert len(curve) == 31
    for point in curve:
        assert set(point) == {"gross", "baseline", "reform"}
        assert point["baseline"] == 10_000 + TAKE_HOME * point["gross"]
        assert point["reform"] - point["baseline"] == pytest.approx(
            2 * EACH_MEASURE + TOGETHER
        )


def test_the_sweep_varies_the_first_adults_pay_and_nothing_else():
    preset = presets(YEAR)["couple_two_children_uc"]
    calculate = StandIn()
    example_detail(preset, [a_measure("one")], calculate=calculate)
    assert first_adult(preset["situation"], YEAR) == "adult_1"
    swept = calculate.runs[2:]
    assert sorted({run["pay"] for run in swept}) == earnings_grid()
    for run in calculate.runs:
        people = run["situation"]["people"]
        # The second adult and the children are as the example has them
        assert {
            name: person
            for name, person in people.items()
            if name != "adult_1"
        } == {
            name: person
            for name, person in preset["situation"]["people"].items()
            if name != "adult_1"
        }
        assert (
            run["situation"]["households"]
            == (preset["situation"]["households"])
        )
        # Every run starts from the example's own 2026-27 bill
        assert run["bill"] == preset["council_tax"]
    # The example itself is left as it was
    assert preset["situation"]["people"]["adult_1"]["employment_income"] == {
        Y: 18_000
    }


def test_an_example_that_does_not_claim_keeps_that_in_every_run():
    preset = {**presets(YEAR)["lone_parent_under_one"], "claims": False}
    calculate = StandIn()
    example_detail(preset, [a_measure("one")], calculate=calculate)
    for run in calculate.runs:
        unit = run["situation"]["benunits"]["benunit"]
        assert unit[UC_CLAIM_INPUT] == {Y: False}
        assert run["situation"]["people"]["baby"][SCP_CLAIM_INPUT] == {
            Y: False
        }


def test_a_sweep_of_its_own_is_used_as_given(preset):
    seen = []

    def sweep(situation, year, reforms=(), council_tax_bill=None):
        seen.append(([reform.id for reform in reforms], council_tax_bill))
        return [1_000.0 + len(reforms)] * len(earnings_grid())

    calculate = StandIn()
    detail = example_detail(
        preset, [a_measure("one")], calculate=calculate, sweep=sweep
    )
    assert seen == [
        ([], preset["council_tax"]),
        (["one"], preset["council_tax"]),
    ]
    assert len(calculate.runs) == 2
    assert detail["earnings_curve"][3] == {
        "gross": 15_000,
        "baseline": 1_000.0,
        "reform": 1_001.0,
    }
    with pytest.raises(ValueError):
        example_detail(
            preset, [], calculate=StandIn(), sweep=lambda *a, **k: [1.0]
        )


# --- The kept copy --------------------------------------------------------


@pytest.fixture
def cache(tmp_path):
    return tmp_path / "kept" / "household_examples.json"


def test_the_same_example_again_is_returned_with_no_run(preset, cache):
    measures = [a_measure("one"), a_measure("two")]
    calculate = StandIn()
    first = example_detail(
        preset, measures, calculate=calculate, cache_path=cache
    )
    runs = len(calculate.runs)
    assert runs > 0 and cache.is_file()
    again = example_detail(
        preset, measures, calculate=calculate, cache_path=cache
    )
    assert len(calculate.runs) == runs
    # The same detail, key for key in the same order: results.json is
    # written the same whether the detail was computed or kept
    assert json.dumps(again) == json.dumps(first)
    # Equal measures built again are the same measures
    rebuilt = [a_measure("one"), a_measure("two")]
    example_detail(preset, rebuilt, calculate=calculate, cache_path=cache)
    assert len(calculate.runs) == runs


def test_a_changed_measure_is_computed_again(preset, cache):
    calculate = StandIn()

    def detail(*measures):
        before = len(calculate.runs)
        example_detail(
            preset, list(measures), calculate=calculate, cache_path=cache
        )
        return len(calculate.runs) > before

    one, two = a_measure("one"), a_measure("two")
    assert detail(one, two) is True
    assert detail(one, two) is False
    # Another value, another name, another order, one fewer, and a measure
    # now marked a placeholder
    assert detail(a_measure("one", weekly=45.0), two) is True
    renamed = dataclasses.replace(
        one, reform=one.reform.model_copy(update={"name": "Renamed"})
    )
    assert detail(renamed, two) is True
    assert detail(two, one) is True
    assert detail(one) is True
    assert detail(dataclasses.replace(one, placeholder=True), two) is True
    # Each is kept beside the others: going back runs nothing
    assert detail(one, two) is False
    assert detail(one) is False
    assert len(json.loads(cache.read_text())) == 6


def test_a_changed_forecast_is_computed_again(preset, cache, monkeypatch):
    calculate = StandIn()
    measures = [a_measure("one")]
    example_detail(preset, measures, calculate=calculate, cache_path=cache)
    runs = len(calculate.runs)
    stored = fingerprint.forecast_parameter_changes()
    path = next(iter(stored))
    period = next(iter(stored[path]))
    changed = {**stored, path: {**stored[path], period: 0.123456}}
    with monkeypatch.context() as patch:
        patch.setattr(
            fingerprint, "forecast_parameter_changes", lambda: changed
        )
        example_detail(preset, measures, calculate=calculate, cache_path=cache)
        assert len(calculate.runs) == 2 * runs
    # Back on the forecast it was kept under, it is a hit again
    example_detail(preset, measures, calculate=calculate, cache_path=cache)
    assert len(calculate.runs) == 2 * runs


def test_another_engine_other_code_or_another_household_is_computed_again(
    preset, cache, monkeypatch
):
    calculate = StandIn()
    measures = [a_measure("one")]

    def ran(example=preset):
        before = len(calculate.runs)
        example_detail(
            example, measures, calculate=calculate, cache_path=cache
        )
        return len(calculate.runs) > before

    assert ran() is True
    assert ran() is False
    with monkeypatch.context() as patch:
        patch.setattr(
            household_examples,
            "installed_versions",
            lambda: {"policyengine-uk": "0.0.0"},
        )
        assert ran() is True
    with monkeypatch.context() as patch:
        patch.setattr(household_examples, "code_fingerprint", lambda: "other")
        assert ran() is True
    assert ran({**preset, "claims": False}) is True
    assert ran({**preset, "council_tax": preset["council_tax"] + 1}) is True
    assert ran(presets(YEAR + 1)["single_25k"]) is True
    assert ran() is False


def test_the_code_digest_reads_the_modules_that_compute_a_detail(monkeypatch):
    before = household_examples.code_fingerprint()
    assert before == household_examples.code_fingerprint()
    assert "scottish_budget.household_examples" in (
        household_examples.CODE_MODULES
    )
    assert "scottish_budget.calculator" in household_examples.CODE_MODULES
    monkeypatch.setattr(
        household_examples,
        "CODE_MODULES",
        household_examples.CODE_MODULES[:-1],
    )
    assert household_examples.code_fingerprint() != before


def test_a_stand_ins_detail_is_never_kept_as_the_engines(
    preset, tmp_path, monkeypatch
):
    real = tmp_path / "real" / "household_examples.json"
    monkeypatch.setattr(household_examples, "CACHE_PATH", real)
    measures = [a_measure("one")]
    # No path given: a stand-in's detail is not kept at all
    example_detail(preset, measures, calculate=StandIn())
    assert not real.exists()
    # Given the engine's own file, it is kept under another digest
    example_detail(preset, measures, calculate=StandIn(), cache_path=real)
    applied = [m for m in measures if m.calculator]
    assert list(json.loads(real.read_text())) == [
        detail_digest(preset, applied, "stand-in")
    ]
    assert detail_digest(preset, applied, "stand-in") != detail_digest(
        preset, applied, "engine"
    )


def test_a_file_that_cannot_be_read_is_computed_again_and_replaced(
    preset, cache
):
    cache.parent.mkdir(parents=True)
    cache.write_text("{ not json", encoding="utf-8")
    calculate = StandIn()
    measures = [a_measure("one")]
    detail = example_detail(
        preset, measures, calculate=calculate, cache_path=cache
    )
    (entry,) = json.loads(cache.read_text()).values()
    assert entry == {"label": preset["label"], "detail": detail}
    # An entry that lacks a field is not returned
    kept = json.loads(cache.read_text())
    for body in kept.values():
        del body["detail"]["earnings_curve"]
    cache.write_text(json.dumps(kept), encoding="utf-8")
    runs = len(calculate.runs)
    again = example_detail(
        preset, measures, calculate=calculate, cache_path=cache
    )
    assert len(calculate.runs) > runs and again == detail


def test_the_file_is_written_whole_or_not_at_all(preset, cache, monkeypatch):
    calculate = StandIn()
    example_detail(
        preset, [a_measure("one")], calculate=calculate, cache_path=cache
    )
    whole = cache.read_text()
    # Only the file itself is left beside it
    assert [p.name for p in cache.parent.iterdir()] == [cache.name]

    def fails(*args, **kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(household_examples.os, "replace", fails)
    with pytest.raises(OSError):
        example_detail(
            preset, [a_measure("two")], calculate=calculate, cache_path=cache
        )
    assert cache.read_text() == whole
    assert [p.name for p in cache.parent.iterdir()] == [cache.name]
