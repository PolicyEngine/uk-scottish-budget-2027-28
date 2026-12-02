"""Household calculator presets and the rest-of-UK twin.

The example households (presets) are computed by the pipeline into
results.json; a household's own answers are computed by the calculator's
web service (``scottish_budget.api``). Both take their five figures from
``household_figures`` (the runs in ``figure_jobs``, the arithmetic in
``figures``), with the registry's measures, so an example and the same
household entered in the calculator get the same answer, where the
calculator's questions can describe the example: every example but the
part-time carer, whose Carer Support Payment the example fixes while the
calculator works it out from the hours of care. The rest of an example's
result (its taxes and benefits, each measure's own part, net income across
earnings) is ``household_examples.example_detail``, computed once and
kept.

Each preset is a PolicyEngine UK situation for one year. Its rest-of-UK
twin is the same household with ``pays_scottish_income_tax`` set to False
for every person, so only the income tax schedule changes and Scottish
benefits stay. The input variable names are checked against the pinned
release by tests/test_engine_households.py (run with the model extra).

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

from scottish_budget.years import BUDGET_YEAR

SCOTTISH_TAX_INPUT = "pays_scottish_income_tax"
# Take-up inputs; both default to true in policyengine-uk. In 2.179.2
# would_claim_uc is a benefit-unit input and would_claim_scp a person input.
UC_CLAIM_INPUT = "would_claim_uc"
SCP_CLAIM_INPUT = "would_claim_scp"
# The benefits a household can be marked as not claiming, in that order.
CLAIMABLE = ("uc", "scp")

# The full new State Pension in 2027-28: £250.70 a week (2.174.1, 2.177.7,
# 2.179.2 and 2.175.4; £250.71 on 2.151.0) times 52. G0 re-checks it against the pinned release
# (``state_pension_amount``); 2026-27's £12,548 would sit below the
# personal allowance and hide any tax change for pensioners.
FULL_NEW_STATE_PENSION_2027 = 13_036
STATE_PENSION = "gov.dwp.state_pension.new_state_pension.amount"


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
    """The example households, keyed by id: label plus situation."""
    y = str(year)
    single = {
        f"single_{k}k": (
            f"Single adult earning £{k},000",
            _situation(
                {"adult": _adult(35, y, employment_income=k * 1_000)},
                ["adult"],
                [],
                y,
                band="C" if k < 50 else "E",
            ),
        )
        for k in (25, 45, 60, 100)
    }
    others = {
        "couple_two_children_uc": (
            "Couple with two children on Universal Credit, one earner on "
            "£18,000",
            _situation(
                {
                    "adult_1": _adult(34, y, employment_income=18_000),
                    "adult_2": _adult(32, y),
                    "child_1": _child(4, y),
                    "child_2": _child(7, y),
                },
                ["adult_1", "adult_2"],
                ["child_1", "child_2"],
                y,
                rent=7_800,
                band="B",
            ),
        ),
        "lone_parent_under_one": (
            "Lone parent aged 24 with a child under one, earning £10,000",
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
        "pensioner_full_state_pension": (
            "Single pensioner on the full new State Pension",
            _situation(
                {
                    "pensioner": _adult(
                        70, y, state_pension=FULL_NEW_STATE_PENSION_2027
                    )
                },
                ["pensioner"],
                [],
                y,
                band="D",
            ),
        ),
        "carer_part_time": (
            "Carer on Carer Support Payment, earning £8,000",
            _situation(
                {
                    "carer": _adult(
                        45,
                        y,
                        employment_income=8_000,
                        carer_support_payment=4_200,
                    )
                },
                ["carer"],
                [],
                y,
                rent=5_400,
                band="B",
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
            "year": year,
            "situation": situation,
            "claims": True,
            "council_tax": scotland_average_council_tax(
                situation["households"]["household"]["council_tax_band"][y],
                resident_adults(situation, year),
            ),
        }
        for key, (label, situation) in {**single, **others}.items()
    }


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
    """The same household taxed on the rest-of-UK income tax schedule."""
    twin = copy.deepcopy(situation)
    for person in twin["people"].values():
        person[SCOTTISH_TAX_INPUT] = {str(year): False}
    return twin


def combined_scenario(reforms=()):
    """The reforms' scenarios added together, or None for current law."""
    scenario = None
    for reform in reforms or ():
        part = reform.to_scenario()
        scenario = part if scenario is None else scenario + part
    return scenario


PROGRAMME_KINDS = ("tax", "benefit")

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
# 2022-23, so a capped family's row is named for what it holds. A measure
# that pays through the same variable (the £100 energy payment) would
# share the row: name both here if one is added.
PROGRAMME_LABELS = {
    "energy_bills_rebate": (
        "Benefit cap mitigation, if the council awards a Discretionary "
        "Housing Payment"
    ),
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


def programme_rows(sim, year: int) -> list[dict]:
    """Each tax and benefit the engine counts in household net income
    this year (policyengine-uk's programs.yaml, in its budget order:
    taxes, then benefits), summed over the household, with the engine's
    label. Rows the household has none of are kept: the caller drops
    those that are none on both sides."""
    from policyengine_uk.programs import budget_variables_in_effect

    parameters = sim.tax_benefit_system.get_parameters_at_instant(
        f"{year}-01-01"
    )
    variables = sim.tax_benefit_system.variables
    rows = []
    for kind in PROGRAMME_KINDS:
        for name in budget_variables_in_effect(kind, parameters):
            label = PROGRAMME_LABELS.get(name) or str(
                variables[name].label or name
            )
            rows.append(
                {
                    "id": name,
                    "label": label[:1].upper() + label[1:],
                    "kind": kind,
                    "value": float(sim.calculate(name, year).sum()),
                }
            )
    return rows


def _simulation(
    situation: dict,
    year: int,
    reforms=(),
    council_tax_bill=None,
    households: int = 1,
):
    """A simulation of ``situation`` with ``reforms`` on the households'
    baseline (``household_scenario``: the forecast overlay, with benefit cap
    mitigation in full). ``council_tax_bill`` is the 2026-27 bill of each of its
    ``households`` (one, or the copies an earnings sweep makes), grown to
    ``year`` by this side's own growth (``council_tax_growth``)."""
    from policyengine_uk import Simulation

    from scottish_budget.engine import deepen_recursion_limit

    # The baseline layer's formulas run deeper than Python's default limit
    # (engine.deepen_recursion_limit); every household run starts here.
    deepen_recursion_limit()
    sim = Simulation(
        situation=situation,
        scenario=household_scenario(combined_scenario(reforms)),
    )
    if council_tax_bill is not None:
        import numpy as np

        # Nothing has read council tax yet: building the simulation does
        # not, so the input is set before any figure depends on it
        grown = council_tax_bill * council_tax_growth(
            sim.tax_benefit_system.parameters, year
        )
        sim.set_input(
            "council_tax", year, np.full(households, grown, dtype=float)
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
    (here, claims UC but not SCP). ``programmes=True`` adds the
    household's taxes and benefits (``programme_rows``), for the
    calculator. ``council_tax_bill`` is the household's council tax for
    2026-27, grown to ``year`` by this side's own growth
    (``council_tax_growth``); left out, the household has none, as the
    example households. Check one preset by hand per coded measure at G2.
    """
    if not isinstance(reforms, (list, tuple)):
        reforms = (reforms,)
    benefits = CLAIMABLE if not claims else _benefits(not_claimed)
    if benefits:
        situation = not_claiming(situation, year, benefits=benefits)
    sim = _simulation(situation, year, reforms, council_tax_bill)
    out = {
        "household_net_income": float(
            sim.calculate("household_net_income", year).sum()
        ),
        "income_tax": float(sim.calculate("income_tax", year).sum()),
    }
    if programmes:
        out["programmes"] = programme_rows(sim, year)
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


def figure_jobs(situation: dict, year: int, reforms=()) -> list[tuple]:
    """The three runs a household's figures need, as ``(situation,
    reforms)``: current law, with the measures, and the rest-of-UK twin
    with the measures. ``reforms`` may be Reforms or anything a runner
    maps to them (the calculator's service passes measure ids)."""
    reforms = tuple(reforms)
    return [
        (situation, ()),
        (situation, reforms),
        (rest_of_uk_twin(situation, year), reforms),
    ]


def figures(base: float, new: float, twin_new: float) -> dict[str, float]:
    """The five figures from the three runs' net incomes (``figure_jobs``'
    order), in £ a year to the penny."""
    return {
        "baseline_net_income": round(base, 2),
        "reform_net_income": round(new, 2),
        "change": round(new - base, 2),
        "rest_of_uk_net_income": round(twin_new, 2),
        "scotland_minus_rest_of_uk": round(new - twin_new, 2),
    }


def household_figures(
    situation: dict,
    year: int,
    reforms=(),
    calculate=calculate,
    council_tax_bill=None,
) -> dict[str, float]:
    """A household's five figures with ``reforms`` in force, one run at a
    time (``calculate`` is injectable for tests). ``council_tax_bill`` is
    its council tax for 2026-27, the same in every run, grown to the year
    by each run's own growth."""
    extra = (
        {}
        if council_tax_bill is None
        else {"council_tax_bill": council_tax_bill}
    )
    base, new, twin_new = (
        calculate(people, year, applied, **extra)["household_net_income"]
        for people, applied in figure_jobs(situation, year, reforms)
    )
    return figures(base, new, twin_new)


CURVE_MAX = 150_000
CURVE_STEP = 1_000


def _curve_situation(year: int, scottish: bool) -> dict:
    y = str(year)
    person = {"age": {y: 40}}
    if not scottish:
        person[SCOTTISH_TAX_INPUT] = {y: False}
    situation = _situation({"adult": person}, ["adult"], [], y, band="C")
    situation["axes"] = [
        [
            {
                "name": "employment_income",
                "min": 0,
                "max": CURVE_MAX,
                "count": CURVE_MAX // CURVE_STEP + 1,
                "period": y,
            }
        ]
    ]
    return situation


def income_tax_curve(year: int = BUDGET_YEAR, reforms=()) -> list[dict]:
    """Income tax for a single adult by gross earnings, £1,000 steps:
    Scotland under current law and with the measures, and the rest-of-UK
    schedule (needs the model extra)."""
    import numpy as np
    from policyengine_uk import Simulation

    from scottish_budget.engine import deepen_recursion_limit
    from scottish_budget.forecast import with_forecast

    deepen_recursion_limit()

    def tax(scottish, scenario):
        sim = Simulation(
            situation=_curve_situation(year, scottish),
            scenario=with_forecast(scenario),
        )
        return np.asarray(sim.calculate("income_tax", year))

    scenario = combined_scenario(reforms)
    now = tax(True, None)
    after = tax(True, scenario) if scenario is not None else now
    ruk = tax(False, None)
    return [
        {
            "year": year,
            "gross": i * CURVE_STEP,
            "scotland_current_law": round(float(now[i]), 2),
            "scotland_with_measures": round(float(after[i]), 2),
            "rest_of_uk": round(float(ruk[i]), 2),
        }
        for i in range(len(now))
    ]


# An example household's net income across earnings: the first adult's
# employment income from nothing to £150,000 in £5,000 steps (31 points).
EARNINGS_SWEEP_MAX = 150_000
EARNINGS_SWEEP_STEP = 5_000


def earnings_grid() -> list[int]:
    """The earnings an earnings sweep computes net income at, £ a year."""
    return list(range(0, EARNINGS_SWEEP_MAX + 1, EARNINGS_SWEEP_STEP))


def first_adult(situation: dict, year: int) -> str:
    """The person whose earnings a sweep varies: the first listed aged 18
    or over (the first listed where nobody is)."""
    people = situation["people"]
    for name, person in people.items():
        if person["age"][str(year)] >= RESIDENT_AGE:
            return name
    return next(iter(people))


def with_earnings(situation: dict, year: int, gross: float) -> dict:
    """The same household with the first adult's employment income at
    ``gross`` £ a year."""
    out = copy.deepcopy(situation)
    out["people"][first_adult(situation, year)]["employment_income"] = {
        str(year): gross
    }
    return out


def net_income_sweep(
    situation: dict, year: int, reforms=(), council_tax_bill=None
) -> list[float]:
    """Household net income at each point of ``earnings_grid()`` of the
    first adult's employment income, with ``reforms`` on the forecast
    overlay and everything else as the situation has it (needs the model
    extra). One simulation of as many copies of the household as there are
    points, each with the same 2026-27 council tax bill, grown as
    ``calculate`` grows it: a point agrees with ``calculate`` on
    ``with_earnings`` at that point."""
    import numpy as np

    grid = earnings_grid()
    swept = copy.deepcopy(situation)
    swept["axes"] = [
        [
            {
                "name": "employment_income",
                "index": list(situation["people"]).index(
                    first_adult(situation, year)
                ),
                "min": grid[0],
                "max": grid[-1],
                "count": len(grid),
                "period": str(year),
            }
        ]
    ]
    sim = _simulation(
        swept, year, reforms, council_tax_bill, households=len(grid)
    )
    net = np.asarray(sim.calculate("household_net_income", year), dtype=float)
    return [float(value) for value in net]
