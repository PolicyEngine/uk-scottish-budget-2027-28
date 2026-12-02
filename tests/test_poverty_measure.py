"""The child poverty table measures relative poverty among dependent
children, as the Scottish Government counts both.

In policyengine-uk, ``in_poverty_bhc`` and ``in_poverty_ahc`` are HBAI's
absolute line, and ``is_child`` is everyone under 18. The table reads
relative poverty, below 60% of the year's median
(``in_relative_poverty_bhc`` and ``in_relative_poverty_ahc``), among
HBAI's dependent children (``is_hbai_dependent_child``). A fake
simulation serves both of each pair, with different people poor or
counted on each, through ``national._read`` to ``summarise``, so the rows
show which the table read. The engine test checks the names against the
pinned release.
"""

from types import SimpleNamespace

import numpy as np
import pytest

from scottish_budget import national
from scottish_budget.years import POLICY_YEARS

HOUSEHOLDS = 40
RELATIVE = {"in_relative_poverty_bhc", "in_relative_poverty_ahc"}
ABSOLUTE = {"in_poverty_bhc", "in_poverty_ahc"}
DEPENDENT_CHILD = "is_hbai_dependent_child"
UNDER_18 = "is_child"


class FakeSimulation:
    """Named arrays for ``national._read``, as the engine serves them.

    Every household is Scottish, is its own survey household and has one
    adult and one dependent child. Under 18 marks both people in the
    first 10 households instead, so rows counted on it would differ.
    ``poor`` maps a poverty variable to how many households, from the
    first, are poor on it. Records what is asked."""

    def __init__(self, poor):
        n = HOUSEHOLDS
        self.arrays = {
            "household": {
                "country": np.full(n, "SCOTLAND"),
                "household_weight": np.full(n, 100.0),
                "household_net_income": np.full(n, 20_000.0),
                "equiv_household_net_income": 20_000 + 100 * np.arange(n),
                "household_count_people": np.full(n, 2.0),
                "council_tax_band": np.full(n, "C"),
            },
            "person": {
                "country": np.full(2 * n, "SCOTLAND"),
                "person_weight": np.full(2 * n, 100.0),
                DEPENDENT_CHILD: np.tile([False, True], n),
                "hbai_person_type": np.tile(["WORKING_AGE_ADULT", "CHILD"], n),
                UNDER_18: np.repeat(np.arange(n) < 10, 2),
                "income_tax": np.zeros(2 * n),
                # For the tables by age, inequality and growth
                # (national.distribution_tables), which _read also serves
                "age": np.tile([40.0, 8.0], n),
                "household_net_income": np.full(2 * n, 20_000.0),
                "equiv_hbai_household_net_income": np.repeat(
                    20_000.0 + 100 * np.arange(n), 2
                ),
                "equiv_hbai_household_net_income_ahc": np.repeat(
                    17_000.0 + 100 * np.arange(n), 2
                ),
                **{
                    name: np.repeat(np.arange(n) < count, 2)
                    for name, count in poor.items()
                },
            },
        }
        self.sources = {
            "household": np.arange(n),
            "person": np.repeat(np.arange(n), 2),
        }
        self.asked = set()

    def calculate(self, name, year, map_to):
        self.asked.add(name)
        return SimpleNamespace(values=self.arrays[map_to][name])


def _read(monkeypatch, poor):
    sim = FakeSimulation(poor)
    monkeypatch.setattr(
        national,
        "survey_household_ids",
        lambda sim, year, map_to="household": sim.sources[map_to],
    )
    return national._read(sim, POLICY_YEARS), sim.asked


def test_child_poverty_rows_read_relative_poverty(monkeypatch):
    # Relative: half the children poor before housing costs and three in
    # four after, and the measure lifts 10 and 5 of them out. Absolute:
    # none poor, then all, so rows read from it would show 0 and 1. Rows
    # counted on everyone under 18 would show 1 before the measure.
    base, asked = _read(
        monkeypatch,
        {
            "in_relative_poverty_bhc": 20,
            "in_relative_poverty_ahc": 30,
            "in_poverty_bhc": 0,
            "in_poverty_ahc": 0,
        },
    )
    reform, _ = _read(
        monkeypatch,
        {
            "in_relative_poverty_bhc": 10,
            "in_relative_poverty_ahc": 25,
            "in_poverty_bhc": HOUSEHOLDS,
            "in_poverty_ahc": HOUSEHOLDS,
        },
    )
    assert RELATIVE | {DEPENDENT_CHILD} <= asked
    assert not (ABSOLUTE | {UNDER_18}) & asked
    rows = national.summarise("m", base, reform)["poverty"]
    # One row for each group on each basis in each year.
    assert sorted(
        (row["year"], row["basis"], row["group"]) for row in rows
    ) == sorted(
        (year, basis, group)
        for year in POLICY_YEARS
        for basis in ("bhc", "ahc")
        for group in national.POVERTY_GROUPS
    )
    # Each person weighs 100, and a poor household's adult is poor with its
    # child: the same rates for children, working-age adults and all
    # people, and twice the count for all people. Nobody is a pensioner.
    expected = {"bhc": (0.5, 0.25, -1000), "ahc": (0.75, 0.625, -500)}
    for row in rows:
        got = (row["baseline_rate"], row["reform_rate"], row["change_count"])
        rate_before, rate_after, count = expected[row["basis"]]
        if row["group"] == "pensioners":
            assert "withheld" in row and got == (None, None, None)
        elif row["group"] == "all":
            assert got == (rate_before, rate_after, 2 * count)
        else:
            assert got == (rate_before, rate_after, count)


@pytest.mark.engine
def test_the_pinned_release_has_every_variable_the_reader_asks_for(
    monkeypatch,
):
    """A release that renamed one would otherwise fail mid-run."""
    from policyengine_uk import CountryTaxBenefitSystem

    _, asked = _read(monkeypatch, dict.fromkeys(RELATIVE, 0))
    variables = CountryTaxBenefitSystem().variables
    assert sorted(asked - set(variables)) == []
    entities = {
        **dict.fromkeys(RELATIVE, "household"),
        DEPENDENT_CHILD: "person",
    }
    for name, entity in entities.items():
        variable = variables[name]
        assert (variable.entity.key, variable.value_type) == (entity, bool)
