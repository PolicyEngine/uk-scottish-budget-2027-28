"""The child poverty table measures relative poverty, as the page says.

In policyengine-uk, ``in_poverty_bhc`` and ``in_poverty_ahc`` are HBAI's
absolute line; relative poverty, below 60% of the year's median, is
``in_relative_poverty_bhc`` and ``in_relative_poverty_ahc``. A fake
simulation serves both, with different children poor on each, through
``national._read`` to ``summarise``, so the rows show which the table
read. No engine.
"""

from types import SimpleNamespace

import numpy as np

from scottish_budget import national
from scottish_budget.years import POLICY_YEARS

HOUSEHOLDS = 40
RELATIVE = {"in_relative_poverty_bhc", "in_relative_poverty_ahc"}
ABSOLUTE = {"in_poverty_bhc", "in_poverty_ahc"}


class FakeSimulation:
    """Named arrays for ``national._read``, as the engine serves them.

    Every household is Scottish, is its own survey household and has one
    adult and one child. ``poor`` maps a poverty variable to how many
    households, from the first, are poor on it. Records what is asked."""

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
                "is_child": np.tile([False, True], n),
                "income_tax": np.zeros(2 * n),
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
    # none poor, then all, so rows read from it would show 0 and 1.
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
    assert RELATIVE <= asked and not ABSOLUTE & asked
    rows = national.summarise("m", base, reform)["poverty"]
    assert len(rows) == 2 * len(POLICY_YEARS)
    # Each child weighs 100.
    expected = {"bhc": (0.5, 0.25, -1000), "ahc": (0.75, 0.625, -500)}
    for row in rows:
        got = (row["baseline_rate"], row["reform_rate"], row["change_count"])
        assert got == expected[row["basis"]]
