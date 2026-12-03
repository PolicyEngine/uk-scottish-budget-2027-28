"""No two scored measures set one parameter path in one year.

The package run adds the measures' scenarios in registry order
(``national.run_package``), so where two set the same path and year the
later value replaces the earlier one. Each measure's own run is then right,
and the package (winners and losers, poverty, the income distribution) and
the example households' side with every measure are wrong. At G1 such a
pair goes in one measure, or one of the two is deleted (review of
2 December 2026).

Placeholders are not scored, so alternatives may share a path until G1
keeps one of them.
"""

from types import SimpleNamespace

import pytest
from template_registry import TEMPLATE

from scottish_budget import reforms


def _own(m) -> dict:
    return m.reform.parameter_changes or {}


def _with_factory(m) -> dict:
    """As ``Reform.to_scenario`` merges them (the factory needs the engine)."""
    changes = dict(m.reform.parameter_changes or {})
    if m.reform.parameter_changes_factory is not None:
        changes.update(m.reform.parameter_changes_factory())
    return changes


def set_twice(measures, changes=_own) -> dict:
    """``{(path, year): [ids]}`` for each path and year that more than one
    of ``measures`` sets."""
    setters: dict = {}
    for m in measures:
        for path, values in changes(m).items():
            for year in values:
                setters.setdefault((path, str(year)), []).append(m.id)
    return {key: ids for key, ids in setters.items() if len(ids) > 1}


def _say(pairs: dict) -> str:
    return "; ".join(
        f"{path} in {year}: {', '.join(ids)}"
        for (path, year), ids in sorted(pairs.items())
    )


def test_no_two_scored_measures_set_one_path():
    pairs = set_twice(reforms.computable())
    assert not pairs, (
        "The package run would take only the later measure's value for "
        f"{_say(pairs)}. Put the two changes in one measure."
    )


@pytest.mark.engine
def test_no_two_scored_measures_set_one_path_with_computed_changes():
    """With the changes a measure computes from the release when it is run
    (the council tax freeze's growth rate)."""
    pytest.importorskip("policyengine_uk")
    pairs = set_twice(reforms.computable(), _with_factory)
    assert not pairs, (
        "The package run would take only the later measure's value for "
        f"{_say(pairs)}. Put the two changes in one measure."
    )


def test_the_check_names_a_pair_and_the_year():
    def measure(measure_id, changes):
        return SimpleNamespace(
            id=measure_id, reform=SimpleNamespace(parameter_changes=changes)
        )

    rate = "gov.social_security_scotland.scottish_child_payment.amount"
    under_one = "gov.contrib.scotland.scottish_child_payment.under_one"
    a = measure("a", {rate: {"2027": 30.0}, under_one: {"2027": 35.0}})
    b = measure("b", {under_one: {"2027": 45.0, "2028": 46.0}})
    c = measure("c", None)
    assert set_twice([a, b, c]) == {(under_one, "2027"): ["a", "b"]}
    assert set_twice([a, c]) == {}
    # A measure of the frozen template, entered twice under another id
    twin = next(m for m in TEMPLATE if m.reform.parameter_changes)
    again = SimpleNamespace(id="again", reform=twin.reform)
    assert set(map(tuple, set_twice([twin, again]).values())) == {
        (twin.id, "again")
    }
