"""An example household's full result on the pinned engine: one hand-built
household and one registry measure, no microdata. Run with
``uv run --extra model pytest -m engine -k example_detail``.

It checks behaviour, never a figure: the curve passes through the
example's own net income, the taxes and benefits account for the change,
and a second call is answered from the kept copy without the engine.
"""

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget import engine, household  # noqa: E402
from scottish_budget.calculator import calculator_measures  # noqa: E402
from scottish_budget.household import (  # noqa: E402
    calculate,
    earnings_grid,
    presets,
    situation_for,
)
from scottish_budget.household_examples import (  # noqa: E402
    DETAIL_FIELDS,
    example_detail,
)

EXAMPLE = "single_45k"


def test_an_example_detail_adds_up_and_is_kept(tmp_path, monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("an example must not read survey data")

    import huggingface_hub
    import policyengine_uk

    for name in ("hf_hub_download", "snapshot_download"):
        monkeypatch.setattr(huggingface_hub, name, refuse, raising=False)
    monkeypatch.setattr(engine, "build_microsimulation", refuse)
    monkeypatch.setattr(engine, "fetch_certified_file", refuse)
    monkeypatch.setattr(policyengine_uk.Microsimulation, "__init__", refuse)

    # The first measure the registry can run in the calculator, whatever
    # it is on the day
    measures = calculator_measures("placeholder")[:1]
    if not measures:
        pytest.skip("the registry has no measure the calculator can run")
    (measure,) = measures
    preset = presets()[EXAMPLE]
    year, bill = preset["year"], preset["council_tax"]
    cache = tmp_path / "household_examples.json"

    detail = example_detail(preset, measures, cache_path=cache)

    assert tuple(detail) == DETAIL_FIELDS
    assert [m["id"] for m in detail["measures"]] == [measure.id]
    assert detail["council_tax"]["bill"] == bill

    # The curve passes through the example's own net income on each side
    situation = situation_for(preset)
    pay = situation["people"]["adult"]["employment_income"][str(year)]
    curve = detail["earnings_curve"]
    assert [point["gross"] for point in curve] == earnings_grid()
    at_its_pay = curve[earnings_grid().index(pay)]
    base = calculate(situation, year, (), council_tax_bill=bill)
    new = calculate(situation, year, [measure.reform], council_tax_bill=bill)
    assert at_its_pay["baseline"] == pytest.approx(
        base["household_net_income"], abs=0.01
    )
    assert at_its_pay["reform"] == pytest.approx(
        new["household_net_income"], abs=0.01
    )
    # More pay never means less net income for a single earner here
    nets = [point["baseline"] for point in curve]
    assert nets == sorted(nets) and nets[0] < nets[-1]

    # One measure: its own part is the change, with nothing left over
    change = round(
        new["household_net_income"] - base["household_net_income"], 2
    )
    assert detail["by_measure"] == [
        {"id": measure.id, "name": measure.reform.name, "change": change}
    ]
    assert detail["interaction"] == 0

    # Market income is fixed, so the taxes and benefits account for it
    rows = detail["programmes"]
    assert rows and {row["kind"] for row in rows} <= {"tax", "benefit"}
    moved = sum(
        row["change"] if row["kind"] == "benefit" else -row["change"]
        for row in rows
    )
    assert moved == pytest.approx(change, abs=0.01 * (len(rows) + 1))

    # Asked again, it is the kept copy: no simulation is built
    monkeypatch.setattr(household, "_simulation", refuse)
    assert example_detail(preset, measures, cache_path=cache) == detail
