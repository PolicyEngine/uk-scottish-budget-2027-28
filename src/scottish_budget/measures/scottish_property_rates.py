"""Scottish property income rates set above the main Scottish rates
(``scottish_property_rates``). Hand-written.

policyengine-uk has no Scottish property income rate parameter on any
release to 2.175.x: ``property_income_tax`` taxes a Scottish taxpayer's
property income on the main Scottish scale (issue #2), stacked on top of
the taxpayer's other non-savings income. This wraps it and adds an extra
rate on taxable property income after allowances for each Scottish
taxpayer from fiscal year ``start_year``.

``add_on`` is either one decimal rate for every band (the default path:
``add_on`` times taxable property income, exact because each pound of it
falls in one band and every band's rate rises by the same amount) or one
for each of the six Scottish bands, by name (``BANDS``). By band, each
band's add-on applies to the slice of property income falling in that
band, stacked as the engine stacks it: on top of the other non-savings
income, at the engine's own Scottish thresholds, with the thresholds from
the basic band's top up extended by gift aid (ITA 2007 s.414), as
``property_income_tax`` extends them. A Scottish scale without exactly six
bands (a new band inserted) is refused, so a schedule is never applied to
the wrong bands.

Options from the Fraser of Allander Institute, Scotland's Budget report
2027-28 (27 November 2026), Table 5 (p. 23): property rates
starter/basic/intermediate/higher/advanced/top, against 19/20/21/42/45/48:

- match the UK +4pp: 23/24/25/46/49/52%, ``add_on=0.04`` (about £45m);
- "budget neutral" 1: 26/27/28/49/50/50%, add-ons 7/7/7/7/5/2p (about
  £70m);
- "budget neutral" 2: 23/25/27/50/52/55%, add-ons 4/5/6/8/7/7p (about
  £68m).

``FAI_TABLE_5`` holds those add-ons.

Caveat (stated on the Method tab): Scottish property income rests on 666 to
807 person rows, depending on the build, which come from far fewer survey
households.

PLACEHOLDER defaults: set from the statement on the day. +4p matches the
rest of the UK (24/44/49 from April 2027, 4p above its main rates).
"""

from scottish_budget.formula_tools import call_formula, replace_formula

BANDS = ("starter", "basic", "intermediate", "higher", "advanced", "top")
# Fraser of Allander Institute, Table 5: each option's property rates less
# the main Scottish rates (19/20/21/42/45/48), by band.
FAI_TABLE_5 = {
    "match_uk": dict.fromkeys(BANDS, 0.04),
    "budget_neutral_1": dict(zip(BANDS, (0.07, 0.07, 0.07, 0.07, 0.05, 0.02))),
    "budget_neutral_2": dict(zip(BANDS, (0.04, 0.05, 0.06, 0.08, 0.07, 0.07))),
}
# The first threshold that gift aid extends on a six-band Scottish scale
# (policyengine_uk.utils.income_tax.first_extended_scottish_threshold).
FIRST_EXTENDED = 2


def _check_rate(rate):
    if isinstance(rate, bool) or not isinstance(rate, (int, float)):
        raise ValueError("an add-on is a decimal rate, 0.02 for 2p")
    if not 0 <= rate <= 0.2:
        raise ValueError("add_on is a decimal rate, 0.02 for 2p")


def band_add_ons(add_on):
    """The add-on for each band, in ``BANDS`` order, or None for one
    add-on on every band. A schedule is a mapping from every band's name to
    its rate."""
    if not isinstance(add_on, dict):
        if isinstance(add_on, (list, tuple, set)):
            raise ValueError(
                "Add-ons by band are a mapping from each band's name "
                f"({', '.join(BANDS)}) to its rate"
            )
        _check_rate(add_on)
        return None
    if set(add_on) != set(BANDS):
        raise ValueError(
            f"Add-ons by band name every band, {', '.join(BANDS)}: "
            f"got {', '.join(map(str, add_on))}"
        )
    for band in BANDS:
        _check_rate(add_on[band])
    return tuple(float(add_on[band]) for band in BANDS)


def property_income_by_band(thresholds, other, prop, gift):
    """The slice of ``prop`` in each band, stacked on ``other``: arrays in
    ``BANDS`` order. ``thresholds`` are the scale's six lower limits."""
    import numpy as np

    if len(thresholds) != len(BANDS):
        raise ValueError(
            f"The Scottish scale has {len(thresholds)} bands, not "
            f"{len(BANDS)}: add-ons by band need the six bands they name"
        )

    def limit(i):
        return thresholds[i] + (gift if i >= FIRST_EXTENDED else 0)

    top = other + prop
    slices = []
    for i in range(len(BANDS)):
        lower = limit(i)
        upper = limit(i + 1) if i + 1 < len(BANDS) else np.inf
        slices.append(
            np.maximum(0, np.minimum(top, upper) - np.maximum(other, lower))
        )
    return slices


def scottish_property_rates(sim, add_on=0.04, start_year=2027):
    """Raise the Scottish rates on property income by ``add_on``: one rate
    for every band, or a mapping from each band's name to its rate."""
    by_band = band_add_ons(add_on)
    import numpy as np

    native = sim.tax_benefit_system.get_variable("property_income_tax")

    def formula(person, period, parameters):
        current = call_formula(native, person, period, parameters)
        if period.start.year < start_year:
            return current
        scottish = person("pays_scottish_income_tax", period)
        taxable = person("taxable_property_income_after_allowances", period)
        if by_band is None:
            return current + np.where(scottish, add_on * taxable, 0)
        scale = parameters(period).gov.hmrc.income_tax.rates.scotland.rates
        other = np.maximum(
            0,
            person("non_savings_income_after_allowances", period) - taxable,
        )
        gift = person("gift_aid_grossed_up", period)
        slices = property_income_by_band(
            scale.thresholds, other, taxable, gift
        )
        extra = sum(rate * part for rate, part in zip(by_band, slices))
        return current + np.where(scottish, extra, 0)

    replace_formula(sim, "property_income_tax", formula)
    return sim
