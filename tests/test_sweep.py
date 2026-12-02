"""The earnings sweep's arithmetic (``scottish_budget.sweep``), without the
engine: the points, the rates and how each is split into its parts."""

import pytest

from scottish_budget.sweep import (
    LEVEL_VARIABLES,
    MARGINAL_RATE_PARTS,
    NET_INCOME_PARTS,
    OWN_RATE_STEP,
    SWEEP_POINTS,
    marginal_rates,
    net_income_parts,
    own_rate,
    rate_parts,
    sweep_answer,
    sweep_grid,
)


def levels(**values):
    return {**dict.fromkeys(LEVEL_VARIABLES, 0.0), **values}


def test_the_points_run_to_150000_or_to_twice_the_earnings():
    grid = sweep_grid(25_000)
    assert len(grid) == SWEEP_POINTS == 61
    assert grid == [2_500.0 * i for i in range(61)]
    # Twice £75,000 is £150,000; from there it is twice the earnings
    assert sweep_grid(75_000) == grid
    high = sweep_grid(100_000)
    assert len(high) == 61 and high[0] == 0 and high[-1] == 200_000
    steps = {round(b - a, 2) for a, b in zip(high, high[1:])}
    assert steps <= {3_333.33, 3_333.34}
    assert sweep_grid(0) == grid


def test_a_marginal_rate_is_what_does_not_reach_net_income():
    assert marginal_rates([0, 100, 300], [10, 80, 200]) == [
        pytest.approx(0.3),
        pytest.approx(0.4),
    ]
    assert own_rate(1_000, 1_090, 200) == pytest.approx(0.55)


def test_a_rates_parts_are_each_taxes_rise_and_each_benefits_fall():
    low = levels(
        income_tax=1_000,
        national_insurance=400,
        universal_credit=900,
        council_tax_benefit=300,
        scottish_child_payment=1_500,
        household_benefits=4_000,
    )
    high = levels(
        income_tax=1_020,
        national_insurance=408,
        universal_credit=856,
        council_tax_benefit=284,
        scottish_child_payment=1_500,
        # £6 more of it falls than the named benefits
        household_benefits=3_934,
    )
    parts = rate_parts(100, 0.95, low, high)
    assert tuple(parts) == MARGINAL_RATE_PARTS
    assert parts["income_tax"] == pytest.approx(0.20)
    assert parts["national_insurance"] == pytest.approx(0.08)
    assert parts["universal_credit"] == pytest.approx(0.44)
    assert parts["council_tax_reduction"] == pytest.approx(0.16)
    assert parts["scottish_child_payment"] == 0
    assert parts["other_benefits"] == pytest.approx(0.06)
    # What the parts leave out of the rate, so they add up to it
    assert parts["other"] == pytest.approx(0.01)
    assert sum(parts.values()) == pytest.approx(0.95)


def test_losing_a_benefit_at_a_cliff_is_its_own_part():
    low = levels(scottish_child_payment=1_500, household_benefits=1_500)
    parts = rate_parts(2_500, 0.6, low, levels())
    assert parts["scottish_child_payment"] == pytest.approx(0.6)
    assert parts["other_benefits"] == pytest.approx(0)


def test_the_allowance_taper_is_split_from_the_rate():
    # 45p on the pound, and on the 50p of allowance it costs
    low = levels(income_tax=0, personal_allowance=12_000)
    high = levels(income_tax=67.5, personal_allowance=11_950)
    parts = rate_parts(100, 0.675, low, high)
    assert parts["income_tax"] == pytest.approx(0.45)
    assert parts["personal_allowance_taper"] == pytest.approx(0.225)
    # An allowance that rises is no taper
    risen = rate_parts(
        100, 0.2, levels(), levels(income_tax=20, personal_allowance=50)
    )
    assert risen["personal_allowance_taper"] == 0


def test_the_child_benefit_charge_is_taken_out_of_income_tax():
    low = levels(income_tax=5_000, CB_HITC=100)
    high = levels(income_tax=5_062, CB_HITC=120)
    parts = rate_parts(100, 0.62, low, high)
    assert parts["child_benefit_charge"] == pytest.approx(0.20)
    assert parts["income_tax"] == pytest.approx(0.42)


def test_net_incomes_parts_add_up_to_it_to_the_penny():
    at = levels(
        household_market_income=31_000.004,
        income_tax=3_100.004,
        CB_HITC=100.0,
        national_insurance=1_400.0,
        student_loan_repayments=50.0,
        council_tax=1_200.0,
        pension_contributions=500.0,
        universal_credit=2_000.0,
        child_benefit=1_300.0,
        scottish_child_payment=1_500.0,
        state_pension=0.0,
        council_tax_benefit=250.0,
        household_benefits=5_150.0,
    )
    # What the parts leave out is £180 of other taxes
    net = 31_000.004 + 5_150 - 3_100.004 - 1_400 - 50 - 1_200 - 500 - 180
    parts = net_income_parts(25_000.0, net, at)
    assert tuple(parts) == NET_INCOME_PARTS
    assert parts["employment_income"] == 25_000
    assert parts["other_income"] == 6_000
    assert parts["other_benefits"] == 100
    assert parts["income_tax"] == -3_000
    assert parts["child_benefit_charge"] == -100
    assert parts["council_tax_reduction"] == 250
    assert parts["pension_contributions"] == -500
    assert parts["other_taxes"] == -180
    assert round(sum(parts.values()), 2) == round(net, 2)


def a_side(take_home, gain=0.0, earnings=20_000.0):
    """A side's run: the household keeps ``take_home`` of each pound, and
    ``gain`` more."""
    grid = sweep_grid(earnings)

    def at(x):
        tax = (1 - take_home) * x - gain
        return {
            "net": x - tax,
            "levels": levels(income_tax=tax, household_market_income=x),
        }

    points = [at(x) for x in grid]
    return {
        "earnings": earnings,
        "grid": grid,
        "net": [point["net"] for point in points],
        "levels": {
            name: [point["levels"][name] for point in points]
            for name in LEVEL_VARIABLES
        },
        "own": at(earnings),
        "raised": at(earnings + OWN_RATE_STEP),
    }


def test_the_answer_holds_both_sides_at_each_point():
    sweep = sweep_answer(a_side(0.7), a_side(0.65, gain=100.0))
    assert sweep["variable"] == "employment_income"
    assert sweep["person"] == "first_adult"
    assert sweep["points"][8] == {
        "employment_income": 20_000,
        "baseline": 14_000,
        "reform": 13_100,
        "change": -900,
    }
    assert sweep["marginal_rates"][8] == {
        "from": 20_000,
        "to": 22_500,
        "baseline": 0.3,
        "reform": 0.35,
    }
    assert sweep["own_point"] == {
        "employment_income": 20_000,
        "baseline": 14_000,
        "reform": 13_100,
        "baseline_marginal_rate": 0.3,
        "reform_marginal_rate": 0.35,
    }
    assert len(sweep["points"]) == 61 and len(sweep["marginal_rates"]) == 60
    for side in ("baseline", "reform"):
        nets = sweep["net_income_parts"][side]
        rates = sweep["marginal_rate_parts"][side]
        assert len(nets) == 61 and len(rates) == 60
        for point, parts in zip(sweep["points"], nets, strict=True):
            assert round(sum(parts.values()), 2) == point[side]
        for rate, parts in zip(sweep["marginal_rates"], rates, strict=True):
            assert round(sum(parts.values()), 4) == rate[side]
        own = sweep["marginal_rate_parts"]["own_point"][side]
        assert (
            round(sum(own.values()), 4)
            == (sweep["own_point"][f"{side}_marginal_rate"])
        )
    assert sweep["net_income_parts"]["parts"] == list(NET_INCOME_PARTS)
    assert sweep["marginal_rate_parts"]["parts"] == list(MARGINAL_RATE_PARTS)
    # No minus zero in an answer
    assert "-0.0" not in str(sweep)
