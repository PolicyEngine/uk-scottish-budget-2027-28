"""Checks on the pinned engine, household situations only (light).

Run with the model extra: ``uv run --extra model pytest -m engine``. They
skip when policyengine_uk is not installed (the CI python job), and need
no microdata.

They test the engine and the measure machinery, not the day's values: each
builds its reform with explicit amounts instead of reading the registry,
which G1 edits (values filled, entries deleted, modifier amounts changed),
so they pass before and after G1. Only two checks read the live registry:
the uprating check, on the placeholders still in it, and the check that no
dropdown measure restates the baseline, which a restating line fails.
"""

import datetime as dt
import functools
import json
import math

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget.forecast import (  # noqa: E402
    CAP_MITIGATION_TAKE_UP as TAKE_UP,
)
from scottish_budget.household import (  # noqa: E402
    FULL_NEW_STATE_PENSION_2027,
    calculate,
    presets,
    rest_of_uk_twin,
    situation_for,
    state_pension_amount,
)
from scottish_budget.measure_templates import (  # noqa: E402
    rate_change,
    threshold_change,
)
from scottish_budget.models import Reform  # noqa: E402
from scottish_budget.reforms import MEASURES, SCOT_RATES  # noqa: E402
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS  # noqa: E402

YEAR = 2027


def _single(band="A", **incomes):
    person = {"age": {str(YEAR): 40}}
    person.update({k: {str(YEAR): v} for k, v in incomes.items()})
    return {
        "people": {"p": person},
        "benunits": {"b": {"members": ["p"]}},
        "households": {
            "h": {
                "members": ["p"],
                "region": {str(YEAR): "SCOTLAND"},
                "council_tax_band": {str(YEAR): band},
            }
        },
    }


def _modifier_reform(modifier):
    return Reform(id="t", name="t", simulation_modifier=modifier)


def _measure_code(module, name):
    """A function from a measure module, or skip: G1 may delete a measure's
    module along with its registry entry, leaving nothing to test."""
    found = pytest.importorskip(f"scottish_budget.measures.{module}")
    return getattr(found, name)


@pytest.mark.parametrize("key", presets())
def test_every_preset_runs_on_the_pinned_release(key):
    preset = presets()[key]
    situation = situation_for(preset)
    out = calculate(situation, preset["year"])
    assert out["household_net_income"] > 0
    twin = calculate(rest_of_uk_twin(situation), preset["year"])
    assert twin["household_net_income"] > 0


def test_the_full_new_state_pension_is_the_releases():
    assert abs(state_pension_amount(YEAR) - FULL_NEW_STATE_PENSION_2027) < 1


def test_energy_payment_reaches_scottish_band_a_to_d_only():
    pay = _measure_code("energy_payment_scotland", "energy_payment_scotland")
    reform = _modifier_reform(
        lambda sim: pay(sim, amount=100, year=YEAR, bands=("A", "B", "C", "D"))
    )
    a = _single("A", employment_income=20_000)
    e = _single("E", employment_income=20_000)
    assert calculate(a, YEAR, [reform])["household_net_income"] - calculate(
        a, YEAR
    )["household_net_income"] == pytest.approx(100)
    assert calculate(e, YEAR, [reform])["household_net_income"] == (
        pytest.approx(calculate(e, YEAR)["household_net_income"])
    )


def test_energy_payment_reaches_council_tax_reduction_recipients_in_e_to_h():
    pay = _measure_code("energy_payment_scotland", "energy_payment_scotland")
    reform = _modifier_reform(
        lambda sim: pay(
            sim, amount=100, year=YEAR, ctr_bands=("E", "F", "G", "H")
        )
    )

    def gain(band, income):
        s = _single(band, employment_income=income)
        with_, without = (
            calculate(s, YEAR, r, council_tax_bill=2_000)[
                "household_net_income"
            ]
            for r in ([reform], ())
        )
        return with_ - without

    # Nothing earned: on Council Tax Reduction in any band, so paid in E.
    assert gain("E", 0) == pytest.approx(100)
    # Too much income for the reduction: paid by band only.
    assert gain("E", 60_000) == pytest.approx(0)
    assert gain("D", 60_000) == pytest.approx(100)
    # A year the payment does not fall in pays nothing.
    s = _single("A", employment_income=20_000)
    assert calculate(s, YEAR + 1, [reform])["household_net_income"] == (
        pytest.approx(calculate(s, YEAR + 1)["household_net_income"])
    )


def test_property_add_on_is_two_pence_on_taxable_property_income():
    rates = _measure_code("scottish_property_rates", "scottish_property_rates")
    reform = _modifier_reform(
        lambda sim: rates(sim, add_on=0.02, start_year=YEAR)
    )
    s = _single(employment_income=30_000, property_income=10_000)
    base = calculate(s, YEAR)["income_tax"]
    new = calculate(s, YEAR, [reform])["income_tax"]
    # All £10,000 is taxable property income after allowances here (the
    # personal allowance goes on earnings first).
    assert new - base == pytest.approx(0.02 * 10_000, abs=1)


def test_the_landlord_example_moves_with_property_rates_and_thresholds():
    """Its rental profit sits on top of its pay, in the higher band: a rate
    on property income moves it, for every band or for that one, and so
    does where the band starts."""
    module = pytest.importorskip(
        "scottish_budget.measures.scottish_property_rates"
    )
    rates = module.scottish_property_rates
    preset = presets()["landlord_45k"]

    def property_tax(*reforms):
        out = calculate(
            situation_for(preset),
            YEAR,
            list(reforms),
            programmes=True,
            council_tax_bill=preset["council_tax"],
        )
        (tax,) = [p for p in out["programmes"] if p["id"] == "income_tax"]
        (part,) = [
            c for c in tax["children"] if c["id"] == "property_income_tax"
        ]
        return part["value"]

    def add_on(rate):
        return _modifier_reform(
            lambda sim: rates(sim, add_on=rate, start_year=YEAR)
        )

    now = property_tax()
    # All £5,000 is taxed: the allowance goes on the pay
    assert property_tax(add_on(0.04)) - now == pytest.approx(200, abs=1)
    higher_only = {**dict.fromkeys(module.BANDS, 0.0), "higher": 0.07}
    assert property_tax(add_on(higher_only)) - now == pytest.approx(350, abs=1)
    # A band that starts at £48,000 holds £2,000 of the profit, not all of it
    later_start = Reform(
        id="t",
        name="t",
        parameter_changes=threshold_change(
            f"{SCOT_RATES}[3].threshold", {str(YEAR): 48_000 - 12_570}
        ),
    )
    assert property_tax(later_start) < now - 1


def test_property_add_on_of_four_pence_is_the_same_uniform_or_by_band():
    """The default path is unchanged: 4p on every pound of taxable property
    income, and a schedule of 4p in every band gives the same."""
    module = pytest.importorskip(
        "scottish_budget.measures.scottish_property_rates"
    )
    rates = module.scottish_property_rates
    uniform = _modifier_reform(
        lambda sim: rates(sim, add_on=0.04, start_year=YEAR)
    )
    by_band = _modifier_reform(
        lambda sim: rates(
            sim, add_on=dict.fromkeys(module.BANDS, 0.04), start_year=YEAR
        )
    )
    s = _single(employment_income=40_000, property_income=10_000)
    base = calculate(s, YEAR)["income_tax"]
    four = calculate(s, YEAR, [uniform])["income_tax"]
    assert four - base == pytest.approx(0.04 * 10_000, abs=1)
    assert calculate(s, YEAR, [by_band])["income_tax"] == pytest.approx(four)


def test_property_add_ons_by_band_follow_the_slice_in_each_band():
    """A landlord on £40,000 earnings with £10,000 property profit in
    2027-28: 27,430 of earnings above the allowance, so the property income
    runs from 27,430 to 37,430 above it, across the higher rate's start
    (31,092, frozen): 3,662 at the intermediate rate, 6,338 at the higher.
    FAI's 'budget neutral' 2 adds 6p and 8p there: 0.06 x 3,662 + 0.08 x
    6,338 = £726.76."""
    module = pytest.importorskip(
        "scottish_budget.measures.scottish_property_rates"
    )
    schedule = module.FAI_TABLE_5["budget_neutral_2"]
    reform = _modifier_reform(
        lambda sim: module.scottish_property_rates(
            sim, add_on=schedule, start_year=YEAR
        )
    )
    s = _single(employment_income=40_000, property_income=10_000)
    base = calculate(s, YEAR)["income_tax"]
    new = calculate(s, YEAR, [reform])["income_tax"]
    assert new - base == pytest.approx(0.06 * 3_662 + 0.08 * 6_338, abs=1)


def test_young_parent_top_up_pays_the_lone_parent_preset():
    top_up = _measure_code("young_parent_top_up", "young_parent_top_up")
    reform = _modifier_reform(
        lambda sim: top_up(
            sim, weekly_amount=10.0, max_age=25, start_year=YEAR
        )
    )
    s = presets()["lone_parent_under_one"]["situation"]
    gain = (
        calculate(s, YEAR, [reform])["household_net_income"]
        - calculate(s, YEAR)["household_net_income"]
    )
    assert gain == pytest.approx(10 * 52)


def _capped_family(rent, region="SCOTLAND", year=YEAR, tenure=None):
    """A couple with four children and no earnings, on Universal Credit:
    benefit capped (by about £14,170 a year in 2027-28, renting)."""
    y = str(year)
    people = {"adult_1": {"age": {y: 35}}, "adult_2": {"age": {y: 33}}}
    for i, age in enumerate((2, 5, 8, 11), start=1):
        people[f"child_{i}"] = {"age": {y: age}}
    members = list(people)
    household = {
        "members": members,
        "region": {y: region},
        "rent": {y: rent},
        "council_tax_band": {y: "B"},
    }
    if tenure is not None:
        household["tenure_type"] = {y: tenure}
    return {
        "people": people,
        "benunits": {"benunit": {"members": members}},
        "households": {"household": household},
    }


@functools.lru_cache(maxsize=2)
def _simulated(situation):
    """The simulation of a situation on the baseline (``with_forecast``),
    the situation as JSON, its people in order. Building one is nearly all
    it costs, so checks that read several variables of it share it."""
    from policyengine_uk import Simulation

    from scottish_budget.forecast import with_forecast

    return Simulation(
        situation=json.loads(situation), scenario=with_forecast(None)
    )


def _baseline(situation, variable, year=YEAR, scenario=None):
    """``variable`` for each entity on the baseline (``with_forecast``)."""
    from policyengine_uk import Simulation

    from scottish_budget.forecast import with_forecast

    if scenario is None:
        sim = _simulated(json.dumps(situation))
    else:
        sim = Simulation(situation=situation, scenario=with_forecast(scenario))
    return [float(x) for x in sim.calculate(variable, year)]


def test_the_release_still_lacks_what_the_overlay_adds():
    """The overlay adds the under-one premium and benefit cap mitigation
    because policyengine-uk 2.179.2 lacks them. A release that turns the
    premium on by default, pays it without the switch, or gains a Scottish
    DHP or cap mitigation variable fails this: take the item out of the
    overlay (or check the two agree) before moving the pin, so it is not
    paid twice."""
    import re

    from policyengine_uk import Simulation
    from policyengine_uk.system import system

    from scottish_budget.forecast import UNDER_ONE_WEEKLY

    premium = system.parameters.gov.contrib.scotland.scottish_child_payment
    for year in UNDER_ONE_WEEKLY:
        assert not premium.in_effect(f"{year}-06-01"), year
    s = presets()["lone_parent_under_one"]["situation"]
    scp = Simulation(situation=s).calculate("scottish_child_payment", YEAR)
    standard = system.parameters.gov.social_security_scotland
    weekly = standard.scottish_child_payment.amount(f"{YEAR}-01-01")
    baby = list(s["people"]).index("baby")
    assert float(scp[baby]) == pytest.approx(weekly * 52, abs=0.01)
    found = re.compile(r"discretionary_housing|(^|_)dhps?(_|$)|mitigat")
    assert not [name for name in system.variables if found.search(name)]


def test_the_baseline_pays_the_under_one_premium_part_year_then_full():
    """£34.60 a week over 2027-28 (part year on the SFC's timing), then the
    full rate, uprated, in every year to the last the dashboard shows."""
    weekly_by_year = (
        (2027, 34.60),
        (2028, 41.35),
        (2029, 42.15),
        (2030, 43.10),
        (2031, 44.00),
    )
    for year, weekly in weekly_by_year:
        s = presets(year)["lone_parent_under_one"]["situation"]
        scp = _baseline(s, "scottish_child_payment", year)
        baby = list(s["people"]).index("baby")
        assert scp[baby] == pytest.approx(weekly * 52, abs=0.01), year


def test_the_premium_and_standard_rate_rest_on_the_forecast():
    """Each part of the under-one total, checked apart: the standard rate
    is the forecast's, and the premium is £40 less the 2027-28 standard
    rate (half of it over 2027-28), raised each April by September CPI to
    the nearest 5p, as the standard rate is. If the forecast's CPI moves,
    this fails on the part that drifted: recompute ``UNDER_ONE_PARTS``. A
    new start date changes ``UNDER_ONE_SHARE_OF_2027`` only."""
    from scottish_budget.forecast import (
        UNDER_ONE_PARTS,
        UNDER_ONE_SHARE_OF_2027,
        UNDER_ONE_WEEKLY,
        forecast_parameters,
    )

    params = forecast_parameters()
    index = params.gov.benefit_uprating_cpi
    rate = params.gov.social_security_scotland.scottish_child_payment.amount
    full = 40.00 - rate(f"{YEAR}-06-01")
    for key, (standard, premium) in UNDER_ONE_PARTS.items():
        year = int(key)
        if year > YEAR:
            rise = index(f"{year}-01-01") / index(f"{year - 1}-01-01")
            full = round(full * rise / 0.05) * 0.05
        assert standard == pytest.approx(rate(f"{year}-06-01")), year
        share = UNDER_ONE_SHARE_OF_2027 if year == YEAR else 1
        assert premium == pytest.approx(full * share), year
        assert UNDER_ONE_WEEKLY[key] == pytest.approx(standard + premium)


STANDARD_SCP = "gov.social_security_scotland.scottish_child_payment.amount"


def test_a_measure_on_the_standard_rate_carries_the_under_one_total():
    """The engine pays a child under one the under-one total in place of
    the standard rate, so a measure that raises the rate sets that total
    too. The premium tops a baby up to £40 a week whatever the standard
    rate: in 2027-28 the total is the measure's rate plus the share of the
    year of £40 less that rate, and from 2028-29 it is the baseline's
    total, or the standard rate where that is higher. A total built from
    the two parts, each rounded to 5p, can fall 5p below the baseline's in
    a later year: a cut for babies that no rise in the standard rate makes
    (review of 2 December 2026). With the statement's rate, recompute every
    year of ``under_one`` in the measure; the overlay stays."""
    from scottish_budget.forecast import (
        SCP_CONTRIB,
        UNDER_ONE_SHARE_OF_2027,
        UNDER_ONE_WEEKLY,
    )

    for m in MEASURES:
        changes = m.reform.parameter_changes or {}
        if STANDARD_SCP not in changes:
            continue
        standard = changes[STANDARD_SCP]
        under_one = changes[f"{SCP_CONTRIB}.under_one"]
        first = standard[str(YEAR)]
        for key in sorted(standard):
            if int(key) == YEAR:
                expected = first + (40.00 - first) * UNDER_ONE_SHARE_OF_2027
            else:
                expected = max(UNDER_ONE_WEEKLY[key], standard[key])
            assert under_one[key] == pytest.approx(expected), (m.id, key)


def test_the_uprating_rises_in_the_registrys_note_are_the_forecasts():
    """``reforms._years`` tells the integrator how an uprated weekly amount
    continues after 2027-28. Its rises are the forecast's, and the
    placeholder Scottish Child Payment follows them to the nearest 5p."""
    from scottish_budget.forecast import forecast_parameters
    from scottish_budget.measure_templates import nearest_5p_weekly
    from scottish_budget.reforms import _years

    index = forecast_parameters().gov.benefit_uprating_cpi
    rises = [
        index(f"{year}-06-01") / index(f"{year - 1}-06-01") - 1
        for year in POLICY_YEARS
        if year > BUDGET_YEAR
    ]
    assert [round(100 * rise, 1) for rise in rises] == [3.4, 2.0, 2.2, 2.0]
    for said in (
        "3.4%",
        "2.0%, 2.2% and 2.0%",
        "31.00, 31.60, 32.30 and 32.95",
    ):
        assert said in " ".join(_years.__doc__.split())
    rows = [m for m in MEASURES if m.id == "scp_increase" and m.placeholder]
    if not rows:
        pytest.skip("the placeholder rise is not in the registry")
    path = rows[0].reform.parameter_changes[STANDARD_SCP]
    amount = path[str(YEAR)]
    later = [year for year in POLICY_YEARS if year > BUDGET_YEAR]
    for year, rise in zip(later, rises):
        amount = nearest_5p_weekly(amount * (1 + rise))
        assert path[str(year)] == pytest.approx(amount), year


def test_a_higher_standard_rate_reaches_a_baby():
    """Under the placeholder rise to £30.00 a baby's total goes from the
    baseline's £34.60 to £35.00 a week in 2027-28: half the 80p rise, as
    the baby is on the standard rate for half the year."""
    rows = [m for m in MEASURES if m.id == "scp_increase" and m.placeholder]
    if not rows:
        pytest.skip("the placeholder rise is not in the registry")
    s = presets()["lone_parent_under_one"]["situation"]
    gain = (
        calculate(s, YEAR, [rows[0].reform])["household_net_income"]
        - calculate(s, YEAR)["household_net_income"]
    )
    assert gain == pytest.approx((35.00 - 34.60) * 52, abs=0.01)


def test_scotlands_two_child_limit_payment_is_nil_once_the_uk_limit_goes():
    """The UK removed the two-child limit from April 2026 (a baseline row),
    so Scotland's payment that would have made it up pays nothing from
    2026-27, even switched on: no child is affected. Under the limit, in
    2025-26, some of this family's four children are."""
    from policyengine_uk.utils.scenario import Scenario

    path = "gov.social_security_scotland.two_child_limit_payment.in_effect"
    affected = "uc_is_child_limit_affected"
    assert sum(_baseline(_capped_family(7_800, year=2025), affected, 2025)) > 0
    for year in (2026, 2027, 2028):
        s = _capped_family(7_800, year=year)
        assert sum(_baseline(s, affected, year)) == 0, year
        on = Scenario(parameter_changes={path: {str(year): True}})
        for scenario in (None, on):
            paid = _baseline(s, "two_child_limit_payment", year, scenario)
            assert sum(paid) == 0, (year, scenario)


def test_the_baseline_mitigates_the_benefit_cap_up_to_the_rent():
    """Existing policy in every run: a capped family in Scotland gets the
    take-up share of its cap reduction, or of its rent if that is lower; a
    family in England gets none."""
    low = _capped_family(7_800)
    reduction = sum(_baseline(low, "benefit_cap_reduction"))
    assert reduction > 7_800
    paid = sum(_baseline(low, "ebr_council_tax_rebate"))
    assert paid == pytest.approx(TAKE_UP * 7_800, abs=0.01)
    high = _capped_family(30_000)
    reduction = sum(_baseline(high, "benefit_cap_reduction"))
    assert 0 < reduction < 30_000
    paid = sum(_baseline(high, "ebr_council_tax_rebate"))
    assert paid == pytest.approx(TAKE_UP * reduction, abs=0.01)
    england = _capped_family(7_800, region="NORTH_EAST")
    assert sum(_baseline(england, "ebr_council_tax_rebate")) == 0


def test_mitigation_runs_from_2024_25():
    """The first year the dashboard shows: the Scottish Government funded
    benefit cap mitigation in 2024-25."""
    s = _capped_family(7_800, year=2024)
    reduction = sum(_baseline(s, "benefit_cap_reduction", 2024))
    assert reduction > 0
    paid = sum(_baseline(s, "ebr_council_tax_rebate", 2024))
    assert paid == pytest.approx(TAKE_UP * min(reduction, 7_800), abs=0.01)


def test_mitigation_needs_housing_benefit_or_universal_credit_for_rent():
    """A DHP needs Housing Benefit or Universal Credit that includes an
    amount for rent, for the capped family itself: a capped family with a
    mortgage gets none, whatever rent is recorded."""
    owner = _capped_family(7_800, tenure="OWNED_WITH_MORTGAGE")
    assert sum(_baseline(owner, "benefit_cap_reduction")) > 0
    assert sum(_baseline(owner, "uc_housing_costs_element")) == 0
    assert sum(_baseline(owner, "ebr_council_tax_rebate")) == 0


def test_mitigation_is_checked_for_each_family_in_a_household():
    """A capped family living in another family's rented home has no rent
    of its own in its Universal Credit, so it gets none, though the tenants
    qualify (and are not capped)."""
    y = str(YEAR)
    people = {"tenant_1": {"age": {y: 50}}, "tenant_2": {"age": {y: 48}}}
    people["parent"] = {"age": {y: 25}}
    children = [f"child_{i}" for i in range(1, 5)]
    for name, age in zip(children, (1, 3, 5, 7)):
        people[name] = {"age": {y: age}}
    s = {
        "people": people,
        "benunits": {
            "tenants": {"members": ["tenant_1", "tenant_2"]},
            "family": {"members": ["parent", *children]},
        },
        "households": {
            "household": {
                "members": list(people),
                "region": {y: "SCOTLAND"},
                "rent": {y: 7_800},
                "tenure_type": {y: "RENT_PRIVATELY"},
                "council_tax_band": {y: "B"},
            }
        },
    }
    tenants, family = _baseline(s, "benefit_cap_reduction")
    assert tenants == 0 and family > 0
    assert _baseline(s, "uc_housing_costs_element")[1] == 0
    assert sum(_baseline(s, "ebr_council_tax_rebate")) == 0


def _lodging_family(paid):
    """The capped family of ``_capped_family``, lodging with a homeowner it
    is not related to: the household has no rent, and the family pays the
    householder ``paid`` a year."""
    s = _capped_family(0, tenure="OWNED_OUTRIGHT")
    y = str(YEAR)
    family = list(s["people"])
    s["people"]["owner"] = {"age": {y: 60}}
    s["people"]["adult_1"]["rent_paid_as_lodger"] = {y: paid}
    s["benunits"] = {
        "benunit": {"members": family},
        "owner": {"members": ["owner"]},
    }
    s["households"]["household"]["members"] = [*family, "owner"]
    return s


def test_a_capped_family_that_lodges_is_mitigated_up_to_its_own_rent():
    """A DHP covers the claimant's housing costs. A capped family that
    lodges with a homeowner has rent of its own in its Universal Credit,
    in a household whose rent is nil: its mitigation is limited to what it
    pays, not to the household's rent (which gave it nothing)."""
    s = _lodging_family(7_800)
    family, owner = _baseline(s, "uc_housing_costs_element")
    assert family == pytest.approx(7_800, abs=0.01) and owner == 0
    reduction = sum(_baseline(s, "benefit_cap_reduction"))
    assert reduction > 7_800
    assert sum(_baseline(s, "ebr_council_tax_rebate")) == pytest.approx(
        TAKE_UP * 7_800, abs=0.01
    )
    # Rent above the cap's reduction: the reduction is the limit.
    dear = _lodging_family(30_000)
    reduction = sum(_baseline(dear, "benefit_cap_reduction"))
    assert 0 < reduction < 30_000
    assert sum(_baseline(dear, "ebr_council_tax_rebate")) == pytest.approx(
        TAKE_UP * reduction, abs=0.01
    )


def test_mitigation_does_not_pay_rent_that_housing_benefit_already_meets():
    """A DHP takes off the Housing Benefit already paid towards the housing
    costs (Scottish DHP guidance, para 8.3). A family in temporary
    accommodation has its rent met by Housing Benefit and is capped through
    its Universal Credit: no rent is left for a DHP to meet (Max Ghenis's
    review of #40)."""
    s = _capped_family(15_000)
    s["benunits"]["benunit"]["in_specified_or_temporary_accommodation"] = {
        str(YEAR): True
    }
    assert sum(_baseline(s, "housing_benefit")) == pytest.approx(15_000, abs=1)
    assert sum(_baseline(s, "benefit_cap_reduction")) > 0
    assert sum(_baseline(s, "ebr_council_tax_rebate")) == 0


def test_household_calculate_carries_the_current_policy():
    """The example households and the calculator run on the baseline with
    its modifiers, not on the forecast alone."""
    from policyengine_uk import Simulation

    from scottish_budget.forecast import forecast_scenario

    s = _capped_family(7_800)
    alone = Simulation(situation=s, scenario=forecast_scenario())
    without = float(alone.calculate("household_net_income", YEAR).sum())
    with_layer = calculate(s, YEAR)["household_net_income"]
    assert with_layer - without == pytest.approx(7_800, abs=0.01)


def test_a_hand_built_household_gets_the_mitigation_in_full():
    """``calculate`` pays a capped family its cap reduction or, if lower, its
    rent, where the population baseline pays the overlay's share of it; a
    family outside Scotland gets none."""
    for rent in (7_800, 30_000):
        s = _capped_family(rent)
        reduction = sum(_baseline(s, "benefit_cap_reduction"))
        population = sum(_baseline(s, "ebr_council_tax_rebate"))
        rows = calculate(s, YEAR, programmes=True)["programmes"]
        (row,) = [r for r in rows if r["id"] == "energy_bills_rebate"]
        assert row["value"] == pytest.approx(min(reduction, rent), abs=0.01)
        assert population == pytest.approx(TAKE_UP * row["value"], abs=0.01)
    england = _capped_family(7_800, region="NORTH_EAST")
    rows = calculate(england, YEAR, programmes=True)["programmes"]
    (row,) = [r for r in rows if r["id"] == "energy_bills_rebate"]
    assert row["value"] == 0


def test_the_calculator_names_the_mitigation_for_what_it_is():
    """The mitigation is paid through the engine's Energy Bills Rebate
    variable; a capped family's row must not carry that name."""
    s = _capped_family(7_800)
    rows = calculate(s, YEAR, programmes=True)["programmes"]
    (row,) = [r for r in rows if r["id"] == "energy_bills_rebate"]
    assert row["value"] > 0
    assert row["label"].startswith("Benefit cap mitigation")
    assert "if the council awards" in row["label"]


def test_a_measure_on_the_same_variable_adds_to_the_layer():
    """A measure's modifier runs after the layer's, so the £100 payment
    (also paid through ebr_council_tax_rebate) leaves the mitigation."""
    pay = _measure_code("energy_payment_scotland", "energy_payment_scotland")
    reform = _modifier_reform(
        lambda sim: pay(sim, amount=100, year=YEAR, bands=("A", "B", "C", "D"))
    )
    s = _capped_family(7_800)
    gain = (
        calculate(s, YEAR, [reform])["household_net_income"]
        - calculate(s, YEAR)["household_net_income"]
    )
    assert gain == pytest.approx(100)


def test_the_young_parent_top_up_stacks_on_the_premium():
    top_up = _measure_code("young_parent_top_up", "young_parent_top_up")
    reform = _modifier_reform(
        lambda sim: top_up(
            sim, weekly_amount=10.0, max_age=25, start_year=YEAR
        )
    )
    s = presets()["lone_parent_under_one"]["situation"]
    scp = _baseline(s, "scottish_child_payment", scenario=reform.to_scenario())
    people = list(s["people"])
    assert scp[people.index("baby")] == pytest.approx(34.60 * 52, abs=0.01)
    assert scp[people.index("parent")] == pytest.approx(10 * 52, abs=0.01)


def test_council_tax_freeze_reads_weight_growth_from_the_release():
    from policyengine_uk.system import system

    growth = _measure_code("council_tax_freeze", "council_tax_growth_change")
    weight_growth = _measure_code("council_tax_freeze", "WEIGHT_GROWTH")
    freeze = Reform(
        id="t",
        name="t",
        parameter_changes_factory=lambda: growth("scotland", YEAR, 0.0),
    )
    changes = freeze.to_scenario()
    w = system.parameters.get_child(weight_growth)("2027-01-01")
    ((path, values),) = changes.parameter_changes.items()
    assert values == {"2027-01-01.2027-12-31": round(float(w), 6)}


def test_fuel_duty_on_the_forecast_keeps_the_july_2027_step():
    """The overlay keeps the engine's 52.95p to 30 June 2027 (#17).

    Fiscal 2027-28 runs from 6 April 2027 to 5 April 2028, and fuel duty is
    blended by days: 52.95p to 30 June, the overlay's 60.59p from 1 July,
    and its next RPI step from 1 April 2028. The rate and a household's
    fuel duty follow that blend, within 0.1p a litre of the engine's own
    whatever the forecast's RPI (the step from 1 April put 2027-28 1.8p
    higher)."""
    from policyengine_uk import Simulation
    from policyengine_uk.system import system

    from scottish_budget.forecast import (
        FUEL_DUTY,
        FUEL_DUTY_FIRST_RPI_STEP,
        forecast_parameters,
        fuel_duty_rpi_steps,
        with_forecast,
    )

    steps = dict(fuel_duty_rpi_steps())
    start, july, april, end = (
        dt.date(2027, 4, 6),
        dt.date(2027, 7, 1),
        dt.date(2028, 4, 1),
        dt.date(2028, 4, 6),
    )
    blend = (
        (july - start).days * 0.5295
        + (april - july).days * FUEL_DUTY_FIRST_RPI_STEP[1]
        + (end - april).days * steps["2028-04-01"]
    ) / (end - start).days
    rate = forecast_parameters().get_child(FUEL_DUTY)(f"{YEAR}-01-01")
    assert rate == pytest.approx(blend)
    engine = system.parameters.get_child(FUEL_DUTY)(f"{YEAR}-01-01")
    assert rate == pytest.approx(engine, abs=0.001)
    # 2026-27 runs to 5 April 2027: the key from 1 April raised it to 53.05p.
    earlier = forecast_parameters().get_child(FUEL_DUTY)("2026-01-01")
    assert earlier == pytest.approx(0.5295)
    s = _single(employment_income=30_000)
    s["households"]["h"]["petrol_litres"] = {str(YEAR): 1_000}
    duty = (
        Simulation(situation=s, scenario=with_forecast(None))
        .calculate("fuel_duty", YEAR)
        .sum()
    )
    assert duty == pytest.approx(1_000 * blend, abs=0.01)


def _value(parameters, path, instant):
    node = parameters
    for part in path.replace("]", "").replace("[", ".").split("."):
        node = (
            node.brackets[int(part)] if part.isdigit() else getattr(node, part)
        )
    return node(instant)


def test_no_placeholder_sits_below_its_baseline_in_any_policy_year():
    """Uprated amounts: a raise never turns into a cut in a later year.
    A value held flat is a freeze, not an uprated amount: it is checked in
    the Budget year only, as the baseline's uprating may pass it later (the
    basic band's top, held at £30,559, from 2029-30)."""
    from scottish_budget.forecast import forecast_parameters

    params = forecast_parameters()
    for m in MEASURES:
        # Values filled at G1 are the statement's: only the placeholders
        # still in the registry are checked.
        if (
            not m.placeholder
            or m.placeholder_sign != -1
            or not m.reform.parameter_changes
        ):
            continue
        for path, values in m.reform.parameter_changes.items():
            if not isinstance(next(iter(values.values())), float):
                continue
            held = len(set(values.values())) == 1
            for year in POLICY_YEARS[:1] if held else POLICY_YEARS:
                base = _value(params, path, f"{year}-06-01")
                assert values[str(year)] >= base, (m.id, path, year, base)


def _same(value, base):
    if isinstance(value, bool) or isinstance(base, bool):
        return value == base
    if isinstance(value, (int, float)) and isinstance(base, (int, float)):
        return math.isclose(value, base, rel_tol=1e-9, abs_tol=1e-9)
    return value == base


def test_no_dropdown_measure_restates_the_baseline():
    """A dropdown measure whose every value is the baseline's (the release
    on the forecast, with its current-policy layer) is current law, so it
    would show £0. Checked on the statement's values after G1 too."""
    from scottish_budget.forecast import forecast_parameters

    params = forecast_parameters()
    for m in MEASURES:
        changes = m.reform.parameter_changes if m.reform else None
        if m.in_baseline or not changes:
            continue
        pairs = [
            (values[str(year)], _value(params, path, f"{year}-06-01"))
            for path, values in changes.items()
            for year in POLICY_YEARS
            if str(year) in values
        ]
        assert not pairs or not all(_same(v, b) for v, b in pairs), (
            f"{m.id} only restates the baseline: record the line on a "
            "baseline row, not as a dropdown measure (RUNBOOK, G1)"
        )


def test_income_tax_curve_compares_scotland_with_the_rest_of_the_uk():
    from scottish_budget.household import income_tax_curve

    intermediate_plus_1p = Reform(
        id="t",
        name="t",
        parameter_changes=rate_change(
            f"{SCOT_RATES}[2].rate", {"2027": 0.22, "2028": 0.22}
        ),
    )
    rows = income_tax_curve(YEAR, [intermediate_plus_1p])
    assert rows[0]["gross"] == 0 and rows[-1]["gross"] == 150_000
    at_60k = next(r for r in rows if r["gross"] == 60_000)
    assert at_60k["scotland_current_law"] > at_60k["rest_of_uk"]
    assert at_60k["scotland_with_measures"] > at_60k["scotland_current_law"]


def _uc_and_scp(situation):
    sim = _simulated(json.dumps(situation))
    return (
        float(sim.calculate("universal_credit", YEAR).sum()),
        float(sim.calculate("scottish_child_payment", YEAR).sum()),
    )


def test_a_household_that_does_not_claim_gets_no_uc_or_scp():
    # Hand-built households default to claiming (would_claim_uc and
    # would_claim_scp are true); a does-not-claim household gets neither.
    from scottish_budget.household import not_claiming

    s = presets()["lone_parent_under_one"]["situation"]
    uc, scp = _uc_and_scp(s)
    assert uc > 0 and scp > 0
    assert _uc_and_scp(not_claiming(s, YEAR)) == (0.0, 0.0)
    claiming = calculate(s, YEAR)["household_net_income"]
    not_claim = calculate(s, YEAR, claims=False)["household_net_income"]
    assert claiming - not_claim == pytest.approx(uc + scp, abs=1)


def test_a_household_that_claims_uc_but_not_scp():
    # Only SCP is turned off: SCP goes to 0 and UC is exactly unchanged.
    from scottish_budget.household import not_claiming

    s = presets()["lone_parent_under_one"]["situation"]
    uc, scp = _uc_and_scp(s)
    assert uc > 0 and scp > 0
    assert _uc_and_scp(not_claiming(s, YEAR, benefits=["scp"])) == (uc, 0.0)
    claiming = calculate(s, YEAR)["household_net_income"]
    no_scp = calculate(s, YEAR, not_claimed=("scp",))["household_net_income"]
    assert claiming - no_scp == pytest.approx(scp, abs=1)


def test_the_uprating_rows_state_the_baselines_amounts():
    """The two uprating rows name the amount a week in the Budget year. It
    is the engine's on the forecast, so a release or a forecast that moves
    either fails here until the row's text follows."""
    from scottish_budget.forecast import forecast_parameters
    from scottish_budget.reforms import CARER, SCP, measure
    from scottish_budget.years import BUDGET_YEAR

    params = forecast_parameters()
    for measure_id, path in (
        ("scp_uprating", f"{SCP}.amount"),
        ("carer_supplement_uprating", f"{CARER}.supplement"),
    ):
        node = params
        for part in path.split("."):
            node = getattr(node, part)
        amount = f"£{node(f'{BUDGET_YEAR}-06-01'):.2f}"
        row = measure(measure_id)
        assert amount in row.reform.description, measure_id
        assert amount in row.basis_note, measure_id
