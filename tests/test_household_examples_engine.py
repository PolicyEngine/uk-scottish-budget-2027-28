"""The example households on the pinned engine: hand-built households and
registry measures, no microdata. Run with
``uv run --extra model pytest -m engine -k examples_engine``.

They check behaviour, never a figure. The examples run together, one
simulation a policy side for all of them and every policy year, and each
must get what a simulation of its own in one year gives it; what makes up
its net income must add up to it; and a second call is answered from the
kept runs without the engine.
"""

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget import engine, household  # noqa: E402
from scottish_budget.calculator import calculator_measures  # noqa: E402
from scottish_budget.household import (  # noqa: E402
    GROUP_SIGNS,
    calculate,
    calculate_together,
    in_years,
    income_tax_curves,
    presets,
    rest_of_uk_twin,
    situation_for,
    with_earnings,
)
from scottish_budget.household_examples import (  # noqa: E402
    DETAIL_FIELDS,
    example_rows,
)
from scottish_budget.years import CALCULATOR_YEARS  # noqa: E402


@pytest.fixture(autouse=True)
def no_survey_data(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("an example must not read survey data")

    import huggingface_hub
    import policyengine_uk

    for name in ("hf_hub_download", "snapshot_download"):
        monkeypatch.setattr(huggingface_hub, name, refuse, raising=False)
    monkeypatch.setattr(engine, "build_microsimulation", refuse)
    monkeypatch.setattr(engine, "fetch_certified_file", refuse)
    monkeypatch.setattr(policyengine_uk.Microsimulation, "__init__", refuse)
    return refuse


@pytest.fixture(scope="module")
def measures():
    """Every measure the registry can run in the calculator, whatever they
    are on the day."""
    found = calculator_measures("placeholder")
    if not found:
        pytest.skip("the registry has no measure the calculator can run")
    return found


@pytest.fixture(scope="module")
def together(measures):
    """Every example with every measure in one simulation, in every policy
    year, across earnings and with its twin."""
    runs = calculate_together(
        [
            {
                "situation": in_years(preset, CALCULATOR_YEARS),
                "council_tax_bill": preset["council_tax"],
                "sweep": True,
                "twin": True,
            }
            for preset in presets().values()
        ],
        next(iter(presets().values()))["year"],
        [m.reform for m in measures],
        CALCULATOR_YEARS,
    )
    return dict(zip(presets(), runs, strict=True))


def alone(example, measures, household, year, **wanted):
    """One household of an example's in a simulation of its own."""
    return calculate(
        household,
        year,
        [m.reform for m in measures],
        council_tax_bill=presets()[example]["council_tax"],
        **wanted,
    )


@pytest.mark.parametrize("example", list(presets()))
def test_an_example_run_with_the_others_is_as_if_run_alone(
    example, together, measures
):
    preset, run = presets()[example], together[example]
    own = alone(
        example,
        measures,
        situation_for(preset),
        preset["year"],
        programmes=True,
    )
    assert run["household_net_income"] == pytest.approx(
        own["household_net_income"], abs=0.005
    )
    for mine, its in zip(run["programmes"], own["programmes"], strict=True):
        assert mine["id"] == its["id"]
        assert mine["value"] == pytest.approx(its["value"], abs=0.005)
        assert [child["value"] for child in mine["children"]] == (
            pytest.approx(
                [child["value"] for child in its["children"]], abs=0.005
            )
        )


# Between them: benefits, a rent, two adults and children; rental profit,
# and the Carer Support Payment, each of which only one example is given
@pytest.mark.parametrize(
    "example",
    [
        "couple_two_children_uc",
        "landlord_45k",
        "carer_part_time",
    ],
)
def test_its_twin_its_sweep_and_its_later_years_are_too(
    example, together, measures
):
    preset, run = presets()[example], together[example]
    situation, year = situation_for(preset), preset["year"]

    def net(household, in_year=year):
        return alone(example, measures, household, in_year)[
            "household_net_income"
        ]

    twin = net(rest_of_uk_twin(situation, year))
    assert run["twin_net_income"] == pytest.approx(twin, abs=0.005)
    at = run["sweep"]["grid"].index(50_000)
    assert run["sweep"]["net"][at] == pytest.approx(
        net(with_earnings(situation, year, 50_000)), abs=0.005
    )
    # In that year alone, its council tax bill grown to it
    later = CALCULATOR_YEARS[-1]
    assert run["net_income_by_year"][str(later)] == pytest.approx(
        net(in_years(preset, [later]), later), abs=0.005
    )


def test_every_example_adds_up_and_is_kept(
    tmp_path, monkeypatch, no_survey_data, measures
):
    # Two measures, so that each is run by itself too
    two = measures[:2]
    cache = tmp_path / "household_examples.json"
    rows = example_rows(presets(), two, cache_path=cache)
    assert [row["id"] for row in rows] == list(presets())
    sides = {"baseline": "baseline_net_income", "reform": "reform_net_income"}
    for row in rows:
        key = row["id"]
        for field in DETAIL_FIELDS:
            assert row[field] is not None, (key, field)
        for side, figure in sides.items():
            # Income and benefits, less taxes and pension contributions,
            # are net income, to the penny
            total = sum(
                GROUP_SIGNS[p["group"]] * p[side] for p in row["programmes"]
            )
            assert round(total, 2) == row[figure], (key, side)
            assert row["sweep"]["own_point"][side] == row[figure], key
            assert row["by_year"][0][side] == row[figure], key
            for point, parts in zip(
                row["sweep"]["points"],
                row["sweep"]["net_income_parts"][side],
                strict=True,
            ):
                assert round(sum(parts.values()), 2) == point[side], key
        # Current law leaves nothing over for an "other" row
        assert not any(
            p["id"].startswith("other_") and p["baseline"]
            for p in row["programmes"]
        ), key
        for part in row["by_measure"]:
            moved = sum(
                GROUP_SIGNS[p["group"]] * p["change"]
                for p in part["programmes"]
            )
            assert round(moved, 2) == part["change"], (key, part["id"])
        assert [m["id"] for m in row["measures"]] == [m.id for m in two]
        assert [y["year"] for y in row["by_year"]] == list(CALCULATOR_YEARS)
    # A single earner: more pay never means less net income
    single = next(row for row in rows if row["id"] == "single_45k")
    nets = [point["baseline"] for point in single["sweep"]["points"]]
    assert nets == sorted(nets) and nets[0] < nets[-1]
    at = {p["employment_income"]: p for p in single["sweep"]["points"]}
    assert at[45_000]["baseline"] == single["baseline_net_income"]

    # Asked again, they are the kept runs: no simulation is built
    monkeypatch.setattr(household, "_simulation", no_survey_data)
    assert example_rows(presets(), two, cache_path=cache) == rows
    # And in another order of measures, only the package would be. The day
    # can leave the calculator a single measure, which has no other order.
    if len(two) > 1:
        with pytest.raises(AssertionError):
            example_rows(presets(), two[::-1], cache_path=cache)


def test_a_curves_household_run_with_the_others_is_as_if_run_alone(measures):
    year = next(iter(presets().values()))["year"]
    y = str(year)
    reforms = [m.reform for m in measures]
    curves = {c["id"]: c["rows"] for c in income_tax_curves(year, reforms)}
    assert list(curves) == [
        "single_earner",
        "couple_one_earner",
        "couple_two_earners",
        "pensioner",
        "landlord",
    ]
    for key, rows in curves.items():
        assert [row["gross"] for row in rows] == list(
            range(0, 150_001, 1_000)
        ), key

    def alone(people, reforms=()):
        situation = {
            "people": people,
            "benunits": {"benunit": {"members": list(people)}},
            "households": {
                "household": {
                    "members": list(people),
                    "region": {y: "SCOTLAND"},
                    "council_tax_band": {y: "C"},
                }
            },
        }
        return (
            calculate(situation, year, reforms)["income_tax"],
            calculate(rest_of_uk_twin(situation, year), year)["income_tax"],
        )

    couple = {
        name: {"age": {y: 40}, "employment_income": {y: 30_000}}
        for name in ("a", "b")
    }
    scotland, rest_of_uk = alone(couple, reforms)
    at = curves["couple_two_earners"][60]
    assert at["scotland_with_measures"] == pytest.approx(scotland, abs=0.01)
    assert at["rest_of_uk"] == pytest.approx(rest_of_uk, abs=0.01)
    pensioner = {
        "p": {
            "age": {y: 70},
            "state_pension": {y: household.state_pension_amount(year)},
            "private_pension_income": {y: 20_000},
        }
    }
    scotland, rest_of_uk = alone(pensioner)
    at = curves["pensioner"][20]
    assert at["scotland_current_law"] == pytest.approx(scotland, abs=0.01)
    assert at["rest_of_uk"] == pytest.approx(rest_of_uk, abs=0.01)
    # The single adult's rows are the table the marginal-rate card reads
    (first, *_) = household.single_earner_rows(
        [{"id": "single_earner", "rows": curves["single_earner"]}], year
    )
    assert list(first) == [
        "year",
        "gross",
        "scotland_current_law",
        "scotland_with_measures",
        "rest_of_uk",
    ]
