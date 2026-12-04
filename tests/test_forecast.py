import functools
import re
import sys
import types
from pathlib import Path

import pytest

from scottish_budget.forecast import (
    CAP_MITIGATION_TAKE_UP,
    CURRENT_POLICY,
    CURRENT_POLICY_LAST_YEAR,
    FUEL_DUTY,
    SCP_CONTRIB,
    UNDER_ONE_SHARE_OF_2027,
    UNDER_ONE_WEEKLY,
    current_policy_modifiers,
    forecast_parameter_changes,
    forecast_record,
    with_forecast,
)
from scottish_budget.measure_templates import threshold_change
from scottish_budget.measures.council_tax_freeze import (
    GROWTH,
    calendar_key,
    council_tax_growth_change,
    growth_for_cash_change,
)
from scottish_budget.reforms import MEASURES
from scottish_budget.years import BASE_YEAR, BUDGET_YEAR

DOCS = Path(__file__).resolve().parents[1] / "docs"

# Thursday measures that change an overlay path on purpose, by measure id
# and path, each with its reason; none in the template. A premium above the
# earlier decision's £40, say, would be listed as
# ("scp_under_one_premium_raised", f"{SCP_CONTRIB}.under_one"): "The
# statement raises the under-one total above £40 a week".
DELIBERATE: dict[tuple[str, str], str] = {
    ("scp_increase", f"{SCP_CONTRIB}.under_one"): (
        "The engine pays a child under one the under-one total in place of "
        "the standard rate, so a higher standard rate reaches babies only "
        "through it"
    ),
}


def test_forecast_is_the_october_2026_obr_vintage():
    record = forecast_record()
    assert record["vintage"] == "OBR EFO October 2026"
    cpi = forecast_parameter_changes()[
        "gov.economic_assumptions.yoy_growth.obr.consumer_price_index"
    ]
    assert cpi[calendar_key(2027)] == 0.0342


def test_fuel_duty_overlay_starts_at_the_july_2027_step():
    """Budget 2026 keeps the 5p cut to 1 July 2027, so the overlay starts
    there and the engine's 52.95p stands from April to June (#17)."""
    path = forecast_parameter_changes()[FUEL_DUTY]
    first = min(path)
    assert first == "2027-07-01.2028-03-31"
    assert path[first] == 0.6059
    assert "2028-04-01.2029-03-31" in path


def test_no_registry_measure_changes_a_forecast_path():
    """The overlay, current policy included, is every run's baseline: a
    measure that sets one of its paths changes the baseline item, so it
    must be listed in ``DELIBERATE`` with its reason."""
    forecast = set(forecast_parameter_changes())
    for m in MEASURES:
        overlap = forecast & set(m.reform.parameter_changes or {})
        overlap -= {path for (mid, path) in DELIBERATE if mid == m.id}
        assert not overlap, (m.id, overlap)
    for (measure_id, path), reason in DELIBERATE.items():
        assert path in forecast and reason, (measure_id, path)


def test_no_registry_measure_reruns_a_current_policy_modifier():
    """The layer's modifiers run in every baseline: a measure that runs the
    same code again pays it twice, as benefit cap mitigation would have."""

    def code(modifier):
        return getattr(modifier, "func", modifier)

    layer = {code(m) for m in current_policy_modifiers()}
    for m in MEASURES:
        for field in ("simulation_modifier", "baseline_simulation_modifier"):
            modifier = getattr(m.reform, field, None)
            assert modifier is None or code(modifier) not in layer, (
                m.id,
                field,
            )


def test_current_policy_is_in_the_overlay_as_the_templates_spell_it():
    """Earlier decisions the release lacks reach every run through the
    overlay, each with when it was decided and its sources. They are keyed
    as the measure templates key a year, so a Thursday measure on the same
    path replaces the same periods when the scenarios are added."""
    changes = forecast_parameter_changes()
    # Every year from the Budget's to the last the dashboard shows: the
    # premium starts in 2027-28, so 2026-27 has none; past 2028-29 the
    # release has the premium off, and its own totals are on the SFC's
    # inflation.
    years = {str(y) for y in range(BUDGET_YEAR, CURRENT_POLICY_LAST_YEAR + 1)}
    for item, entry in CURRENT_POLICY.items():
        assert entry["decided"] and entry["sources"], item
        for path, values in entry["parameter_changes"].items():
            assert changes[path] == values, path
            assert set(values) == years, path
    under_one = f"{SCP_CONTRIB}.under_one"
    thursday = threshold_change(under_one, {"2027": 40.0, "2028": 41.35})
    assert set(thursday[under_one]) <= set(changes[under_one])
    # Part year in 2027-28 on the SFC's timing: the standard £29.20 plus
    # half the £10.80 premium (£40 in total); then the full rate, uprated
    # (tests/test_engine.py checks the path against the forecast).
    assert changes[under_one] == UNDER_ONE_WEEKLY
    assert UNDER_ONE_WEEKLY == {
        "2027": 34.60,
        "2028": 41.35,
        "2029": 42.15,
        "2030": 43.10,
        "2031": 44.00,
    }
    blend = 29.20 + (40.00 - 29.20) * UNDER_ONE_SHARE_OF_2027
    assert round(blend, 2) == UNDER_ONE_WEEKLY["2027"]
    in_effect = changes[f"{SCP_CONTRIB}.in_effect"]
    assert in_effect == {year: True for year in years}


def test_a_measure_on_the_standard_rate_sets_the_under_one_total_too():
    """The engine pays a child under one the under-one total in place of
    the standard rate. A measure that changes the standard rate alone
    leaves babies on the baseline's total, so its cost misses them."""
    standard = "gov.social_security_scotland.scottish_child_payment.amount"
    under_one = f"{SCP_CONTRIB}.under_one"
    found = 0
    for m in MEASURES:
        changes = m.reform.parameter_changes or {}
        if standard not in changes:
            continue
        found += 1
        assert set(changes.get(under_one, {})) == set(changes[standard]), m.id
    assert found or all(m.id != "scp_increase" for m in MEASURES)


def test_the_premiums_public_note_states_the_overlays_totals():
    """The card for the under-one premium quotes the weekly totals: if the
    overlay's change (a new start date), the note changes with them."""
    import re

    (row,) = [m for m in MEASURES if m.id == "scp_under_one_premium"]
    stated = [f"£{UNDER_ONE_WEEKLY[year]:.2f}" for year in ("2027", "2028")]
    # Those two, and no other amount to fall out of step
    assert re.findall(r"£\d+\.\d+", row.basis_note) == stated


def test_benefit_cap_mitigation_is_a_current_policy_modifier():
    """Up to the rent, at the take-up share set on the first data run of
    the baseline (María, 2 December 2026), from 2024-25, the first year the
    dashboard shows. The registry's public note states the same share."""
    from scottish_budget.measures.benefit_cap_mitigation import (
        benefit_cap_mitigation,
    )

    (cap,) = [
        m
        for m in current_policy_modifiers()
        if getattr(m, "func", None) is benefit_cap_mitigation
    ]
    assert cap.keywords["limit_to_rent"] is True
    assert cap.keywords["take_up"] == CAP_MITIGATION_TAKE_UP
    assert 0 < CAP_MITIGATION_TAKE_UP <= 1
    (row,) = [m for m in MEASURES if m.id == "benefit_cap_mitigation"]
    assert (
        f"{CAP_MITIGATION_TAKE_UP:.0%} of each family's cap reduction"
        in row.population_note
    )
    assert cap.keywords["start_year"] <= BASE_YEAR


def test_the_docs_state_the_overlays_cap_mitigation_share():
    """Each doc that gives the cap mitigation share gives the overlay's: if
    the share is reset on a new build, the docs change with it."""
    share = f"{CAP_MITIGATION_TAKE_UP:.0%}"
    for name in (
        "METHOD.md",
        "candidate-reforms.md",
        "model-risk-register.md",
    ):
        text = (DOCS / name).read_text(encoding="utf-8")
        stated = re.findall(
            r"(\d+%) (?:of (?:its|the) cap reduction|share)", text
        )
        assert stated, name
        assert set(stated) == {share}, name
    runbook = (DOCS / "RUNBOOK.md").read_text(encoding="utf-8")
    assert f"the share is {CAP_MITIGATION_TAKE_UP:.2f}," in runbook
    assert f"state the {share}" in runbook


class _Scenario:
    """Stands in for policyengine_uk's Scenario: a sum keeps its parts in
    the order added."""

    def __init__(
        self,
        parameter_changes=None,
        simulation_modifier=None,
        applied_before_data_load=False,
    ):
        self.parts = [
            {
                "parameter_changes": parameter_changes,
                "simulation_modifier": simulation_modifier,
                "applied_before_data_load": applied_before_data_load,
            }
        ]

    def __add__(self, other):
        total = _Scenario()
        total.parts = self.parts + other.parts
        return total


@pytest.fixture
def scenario_class(monkeypatch):
    """``_Scenario`` where ``with_forecast`` imports policyengine_uk's, so
    this runs without the engine."""
    module = types.ModuleType("policyengine_uk.utils.scenario")
    module.Scenario = _Scenario
    utils = types.ModuleType("policyengine_uk.utils")
    utils.scenario = module
    package = types.ModuleType("policyengine_uk")
    package.utils = utils
    monkeypatch.setitem(sys.modules, "policyengine_uk", package)
    monkeypatch.setitem(sys.modules, "policyengine_uk.utils", utils)
    monkeypatch.setitem(sys.modules, "policyengine_uk.utils.scenario", module)
    return _Scenario


def _same(one, other):
    return (
        isinstance(one, functools.partial)
        and isinstance(other, functools.partial)
        and one.func is other.func
        and one.args == other.args
        and one.keywords == other.keywords
    )


def _carries_the_layer(parts):
    forecast, *layer = parts
    assert forecast["applied_before_data_load"] is True
    assert forecast["parameter_changes"] == forecast_parameter_changes()
    modifiers = current_policy_modifiers()
    assert len(layer) == len(modifiers)
    for part, modifier in zip(layer, modifiers):
        # A modifier replaces a formula, so it runs after data load.
        assert part["applied_before_data_load"] is False
        assert _same(part["simulation_modifier"], modifier)


def test_both_branches_of_with_forecast_carry_the_current_policy(
    scenario_class,
):
    """Current law (None) and every measure run on the forecast with the
    current-policy layer, the layer left of the measure, so a measure's
    modifier on the same variable adds to the layer's."""
    _carries_the_layer(with_forecast(None).parts)
    measure = scenario_class(parameter_changes={"gov.x": {"2027": 1.0}})
    scored = with_forecast(measure).parts
    _carries_the_layer(scored[:-1])
    assert scored[-1] is measure.parts[0]


def test_a_cash_freeze_is_g_equals_weight_growth():
    assert round(growth_for_cash_change(0.0, 0.0013), 10) == 0.0013
    change = council_tax_growth_change("scotland", 2027, 0.0, 0.0037)
    path = GROWTH.format(country="scotland")
    assert change == {path: {"2027-01-01.2027-12-31": 0.0037}}
    assert path in forecast_parameter_changes()
    # A 3% rise with 0.37% weight growth.
    assert round(growth_for_cash_change(0.03, 0.0037), 6) == 0.033811
