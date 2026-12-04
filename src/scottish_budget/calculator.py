"""The household calculator: one household's answers, the registry's
measures, and the figures the page shows for them.

The measures are the registry's (``reforms.MEASURES``), chosen by the rule
the example households in results.json follow (``calculator_measures``),
and each household is computed by the same code as the examples
(``household.calculate_together``, on the forecast overlay, and the
arithmetic here, which the examples share). So a change to a measure in the
registry or in ``measures/`` changes the calculator with no second edit;
deploying the service from the same commit puts it live
(docs/HOUSEHOLD_API.md).

An answer is two simulations, one a policy side: the household under
current law and with the measures, each with the same household across
earnings and, with the measures, its rest-of-UK twin. Each measure's own
part is one more simulation a measure.

A household is built from the answers alone (``household_situation``): no
survey data, no dataset and no Hugging Face token are read.

Which measures (``CALCULATOR_MEASURES`` in the environment, read by the
service):

- ``published`` (the default, and the only mode the deploy sets): the
  measures results.json gives figures as ``published`` (every computable
  measure while the sign-off switch is off; with it on, ``publish=True``
  only), with ``calculator=True``. Before the day there are
  none, and the calculator gives current law only.
- ``provisional``: every computable measure, signed or not, as
  ``combine --provisional`` (G2 and drills, on a local build).
- ``placeholder``: every measure the registry can run, placeholders
  included, for a local preview before the day. Answers say
  ``placeholder: true`` and the page labels them; never deploy it.

Nothing here needs the engine except the runs themselves (``run``), so the
answers, the measure rules and the response shape are tested without it.
"""

import functools
import json
import os
import threading
import time
from collections import OrderedDict
from concurrent.futures import Future, ProcessPoolExecutor, wait
from multiprocessing import get_context
from pathlib import Path
from typing import Annotated, Literal, Optional

from pydantic import (
    BaseModel,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from scottish_budget.data_limits import blocking_limits
from scottish_budget.household import (
    COUNCIL_TAX_BASE_YEAR,
    GROUP_SIGNS,
    RESIDENT_AGE,
    SINGLE_PERSON_DISCOUNT,
    estimated_council_tax,
    figures,
    pounds_change,
    scotland_average_council_tax,
)
from scottish_budget.sweep import sweep_answer
from scottish_budget.years import (
    BUDGET_YEAR,
    POLICY_YEARS,
    fiscal_year_label,
)

MODES = ("published", "provisional", "placeholder")
MODE_ENV = "CALCULATOR_MEASURES"
WORKERS_ENV = "HOUSEHOLD_WORKERS"
COMPUTABLE_ROUTES = ("dashboard-param", "dashboard-structural")

# --- Which measures -----------------------------------------------------


def measures_mode() -> str:
    """The mode the service runs in, from ``CALCULATOR_MEASURES``
    (``published`` when unset). Anything else is refused at start-up."""
    mode = os.environ.get(MODE_ENV, "published").strip() or "published"
    if mode not in MODES:
        raise ValueError(
            f"{MODE_ENV} is one of {', '.join(MODES)}, not {mode!r}"
        )
    return mode


def calculator_measures(mode: str = "published") -> list:
    """The registry measures the calculator applies, in registry order.

    ``published`` and ``provisional`` take the computable measures (signed
    off for the final file, which needs nothing while the sign-off switch is
    off) that the registry shows in the calculator (``calculator=True``) and
    that no data limit blocks: the measures the example households apply
    (``pipeline.household_rows``), those ``combine`` gives figures and those
    held from the population results only (``Measure.population_held``). ``placeholder`` takes every such
    measure the registry can run, placeholders included.
    """
    from scottish_budget import reforms
    from scottish_budget.reforms import computable, signed_off

    if mode not in MODES:
        raise ValueError(f"Mode is one of {', '.join(MODES)}, not {mode!r}")
    if mode == "placeholder":
        candidates = [
            m
            for m in reforms.MEASURES
            if m.route in COMPUTABLE_ROUTES
            and (m.reform.parameter_changes or m.reform.is_structural())
        ]
    else:
        candidates = [
            m for m in computable() if mode == "provisional" or signed_off(m)
        ]
    return [
        m
        for m in candidates
        if m.calculator and not blocking_limits(m.data_limits)
    ]


# --- The answers --------------------------------------------------------

# The largest amount a field takes, in £ a year
MAX_AMOUNT = 10_000_000
MAX_RENT_A_MONTH = 100_000
MAX_SPENDING = 100_000
MAX_COUNCIL_TAX = 100_000
OLDEST_CHILD_AGE = 19
YOUNG_PERSON_AGE = 16
MAX_CHILDREN = 10

TENURES = (
    "RENT_PRIVATELY",
    "RENT_FROM_COUNCIL",
    "RENT_FROM_HA",
    "OWNED_WITH_MORTGAGE",
    "OWNED_OUTRIGHT",
)
RENTING = frozenset({"RENT_PRIVATELY", "RENT_FROM_COUNCIL", "RENT_FROM_HA"})
COUNCIL_TAX_BANDS = ("A", "B", "C", "D", "E", "F", "G", "H")
STUDENT_LOAN_PLANS = (
    "NONE",
    "PLAN_1",
    "PLAN_2",
    "PLAN_4",
    "PLAN_5",
    "POSTGRADUATE",
)
# The 32 Scottish councils, as policyengine-uk's LocalAuthority names
# (tests/test_calculator_engine.py checks them against the engine).
SCOTTISH_COUNCILS = (
    "ABERDEEN_CITY",
    "ABERDEENSHIRE",
    "ANGUS",
    "ARGYLL_AND_BUTE",
    "CITY_OF_EDINBURGH",
    "CLACKMANNANSHIRE",
    "DUMFRIES_AND_GALLOWAY",
    "DUNDEE_CITY",
    "EAST_AYRSHIRE",
    "EAST_DUNBARTONSHIRE",
    "EAST_LOTHIAN",
    "EAST_RENFREWSHIRE",
    "FALKIRK",
    "FIFE",
    "GLASGOW_CITY",
    "HIGHLAND",
    "INVERCLYDE",
    "MIDLOTHIAN",
    "MORAY",
    "NA_H_EILEANAN_SIAR",
    "NORTH_AYRSHIRE",
    "NORTH_LANARKSHIRE",
    "ORKNEY_ISLANDS",
    "PERTH_AND_KINROSS",
    "RENFREWSHIRE",
    "SCOTTISH_BORDERS",
    "SHETLAND_ISLANDS",
    "SOUTH_AYRSHIRE",
    "SOUTH_LANARKSHIRE",
    "STIRLING",
    "WEST_DUNBARTONSHIRE",
    "WEST_LOTHIAN",
)


# Each council's Broad Rental Market Area, as policyengine-uk's BRMAName
# names: the Local Housing Allowance rates that cap a private renter's
# Universal Credit housing element. From the Scottish Government's BRMA
# boundaries (Rent Service Scotland; the BroadRentalMarketAreas layer at
# https://maps.data.gov.scot/arcgis/rest/services/BroadRentalMarketAreas/MapServer,
# also https://www.data.gov.uk/dataset/broad-rental-market-areas), read on
# 2 December 2026 at each council's main towns (one to nine points each,
# no population weighting). BRMAs follow postcodes, not council boundaries;
# among the towns sampled two councils straddle two, and each takes the BRMA
# of most of its people (judged from its towns, not a population count):
# - Argyll and Bute: Oban is in Highland and Islands; Helensburgh, Dunoon,
#   Bute, Kintyre, Islay, Mull, Mid Argyll, Connel and Taynuilt are in
#   Argyll and Bute.
# - East Renfrewshire: Barrhead and Neilston are in Renfrewshire/Inverclyde;
#   Newton Mearns, Giffnock, Clarkston, Thornliebank, Busby and Eaglesham
#   are in Greater Glasgow.
# Without a council the household keeps policyengine-uk's own default for
# Scotland, Lothian (the BRMA with the most private renters), as before.
# The population runs never read this: each survey household carries its
# own BRMA. tests/test_calculator_engine.py checks the names and that a
# council's rates apply.
COUNCIL_BRMA = {
    "ABERDEEN_CITY": "ABERDEEN_AND_SHIRE",
    "ABERDEENSHIRE": "ABERDEEN_AND_SHIRE",
    "ANGUS": "DUNDEE_AND_ANGUS",
    "ARGYLL_AND_BUTE": "ARGYLL_AND_BUTE",
    "CITY_OF_EDINBURGH": "LOTHIAN",
    "CLACKMANNANSHIRE": "FORTH_VALLEY",
    "DUMFRIES_AND_GALLOWAY": "DUMFRIES_AND_GALLOWAY",
    "DUNDEE_CITY": "DUNDEE_AND_ANGUS",
    "EAST_AYRSHIRE": "AYRSHIRES",
    "EAST_DUNBARTONSHIRE": "EAST_DUNBARTONSHIRE",
    "EAST_LOTHIAN": "LOTHIAN",
    "EAST_RENFREWSHIRE": "GREATER_GLASGOW",
    "FALKIRK": "FORTH_VALLEY",
    "FIFE": "FIFE",
    "GLASGOW_CITY": "GREATER_GLASGOW",
    "HIGHLAND": "HIGHLAND_AND_ISLANDS",
    "INVERCLYDE": "RENFREWSHIRE_AND_INVERCLYDE",
    "MIDLOTHIAN": "LOTHIAN",
    "MORAY": "HIGHLAND_AND_ISLANDS",
    "NA_H_EILEANAN_SIAR": "HIGHLAND_AND_ISLANDS",
    "NORTH_AYRSHIRE": "AYRSHIRES",
    "NORTH_LANARKSHIRE": "NORTH_LANARKSHIRE",
    "ORKNEY_ISLANDS": "HIGHLAND_AND_ISLANDS",
    "PERTH_AND_KINROSS": "PERTH_AND_KINROSS",
    "RENFREWSHIRE": "RENFREWSHIRE_AND_INVERCLYDE",
    "SCOTTISH_BORDERS": "SCOTTISH_BORDERS",
    "SHETLAND_ISLANDS": "HIGHLAND_AND_ISLANDS",
    "SOUTH_AYRSHIRE": "AYRSHIRES",
    "SOUTH_LANARKSHIRE": "SOUTH_LANARKSHIRE",
    "STIRLING": "FORTH_VALLEY",
    "WEST_DUNBARTONSHIRE": "WEST_DUNBARTONSHIRE",
    "WEST_LOTHIAN": "WEST_LOTHIAN",
}


def _amount(default=0.0, top=MAX_AMOUNT, description=""):
    return Field(default=default, ge=0, le=top, description=description)


class Child(BaseModel):
    """A child: everyone under 16 counts as a dependant, and a 16- to
    19-year-old in full-time non-advanced education (school or college).
    ``in_education`` says which a 16- to 19-year-old is (yes when left
    out)."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    age: int = Field(..., ge=0, le=OLDEST_CHILD_AGE)
    in_education: Optional[bool] = None


class HouseholdAnswers(BaseModel):
    """A household in Scotland, as the form asks about it. Amounts are £ a
    year in the year asked about, except the monthly rent."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    age: int = Field(default=40, ge=16, le=100)
    employment_income: float = _amount(35_000, description="Pay before tax")
    local_authority: Optional[Literal[SCOTTISH_COUNCILS]] = Field(
        default=None,
        description="The council (policyengine-uk's LocalAuthority name)",
    )
    has_partner: bool = False
    partner_age: int = Field(default=40, ge=16, le=100)
    partner_employment_income: float = _amount()
    children: list[Child] = Field(
        default_factory=list, max_length=MAX_CHILDREN
    )
    tenure: Literal[TENURES] = "OWNED_WITH_MORTGAGE"
    monthly_rent: float = _amount(top=MAX_RENT_A_MONTH)
    council_tax_band: Literal[COUNCIL_TAX_BANDS] = "D"
    claims_universal_credit: bool = Field(
        default=True,
        description=(
            "Yes: the household claims the Universal Credit its answers "
            "entitle it to (and the Scottish Child Payment that goes with "
            "it). No: it claims neither."
        ),
    )
    claims_council_tax_reduction: bool = Field(
        default=True,
        description=(
            "Yes: the household claims the Council Tax Reduction its "
            "answers entitle it to. No: it claims none, so it is not paid "
            "what goes with it either (the £100 Household Energy Payment in "
            "Bands E to H)."
        ),
    )
    council_tax_reduction_award: Optional[float] = Field(
        default=None,
        gt=0,
        le=MAX_COUNCIL_TAX,
        description=(
            "The Council Tax Reduction the household has been awarded for "
            "this home, £ a year in the year asked about. Given, it is the "
            "household's reduction in place of what its answers would "
            "entitle it to, and with it the household is paid what goes "
            "with the reduction (the £100 Household Energy Payment in Bands "
            "E to H, where the engine leaves out the reduction for lower "
            "incomes). The page sends Scotland's average award for the year "
            "(average_ctr_award) unless the household gives its own."
        ),
    )
    is_carer: bool = False
    care_hours_per_week: float = Field(default=35, ge=0, le=168)
    savings_interest_income: float = _amount()
    dividend_income: float = _amount()
    property_income: float = _amount()
    self_employment_income: float = _amount()
    state_pension: float = _amount(top=100_000)
    private_pension_income: float = _amount()
    student_loan_plan: Literal[STUDENT_LOAN_PLANS] = "NONE"
    energy_spending: float = _amount(
        top=MAX_SPENDING, description="Electricity and gas, £ a year"
    )
    fuel_spending: float = _amount(
        top=MAX_SPENDING, description="Petrol and diesel, £ a year"
    )
    council_tax: Optional[float] = Field(
        default=None,
        ge=0,
        le=MAX_COUNCIL_TAX,
        description=(
            "The household's council tax for 2026-27, £ a year, as charged "
            "(after any single person discount), before Council Tax "
            "Reduction and without water and sewerage charges. "
            "It is grown to the year asked about by each side's council tax "
            "growth, so a freeze or a cap shows. Left out: estimated from "
            "the council's Band D and the band (council_tax_estimate)."
        ),
    )

    @model_validator(mode="after")
    def _award_is_claimed(self):
        """An award with no claim says two things at once."""
        if (
            self.council_tax_reduction_award is not None
            and not self.claims_council_tax_reduction
        ):
            raise ValueError(
                "council_tax_reduction_award needs "
                "claims_council_tax_reduction true"
            )
        return self


def council_tax_estimate(
    local_authority: Optional[str], band: str, adults: int
) -> tuple[float, str]:
    """A household's council tax for 2026-27, £ a year, when it does not
    say: its council's own Band D for 2026-27 (policyengine-uk's table,
    without water and sewerage), or Scotland's average without a council
    (``household.scotland_average_council_tax``, as the example
    households), for its band, less the single person discount where one
    adult lives there, and nothing where nobody counts as a resident, an
    exempt home (``household.estimated_council_tax``); and the basis,
    "council" or "scotland". Before Council Tax Reduction, which
    policyengine-uk works out."""
    if local_authority is not None:
        from policyengine_uk.system import system

        amount = system.parameters(
            f"{COUNCIL_TAX_BASE_YEAR}-01-01"
        ).gov.local_authorities.council_tax.band_d.amounts._children.get(
            local_authority
        )
        if amount:
            return estimated_council_tax(
                float(amount), band, adults
            ), "council"
    return scotland_average_council_tax(band, adults), "scotland"


def resident_adults(answers: "HouseholdAnswers") -> int:
    """The household's council tax residents who count: the head and
    partner aged 18 or over, and children aged 18 or over who are not in
    full-time education (students and school leavers are disregarded).
    None means everyone is under 18 or a student, a home that is exempt
    (``household.estimated_council_tax``)."""
    adults = int(answers.age >= RESIDENT_AGE)
    if answers.has_partner:
        adults += int(answers.partner_age >= RESIDENT_AGE)
    adults += sum(
        1
        for child in answers.children
        if child.age >= RESIDENT_AGE and child.in_education is False
    )
    return adults


def council_tax_spec(answers: "HouseholdAnswers") -> dict:
    """The household's council tax as a run takes it: the bill as given,
    or what to estimate it from (``run`` estimates it, with the engine)."""
    if answers.council_tax is not None:
        return {"bill": answers.council_tax}
    return {
        "estimate": {
            "local_authority": answers.local_authority,
            "band": answers.council_tax_band,
            "adults": resident_adults(answers),
        }
    }


def _person(year: str, **values) -> dict:
    return {name: {year: value} for name, value in values.items()}


# The stage and starting age policyengine-uk's qualifying young person
# rules read for a 16- to 19-year-old in full-time non-advanced education
# (school or college), as the Autumn Budget 2026 dashboard sets them
# (household_impact.child_inputs)
IN_EDUCATION = {
    "current_education": "POST_SECONDARY",
    "age_started_or_accepted_current_education_or_training": YOUNG_PERSON_AGE,
}
NOT_IN_EDUCATION = {"current_education": "NOT_IN_EDUCATION"}


def _child(child: Child, year: str) -> dict:
    """A child as policyengine-uk inputs: under 16, the age alone (as the
    example households); from 16, never the claimant or partner, and their
    education as answered (in education when not answered), so the
    engine's own rules decide whether they count as a dependant."""
    if child.age < YOUNG_PERSON_AGE:
        return _person(year, age=child.age)
    education = (
        NOT_IN_EDUCATION if child.in_education is False else IN_EDUCATION
    )
    return _person(
        year, age=child.age, is_claimant_or_partner=False, **education
    )


def household_situation(answers: HouseholdAnswers, year: int) -> dict:
    """The household as a policyengine-uk situation in Scotland for one
    year, with its take-up applied (``household.not_claiming``): one
    benefit unit, the head, the partner if any, then the children.

    The head and the partner are the benefit unit's claimant and partner
    (``is_claimant_or_partner``), set for them as the engine would infer
    it. A value set for some people makes the engine take its default,
    False, for everyone left unset: a 16- to 19-year-old's False alone
    would leave the unit with no claimant, and no Universal Credit."""
    from scottish_budget.household import (
        not_claiming,
        not_claiming_council_tax_reduction,
    )

    y = str(year)
    people = {
        "head": _person(
            y,
            age=answers.age,
            is_claimant_or_partner=True,
            employment_income=answers.employment_income,
            self_employment_income=answers.self_employment_income,
            savings_interest_income=answers.savings_interest_income,
            dividend_income=answers.dividend_income,
            property_income=answers.property_income,
            private_pension_income=answers.private_pension_income,
            state_pension=answers.state_pension,
            student_loan_plan=answers.student_loan_plan,
            care_hours=answers.care_hours_per_week if answers.is_carer else 0,
        )
    }
    if answers.has_partner:
        people["partner"] = _person(
            y,
            age=answers.partner_age,
            is_claimant_or_partner=True,
            employment_income=answers.partner_employment_income,
        )
    for index, child in enumerate(answers.children, start=1):
        people[f"child_{index}"] = _child(child, y)
    members = list(people)
    household = {
        "members": members,
        "region": {y: "SCOTLAND"},
        "council_tax_band": {y: answers.council_tax_band},
        "tenure_type": {y: answers.tenure},
        "domestic_energy_consumption": {y: answers.energy_spending},
        "petrol_spending": {y: answers.fuel_spending},
    }
    if answers.local_authority is not None:
        household["local_authority"] = {y: answers.local_authority}
        # Its rental area (COUNCIL_BRMA); without a council, Lothian
        household["brma"] = {y: COUNCIL_BRMA[answers.local_authority]}
    if answers.tenure in RENTING:
        household["rent"] = {y: round(answers.monthly_rent * 12, 2)}
    situation = {
        "people": people,
        "benunits": {"benunit": {"members": members}},
        "households": {"household": household},
    }
    if not answers.claims_universal_credit:
        situation = not_claiming(situation, year)
    if not answers.claims_council_tax_reduction:
        situation = not_claiming_council_tax_reduction(situation, year)
    if answers.council_tax_reduction_award is not None:
        # The award as given, in place of what the answers entitle it to:
        # the engine's household reduction sums its benefit unit's, so it
        # is the award too, and the £100 in Bands E to H follows from it
        situation["benunits"]["benunit"]["council_tax_benefit"] = {
            y: answers.council_tax_reduction_award
        }
    return situation


# --- Scotland's average Council Tax Reduction ------------------------------

# Council Tax Reduction in Scotland: 2025-2026 (Scottish Government, 23 June
# 2026), page 6: "In March 2026 the average weekly award per CTR recipient
# was £18.03 per week" (458,950 recipients).
CTR_AVERAGE_WEEKLY_MARCH_2026 = 18.03
CTR_AVERAGE_SOURCE = (
    "https://www.gov.scot/publications/"
    "council-tax-reduction-scotland-2025-2026/pages/6/"
)
# The year the March 2026 figure is in (2025-26)
CTR_AVERAGE_YEAR = 2025
# The page's default award, for each year the calculator answers for
AVERAGE_AWARD_FILE = (
    Path(__file__).resolve().parents[2]
    / "dashboard"
    / "src"
    / "lib"
    / "councilTaxReductionAward.json"
)


def average_ctr_award(parameters, year: int) -> float:
    """Scotland's average Council Tax Reduction award in ``year``, £ a year:
    March 2026's weekly average for 52 weeks, grown from 2025-26 to
    ``year`` as a household's council tax grows under ``parameters``
    (``household.council_tax_growth``). An estimate, for the household form
    to start from where a household says it has an award."""
    from scottish_budget.household import council_tax_growth

    return (
        CTR_AVERAGE_WEEKLY_MARCH_2026
        * 52
        * council_tax_growth(parameters, year, since=CTR_AVERAGE_YEAR)
    )


def average_ctr_awards(years=POLICY_YEARS) -> dict:
    """``average_ctr_award`` for each of ``years`` under current law on the
    forecast (the calculator's current-law side), to the pound (needs the
    model extra)."""
    from policyengine_uk import Simulation

    from scottish_budget.engine import deepen_recursion_limit
    from scottish_budget.household import household_scenario

    deepen_recursion_limit()
    y = str(BUDGET_YEAR)
    sim = Simulation(
        situation={
            "people": {"head": {"age": {y: 40}}},
            "benunits": {"benunit": {"members": ["head"]}},
            "households": {
                "household": {"members": ["head"], "region": {y: "SCOTLAND"}}
            },
        },
        scenario=household_scenario(),
    )
    parameters = sim.tax_benefit_system.parameters
    return {
        str(year): round(average_ctr_award(parameters, year)) for year in years
    }


def average_award_document(years=POLICY_YEARS) -> dict:
    """The page's default award file (``AVERAGE_AWARD_FILE``)."""
    return {
        "about": (
            "Scotland's average Council Tax Reduction award, £ a year, for "
            "each year the household calculator answers for: the form's "
            "default where a household says it has been awarded the "
            "reduction, which the page labels an estimate. March 2026's "
            "average weekly award for 52 weeks, grown from 2025-26 as a "
            "household's council tax grows under current law "
            "(scottish_budget.calculator.average_ctr_award). Written by "
            "average_award_document; tests/test_calculator_engine.py "
            "checks it."
        ),
        "weekly_march_2026": CTR_AVERAGE_WEEKLY_MARCH_2026,
        "source": {
            "label": (
                "Scottish Government, Council Tax Reduction in Scotland: "
                "2025-2026"
            ),
            "href": CTR_AVERAGE_SOURCE,
        },
        "by_year": average_ctr_awards(years),
    }


# --- The request --------------------------------------------------------

PARTS = ("by_measure",)
# More than the registry could ever hold, and longer than any id in it
MAX_MEASURES = 64
MAX_MEASURE_ID = 64
MeasureId = Annotated[str, StringConstraints(max_length=MAX_MEASURE_ID)]


class HouseholdImpactRequest(BaseModel):
    """A household, a policy year, and the slower parts to compute."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    year: int = BUDGET_YEAR
    household: HouseholdAnswers = Field(default_factory=HouseholdAnswers)
    include: list[Literal[PARTS]] = Field(
        default_factory=list,
        max_length=len(PARTS),
        description=(
            "by_measure: each measure's own effect (one more run per "
            "measure). Left out: the headline, the taxes and benefits and "
            "the earnings sweep only (two runs)."
        ),
    )
    measures: Optional[list[MeasureId]] = Field(
        default=None,
        max_length=MAX_MEASURES,
        description=(
            "The measure ids the page expects the calculator to apply (its "
            "results.json's). Sent, they must be exactly the service's, or "
            "the request is refused (409), so a page and a service built "
            "from different registries never show a mixed answer."
        ),
    )

    @field_validator("year")
    @classmethod
    def _policy_year(cls, year: int) -> int:
        # Every policy year, 2026-27 included: the £100 Household Energy
        # Payment is paid in it. A measure not in force in the year asked is
        # applied all the same and changes nothing, so the page's list of
        # measures and the service's are one list in every year.
        if year not in POLICY_YEARS:
            raise ValueError(
                "Choose a year from "
                + ", ".join(fiscal_year_label(y) for y in POLICY_YEARS)
                + f" ({', '.join(str(y) for y in POLICY_YEARS)})"
            )
        return year


class MeasuresMismatch(ValueError):
    """The page expects other measures than the service applies."""

    def __init__(self, expected: list[str], applied: list[str]):
        self.expected = sorted(expected)
        self.applied = sorted(applied)
        super().__init__(
            "The calculator applies other measures than this page shows."
        )


# --- Runs ---------------------------------------------------------------


def resolve_council_tax(spec: Optional[dict]) -> Optional[float]:
    """A run's council tax for 2026-27 (``council_tax_spec``): the bill as
    given, or the estimate; None for a household without one."""
    if not spec:
        return None
    if "bill" in spec:
        return float(spec["bill"])
    return council_tax_estimate(**spec["estimate"])[0]


def run(job: dict) -> dict:
    """One simulation: ``job`` is ``{situation, year, measures (ids),
    council_tax, sweep, twin}``. Module-level, plain data in and out, so a
    worker process can run it. The measures are looked up in the registry
    here, in the process that runs them, and an unknown council tax bill is
    estimated here, with the engine. The answer is
    ``household.calculate_together``'s for the household, with the bill."""
    from scottish_budget.household import calculate_together
    from scottish_budget.reforms import measure

    reforms = [measure(measure_id).reform for measure_id in job["measures"]]
    bill = resolve_council_tax(job.get("council_tax"))
    (out,) = calculate_together(
        [
            {
                "situation": job["situation"],
                "council_tax_bill": bill,
                "sweep": job.get("sweep", False),
                "twin": job.get("twin", False),
            }
        ],
        job["year"],
        reforms,
    )
    out["council_tax_bill"] = bill
    return out


def _watch_parent(parent: int, every: float = 1.0) -> None:
    """In a worker: exit when the service that started it is gone, so a
    service killed outright leaves no worker behind."""

    def watch():
        while os.getppid() == parent:
            time.sleep(every)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def _warm(_=None) -> bool:
    """Load the engine in a worker: one current-law run of a single adult,
    so the first visitor's runs don't pay for it."""
    from scottish_budget.household import calculate

    calculate(
        household_situation(HouseholdAnswers(), BUDGET_YEAR), BUDGET_YEAR
    )
    return True


def default_workers() -> int:
    """Worker processes for runs, from ``HOUSEHOLD_WORKERS`` (default 1:
    every run in this process, one at a time)."""
    try:
        return max(1, int(os.environ.get(WORKERS_ENV, "1")))
    except ValueError:
        return 1


class Runner:
    """Runs simulations, in worker processes when ``workers`` > 1, and
    keeps the last ``kept`` answers by job, so the by-measure request
    reuses the headline's runs and a repeated household is answered at
    once. Two requests asking for the same run at once share it. A run
    that no request waits for any more is cancelled if it has not started;
    one that has finishes, and its answer is kept like any other."""

    def __init__(self, workers: int = 1, kept: int = 512, run_one=run):
        self.workers = workers
        self.kept = kept
        self.run_one = run_one
        self._answers: OrderedDict[str, dict] = OrderedDict()
        self._running: dict[str, Future] = {}
        # How many requests wait for each run in ``_running``
        self._waiting: dict[str, int] = {}
        # Re-entrant: a run's end is settled under it, at times by the
        # thread that holds it (a cancel, or a run that ended already)
        self._lock = threading.RLock()
        self._pool: Optional[ProcessPoolExecutor] = None

    def _executor(self) -> Optional[ProcessPoolExecutor]:
        if self.workers <= 1:
            return None
        if self._pool is None:
            self._pool = ProcessPoolExecutor(
                max_workers=self.workers,
                mp_context=get_context("spawn"),
                initializer=_watch_parent,
                initargs=(os.getpid(),),
            )
        return self._pool

    def warm(self, timeout: Optional[float] = None) -> int:
        """Start every worker and load the engine in each (one
        current-law run), waiting up to ``timeout`` seconds; with one
        worker, load it in this process. Returns how many loaded. A
        failure is left for the first request to meet, not raised here.
        A runner given a stand-in for ``run`` has no engine to load."""
        if self.run_one is not run:
            return 0
        pool = self._executor()
        warming = (
            [pool.submit(_warm) for _ in range(self.workers)]
            if pool is not None
            else None
        )
        if warming is None:
            try:
                return int(_warm())
            except Exception:  # noqa: BLE001 - the first request reports it
                return 0
        done, _ = wait(warming, timeout=timeout)
        return sum(1 for f in done if f.exception() is None)

    def stop(self) -> None:
        """End the workers, waiting for them: the service calls this from
        its lifespan shutdown, once in-flight requests have finished, and
        uvicorn then re-raises SIGTERM, which ends the process before any
        exit handler could end the pool."""
        pool, self._pool = self._pool, None
        if pool is not None:
            pool.shutdown(wait=True, cancel_futures=True)

    @staticmethod
    def key(job: dict) -> str:
        return json.dumps(job, sort_keys=True)

    def _keep(self, key: str, answer: dict) -> None:
        with self._lock:
            self._answers[key] = answer
            self._answers.move_to_end(key)
            while len(self._answers) > self.kept:
                self._answers.popitem(last=False)

    def _settle(self, key: str, future: Future) -> None:
        """When a run ends, whether or not a request still waits for it:
        stop tracking it, and keep its answer if it has one."""
        with self._lock:
            if self._running.get(key) is future:
                del self._running[key]
            if not future.cancelled() and future.exception() is None:
                self._keep(key, future.result())

    def run_many(self, jobs: list[dict], timeout: Optional[float] = None):
        """Each job's answer, in order, within ``timeout`` seconds for them
        all (TimeoutError after). A run that has started cannot be
        stopped. In worker processes, a request stops waiting at the
        limit, and its runs that have not started are cancelled unless
        another request waits for them. With one worker the runs are in
        this process, one after another, and the limit is checked before
        each."""
        deadline = None if timeout is None else time.monotonic() + timeout
        pool = self._executor()
        futures: list[tuple[str, Future]] = []
        waiting: list[str] = []
        try:
            for job in jobs:
                key = self.key(job)
                with self._lock:
                    if key in self._answers:
                        self._answers.move_to_end(key)
                        done: Future = Future()
                        done.set_result(self._answers[key])
                        futures.append((key, done))
                        continue
                    future = self._running.get(key)
                    new = future is None
                    if new:
                        if (
                            pool is None
                            and deadline is not None
                            and time.monotonic() >= deadline
                        ):
                            raise TimeoutError
                        future = (
                            Future()
                            if pool is None
                            else pool.submit(self.run_one, job)
                        )
                        self._running[key] = future
                    self._waiting[key] = self._waiting.get(key, 0) + 1
                    waiting.append(key)
                if new:
                    future.add_done_callback(
                        functools.partial(self._settle, key)
                    )
                    if pool is None:
                        try:
                            future.set_result(self.run_one(job))
                        except Exception as error:  # noqa: BLE001 - kept for .result()
                            future.set_exception(error)
                futures.append((key, future))
            answers = []
            for _, future in futures:
                left = (
                    None
                    if deadline is None
                    else max(0.0, deadline - time.monotonic())
                )
                answers.append(future.result(timeout=left))
            return answers
        finally:
            with self._lock:
                for key in waiting:
                    count = self._waiting.get(key, 1) - 1
                    if count > 0:
                        self._waiting[key] = count
                        continue
                    self._waiting.pop(key, None)
                    future = self._running.get(key)
                    if future is not None and not future.done():
                        # No request waits for it: drop it unless started
                        future.cancel()


# --- The answer ---------------------------------------------------------


def _pennies(value: float) -> int:
    return round(value * 100)


def _add_up(lines: list[dict], side: str, net: float, among: list[dict]):
    """Make ``side``'s whole pennies add up to ``net``: each of ``lines``
    is rounded on its own, so together they can be a penny or two out. A
    penny goes to each of the lines ``among`` whose rounding took it
    furthest the other way, as many as it takes."""
    pennies = f"{side}_pennies"
    short = _pennies(net) - sum(line["sign"] * line[pennies] for line in lines)
    step = 1 if short > 0 else -1
    order = sorted(
        among,
        key=lambda line: (
            -step * line["sign"] * (100 * line[side] - line[pennies])
        ),
    )
    for i in range(abs(short) if order else 0):
        line = order[i % len(order)]
        line[pennies] += step * line["sign"]


def _none(*values: float) -> bool:
    """Whether the household has none of it on any side (under half a
    penny)."""
    return all(abs(value) < 0.005 for value in values)


def _change_row(was: int, now: int) -> dict:
    return {
        "baseline": was / 100,
        "reform": now / 100,
        "change": (now - was) / 100,
    }


def _child_changes(before: dict, after: dict) -> list[dict]:
    old = {child["id"]: child for child in before.get("children", ())}
    new = {child["id"]: child for child in after.get("children", ())}
    rows = []
    for child in [*old, *(c for c in new if c not in old)]:
        was = old[child]["value"] if child in old else 0.0
        now = new[child]["value"] if child in new else 0.0
        if not _none(was, now):
            rows.append(
                {
                    "id": child,
                    "label": (old.get(child) or new[child])["label"],
                    **_change_row(_pennies(was), _pennies(now)),
                }
            )
    return rows


# The engine's variable that pays both benefit cap mitigation (in the
# baseline) and the £100 Household Energy Payment (a measure), and the row
# the payment has of its own (the engine's, which pays in England only).
REBATE_ROW = "energy_bills_rebate"
PAYMENT_ROW = "household_energy_payment"
PAYMENT_LABEL = "Household Energy Payment"


def _payment_apart(before: list[dict], after: list[dict]) -> list[dict]:
    """``after`` with what a measure adds to the rebate row
    (``REBATE_ROW``) in a row of its own. Under current law the variable
    holds benefit cap mitigation alone, and the row is named for it
    (``household.PROGRAMME_LABELS``); what a measure adds to it is the £100
    Household Energy Payment (``measures/energy_payment_scotland.py``)."""
    was = {row["id"]: row["value"] for row in before}.get(REBATE_ROW, 0.0)
    rows = {row["id"]: row for row in after}
    paid = rows[REBATE_ROW]["value"] - was if REBATE_ROW in rows else 0.0
    if paid < 0.005:
        return after
    payment = rows.get(PAYMENT_ROW) or {
        **rows[REBATE_ROW],
        "id": PAYMENT_ROW,
        "value": 0.0,
        "children": [],
    }
    rows[REBATE_ROW] = {**rows[REBATE_ROW], "value": was}
    rows[PAYMENT_ROW] = {
        **payment,
        "label": PAYMENT_LABEL,
        "value": payment["value"] + paid,
    }
    return list(rows.values())


def programme_changes(before: dict, after: dict) -> list[dict]:
    """What makes up a household's net income under current law and with
    the measures, from each side's run (its ``programmes`` and its
    ``household_net_income``): market income, taxes, benefits and pension
    contributions, in the engine's order (a programme only one side counts
    comes after), each with its parts; those the household has none of on
    either side are left out. The £100 Household Energy Payment has a row
    of its own (``_payment_apart``).

    Each amount is to the penny, and on each side the rows add up to net
    income to the penny: income and benefits, less taxes and pension
    contributions. A row neither side moves is the same on both."""
    old = {row["id"]: row for row in before["programmes"]}
    new = {
        row["id"]: row
        for row in _payment_apart(before["programmes"], after["programmes"])
    }
    lines = []
    for programme in [*old, *(p for p in new if p not in old)]:
        row = old.get(programme) or new[programme]
        was = old[programme]["value"] if programme in old else 0.0
        now = new[programme]["value"] if programme in new else 0.0
        if _none(was, now):
            continue
        lines.append(
            {
                "row": row,
                "sign": GROUP_SIGNS[row["group"]],
                "moved": not _none(now - was),
                "was": was,
                "now": now,
                "was_pennies": _pennies(was),
                "now_pennies": _pennies(now),
            }
        )
    _add_up(lines, "was", before["household_net_income"], lines)
    moved = [line for line in lines if line["moved"]]
    for line in lines:
        if not line["moved"]:
            line["now_pennies"] = line["was_pennies"]
    _add_up(lines, "now", after["household_net_income"], moved or lines)
    return [
        {
            "id": line["row"]["id"],
            "label": line["row"]["label"],
            "group": line["row"]["group"],
            # What a page from before the groups reads
            "kind": line["row"]["group"],
            **_change_row(line["was_pennies"], line["now_pennies"]),
            "children": _child_changes(
                old.get(line["row"]["id"], {}), new.get(line["row"]["id"], {})
            ),
        }
        for line in lines
    ]


def measure_names(applied) -> list[dict]:
    """The measures an answer applies, in order, as it names them."""
    return [
        {"id": m.id, "name": m.reform.name, "placeholder": m.placeholder}
        for m in applied
    ]


def council_tax_answer(
    bill: Optional[float], basis: str, adults: Optional[int]
) -> dict:
    """The council tax a household started from: its 2026-27 bill,
    ``basis`` "entered", or estimated from its council's Band D
    ("council") or Scotland's average ("scotland") and its band, for
    ``adults`` residents who count (not read for an entered bill). The
    programmes give it for the year asked about, under current law and
    with the measures."""
    estimated = basis != "entered"
    return {
        "year_label": fiscal_year_label(COUNCIL_TAX_BASE_YEAR),
        "bill": None if bill is None else round(bill, 2),
        "basis": basis,
        # Taken off an estimate for one adult; an entered bill is as
        # charged
        "single_person_discount": (
            SINGLE_PERSON_DISCOUNT if estimated and adults == 1 else 0.0
        ),
        # An estimate for a home where nobody counts as a resident
        # (everyone under 18, or under 18 or a student) is nothing: the
        # home is exempt
        "exempt": estimated and adults == 0,
    }


def measure_split(
    applied, before: dict, after: dict, alone: Optional[list[dict]] = None
) -> tuple[list[dict], float]:
    """Each measure's own part, and what the measures do together beyond
    their sum (the change less the sum), £ a year.

    ``before`` and ``after`` are the household's runs under current law and
    with every measure, and ``alone`` its run with each measure in force by
    itself, in ``applied``'s order. A part is the measure's change in net
    income and the rows of it that it moves by a penny or more
    (``programme_changes``). ``alone`` is left out for one measure (or
    none): its own effect is the change itself."""
    base = before["household_net_income"]
    runs = [after] * len(applied) if alone is None else alone
    rows = [
        {
            "id": m.id,
            "name": m.reform.name,
            "change": pounds_change(base, one["household_net_income"]),
            "programmes": [
                {key: row[key] for key in ("id", "label", "group", "change")}
                for row in programme_changes(before, one)
                if row["change"]
            ],
        }
        for m, one in zip(applied, runs, strict=True)
    ]
    change = pounds_change(base, after["household_net_income"])
    return rows, round(change - sum(row["change"] for row in rows), 2)


def household_impact(
    request: HouseholdImpactRequest,
    mode: str = "published",
    runner: Optional[Runner] = None,
    timeout: Optional[float] = None,
) -> dict:
    """The answer to one request: the household's five figures (as
    results.json's households[] rows), what makes up its net income, the
    earnings sweep, and with ``include=["by_measure"]`` each measure's own
    effect and what the measures do together beyond their sum.

    Raises:
        MeasuresMismatch: if the request names other measures than the
            mode applies.
    """
    runner = runner or Runner()
    applied = calculator_measures(mode)
    ids = [m.id for m in applied]
    if request.measures is not None and sorted(
        set(request.measures)
    ) != sorted(ids):
        raise MeasuresMismatch(request.measures, ids)
    year = request.year
    situation = household_situation(request.household, year)
    # Every run of the household has the same council tax for 2026-27,
    # grown to the year by its own side's growth
    council_tax = council_tax_spec(request.household)

    def job(measures, **wanted):
        return {
            "situation": situation,
            "year": year,
            "measures": list(measures),
            "council_tax": council_tax,
            **wanted,
        }

    # With no measures the two sides are one run, twin included
    jobs = [
        job([], sweep=True, twin=not ids),
        job(ids, sweep=True, twin=True),
    ]
    by_measure_wanted = "by_measure" in request.include and len(ids) > 1
    if by_measure_wanted:
        jobs += [job([measure_id]) for measure_id in ids]
    answers = runner.run_many(jobs, timeout=timeout)
    before, after = answers[:2]
    bill = before.get("council_tax_bill")
    if "bill" in council_tax:
        basis = "entered"
    elif request.household.local_authority is not None:
        basis = "council"
    else:
        basis = "scotland"
    result = {
        "year": year,
        "year_label": fiscal_year_label(year),
        "mode": mode,
        "placeholder": any(m.placeholder for m in applied),
        "measures": measure_names(applied),
        "figures": figures(
            before["household_net_income"],
            after["household_net_income"],
            after["twin_net_income"],
        ),
        "programmes": programme_changes(before, after),
        "council_tax": council_tax_answer(
            bill,
            basis,
            None if basis == "entered" else council_tax["estimate"]["adults"],
        ),
        "sweep": sweep_answer(before["sweep"], after["sweep"]),
        "by_measure": None,
        "interaction": None,
    }
    if "by_measure" in request.include:
        result["by_measure"], result["interaction"] = measure_split(
            applied,
            before,
            after,
            # One measure (or none): its own effect is the change itself
            answers[2:] if by_measure_wanted else None,
        )
    return result
