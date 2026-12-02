"""Benefit cap mitigation in Scotland (``benefit_cap_mitigation``).
Hand-written.

The model has no Discretionary Housing Payment variable (issue #6). Full
mitigation pays each capped Scottish family that qualifies for a DHP its
benefit cap reduction, times ``take_up``. A family qualifies if it gets
Housing Benefit, or Universal Credit that includes an amount for rent
(Scottish DHP guidance, para 4.1), checked for each benefit unit before
the household's payment is summed. With ``limit_to_rent`` each family's
payment is no more than its own rent: in benefit cap cases a DHP goes up
to the amount the cap removed or the total housing costs, whichever is
lower (para 8.2), less any Housing Benefit already paid towards them, to
avoid paying twice (para 8.3). A family's rent is ``benunit_rent``: its
share of the household's rent, and what its members pay the householder
as boarders or lodgers. Its Housing Benefit is what it gets after the
cap's own reduction, so a family capped through Housing Benefit keeps
the whole of its mitigation, and a family capped through Universal
Credit whose rent Housing Benefit meets in full (temporary accommodation)
gets none. The limit is set for each family before the household's
payment is summed, because the household's own rent is nil where a
capped family lodges with a homeowner. It is paid through ``ebr_council_tax_rebate`` (counted in
household benefits and net income on every release), the host the energy
payment modifier also uses; each modifier adds to the value before it, so
both can apply together.

Mitigation is existing policy, so it is baseline, not a measure: the
forecast overlay runs it in every simulation with its own arguments
(``scottish_budget.forecast.current_policy_modifiers``: up to the rent
each family still has to meet, at the overlay's share, from 2024-25), and
the forecast fingerprint reads this module whole.
"""

from scottish_budget.formula_tools import call_formula, replace_formula


def benefit_cap_mitigation(
    sim, take_up=1.0, start_year=2027, limit_to_rent=False
):
    """Pay each benefit unit in Scotland that qualifies for a DHP ``take_up``
    times its benefit cap reduction, or times the rent it still has to meet
    if that is lower (with ``limit_to_rent``)."""
    if not 0 <= take_up <= 1:
        raise ValueError("take_up is a share between 0 and 1")
    import numpy as np

    native = sim.tax_benefit_system.get_variable("ebr_council_tax_rebate")
    country_enum = sim.tax_benefit_system.get_variable(
        "country"
    ).possible_values

    def formula(household, period, parameters):
        current = call_formula(native, household, period, parameters)
        if period.start.year < start_year:
            return current
        in_scotland = household("country", period) == country_enum.SCOTLAND
        person = household.members
        benunit = person.benunit
        qualifies = (benunit("housing_benefit", period) > 0) | (
            (benunit("universal_credit_pre_benefit_cap", period) > 0)
            & (benunit("uc_housing_costs_element", period) > 0)
        )
        reduction = benunit("benefit_cap_reduction", period)
        if limit_to_rent:
            # Each family's own rent, not the household's: a family that
            # lodges with a homeowner pays rent in a household with none.
            # Less the Housing Benefit it is paid towards that rent (after
            # the cap's own reduction), which a DHP must not pay again.
            unmet = np.maximum(
                benunit("benunit_rent", period)
                - benunit("housing_benefit", period),
                0,
            )
            reduction = np.minimum(reduction, unmet)
        payment = household.sum(
            person("is_benunit_head", period) * qualifies * reduction
        )
        return current + in_scotland * payment * take_up

    replace_formula(sim, "ebr_council_tax_rebate", formula)
    return sim
