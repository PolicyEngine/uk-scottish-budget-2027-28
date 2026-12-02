"""The engine nests calls deeper than Python's default limit once the
baseline's modifiers wrap a formula: the outlook's first read of 2025-26
failed with RecursionError on the first data run (2 December 2026). Every
function that builds a simulation raises the limit first."""

import inspect
import sys

from scottish_budget import engine, household


def test_the_limit_is_raised_and_never_lowered(monkeypatch):
    seen = []
    monkeypatch.setattr(sys, "setrecursionlimit", seen.append)
    monkeypatch.setattr(sys, "getrecursionlimit", lambda: 1000)
    engine.deepen_recursion_limit()
    assert seen == [engine.RECURSION_LIMIT]
    monkeypatch.setattr(sys, "getrecursionlimit", lambda: 50_000)
    engine.deepen_recursion_limit()
    assert seen == [engine.RECURSION_LIMIT]


def test_the_limit_covers_the_depth_measured_with_a_margin():
    """About 1,100 calls on the deepest read measured; Python's default is
    1,000."""
    assert engine.RECURSION_LIMIT >= 2 * 1_100


def test_every_function_that_builds_a_simulation_raises_the_limit():
    for build in (
        engine.build_microsimulation,
        engine.build_council_microsimulation,
        household._simulation,
        household.income_tax_curves,
    ):
        source = inspect.getsource(build)
        assert "deepen_recursion_limit()" in source, build.__name__
        # Before the simulation is built, not after.
        first = min(
            source.index(call)
            for call in ("Simulation(", "managed_microsimulation(")
            if call in source
        )
        assert source.index("deepen_recursion_limit()") < first, build.__name__


def test_every_household_run_builds_its_simulation_in_one_place():
    """``calculate`` and ``calculate_together`` build through
    ``_simulation``, which raises the limit; neither builds a simulation of
    its own."""
    for run in (household.calculate, household.calculate_together):
        source = inspect.getsource(run)
        assert "_simulation(" in source, run.__name__
        assert "Simulation(" not in source, run.__name__
