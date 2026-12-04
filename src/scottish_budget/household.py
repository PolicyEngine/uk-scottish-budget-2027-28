"""Household calculator presets and the rest-of-UK twin.

The example households (presets) are computed by the pipeline into
results.json (``household_examples.example_rows``); a household's own
answers are computed by the calculator's web service
(``scottish_budget.api``). Both run the engine through
``calculate_together``, one simulation a policy side (current law, the
measures together, each measure alone), and share the arithmetic
(``figures``, ``calculator``, ``sweep``), with the registry's measures. So
an example and the same household entered in the calculator get the same
answer: the calculator's questions describe every example.

Building a simulation takes several seconds and its arithmetic a fraction
of one, however many households it holds, so everything that shares a
policy side runs in one simulation: the household, the same household
across earnings, its rest-of-UK twin, and for the examples all eight of
them in all six policy years.

Each preset is a PolicyEngine UK situation for one year. Its rest-of-UK
twin is the same household under England's rules (``rest_of_uk_twin``), as
the package run's twin is: its country is England, so the income tax
schedule and every devolved benefit follow (no Scottish Child Payment, the
Winter Fuel Payment for the Pension Age Winter Heating Payment, Carer's
Allowance for Carer Support Payment), while its people, incomes, home and
council tax bill stay its own. A comparison leaves out, on both sides, what
the model cannot work out for both (``RUK_LEFT_OUT_TAXES``,
``RUK_LEFT_OUT_BENEFITS``): the twin's net income is given with the
household's own council tax, Council Tax Reduction and the rest of them
(``ruk_left_out``). The input variable names are checked against the
pinned release by tests/test_engine_households.py (run with the model
extra).

Every calculation runs on the forecast overlay, as the population runs do,
except that benefit cap mitigation is paid in full (``household_scenario``).

Take-up: in a hand-built situation ``would_claim_uc`` and
``would_claim_scp`` default to true, so a household gets Universal Credit
and the Scottish Child Payment whenever it is eligible, even one the data
say does not claim. A preset or call marked ``claims=False`` sets both
inputs to false for every benefit unit and its members (``not_claiming``),
which gives the right answer for such a household. To turn off one benefit
only, a preset lists it under ``"not_claiming"`` (``["scp"]`` for a
household that claims UC but not SCP) and ``calculate`` takes
``not_claimed=("scp",)``. Population runs use the stored take-up
draws in the Microcosm file instead (María Juaristi, 13 November 2026).
"""

import copy
import functools

from scottish_budget.sweep import LEVEL_VARIABLES, OWN_RATE_STEP, sweep_grid
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS

SCOTTISH_TAX_INPUT = "pays_scottish_income_tax"
# Take-up inputs; both default to true in policyengine-uk. In 2.179.2
# would_claim_uc is a benefit-unit input and would_claim_scp a person input.
UC_CLAIM_INPUT = "would_claim_uc"
SCP_CLAIM_INPUT = "would_claim_scp"
# The benefits a household can be marked as not claiming, in that order.
CLAIMABLE = ("uc", "scp")
# Council Tax Reduction's, a benefit-unit input too: a hand-built household
# claims it if entitled, unless this is false (policyengine-uk
# claims_all_entitled_benefits). Asked apart from Universal Credit: a home in
# Bands E to H is paid the £100 Household Energy Payment while it gets it.
CTR_CLAIM_INPUT = "would_claim_council_tax_reduction"

# The full new State Pension in 2027-28: £250.70 a week (2.174.1, 2.177.7,
# 2.179.2 and 2.175.4; £250.71 on 2.151.0) times 52. G0 re-checks it against the pinned release
# (``state_pension_amount``); 2026-27's £12,548 would sit below the
# personal allowance and hide any tax change for pensioners.
FULL_NEW_STATE_PENSION_2027 = 13_036
STATE_PENSION = "gov.dwp.state_pension.new_state_pension.amount"
STATE_PENSION_INPUT = "state_pension"
# The icons an example's card can have
EXAMPLE_ICONS = (
    "briefcase",
    "users",
    "baby",
    "armchair",
    "hand_heart",
    "key",
    "house",
)


def _adult(age, year, **incomes):
    person = {"age": {year: age}}
    for name, amount in incomes.items():
        person[name] = {year: amount}
    return person


def _child(age, year):
    return {"age": {year: age}}


def _situation(people, adults, children, year, *, rent=None, band="B"):
    members = adults + children
    household = {
        "members": members,
        "region": {year: "SCOTLAND"},
        "council_tax_band": {year: band},
    }
    if rent is not None:
        household["rent"] = {year: rent}
    return {
        "people": people,
        "benunits": {"benunit": {"members": members}},
        "households": {"household": household},
    }


def presets(year: int = BUDGET_YEAR) -> dict[str, dict]:
    """The example households, keyed by id: each one's label, card text
    (``short``, the name on its chip, 22 characters at most;
    ``description``, who they are in one line, never a measure; ``icon``,
    one of ``EXAMPLE_ICONS``) and situation."""
    y = str(year)
    singles = {
        f"single_{k}k": (
            f"Single adult earning £{k},000",
            f"Single, £{k}k",
            f"Aged 35, working, home in council tax band {band}",
            "briefcase",
            _situation(
                {"adult": _adult(35, y, employment_income=k * 1_000)},
                ["adult"],
                [],
                y,
                band=band,
            ),
        )
        for k, band in ((25, "C"), (45, "C"), (60, "E"), (100, "E"))
    }
    others = {
        # In one of Bands E to H with Council Tax Reduction, where the £100
        # Household Energy Payment goes to those on it only (María Juaristi,
        # 3 December 2026): the pensioner of PolicyEngine's analysis of the
        # payment (#66), so the two give one household one result. The full
        # new State Pension is each year's own (``in_years``).
        "pensioner_band_f": (
            "Pensioner on a low income in a Band F home, on Council Tax "
            "Reduction",
            "Pensioner, Band F",
            "Aged 72, living alone, home in band F, on Council Tax Reduction",
            "armchair",
            _situation(
                {
                    "pensioner": _adult(
                        72,
                        y,
                        state_pension=FULL_NEW_STATE_PENSION_2027,
                        private_pension_income=2_000,
                    )
                },
                ["pensioner"],
                [],
                y,
                band="F",
            ),
        ),
        "lone_parent_under_one": (
            "Lone parent aged 24 with a child under one, earning £10,000",
            "Lone parent, baby",
            "Aged 24, baby under one, working, renting, on Universal Credit",
            "baby",
            _situation(
                {
                    "parent": _adult(24, y, employment_income=10_000),
                    "baby": _child(0, y),
                },
                ["parent"],
                ["baby"],
                y,
                rent=6_600,
                band="A",
            ),
        ),
        # The Autumn Budget 2026 dashboard's "Small landlord" (its age, pay
        # and band), without its savings interest, which is taxed on UK
        # rates. The profit is the £45,000 example's in PolicyEngine's post
        # on Scottish property income rates (app-v2 #1653): after allowable
        # expenses, with no finance costs, which the form does not ask about
        "landlord_45k": (
            "Single adult earning £45,000, with £5,000 of rental profit",
            "Small landlord",
            "Aged 35, working, lets a flat, home in council tax band D",
            "key",
            _situation(
                {
                    "adult": _adult(
                        35, y, employment_income=45_000, property_income=5_000
                    )
                },
                ["adult"],
                [],
                y,
                band="D",
            ),
        ),
        # Rental profit on top of higher-rate earnings, where the property
        # income rates bite (María Juaristi, 4 December 2026)
        "landlord_60k": (
            "Single adult earning £60,000, with £30,000 of rental profit",
            "Larger landlord",
            "Aged 50, working, lets three flats, home in council tax band F",
            "house",
            _situation(
                {
                    "adult": _adult(
                        50, y, employment_income=60_000, property_income=30_000
                    )
                },
                ["adult"],
                [],
                y,
                band="F",
            ),
        ),
    }
    # Every preset claims what it is eligible for. A preset that does not
    # claim sets "claims": False; situation_for() then applies not_claiming.
    # Each pays council tax: its 2026-27 bill from Scotland's average Band D
    # and its band, less the single person discount for one adult
    # (scotland_average_council_tax), grown to the year as the calculator
    # grows a household's bill (calculate, council_tax_bill).
    return {
        key: {
            "label": label,
            "short": short,
            "description": description,
            "icon": icon,
            "year": year,
            "situation": situation,
            "claims": True,
            "council_tax": scotland_average_council_tax(
                situation["households"]["household"]["council_tax_band"][y],
                resident_adults(situation, year),
            ),
        }
        for key, (label, short, description, icon, situation) in {
            **singles,
            **others,
        }.items()
    }


def in_years(preset: dict, years, full_state_pension=None) -> dict:
    """A preset's situation (its take-up applied) in each of ``years``: the
    same household, at the same ages and with the same cash amounts every
    year. The full new State Pension is the one amount that moves: in a
    year other than the preset's own it is that year's
    (``full_state_pension(year)``; the engine's, ``state_pension_amount``,
    when left out)."""
    full_state_pension = full_state_pension or state_pension_amount
    own = str(preset["year"])
    situation = copy.deepcopy(situation_for(preset))

    def amount(name, value, year):
        if (
            name == STATE_PENSION_INPUT
            and value == FULL_NEW_STATE_PENSION_2027
            and str(year) != own
        ):
            return full_state_pension(year)
        return value

    for kind in ("people", "benunits", "households"):
        for entity in situation[kind].values():
            for name, values in entity.items():
                if name != "members":
                    entity[name] = {
                        str(year): amount(name, values[own], year)
                        for year in years
                    }
    return situation


def _benefits(benefits) -> tuple[str, ...]:
    """The named benefits, checked, in ``CLAIMABLE`` order."""
    if isinstance(benefits, str):
        raise TypeError(
            f"Give a list of benefits, not the string {benefits!r}"
        )
    names = set(benefits)
    unknown = names - set(CLAIMABLE)
    if unknown:
        raise ValueError(
            f"Unknown benefit(s) {sorted(unknown)}; use any of {list(CLAIMABLE)}"
        )
    return tuple(b for b in CLAIMABLE if b in names)


def not_claiming(
    situation: dict, year: int = BUDGET_YEAR, benunits=None, benefits=CLAIMABLE
) -> dict:
    """The same household with its benefit units not claiming UC and/or SCP.

    ``benefits`` names what is not claimed: "uc" sets ``would_claim_uc``
    false on each named benefit unit (every one by default); "scp" sets
    ``would_claim_scp`` (a person input in 2.179.2) false on each of its
    members. Both by default. Without this a hand-built household gets both
    whenever it is eligible, because the inputs default to true.
    """
    benefits = _benefits(benefits)
    out = copy.deepcopy(situation)
    units = out.get("benunits") or {}
    names = list(units) if benunits is None else list(benunits)
    unknown = [n for n in names if n not in units]
    if unknown:
        raise KeyError(f"no benefit unit(s) {', '.join(unknown)}")
    for name in names:
        if "uc" in benefits:
            units[name][UC_CLAIM_INPUT] = {str(year): False}
        if "scp" in benefits:
            for member in units[name].get("members", []):
                out["people"][member][SCP_CLAIM_INPUT] = {str(year): False}
    return out


def not_claiming_council_tax_reduction(
    situation: dict, year: int = BUDGET_YEAR
) -> dict:
    """The same household with no benefit unit claiming Council Tax
    Reduction, so without what goes with it."""
    out = copy.deepcopy(situation)
    for unit in (out.get("benunits") or {}).values():
        unit[CTR_CLAIM_INPUT] = {str(year): False}
    return out


def not_claimed(preset: dict) -> tuple[str, ...]:
    """The benefits a preset does not claim.

    ``"claims": False`` means neither UC nor SCP; otherwise the preset's
    ``"not_claiming"`` list (empty by default). Unknown values are refused,
    so a typo never reads as claiming.
    """
    claims = preset.get("claims", True)
    if not isinstance(claims, bool):
        raise TypeError(f"'claims' must be true or false, not {claims!r}")
    listed = _benefits(preset.get("not_claiming", ()))
    return CLAIMABLE if not claims else listed


def situation_for(preset: dict) -> dict:
    """A preset's situation, with its take-up flags applied."""
    benefits = not_claimed(preset)
    if not benefits:
        return preset["situation"]
    return not_claiming(preset["situation"], preset["year"], benefits=benefits)


def state_pension_amount(year: int = BUDGET_YEAR) -> float:
    """The full new State Pension a year on the installed release."""
    from policyengine_uk.system import system

    weekly = system.parameters.get_child(STATE_PENSION)(f"{year}-04-06")
    return round(float(weekly) * 52, 2)


def rest_of_uk_twin(situation: dict, year: int = BUDGET_YEAR) -> dict:
    """The same household under England's rules, the rest of the UK's: its
    country is England in every year it has, so the income tax schedule and
    every devolved benefit follow, and each person is taxed on the
    rest-of-UK schedule. Its people, incomes, home and bill stay its own."""
    twin = copy.deepcopy(situation)
    years = {str(year), *(str(y) for y in POLICY_YEARS)} | {
        str(y)
        for household in twin["households"].values()
        for value in household.values()
        if isinstance(value, dict)
        for y in value
    }
    for household in twin["households"].values():
        household["country"] = {y: RUK_COUNTRY for y in sorted(years)}
    for person in twin["people"].values():
        person[SCOTTISH_TAX_INPUT] = {str(year): False}
    return twin


def ruk_left_out(sim, year: int):
    """What the items a comparison with the rest of the UK leaves out add
    to each household's net income: its ``RUK_LEFT_OUT_BENEFITS`` less its
    ``RUK_LEFT_OUT_TAXES`` (one value a household)."""
    total = 0.0
    for name in RUK_LEFT_OUT_BENEFITS:
        total = total + household_sums(sim, name, year)
    for name in RUK_LEFT_OUT_TAXES:
        total = total - household_sums(sim, name, year)
    return total


def combined_scenario(reforms=()):
    """The reforms' scenarios added together, or None for current law."""
    scenario = None
    for reform in reforms or ():
        part = reform.to_scenario()
        scenario = part if scenario is None else scenario + part
    return scenario


# What a programme row is, in the order the rows are listed. Net income is
# income and benefits, less taxes and pension contributions.
PROGRAMME_GROUPS = ("income", "tax", "benefit", "pension")
GROUP_SIGNS = {"income": 1, "tax": -1, "benefit": 1, "pension": -1}
# The parts of a programme shown under it, as the Autumn Budget 2026
# dashboard names them: ``(id, label, variable)``. They need not add up to
# it: Universal Credit's are before the earnings taper.
PROGRAMME_CHILDREN = {
    "income_tax": (
        ("earned_income_tax", "On earnings", "earned_income_tax"),
        ("savings_income_tax", "On savings", "savings_income_tax"),
        ("dividend_income_tax", "On dividends", "dividend_income_tax"),
        ("property_income_tax", "On property income", "property_income_tax"),
        (
            "child_benefit_charge",
            "High Income Child Benefit Charge",
            "CB_HITC",
        ),
    ),
    "universal_credit": (
        (
            "uc_standard_allowance",
            "Standard allowance",
            "uc_standard_allowance",
        ),
        ("uc_child_element", "Child element", "uc_child_element"),
        (
            "uc_housing_costs_element",
            "Housing costs element",
            "uc_housing_costs_element",
        ),
        ("uc_childcare_element", "Childcare element", "uc_childcare_element"),
        ("uc_carer_element", "Carer element", "uc_carer_element"),
    ),
}
# Each group's total as the engine counts it in net income, and the row
# that takes what the group's own rows leave out of it, so the rows always
# add up to net income: ``(id, label, total)``.
OTHER_ROWS = {
    "income": ("other_income", "Other income", "household_market_income"),
    "tax": ("other_taxes", "Other taxes", "household_tax"),
    "benefit": ("other_benefits", "Other benefits", "household_benefits"),
}

# Council tax is an input in policyengine-uk: each survey household carries
# its bill (before Council Tax Reduction), which the engine grows each year
# to the year modelled (``uprate_council_tax``) by Scotland's council tax
# receipts growth net of household weight growth. A hand-built household
# has none unless given. ``calculate(council_tax_bill=...)`` takes a
# household's bill for 2026-27, the one it knows, and grows it to the year
# by that same rule, read from each side's own parameters: a measure that
# changes the growth (a freeze, a cap) moves the household's bill as it
# moves the population's.
COUNCIL_TAX_BASE_YEAR = 2026
# Scotland's average Band D council tax for 2026-27, £ a year: Scottish
# Government, Council Tax datasets, "Band D Council Tax 1996-97 to
# 2026-27", excluding water and sewerage, as the UK Autumn Budget 2026
# dashboard uses it. https://www.gov.scot/publications/council-tax-datasets/
SCOTLAND_BAND_D_2026 = 1_653.44
# Each band's council tax as a share of Band D in Scotland since April
# 2017: Local Government Finance Act 1992 s.74(1), as substituted by the
# Council Tax (Substitution of Proportion) (Scotland) Order 2016 (SSI
# 2016/368). policyengine-uk holds the same ratios
# (gov.local_authorities.council_tax.band_ratios.scotland);
# tests/test_calculator_engine.py checks they agree.
SCOTTISH_BAND_RATIOS = {
    "A": 240 / 360,
    "B": 280 / 360,
    "C": 320 / 360,
    "D": 360 / 360,
    "E": 473 / 360,
    "F": 585 / 360,
    "G": 705 / 360,
    "H": 882 / 360,
}


# The single person discount: 25% off where one resident, an adult aged 18
# or over, lives in the home (Local Government Finance Act 1992 s.79(1) and
# (3)). policyengine-uk holds it
# (gov.local_authorities.council_tax.discounts.appropriate_percentage.
# scotland; checked by tests/test_calculator_engine.py) but does not take
# it off a household's council tax, so an estimate here does.
#
# A home where nobody counts as a resident pays none. One where everyone is
# under 18 is exempt (Council Tax (Exempt Dwellings) (Scotland) Order 1997,
# Sch. 1 para 18), and so is one where everyone is under 18 or a student
# (para 10), which takes in an 18- or 19-year-old at school or college (a
# student under the Council Tax (Discounts) (Scotland) Consolidation and
# Amendment Order 2003, art. 6(1)(b)). Those are the only homes the
# calculator's questions can describe with nobody counting. Residents all
# disregarded for other reasons would get 50% off (s.79(2)(b)); the
# questions do not ask about those.
SINGLE_PERSON_DISCOUNT = 0.25
RESIDENT_AGE = 18


def estimated_council_tax(band_d: float, band: str, adults: int) -> float:
    """A household's council tax for 2026-27, £ a year, from a Band D: its
    band's share of it, less the single person discount where ``adults``
    (residents aged 18 or over who are not disregarded) is one, and
    nothing where it is none (an exempt home). Before Council Tax
    Reduction."""
    if adults == 0:
        return 0.0
    discount = SINGLE_PERSON_DISCOUNT if adults == 1 else 0.0
    return round(band_d * SCOTTISH_BAND_RATIOS[band] * (1 - discount), 2)


def scotland_average_council_tax(band: str, adults: int) -> float:
    """A household's council tax for 2026-27 when its council is not known:
    Scotland's average Band D for its band (``estimated_council_tax``)."""
    return estimated_council_tax(SCOTLAND_BAND_D_2026, band, adults)


def resident_adults(situation: dict, year: int) -> int:
    """The people aged 18 or over in a situation: council tax residents
    (s.79 and s.99(1)). Disregarded residents are not modelled here, as in
    policyengine-uk."""
    return sum(
        1
        for person in situation["people"].values()
        if person["age"][str(year)] >= RESIDENT_AGE
    )


COUNCIL_TAX_GROWTH = (
    "gov.economic_assumptions.yoy_growth.obr.council_tax.scotland"
)


def council_tax_growth(parameters, year: int) -> float:
    """How a Scottish household's council tax grows from 2026-27 to
    ``year`` under ``parameters`` (one side's): the product of each year's
    (1 + g) / (1 + w), as ``uprate_council_tax`` grows a survey household's
    bill (g, Scotland's council tax receipts growth; w, household weight
    growth)."""
    from policyengine_uk.data.economic_assumptions import (
        household_weight_growth_path,
    )

    growth = parameters.get_child(COUNCIL_TAX_GROWTH)
    weights = parameters.get_child(household_weight_growth_path())
    factor = 1.0
    for y in range(COUNCIL_TAX_BASE_YEAR + 1, year + 1):
        factor *= (1 + float(growth(f"{y}-01-01"))) / (
            1 + float(weights(f"{y}-01-01"))
        )
    return factor


# Programmes shown under another name than the engine's. The baseline pays
# benefit cap mitigation through the engine's Energy Bills Rebate variable
# (measures/benefit_cap_mitigation.py), which pays nothing of its own after
# 2022-23, so a capped family's row is named for what it holds. The £100
# Household Energy Payment is paid through the same variable: it is taken
# out into a row of its own (calculator.programme_changes). The others are
# named as the Autumn Budget 2026 dashboard names them.
PROGRAMME_LABELS = {
    "energy_bills_rebate": (
        "Benefit cap mitigation, if the council awards a Discretionary "
        "Housing Payment"
    ),
    "self_employment_income": "Self-employment profit",
    "savings_interest_income": "Savings interest",
    "dividend_income": "Dividends",
    "property_income_after_finance_costs": "Property income",
    "private_pension_income": "Private pension",
    "fuel_duty": "Fuel duty",
    "vat_change": "VAT change",
    "council_tax_benefit": "Council Tax Reduction",
    "pension_contributions": "Pension contributions from pay",
}

# Population runs pay each capped family the overlay's share of its
# mitigation (``forecast.CAP_MITIGATION_TAKE_UP``), which makes the total
# match what councils spent and is no one family's payment. A hand-built
# household claims what it is eligible for, so it gets the payment in full,
# up to the rent it still has to meet: Scottish Government guidance expects a family that applies
# to get the most the scheme allows (DHP guidance manual, paragraph 6.5).
HOUSEHOLD_MITIGATION_SHARE = 1.0


def household_scenario(scenario=None):
    """``forecast.with_forecast(scenario)`` for a hand-built household: the
    same forecast and baseline, with benefit cap mitigation at
    ``HOUSEHOLD_MITIGATION_SHARE`` instead of the overlay's share. The
    forecast and the population runs do not read it."""
    from policyengine_uk.utils.scenario import Scenario

    from scottish_budget.forecast import (
        current_policy_modifiers,
        forecast_scenario,
    )
    from scottish_budget.measures.benefit_cap_mitigation import (
        benefit_cap_mitigation,
    )

    baseline = forecast_scenario()
    for modifier in current_policy_modifiers():
        if getattr(modifier, "func", None) is benefit_cap_mitigation:
            modifier = functools.partial(
                modifier.func,
                *modifier.args,
                **{**modifier.keywords, "take_up": HOUSEHOLD_MITIGATION_SHARE},
            )
        baseline = baseline + Scenario(simulation_modifier=modifier)
    return baseline if scenario is None else baseline + scenario


def household_sums(sim, name: str, year: int):
    """A variable summed over each household's members of its entity: one
    value a household (a NumPy array of 64-bit floats)."""
    import numpy as np

    values = np.asarray(sim.calculate(name, year), dtype=float)
    entity = sim.tax_benefit_system.variables[name].entity.key
    if entity == "household":
        return values
    households = sim.populations["household"]
    place = households.members_entity_id
    if entity == "benunit":
        # A benefit unit is in its members' household
        units = sim.populations["benunit"]
        of_unit = np.zeros(units.count, dtype=int)
        of_unit[units.members_entity_id] = place
        place = of_unit
    return np.bincount(place, weights=values, minlength=households.count)


def programme_rows(sim, year: int, places=(0,)) -> list[list[dict]]:
    """What makes up household net income this year, for each household of
    a simulation in ``places``: its market income
    (``HOUSEHOLD_MARKET_INCOME_VARIABLES``), each tax and benefit the engine
    counts (policyengine-uk's programs.yaml, in its budget order) and its
    pension contributions, summed over the household, with the engine's
    label (``PROGRAMME_LABELS`` apart) and its parts
    (``PROGRAMME_CHILDREN``); and what those leave out of each group's
    total (``OTHER_ROWS``), so the rows add up to net income. Rows the
    household has none of are kept: the caller drops those that are none
    on both sides."""
    import numpy as np
    from policyengine_uk.programs import budget_variables_in_effect
    from policyengine_uk.variables.household.income.household_market_income import (
        HOUSEHOLD_MARKET_INCOME_VARIABLES,
    )

    parameters = sim.tax_benefit_system.get_parameters_at_instant(
        f"{year}-01-01"
    )
    variables = sim.tax_benefit_system.variables
    names = {
        "income": HOUSEHOLD_MARKET_INCOME_VARIABLES,
        "tax": budget_variables_in_effect("tax", parameters),
        "benefit": budget_variables_in_effect("benefit", parameters),
        "pension": ("pension_contributions",),
    }
    table = []
    for group in PROGRAMME_GROUPS:
        listed = 0.0
        for name in names[group]:
            label = PROGRAMME_LABELS.get(name) or str(
                variables[name].label or name
            )
            values = household_sums(sim, name, year)
            listed = listed + values
            children = [
                (child, child_label, household_sums(sim, variable, year))
                for child, child_label, variable in PROGRAMME_CHILDREN.get(
                    name, ()
                )
            ]
            table.append(
                (name, label[:1].upper() + label[1:], group, values, children)
            )
        if group in OTHER_ROWS:
            name, label, total = OTHER_ROWS[group]
            total = household_sums(sim, total, year)
            rest = total - listed
            # The engine adds up 32-bit numbers: a few pence of a total
            # (one part in a million of a large one) is its rounding
            rest[np.abs(rest) < np.maximum(0.05, 1e-6 * np.abs(total))] = 0
            table.append((name, label, group, rest, []))
    return [
        [
            {
                "id": name,
                "label": label,
                "group": group,
                "kind": group,
                "value": float(values[place]),
                "children": [
                    {
                        "id": child,
                        "label": child_label,
                        "value": float(child_values[place]),
                    }
                    for child, child_label, child_values in children
                ],
            }
            for name, label, group, values, children in table
        ]
        for place in places
    ]


def _simulation(situation: dict, years, reforms=(), council_tax_bills=None):
    """A simulation of ``situation`` with ``reforms`` on the households'
    baseline (``household_scenario``: the forecast overlay, with benefit cap
    mitigation in full). ``council_tax_bills`` are its households' 2026-27
    bills, in order, each grown to each of ``years`` by this side's own
    growth (``council_tax_growth``)."""
    from policyengine_uk import Simulation

    from scottish_budget.engine import deepen_recursion_limit

    # The baseline layer's formulas run deeper than Python's default limit
    # (engine.deepen_recursion_limit); every household run starts here.
    deepen_recursion_limit()
    sim = Simulation(
        situation=situation,
        scenario=household_scenario(combined_scenario(reforms)),
    )
    if council_tax_bills is not None:
        import numpy as np

        # Nothing has read council tax yet: building the simulation does
        # not, so the input is set before any figure depends on it
        bills = np.asarray(council_tax_bills, dtype=float)
        parameters = sim.tax_benefit_system.parameters
        for year in years:
            sim.set_input(
                "council_tax",
                year,
                bills * council_tax_growth(parameters, year),
            )
    return sim


def calculate(
    situation: dict,
    year: int,
    reforms=(),
    claims: bool = True,
    not_claimed=(),
    programmes: bool = False,
    council_tax_bill=None,
) -> dict:
    """Net income and income tax for one situation (needs the model extra).

    ``reforms`` is a list of registry Reforms applied together, on the
    forecast overlay. ``claims=False`` marks a household that does not
    claim: UC and SCP take-up are set false on every benefit unit
    (``not_claiming``). ``not_claimed=("scp",)`` turns off one benefit only
    (here, claims UC but not SCP). ``programmes=True`` adds what makes up
    its net income (``programme_rows``). ``council_tax_bill`` is the
    household's council tax for 2026-27, grown to ``year`` by this side's
    own growth (``council_tax_growth``); left out, the household has none.
    Check one preset by hand per coded measure at G2.
    """
    if not isinstance(reforms, (list, tuple)):
        reforms = (reforms,)
    benefits = CLAIMABLE if not claims else _benefits(not_claimed)
    if benefits:
        situation = not_claiming(situation, year, benefits=benefits)
    sim = _simulation(
        situation,
        [year],
        reforms,
        None if council_tax_bill is None else [council_tax_bill],
    )
    out = {
        "household_net_income": float(
            sim.calculate("household_net_income", year).sum()
        ),
        "income_tax": float(sim.calculate("income_tax", year).sum()),
        "ruk_left_out": float(ruk_left_out(sim, year).sum()),
    }
    if programmes:
        (out["programmes"],) = programme_rows(sim, year)
    return out


def first_adult(situation: dict, year: int) -> str:
    """The person whose earnings a sweep varies: the first listed aged 18
    or over (the first listed where nobody is)."""
    people = situation["people"]
    for name, person in people.items():
        if person["age"][str(year)] >= RESIDENT_AGE:
            return name
    return next(iter(people))


def first_earnings(situation: dict, year: int) -> float:
    """The first adult's employment income, £ a year."""
    person = situation["people"][first_adult(situation, year)]
    return float(person.get("employment_income", {}).get(str(year), 0))


def with_earnings(situation: dict, year: int, gross: float) -> dict:
    """The same household with the first adult's employment income at
    ``gross`` £ in ``year``."""
    out = copy.deepcopy(situation)
    person = out["people"][first_adult(situation, year)]
    person["employment_income"] = {
        **person.get("employment_income", {}),
        str(year): gross,
    }
    return out


def household_people(situation: dict, year: int) -> dict:
    """Who lives there, for the modified OECD scale: how many aged 18 or
    over, and the ages of the rest."""
    ages = [
        person["age"][str(year)] for person in situation["people"].values()
    ]
    return {
        "adults": sum(1 for age in ages if age >= RESIDENT_AGE),
        "child_ages": [age for age in ages if age < RESIDENT_AGE],
    }


ENTITIES = ("people", "benunits", "households")


def _merged(situations: list[dict]) -> tuple[dict, dict]:
    """Several situations as one, so that one simulation works them all
    out: each one's people, benefit units and household under its place in
    the list. And, apart, the inputs that only some of them give and the
    engine would work out for the rest (``_fix``): ``{variable: {year:
    {place among the entity's: value}}}``."""
    from policyengine_uk.system import system

    given = [
        {
            name
            for kind in ENTITIES
            for entity in situation[kind].values()
            for name in entity
            if name != "members"
        }
        for situation in situations
    ]
    apart = {
        name
        for name in set.union(*given) - set.intersection(*given)
        if system.variables[name].formulas
    }
    merged = {kind: {} for kind in ENTITIES}
    fixed: dict = {}
    for i, situation in enumerate(situations):
        for kind in ENTITIES:
            for key, entity in situation[kind].items():
                kept = {}
                for name, values in entity.items():
                    if name == "members":
                        kept[name] = [f"{i}_{member}" for member in values]
                    elif name in apart:
                        place = len(merged[kind])
                        for year, value in values.items():
                            fixed.setdefault(name, {}).setdefault(year, {})[
                                place
                            ] = value
                    else:
                        kept[name] = values
                merged[kind][f"{i}_{key}"] = kept
    return merged, fixed


def _fix(sim, fixed: dict) -> None:
    """Give a simulation the inputs only some of its households have
    (``_merged``). Given an input for anyone, the engine takes the
    variable's default for everyone else, where in a household of their own
    it would work the variable out. So everyone else is given what it works
    out. Twice where there are several, so that each is worked out with the
    others in place."""
    import numpy as np

    for _ in range(min(2, len(fixed))):
        for name, by_year in fixed.items():
            for year, values in by_year.items():
                sim.delete_arrays(name, year)
                found = sim.calculate(name, year)
                if hasattr(found, "decode_to_str"):
                    found = found.decode_to_str().astype(object)
                worked_out = np.array(found)
                for place, value in values.items():
                    worked_out[place] = value
                sim.set_input(name, year, worked_out)


def calculate_together(
    households: list[dict], year: int, reforms=(), years=()
) -> list[dict]:
    """Several households under one policy side, in one simulation (needs
    the model extra): a household agrees to the penny with a simulation of
    its own (tests/test_household_examples_engine.py).

    Each household is ``{"situation", "council_tax_bill"}`` (the bill as
    ``calculate`` takes it, or None) and gets, for ``year``:

    - ``household_net_income`` and ``programmes`` (``programme_rows``);
    - with ``"twin": True``, ``twin_net_income``: the same household under
      the rest of the UK's rules (``rest_of_uk_twin``), with the household's
      own council tax, Council Tax Reduction and the rest of what a
      comparison leaves out (``ruk_left_out``) in place of the twin's;
    - with ``"sweep": True``, ``sweep``: net income and ``LEVEL_VARIABLES``
      as the first adult's employment income runs over
      ``sweep.sweep_grid``, at the household's own earnings and at
      ``OWN_RATE_STEP`` more (``sweep.sweep_answer`` reads it);
    - with ``years``, ``net_income_by_year``: its net income in each, from
      inputs its situation gives for each of them.

    ``reforms`` are the registry Reforms in force, on the forecast overlay.
    Plain data in and out.
    """
    import numpy as np

    copies, bills, places = [], [], []
    for household in households:
        own = household["situation"]
        parts = {"own": [own]}
        if household.get("sweep"):
            earnings = first_earnings(own, year)
            grid = sweep_grid(earnings)
            parts["raised"] = [
                with_earnings(own, year, earnings + OWN_RATE_STEP)
            ]
            parts["points"] = [with_earnings(own, year, x) for x in grid]
        if household.get("twin"):
            parts["twin"] = [rest_of_uk_twin(own, year)]
        place = {}
        for part, situations in parts.items():
            place[part] = slice(len(copies), len(copies) + len(situations))
            copies += situations
            bills += [household.get("council_tax_bill") or 0] * len(situations)
        places.append(place)
    merged, fixed = _merged(copies)
    all_years = sorted({year, *years})
    sim = _simulation(
        merged, all_years, reforms, bills if any(bills) else None
    )
    _fix(sim, fixed)
    net = {
        y: np.asarray(sim.calculate("household_net_income", y), dtype=float)
        for y in all_years
    }
    levels = (
        {name: household_sums(sim, name, year) for name in LEVEL_VARIABLES}
        if any("points" in place for place in places)
        else {}
    )
    left_out = (
        ruk_left_out(sim, year)
        if any("twin" in place for place in places)
        else None
    )

    def at(index) -> dict:
        return {
            "net": float(net[year][index]),
            "levels": {
                n: float(values[index]) for n, values in levels.items()
            },
        }

    out = []
    own_rows = programme_rows(
        sim, year, [place["own"].start for place in places]
    )
    for household, place, programmes in zip(
        households, places, own_rows, strict=True
    ):
        own = place["own"].start
        result = {
            "household_net_income": float(net[year][own]),
            "programmes": programmes,
        }
        if "twin" in place:
            twin = place["twin"].start
            result["twin_net_income"] = float(
                net[year][twin] - left_out[twin] + left_out[own]
            )
        if "points" in place:
            earnings = first_earnings(household["situation"], year)
            result["sweep"] = {
                "earnings": earnings,
                "grid": sweep_grid(earnings),
                "net": net[year][place["points"]].tolist(),
                "levels": {
                    name: values[place["points"]].tolist()
                    for name, values in levels.items()
                },
                "own": at(own),
                "raised": at(place["raised"].start),
            }
        if years:
            result["net_income_by_year"] = {
                str(y): float(net[y][own]) for y in years
            }
        out.append(result)
    return out


# The five figures of a household, in the order results.json's
# households[] rows hold them (docs/RESULTS_SCHEMA.md).
FIGURES = (
    "baseline_net_income",
    "reform_net_income",
    "change",
    "rest_of_uk_net_income",
    "scotland_minus_rest_of_uk",
)


def pounds_change(base: float, new: float) -> float:
    """``new`` less ``base``, each to the penny: the difference of the two
    amounts an answer shows."""
    return round(round(new, 2) - round(base, 2), 2)


def figures(base: float, new: float, twin_new: float) -> dict[str, float]:
    """The five figures from net income under current law, with the
    measures, and under the rest of the UK's rules (``twin_new``:
    ``calculate_together``'s ``twin_net_income``, with the household's own
    council tax and Council Tax Reduction), in £ a year to the penny."""
    return {
        "baseline_net_income": round(base, 2),
        "reform_net_income": round(new, 2),
        "change": pounds_change(base, new),
        "rest_of_uk_net_income": round(twin_new, 2),
        "scotland_minus_rest_of_uk": pounds_change(twin_new, new),
    }


CURVE_MAX = 150_000
CURVE_STEP = 1_000
# The rest of the UK's rules for a hand-built household: England's, as the
# package run's twin (``national._rest_of_uk_rules``).
RUK_COUNTRY = "ENGLAND"
# What the twin's figures are, named in every calculator answer and in its
# /api/version, so a page checks it before it labels them (review of #74: a
# page of England's rules must never show an older service's schedule-only
# twin under those words). Change it whenever the twin changes.
RUK_BASIS = "england_rules_own_council_tax"
# Left out of every comparison with the rest of the UK, on both sides, as
# the population's comparison leaves them out (``scottish_budget.ruk``).
# Council tax and Council Tax Reduction: the model has the household's bill,
# not what its home would pay elsewhere, and works out Council Tax Reduction
# for Scotland's and Wales's schemes and English pensioners', but has no
# scheme for working-age households in most of England. And what the model
# gives one side only (``national.ONE_SIDE_ONLY``): England's funded
# childcare and student support, Wales's childcare offer and Healthy Start
# vouchers, whose Scottish counterparts it does not model. A household's own
# result keeps them all (María Juaristi, 4 December 2026).
RUK_LEFT_OUT_TAXES = (
    "council_tax",
    "high_value_council_tax_surcharge",
    "domestic_rates",
)
RUK_LEFT_OUT_BENEFITS = (
    "council_tax_benefit",
    "extended_childcare_entitlement",
    "universal_childcare_entitlement",
    "targeted_childcare_entitlement",
    "wales_childcare_offer",
    "care_to_learn",
    "childcare_grant",
    "parents_learning_allowance",
    "adult_dependants_grant",
    "travel_grant",
    "disabled_students_allowance",
    "bursary_fund_16_to_19",
    "healthy_start_vouchers",
)
# The curve of ``income_tax_curve``, among the ``curve_types``
SINGLE_EARNER = "single_earner"


def curve_types(year: int) -> list[dict]:
    """The household types of the income tax curves: their names, who they
    are, and whose income varies (``{person: {input: share}}``, the share
    of the income on the axis each has)."""
    y = str(year)
    adult = _adult(40, y)
    pensioner = _adult(70, y, state_pension=state_pension_amount(year))
    return [
        {
            "id": SINGLE_EARNER,
            "label": "Single adult, earnings",
            "description": "One adult aged 40 with earnings only.",
            "income_label": "Gross earnings",
            "people": {"adult": adult},
            "varies": {"adult": {"employment_income": 1}},
        },
        {
            "id": "couple_one_earner",
            "label": "Couple, one earner",
            "description": (
                "Two adults aged 40: one has earnings, the other no income."
            ),
            "income_label": "Gross earnings",
            "people": {"adult_1": adult, "adult_2": adult},
            "varies": {"adult_1": {"employment_income": 1}},
        },
        {
            "id": "couple_two_earners",
            "label": "Couple, equal earners",
            "description": "Two adults aged 40 with the same earnings.",
            "income_label": "Joint gross earnings",
            "people": {"adult_1": adult, "adult_2": adult},
            "varies": {
                "adult_1": {"employment_income": 0.5},
                "adult_2": {"employment_income": 0.5},
            },
        },
        {
            "id": "lone_parent",
            "label": "Lone parent, two children",
            "description": (
                "One adult aged 30 with two children aged 4 and 7, no "
                "housing costs, on Universal Credit while entitled."
            ),
            "income_label": "Gross earnings",
            "people": {
                "parent": _adult(30, y),
                "child_1": _child(4, y),
                "child_2": _child(7, y),
            },
            "varies": {"parent": {"employment_income": 1}},
        },
        {
            "id": "pensioner",
            "label": "Single pensioner",
            "description": (
                "One adult aged 70 on the full new State Pension, with a "
                "private pension."
            ),
            "income_label": "Private pension",
            "people": {"pensioner": pensioner},
            "varies": {"pensioner": {"private_pension_income": 1}},
        },
        {
            "id": "landlord",
            "label": "Single landlord",
            "description": "One adult aged 40 with rental profit only.",
            "income_label": "Rental profit",
            "people": {"landlord": adult},
            "varies": {"landlord": {"property_income": 1}},
        },
    ]


def _curve_situation(year: int, types: list[dict], schedules) -> dict:
    """Every type on each of ``schedules`` (True: Scotland's rules; False:
    the rest of the UK's, England's), as one household each, repeated over
    the incomes of the axis."""
    y = str(year)
    situation = {kind: {} for kind in ENTITIES}
    axes = []
    for scottish in schedules:
        for kind in types:
            name = f"{kind['id']}_{scottish}"
            members = []
            for person, inputs in kind["people"].items():
                member = f"{name}_{person}"
                for variable, share in kind["varies"].get(person, {}).items():
                    axes.append(
                        {
                            "name": variable,
                            "index": len(situation["people"]),
                            "min": 0,
                            "max": CURVE_MAX * share,
                            "count": CURVE_MAX // CURVE_STEP + 1,
                            "period": y,
                        }
                    )
                situation["people"][member] = {
                    **inputs,
                    SCOTTISH_TAX_INPUT: {y: scottish},
                }
                members.append(member)
            one = _situation({}, members, [], y, band="C")
            # Every copy's country, not the rest of the UK's alone: given
            # for some households, the engine gives the others its default
            # (England), not their region's country
            one["households"]["household"]["country"] = {
                y: "SCOTLAND" if scottish else RUK_COUNTRY
            }
            situation["benunits"][name] = one["benunits"]["benunit"]
            situation["households"][name] = one["households"]["household"]
    return {**situation, "axes": [axes]}


def income_tax_curves(year: int = BUDGET_YEAR, reforms=()) -> list[dict]:
    """Total income tax, and household net income, by income for each
    household type (``curve_types``) in ``year``, in £1,000 steps: Scotland
    under current law and with the measures, and the rest of the UK's rules
    (England's) under current law (needs the model extra). One simulation
    for the two sides under current law and one with the measures.

    Net income (``*_net``) is what the difference between Scotland and the
    rest of the UK and a marginal rate are worked out on: every tax and
    benefit the household has, as the household calculator counts it, but
    what a comparison leaves out on both sides (``ruk_left_out``: council
    tax, Council Tax Reduction, and what the model gives one side only).
    The model has no rest-of-UK Council Tax Reduction scheme for most of
    England, so it is not part of any comparison with the rest of the UK
    (María Juaristi, 4 December 2026)."""
    from policyengine_uk import Simulation

    from scottish_budget.engine import deepen_recursion_limit
    from scottish_budget.forecast import with_forecast

    deepen_recursion_limit()
    types = curve_types(year)

    def run(schedules, scenario):
        sim = Simulation(
            situation=_curve_situation(year, types, schedules),
            scenario=with_forecast(scenario),
        )
        households = len(types) * len(schedules)

        def per_type(name):
            return household_sums(sim, name, year).reshape(-1, households).T

        net = (
            per_type("household_net_income")
            - ruk_left_out(sim, year).reshape(-1, households).T
        )
        return per_type("income_tax"), net

    taxes, nets = run((True, False), None)
    scotland, rest_of_uk = taxes[: len(types)], taxes[len(types) :]
    scotland_net, rest_of_uk_net = nets[: len(types)], nets[len(types) :]
    scenario = combined_scenario(reforms)
    after, after_net = (
        run((True,), scenario)
        if scenario is not None
        else (scotland, scotland_net)
    )
    return [
        {
            **{
                key: kind[key]
                for key in ("id", "label", "description", "income_label")
            },
            "rows": [
                {
                    "year": year,
                    "gross": i * CURVE_STEP,
                    "scotland_current_law": round(float(scotland[k][i]), 2),
                    "scotland_with_measures": round(float(after[k][i]), 2),
                    "rest_of_uk": round(float(rest_of_uk[k][i]), 2),
                    "scotland_current_law_net": round(
                        float(scotland_net[k][i]), 2
                    ),
                    "scotland_with_measures_net": round(
                        float(after_net[k][i]), 2
                    ),
                    "rest_of_uk_net": round(float(rest_of_uk_net[k][i]), 2),
                }
                for i in range(scotland.shape[1])
            ],
        }
        for k, kind in enumerate(types)
    ]


def single_earner_rows(curves: list[dict], year: int) -> list[dict]:
    """The single adult's curve (``income_tax_curve``'s rows)."""
    return [
        {"year": year, **row}
        for curve in curves
        if curve["id"] == SINGLE_EARNER
        for row in curve["rows"]
        if row.get("year", year) == year
    ]


def income_tax_curve(year: int = BUDGET_YEAR, reforms=()) -> list[dict]:
    """Income tax for a single adult by gross earnings, £1,000 steps:
    Scotland under current law and with the measures, and the rest-of-UK
    schedule (needs the model extra)."""
    return single_earner_rows(income_tax_curves(year, reforms), year)
