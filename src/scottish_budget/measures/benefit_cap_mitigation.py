"""Benefit cap mitigation in Scotland (``benefit_cap_mitigation``).
Hand-written.

The model has no Discretionary Housing Payment variable (issue #6). Full
mitigation pays each capped Scottish family its benefit cap reduction, so
the payment is ``benefit_cap_reduction`` times ``take_up`` for households
in Scotland; with ``limit_to_rent`` it is no more than the household's
rent, as a Discretionary Housing Payment helps with housing costs (so a
household paying no rent gets none). It is paid through
``ebr_council_tax_rebate`` (counted in household benefits and net income on
every release), the host the energy payment modifier also uses; each
modifier adds to the value before it, so both can apply together.

Mitigation is existing policy, so it is baseline, not a measure: the
forecast overlay runs it in every simulation with its own arguments
(``scottish_budget.forecast.current_policy_modifiers``: up to the rent,
full take-up, from 2025-26), and the forecast fingerprint reads this
module whole.
"""

from scottish_budget.formula_tools import call_formula, replace_formula


def benefit_cap_mitigation(
    sim, take_up=1.0, start_year=2027, limit_to_rent=False
):
    """Pay ``take_up`` times the benefit cap reduction to Scottish homes,
    no more than their rent with ``limit_to_rent``."""
    if not 0 <= take_up <= 1:
        raise ValueError("take_up is a share between 0 and 1")
    import numpy as np
    from policyengine_uk.model_api import add

    native = sim.tax_benefit_system.get_variable("ebr_council_tax_rebate")
    country_enum = sim.tax_benefit_system.get_variable(
        "country"
    ).possible_values

    def formula(household, period, parameters):
        current = call_formula(native, household, period, parameters)
        if period.start.year < start_year:
            return current
        in_scotland = household("country", period) == country_enum.SCOTLAND
        reduction = add(household, period, ["benefit_cap_reduction"])
        if limit_to_rent:
            rent = np.maximum(household("rent", period), 0)
            reduction = np.minimum(reduction, rent)
        return current + in_scotland * reduction * take_up

    replace_formula(sim, "ebr_council_tax_rebate", formula)
    return sim
