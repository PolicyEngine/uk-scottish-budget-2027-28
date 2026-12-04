"""The rest of the UK's rules on the pinned engine: hand-built households,
no microdata. Run with ``uv run --extra model pytest -m engine -k ruk``.

The package run's twin (``national._rest_of_uk_rules``) puts each Scottish
household under England's rules: the devolved policies follow, the rest of
the household stays its own, and a household elsewhere is left alone. The
store reads each side's figures for the Scottish rows."""

import types

import numpy as np
import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget.national import (  # noqa: E402
    ONE_SIDE_ONLY,
    STORE_HOUSEHOLD,
    _rest_of_uk_rules,
    _store_fixed,
    _store_side,
)
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS  # noqa: E402

Y = BUDGET_YEAR


def _every_year(value):
    return {year: value for year in POLICY_YEARS}


def _situation():
    """A lone parent on Universal Credit and a pensioner over the winter
    payments' income line, in Scotland, and the same pensioner in Wales."""

    def pensioner(i):
        return {
            "age": _every_year(72),
            "state_pension": {Y: 13_036},
            "private_pension_income": {Y: 30_000},
            "person_household_id": _every_year(i),
            "person_benunit_id": _every_year(i),
        }

    def place(i):
        return {
            "person_household_id": _every_year(i),
            "person_benunit_id": _every_year(i),
        }

    people = {
        "parent": {
            "age": _every_year(30),
            "employment_income": {Y: 15_000},
            **place(1),
        },
        "child_1": {"age": _every_year(4), **place(1)},
        "child_2": {"age": _every_year(7), **place(1)},
        "pensioner": pensioner(2),
        "welsh_pensioner": pensioner(3),
    }
    groups = {
        "h1": ["parent", "child_1", "child_2"],
        "h2": ["pensioner"],
        "h3": ["welsh_pensioner"],
    }
    regions = {"h1": "SCOTLAND", "h2": "SCOTLAND", "h3": "WALES"}
    return {
        "people": people,
        "benunits": {k: {"members": v} for k, v in groups.items()},
        "households": {
            k: {
                "members": v,
                "region": _every_year(regions[k]),
                "council_tax_band": _every_year("C"),
                "household_id": _every_year(int(k[1])),
            }
            for k, v in groups.items()
        },
    }


class _Weighted:
    """A situation's simulation answering as a Microsimulation does
    (``.values``, text for a category)."""

    def __init__(self, sim):
        self.sim = sim

    def calculate(self, name, year, map_to=None):
        values = self.sim.calculate(name, year, map_to=map_to)
        if hasattr(values, "decode_to_str"):
            values = values.decode_to_str()
        return types.SimpleNamespace(values=np.asarray(values))


@pytest.fixture(scope="module")
def sides():
    from policyengine_uk import Simulation
    from policyengine_uk.utils.scenario import Scenario

    ours = Simulation(situation=_situation())
    twin = Simulation(
        situation=_situation(),
        scenario=Scenario(simulation_modifier=_rest_of_uk_rules),
    )
    return ours, twin


def _household(sim, name, year=Y):
    return np.asarray(
        sim.calculate(name, year, map_to="household"), dtype=float
    )


def test_a_scottish_home_under_englands_rules_and_a_welsh_one_as_it_is(sides):
    ours, twin = sides
    for year in POLICY_YEARS:
        assert list(_Weighted(twin).calculate("country", year).values) == [
            "ENGLAND",
            "ENGLAND",
            "WALES",
        ]
    # Income tax on the rest-of-UK schedule
    assert not np.asarray(twin.calculate("pays_scottish_income_tax", Y))[
        :4
    ].any()
    # No Scottish Child Payment; England's winter payment for Scotland's
    scp = (
        _household(ours, "scottish_child_payment"),
        _household(twin, "scottish_child_payment"),
    )
    assert scp[0][0] > 0 and scp[1][0] == 0
    assert (
        _household(ours, "pawhp")[1] > 0 and _household(twin, "pawhp")[1] == 0
    )
    assert _household(twin, "winter_fuel_allowance")[1] > 0
    # The household's own incomes stay its own; the Welsh one is untouched
    for name in ("household_market_income",):
        assert (
            _household(ours, name).tolist() == _household(twin, name).tolist()
        )
    assert _household(ours, "household_net_income")[2] == pytest.approx(
        _household(twin, "household_net_income")[2]
    )


def test_the_store_reads_each_side_for_the_scottish_rows(sides):
    ours, twin = sides
    scot = np.array([True, True, False])
    pscot = np.array([True, True, True, True, False])
    base = {
        year: {
            "in_scotland": scot,
            "person_in_scotland": pscot,
            "household_weight": np.ones(3),
            "person_weight": np.ones(5),
            "survey_household": np.array([101, 102, 103]),
            "household_count_people": np.array([3.0, 1.0, 1.0]),
            "council_tax_band": np.array(["C"] * 3),
            "is_hbai_dependent_child": np.array(
                [False, True, True, False, False]
            ),
            "hbai_person_type": np.array(
                [
                    "WORKING_AGE_ADULT",
                    "CHILD",
                    "CHILD",
                    "PENSIONER",
                    "PENSIONER",
                ]
            ),
        }
        for year in POLICY_YEARS
    }
    arrays = _store_fixed(_Weighted(ours), base)
    arrays.update(_store_side(_Weighted(ours), base, "current_law"))
    arrays.update(_store_side(_Weighted(twin), base, "rest_of_uk"))
    h, p = f"{Y}.household.", f"{Y}.person."
    assert arrays[p + "household"].tolist() == [0, 0, 0, 1]
    assert arrays[p + "family_type"].tolist()[:3] == ["LONE_PARENT"] * 3
    for side, sim in (("current_law", ours), ("rest_of_uk", twin)):
        for name in STORE_HOUSEHOLD:
            assert arrays[f"{h}{side}.{name}"] == pytest.approx(
                np.round(_household(sim, name)[scot], 2)
            ), name
        one_side = sum(_household(sim, n) for n in ONE_SIDE_ONLY)[scot]
        assert arrays[f"{h}{side}.one_side_only"] == pytest.approx(
            np.round(one_side, 2)
        )
    # The lone parent's Scottish Child Payment is the difference the twin
    # takes away: in Scotland and not in the rest of the UK
    assert arrays[f"{h}current_law.scottish_child_payment"][0] > 0
    assert arrays[f"{h}rest_of_uk.scottish_child_payment"][0] == 0
