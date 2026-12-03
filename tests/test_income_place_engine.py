"""The income a household is placed on, on the pinned engine (one household
situation, no microdata). Run with ``uv run --extra model pytest -m engine``.

``national.comparable_net_income`` takes out of the survey's incomes what a
household of the calculator never has. This checks the list against a
hand-built household: a name the engine no longer has fails here, not at the
end of a package run, and so does a tax the form starts to ask about.
"""

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget.national import (  # noqa: E402
    ADDED_BACK_BY_THE_PAGE,
    NOT_IN_CALCULATOR_BENEFITS,
    NOT_IN_CALCULATOR_TAXES,
)
from scottish_budget.years import POLICY_YEARS  # noqa: E402

YEAR = POLICY_YEARS[0]


def test_a_calculator_household_has_none_of_what_the_distribution_leaves_out():
    from scottish_budget.calculator import (
        HouseholdAnswers,
        household_situation,
    )
    from scottish_budget.household import calculate

    answers = HouseholdAnswers(
        age=34,
        employment_income=31_000,
        has_partner=True,
        partner_age=33,
        partner_employment_income=12_000,
        children=[{"age": 3}],
        energy_spending=1_800,
        fuel_spending=1_500,
    )
    rows = {
        row["id"]: row["value"]
        for row in calculate(
            household_situation(answers, YEAR), YEAR, programmes=True
        )["programmes"]
    }
    for name in (*NOT_IN_CALCULATOR_BENEFITS, *NOT_IN_CALCULATOR_TAXES):
        assert name in rows, f"{name} is not a row of the engine's net income"
    for name in NOT_IN_CALCULATOR_BENEFITS:
        assert rows[name] == 0, name
    for name in NOT_IN_CALCULATOR_TAXES:
        if name in ADDED_BACK_BY_THE_PAGE:
            # The form asks petrol spending: the page adds this one back
            assert rows[name] > 0, name
        else:
            assert rows[name] == 0, name
