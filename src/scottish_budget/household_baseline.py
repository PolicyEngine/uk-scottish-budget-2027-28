"""What a hand-built household's baseline holds beyond the population runs'
(``household.household_scenario``): the £100 Household Energy Payment for
homes in council tax Bands A to D.

It was announced before the Budget, with the funding that follows the UK
Autumn Budget's payment in England, so it is current law for the example
households, the calculator and its service, in 2026-27 alone. What the
Budget adds is the same £100 for homes in Bands E to H that get Council Tax
Reduction, the measure ``council_tax_energy_credit`` (María Juaristi, 3
December 2026). The population runs' baseline (``forecast``) does not hold
it: they are made again for the population results.

It is paid through the engine's own variable for the payment
(``household_energy_payment``, which pays in England only), in household
benefits and net income. The measure is paid through
``ebr_council_tax_rebate`` (``measures/energy_payment_scotland.py``), so the
two never mix.
"""

from scottish_budget.formula_tools import call_formula, replace_formula

PAYMENT = "household_energy_payment"
BANDS = ("A", "B", "C", "D")
AMOUNT = 100
# Fiscal year 2026-27: paid from January 2027
YEAR = 2026


def bands_a_to_d_payment(sim, amount=AMOUNT, year=YEAR, bands=BANDS):
    """Pay ``amount`` in fiscal year ``year`` to each Scottish household in
    one of ``bands``, as current law."""
    import numpy as np

    native = sim.tax_benefit_system.get_variable(PAYMENT)
    countries = sim.tax_benefit_system.get_variable("country").possible_values
    band_names = sim.tax_benefit_system.get_variable(
        "council_tax_band"
    ).possible_values

    def formula(household, period, parameters):
        current = call_formula(native, household, period, parameters)
        if period.start.year != year:
            return current
        band = household("council_tax_band", period)
        paid = np.zeros(household.count, dtype=bool)
        for name in bands:
            paid = paid | (band == band_names[name])
        in_scotland = household("country", period) == countries.SCOTLAND
        return current + (paid & in_scotland) * amount

    replace_formula(sim, PAYMENT, formula)
    return sim
