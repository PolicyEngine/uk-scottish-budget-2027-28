import pytest

from scottish_budget.data_limits import data_limit
from scottish_budget.model_limits import model_limit
from scottish_budget.reforms import (
    CAUSES,
    LIKELIHOOD,
    MEASURES,
    ORIGINS,
    ROUTES,
    measure,
    publishable,
)
from scottish_budget.years import POLICY_YEARS

# Decided before the 3 December statement (María Juaristi, 1 December
# 2026): baseline in every run, never a dropdown policy.
EARLIER_DECISIONS = (
    "upper_thresholds_frozen",
    "scp_under_one_premium",
    "benefit_cap_mitigation",
    "scp_uprating",
    "carer_supplement_uprating",
)


def test_ids_unique():
    ids = [m.id for m in MEASURES]
    assert len(ids) == len(set(ids))


def test_a_placeholder_is_never_published():
    """Holds before and after G1: only a measure with the statement's
    values (placeholder=False) can be signed off for publication."""
    for m in MEASURES:
        assert m.reform.description, m.id
        if m.placeholder:
            assert not m.publish, m.id
    assert all(not m.placeholder for m in publishable())


def test_the_template_is_held_back(template):
    for m in template:
        # A baseline row is decided, so not a placeholder, and never costed.
        assert m.placeholder or m.in_baseline, m.id
        assert not m.publish, m.id
    assert publishable() == []


@pytest.mark.parametrize("m", MEASURES, ids=lambda m: m.id)
def test_route_cause_likelihood_are_known(m):
    assert m.route in ROUTES
    assert m.cause in CAUSES
    assert m.likelihood in LIKELIHOOD


@pytest.mark.parametrize("m", MEASURES, ids=lambda m: m.id)
def test_param_routes_carry_parameter_changes(m):
    if m.route == "dashboard-param":
        assert m.reform.parameter_changes
        for path, values in m.reform.parameter_changes.items():
            assert path.startswith("gov.")
            assert set(values) == {str(year) for year in POLICY_YEARS}
    else:
        assert not m.reform.parameter_changes


@pytest.mark.parametrize("m", MEASURES, ids=lambda m: m.id)
def test_limits_and_issues_resolve(m):
    for limit_id in m.data_limits:
        data_limit(limit_id)
    for limit_id in m.model_limits:
        model_limit(limit_id)
    # G1 may cite any issue, including ones filed on the day.
    assert all(isinstance(i, int) and i > 0 for i in m.issues)


def test_not_computable_measures_name_a_blocking_data_limit():
    for m in MEASURES:
        if m.route == "not-computable":
            assert any(data_limit(i).blocks for i in m.data_limits), m.id


def test_needs_pe_uk_first_names_a_model_limit():
    for m in MEASURES:
        if m.route == "needs-pe-uk-first":
            assert m.model_limits, m.id


def test_trap_rows_are_ledger_lines():
    assert all(m.route == "ledger" for m in MEASURES if m.in_baseline)


def test_the_template_has_a_trap_row(template):
    assert any(m.in_baseline for m in template)


@pytest.mark.parametrize(
    "m", [m for m in MEASURES if m.in_baseline], ids=lambda m: m.id
)
def test_baseline_rows_are_kept_ledger_lines_with_an_origin(m):
    """In every simulation's baseline, so a ledger line that G1 and
    ``combine`` keep (not a placeholder), never costed, run or offered in
    the calculator, that names where it was decided."""
    assert m.route == "ledger" and m.cause == "baseline_mismatch"
    assert not m.placeholder and not m.publish and not m.calculator
    assert m.placeholder_sign == 0
    assert m.origin in ORIGINS
    reform = m.reform
    assert not reform.parameter_changes
    assert not reform.is_structural() and not reform.has_custom_baseline()


def test_only_baseline_rows_have_an_origin():
    for m in MEASURES:
        assert (m.origin is not None) == m.in_baseline, m.id


def test_earlier_decisions_are_baseline_not_dropdown_policies():
    """Only what the statement announces is a dropdown policy."""
    for measure_id in EARLIER_DECISIONS:
        assert measure(measure_id).in_baseline, measure_id
    ids = {m.id for m in MEASURES}
    assert not ids & {"energy_payment_bands_a_d", "council_tax_bands_i_j"}


# The Budget of 3 December 2026, sorted by María Juaristi that day: the two
# new policies that move a household in our model; what was decided or
# announced before, or changes nothing, in the baseline; and everything else
# in the Budget's tax chapter, and its payments to households, not modelled.
NEW_AND_MODELLED = {
    "scottish_property_income_rates",
    "council_tax_energy_credit",
}
NOT_MODELLED = {
    # Business and environmental taxes
    "ndr_basic_property_rate",
    "ndr_small_business_bonus",
    "ndr_hospitality_relief",
    "ndr_growth_fresh_start",
    "ndr_other_reliefs",
    "air_departure_tax",
    "landfill_tax",
    "aggregates_tax",
    "building_safety_levy",
    # Households
    "council_tax_new_bands",
    "bus_fare_cap",
    "free_breakfast_clubs",
    "welcome_to_school_bag",
    "school_clothing_grant",
    "discretionary_housing_payments",
    "scottish_welfare_fund",
}


def test_the_budgets_measures_are_in_their_groups():
    modelled = {
        m.id
        for m in MEASURES
        if m.route in ("dashboard-param", "dashboard-structural")
    }
    baseline = {m.id for m in MEASURES if m.in_baseline}
    rest = {m.id for m in MEASURES} - modelled - baseline
    assert modelled == NEW_AND_MODELLED
    assert rest == NOT_MODELLED
    assert {
        "starter_basic_uprating",
        "lbtt_unchanged",
        "council_tax_by_councils",
        "other_benefits_uprating",
    } <= baseline
    for m in MEASURES:
        # A reason for what is not modelled, in public words
        if m.id in NOT_MODELLED:
            assert m.route == "ledger" and m.cause == "coverage", m.id
            assert m.basis_note and not m.calculator, m.id


def test_the_modelled_measures_are_both_in_the_calculator():
    for measure_id in NEW_AND_MODELLED:
        assert measure(measure_id).calculator, measure_id
    payment = measure("council_tax_energy_credit")
    # Paid once, the year before the Budget year
    assert payment.first_year == payment.last_year == POLICY_YEARS[0]
    assert measure("scottish_property_income_rates").last_year is None


def test_the_energy_payment_is_one_budget_measure():
    """Bands A to D, and Council Tax Reduction recipients in Bands E to H,
    as the Government's distributional analysis counts it among the Budget's
    decisions (María Juaristi, 3 December 2026): nothing of it is in the
    baseline."""
    import inspect

    from scottish_budget.measures.energy_payment_scotland import (
        energy_payment_scotland,
    )

    payment = measure("council_tax_energy_credit")
    assert not payment.in_baseline and payment.origin is None
    modifier = payment.reform.simulation_modifier
    assert modifier.func is energy_payment_scotland and not modifier.args
    pays = {
        name: parameter.default
        for name, parameter in inspect.signature(
            energy_payment_scotland
        ).parameters.items()
    } | modifier.keywords
    assert pays["bands"] == ("A", "B", "C", "D")
    assert pays["ctr_bands"] == ("E", "F", "G", "H")
    assert pays["country"] == "SCOTLAND"
    assert pays["amount"] == 100 and pays["year"] == POLICY_YEARS[0]
    assert not any(
        m.in_baseline and "Energy Payment" in m.reform.name for m in MEASURES
    )


def test_a_last_year_is_never_before_the_first():
    for m in MEASURES:
        if m.last_year is not None:
            assert m.first_year is not None, m.id
            assert m.first_year <= m.last_year, m.id


def test_starter_basic_central_case_encoding(template):
    from scottish_budget.reforms import measure

    changes = measure("starter_basic_thresholds").reform.parameter_changes
    scale = "gov.hmrc.income_tax.rates.scotland.rates"
    # £17,116 and £30,559 less the £12,570 personal allowance
    assert changes[f"{scale}[1].threshold"]["2027"] == 17_116 - 12_570
    assert changes[f"{scale}[2].threshold"]["2027"] == 30_559 - 12_570


def _paths(m):
    paths = set(m.reform.parameter_changes or {})
    if m.reform.parameter_changes_factory is not None:
        try:
            paths |= set(m.reform.parameter_changes_factory())
        except ImportError:  # no engine here: one factory a topic
            paths.add(f"factory:{m.topic}")
    return paths


def _clashes(measures):
    live = [m for m in measures if not m.placeholder and not m.in_baseline]
    return [
        (a.id, b.id)
        for i, a in enumerate(live)
        for b in live[i + 1 :]
        if _paths(a) & _paths(b)
    ]


def test_no_two_live_measures_set_the_same_parameter():
    """Alternatives (thresholds raised or frozen; council tax freeze or
    cap) set the same paths: at G1 one of each pair is deleted. Added
    together, the later would replace the earlier unseen."""
    from dataclasses import replace

    assert not _clashes(MEASURES)
    # The check sees the known pairs (whichever are still in the registry).
    ids = {m.id for m in MEASURES}
    pairs = {
        ("starter_basic_thresholds", "starter_basic_thresholds_frozen"),
        ("council_tax_freeze", "council_tax_cap"),
    }
    expected = {pair for pair in pairs if set(pair) <= ids}
    switched_on = [replace(m, placeholder=False) for m in MEASURES]
    assert expected <= set(_clashes(switched_on))


@pytest.mark.parametrize("required", [True, False])
def test_the_sign_off_switch_is_one_setting(monkeypatch, required):
    """On, a measure needs ``publish=True``; off (2 December 2026), none
    does. Turning it on again needs no other change."""
    from scottish_budget import sign_off
    from scottish_budget.reforms import signed_off

    monkeypatch.setattr(sign_off, "REQUIRED", required)
    for m in MEASURES:
        assert signed_off(m) == (m.publish or not required), m.id


def test_new_council_tax_bands_have_a_reason_and_no_cost():
    from scottish_budget.pipeline import _measure_row

    row = _measure_row(measure("council_tax_new_bands"))
    assert row["status"] == "not-computable"
    assert row["reason"] == data_limit("no_band_j_homes").reason
    assert row["reason"].strip()
    assert row["budgetary_impact"] is None
    assert row["calculator"] is False
    assert row["first_year"] == 2028


def test_calculator_only_explains_new_bands_without_survey_limits():
    from scottish_budget.pipeline import _measure_row

    bands = measure("council_tax_new_bands")
    row = _measure_row(bands, calculator_only=True)
    assert row["status"] == "not-computable"
    assert row["reason"] == bands.basis_note
