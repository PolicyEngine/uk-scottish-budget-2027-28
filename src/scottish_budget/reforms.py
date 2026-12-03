"""The measure registry: every candidate measure for the Scottish Budget.

PLACEHOLDERS. Until the draft Budget is published on 3 December 2026,
every entry is a placeholder built from the probable reforms in
docs/candidate-reforms.md. Each has ``placeholder=True`` and
``publish=False``, so nothing here reaches a public figure. On the day the
integrator replaces the values with the statement's, sets
``placeholder=False`` (G1), runs provisional figures (G2) and the final
file after reconciling (G3). ``publish`` matters only while the sign-off
switch is on (``sign_off.REQUIRED``, off). Entries the statement does not
contain are deleted.

Only what the 3 December statement announces is a dropdown policy
(María Juaristi, 1 December 2026). Decisions made before it, Scottish or
UK, are baseline: they are in every simulation (the release, or the
forecast overlay's current-policy layer, ``scottish_budget.forecast``)
and appear here only as ledger rows with ``in_baseline=True`` and their
``origin``. Those rows are not placeholders, so G1 and ``combine`` keep
them, and they are never costed; a statement line that restates one is
recorded on it. A line that settles a baseline assumption (the premium's
start date) edits the overlay; a change beyond the earlier decision
becomes a measure. A standard SCP rate other than CPI uprating's is such
a change: its measure sets the under-one total too (``scp_increase``).

``description``, ``name`` and ``basis_note`` are public text (plain
English, no code paths); ``internal_note`` is for the integrator and is
never written to results.json.

Charts, the household calculator and the ledger read the measure list
from this registry (via results.json), never from a hard-coded list.
"""

import functools
from dataclasses import dataclass, field

from scottish_budget.data_limits import blocking_limits
from scottish_budget.measures.council_tax_freeze import (
    council_tax_growth_change,
)
from scottish_budget.measures.energy_payment_scotland import (
    energy_payment_scotland,
)
from scottish_budget.measures.scottish_property_rates import (
    scottish_property_rates,
)
from scottish_budget.models import Reform
from scottish_budget.years import POLICY_YEARS

ROUTES = (
    "dashboard-param",
    "dashboard-structural",
    "ledger",
    "not-computable",
    "needs-pe-uk-first",
)
CAUSES = (
    "parameter",
    "formula",
    "data_calibration",
    "basis",
    "timing_fiscal_calendar",
    "coverage",
    "interaction",
    "baseline_mismatch",
)
LIKELIHOOD = ("high", "medium", "low")
# Where a baseline row was decided, and its public label. A measure the
# statement announces has no origin.
ORIGINS = {
    "scottish_budget_2026_27": "Scottish Budget 2026-27",
    "scottish_government_november_2026": "Scottish Government, November 2026",
    "uk_autumn_budget_2026": "UK Autumn Budget 2026",
    "uk_budget_2025": "UK Budget 2025",
    "existing_policy": "Existing policy",
}

SCOT_RATES = "gov.hmrc.income_tax.rates.scotland.rates"
SCP = "gov.social_security_scotland.scottish_child_payment"
# The under-one premium's contributed reform: in the baseline overlay
# (forecast CURRENT_POLICY); a measure on it changes the baseline item.
SCP_CONTRIB = "gov.contrib.scotland.scottish_child_payment"
CARER = "gov.social_security_scotland.carer_support_payment"
LBTT = "gov.revenue_scotland.lbtt.residential"
# Fraser of Allander Institute, Scotland's Budget report 2027-28 (27
# November 2026): the source of the options it costs (internal notes).
FAI_REPORT = (
    "https://fraserofallander.org/wp-content/uploads/2026/11/"
    "Scotlands-Budget-Report-2027-28.pdf"
)


def freeze_2027() -> dict:
    """Scottish council tax bills flat in cash terms in 2027-28."""
    return council_tax_growth_change("scotland", 2027, 0.0)


def cap_2027() -> dict:
    """Scottish council tax bills up 3% in cash terms in 2027-28 (a cap
    that every council is assumed to reach)."""
    return council_tax_growth_change("scotland", 2027, 0.03)


@dataclass(frozen=True)
class Measure:
    reform: Reform
    route: str
    cause: str
    likelihood: str
    topic: str
    basis_note: str
    """Public: shown on the measure's card when it adds to the reason."""
    population_note: str = ""
    """Public: how the results for Scotland's population treat the measure,
    after ``basis_note``. Left out of a file without those results
    (``published_views``)."""
    issues: tuple[int, ...] = ()
    data_limits: tuple[str, ...] = ()
    model_limits: tuple[str, ...] = ()
    in_baseline: bool = False
    """Decided before the statement, so baseline in every figure and never
    a dropdown policy: a ledger row (cause ``baseline_mismatch``), never
    costed, kept at G1 (``placeholder=False``). Also the trap row for a
    statement line that restates it."""
    origin: str | None = None
    """For a baseline row, where it was decided (a key of ``ORIGINS``);
    None for the statement's own measures."""
    calculator: bool = True
    """Shown in the household calculator."""
    placeholder: bool = True
    publish: bool = False
    held: str = ""
    """Why a measure we can run is left out of the file (public text), empty
    for every other. It is then recorded in the ledger: never run, costed or
    in the calculator."""
    population_held: str = ""
    """Why a measure's results for the public finances and for households
    in Scotland are not shown (public text), empty for every other. Its runs,
    package and council results are left out of the file and the dropdown.
    It stays computable, in the household calculator and in the example
    households; ``held`` takes it out of those too."""
    internal_note: str = ""
    """For the integrator only: never written to results.json."""
    placeholder_sign: int = 0
    """Sign of the placeholder figure: -1 a cost, +1 a yield, 0 none."""
    first_year: int | None = None
    """First fiscal year the measure applies in, if not the Budget year."""
    last_year: int | None = None
    """Last fiscal year the measure applies in (the year of a payment made
    once), or None if it has no end."""
    extra: dict = field(default_factory=dict)

    @property
    def id(self) -> str:
        return self.reform.id

    @property
    def origin_label(self) -> str | None:
        """The public label of ``origin`` (``ORIGINS``), or None."""
        return ORIGINS[self.origin] if self.origin is not None else None


def _years(*values):
    """Explicit values, one for each policy year, 2027-28 to 2031-32.

    An uprated amount is given for every later year as well, so a
    placeholder never sits below its own baseline (a bounded change returns
    to the old path afterwards). Each later year is the year before raised
    by the forecast's September CPI and rounded to the nearest 5p, as the
    release uprates Scottish benefits. On the October 2026 forecast the
    rises are 3.4% for 2028-29, then 2.0%, 2.2% and 2.0%
    (``gov.benefit_uprating_cpi``, year on year). Raise the new amount
    itself each time: £30.00 gives 31.00, 31.60, 32.30 and 32.95. Adding
    the baseline's own rise in pounds, or its 3.42% (two rounded amounts),
    puts each later year 5p too high.
    """
    return dict(zip(map(str, POLICY_YEARS), values, strict=True))


def _flat(value):
    """The same value in every policy year (frozen or cash amounts).

    A frozen threshold can fall below a baseline that rises with inflation:
    the basic band's top, held at £30,559, does from 2029-30, so that
    placeholder raises tax there.

    An income tax threshold is entered above the personal allowance, which
    is frozen at £12,570 to 2030-31 and rises in 2031-32 on the forecast. A
    threshold held flat here keeps its band top to 2030-31 and rises with
    the allowance in 2031-32; a band top frozen in cash for 2031-32 too
    needs that year's allowance taken off (``_years``).
    """
    return {str(year): value for year in POLICY_YEARS}


MEASURES: tuple[Measure, ...] = (
    Measure(
        reform=Reform(
            id="starter_basic_uprating",
            name="Starter and basic rate bands uprated with inflation",
            description=(
                "The starter and basic rate bands rise by 3.5% in 2027-28, "
                "in line with inflation: the starter band ends at £16,676 "
                "and the basic band at £30,117."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="income_tax",
        basis_note=(
            "In the baseline of every figure: current law already raises "
            "both bands with CPI inflation, to £16,673 and £30,106 on the "
            "October 2026 forecast, within about £11 of the Budget's. The "
            "Scottish Government and the Scottish Fiscal Commission count "
            "the rise as no change of policy, so it costs nothing."
        ),
        internal_note=(
            "Baseline row (María Juaristi, 3 December 2026: baseline if the "
            "Government counts it as no impact). The release uprates the "
            "bands by CPI on the overlay (4,102.67 and 17,535.91 above the "
            "allowance in 2027-28, against the Rate Resolution's 4,106 and "
            "17,547): at most 14p a year a taxpayer. Distributional "
            "analysis of the 2027-28 Budget, Part Two: the 'no policy "
            "change' case uprates both bands with inflation and keeps the "
            "upper thresholds frozen. Budget chapter 2: already in the "
            "Commission's baseline, so the effect is neutral. Do not cost."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="upper_thresholds_frozen",
            name="Higher, advanced and top thresholds frozen",
            description=(
                "The higher, advanced and top rate thresholds stay at "
                "£43,662, £75,000 and £125,140 to 2028-29."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="income_tax",
        basis_note=(
            "Already current law, so it costs nothing against the baseline."
        ),
        internal_note=(
            "Baseline row: the release holds the thresholds. Record a "
            "restatement in the ledger, do not cost."
        ),
        in_baseline=True,
        origin="scottish_budget_2026_27",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="scottish_property_income_rates",
            name="Scottish property income rates",
            description=(
                "Income tax on property income at 25%, 26%, 27%, 48%, 51% "
                "and 54% from 2027-28: 6p above the rate on earnings, "
                "self-employment and pensions in each Scottish band."
            ),
            simulation_modifier=functools.partial(
                scottish_property_rates, add_on=0.06
            ),
        ),
        route="dashboard-structural",
        cause="formula",
        likelihood="medium",
        topic="income_tax",
        basis_note=(
            "Measured against current law, which taxes property income at "
            "the Scottish rates on earnings. The Budget sets the rates for "
            "2027-28; we hold them 6p above in the later years, as the "
            "Commission does."
        ),
        internal_note=(
            "No Scottish property rate parameter on any release (issue #2): "
            "measures/scottish_property_rates.py adds a uniform add-on to "
            "property_income_tax for Scottish taxpayers. Statement: "
            "25/26/27/48/51/54 (Scottish Rate Resolution 2027-28, draft "
            "motion; Budget 2027-28 chapter 2, Table 2.01), 6p above "
            "19/20/21/42/45/48 in every band, so add_on=0.06. The Budget "
            "says 'increase all rates by 6p, which is forecast to raise "
            "£76 million' in 2027-28; the tax ready reckoners put 1p on "
            "all property rates at £12m. "
            f"Earlier options: {FAI_REPORT} (Table 5, p. 23)."
        ),
        issues=(2,),
        data_limits=("thin_scottish_property_income",),
        population_held=(
            "We are reviewing our data on Scottish property income, which "
            "hold more of it than official figures do. The household "
            "calculator has the policy. The Scottish Fiscal Commission's "
            "costing is shown."
        ),
        placeholder_sign=1,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="scp_under_one_premium",
            name="Scottish Child Payment premium for children under one",
            description=(
                "Scottish Child Payment of £40 a week in total for each "
                "child under one, from October 2027."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="social_security",
        basis_note=(
            "In the baseline for half of 2027-28, as the Budget confirms "
            "(from October 2027): an average of £34.60 a week over the "
            "year, then the full rate: £41.35 a week in 2028-29, rising "
            "with inflation to £44.00 in 2031-32."
        ),
        internal_note=(
            "Baseline row: the forecast overlay's CURRENT_POLICY switches "
            "the release's contributed reform on from 2027 to 2031, "
            "under_one UNDER_ONE_WEEKLY. If the statement sets the start "
            "date, change UNDER_ONE_SHARE_OF_2027 there. Another standard "
            "rate does not touch the overlay: it is scp_increase, with "
            "every year of under_one beside it (RUNBOOK). A higher premium "
            "is a new measure."
        ),
        in_baseline=True,
        origin="scottish_budget_2026_27",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="benefit_cap_mitigation",
            name="Benefit cap mitigation",
            description=(
                "Discretionary Housing Payments that make up the benefit "
                "cap reduction for capped families in Scotland."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="medium",
        topic="social_security",
        basis_note=(
            "In the baseline from 2024-25: capped families on Housing "
            "Benefit, or on Universal Credit that includes an amount for "
            "rent, can get a Discretionary Housing Payment that makes up "
            "the cap. The example households and the calculator show the "
            "full amount, if the council awards it: under Scottish "
            "Government guidance, a family that applies should get the most "
            "the scheme allows."
        ),
        population_note=(
            "In the figures for Scotland we model it as 27% of each family's "
            "cap reduction, or of the rent it still has to meet if that is "
            "lower: the share at which the modelled cost in 2025-26 matches "
            "the £5.4m councils spent of a £9.5m budget. It is not what one "
            "family gets."
        ),
        internal_note=(
            "Baseline row: no DHP variable, so the forecast overlay's "
            "current_policy_modifiers runs measures/benefit_cap_mitigation.py "
            "(DHP eligibility for each benefit unit, up to its own rent, at "
            "CAP_MITIGATION_TAKE_UP, from 2024) in every run. No modifier "
            "here: it would pay it twice. If the share changes, change the "
            "27% in the population note and in the docs (a test checks "
            "them)."
        ),
        issues=(6,),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="scp_uprating",
            name="Scottish Child Payment uprated with inflation",
            description=(
                "The Scottish Child Payment rises with inflation each "
                "April: £29.20 a week in 2027-28."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="social_security",
        basis_note=(
            "In the baseline of every figure: the yearly rise with "
            "September's CPI inflation, to the nearest 5p. A higher rate "
            "in the statement is a Budget measure, scored against £29.20."
        ),
        internal_note=(
            "Baseline row: in the release on the overlay's CPI (SCP.amount, "
            "uprated by gov.benefit_uprating_cpi to the nearest 5p). "
            "pytest -m engine checks the amount in the text against the "
            "engine: if a release or a forecast moves it, change the text. "
            "A statement rate other than £29.20 is scp_increase; this row "
            "stays, as the baseline that measure is scored against."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="carer_supplement_uprating",
            name="Scottish Carer Supplement uprated with inflation",
            description=(
                "The Scottish Carer Supplement, paid on top of Carer "
                "Support Payment, rises with inflation each April: £12.10 "
                "a week in 2027-28."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="social_security",
        basis_note=(
            "In the baseline of every figure: the yearly rise with "
            "September's CPI inflation, to the nearest 5p. A higher rate "
            "in the statement is a Budget measure, scored against £12.10."
        ),
        internal_note=(
            "Baseline row: in the release on the overlay's CPI "
            "(CARER.supplement, uprated by gov.benefit_uprating_cpi to the "
            "nearest 5p). pytest -m engine checks the amount in the text "
            "against the engine. A statement rate other than £12.10 is "
            "carer_supplement_increase; this row stays, as the baseline "
            "that measure is scored against."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="other_benefits_uprating",
            name="Other Scottish benefits uprated with inflation",
            description=(
                "Most other Scottish benefits rise by 3.5% in April 2027, "
                "with September 2026's CPI inflation."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="social_security",
        basis_note=(
            "In the baseline of every figure, for the payments our model "
            "has, such as Carer Support Payment and Pension Age Winter "
            "Heating Payment."
        ),
        internal_note=(
            "Baseline row: in the release on the overlay's CPI "
            "(CARER.rate and gov.social_security_scotland.pawhp.amount). "
            "Scottish Fiscal Commission, December 2026, paragraph 5.21."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="lbtt_unchanged",
            name="Land and Buildings Transaction Tax unchanged",
            description=(
                "All rates and bands, first-time buyer relief and the 8% "
                "Additional Dwelling Supplement stay as they are in 2027-28."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="property_tax",
        basis_note=(
            "Current law, so no change. Our model has the tax on homes, not "
            "on other property."
        ),
        internal_note=(
            "Baseline row: gov.revenue_scotland.lbtt.residential. Budget "
            "2027-28 chapter 2: in the Commission's baseline, so the effect "
            "is neutral."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="council_tax_by_councils",
            name="Council tax set by councils",
            description=(
                "Councils decide their own council tax in 2027-28: the "
                "Budget sets no freeze and no cap."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="council_tax",
        basis_note=(
            "In the baseline, bills rise from 2027-28 with the OBR's October "
            "2026 forecast of council tax in Scotland."
        ),
        internal_note=(
            "Baseline row: the overlay's council tax growth. Budget 2027-28 "
            "chapter 1: councils 'have full flexibility over decisions on "
            "Council Tax'."
        ),
        in_baseline=True,
        origin="existing_policy",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="air_departure_tax",
            name="Air Departure Tax rates",
            description=(
                "Air Departure Tax replaces Air Passenger Duty in Scotland "
                "from April 2027. Rates for commercial passengers match the "
                "UK's in 2027-28 and 2028-29, and standard-rate flights to "
                "the Highlands and Islands are exempt. More private and "
                "business jets pay the special rate from April 2027, and "
                "from April 2028 it rises by 400% on top of inflation."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note=(
            "Paid by airlines and aircraft operators, so outside the model. "
            "The Commission costs the special rate only: the rest is in its "
            "baseline."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ndr_basic_property_rate",
            name="Non-domestic rates: Basic Property Rate frozen",
            description=(
                "The Basic Property Rate stays at 48.1p in 2027-28. The "
                "Intermediate and Higher Property Rates rise with inflation, "
                "to 55.4p and 56.7p."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Paid by businesses and other organisations, outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2, Table 2.12 (2026-27's rates: Budget "
            "2026-27 chapter 2). Scottish Fiscal Commission, Figure A.4."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ndr_small_business_bonus",
            name="Non-domestic rates: Small Business Bonus Scheme widened",
            description=(
                "From April 2027 shops, hospitality and leisure properties "
                "with a rateable value up to £18,000 pay no rates, up from "
                "£12,000, and relief tapers to £21,000."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Paid by businesses and other organisations, outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2, Reliefs. Scottish Fiscal Commission, "
            "Figure A.5."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ndr_hospitality_relief",
            name="Non-domestic rates: more relief for pubs, nightclubs and live music",
            description=(
                "An extra 20% off rates for pubs, nightclubs and live music "
                "venues in 2027-28 and 2028-29, on top of the 40% for those "
                "with a rateable value up to £100,000."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Paid by businesses and other organisations, outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2, Reliefs. Scottish Fiscal Commission, "
            "Figure A.3 (no cost from 2029-30)."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ndr_growth_fresh_start",
            name="Non-domestic rates: Business Growth Accelerator and Fresh Start",
            description=(
                "Both reliefs last three years from April 2027, up from one: "
                "100% in the first year, 65% in the second and 35% in the "
                "third."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Paid by businesses and other organisations, outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2, Reliefs. Scottish Fiscal Commission, "
            "Figure A.6."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ndr_other_reliefs",
            name="Non-domestic rates: district heating, and tobacco and vape shops",
            description=(
                "The 90% relief for renewable district heating, due to end "
                "in March 2027, runs to March 2035. From April 2027 shops "
                "selling mainly tobacco or vapes get no Small Business "
                "Bonus, Fresh Start or retail relief."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Paid by businesses and other organisations, outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2, Reliefs. Scottish Fiscal Commission, "
            "paragraph 4.25: no costing of their own."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="landfill_tax",
            name="Scottish Landfill Tax rates",
            description=(
                "From April 2027 the standard rate rises to £136.70 a tonne "
                "and the lower rate to £14.60, in line with the UK's "
                "Landfill Tax."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="high",
        topic="other",
        basis_note=(
            "Paid by landfill operators, so outside the model. The rise is "
            "in the Commission's baseline, with no costing of its own."
        ),
        internal_note="Budget 2027-28 chapter 2, Scottish Landfill Tax.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="aggregates_tax",
            name="Scottish Aggregates Tax rate",
            description=(
                "From April 2027 the rate is £2.26 a tonne of crushed rock, "
                "sand and gravel, in line with the UK's Aggregates Levy."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="high",
        topic="other",
        basis_note=(
            "Paid by quarry operators, so outside the model. The rise is in "
            "the Commission's baseline, with no costing of its own."
        ),
        internal_note="Budget 2027-28 chapter 2, Scottish Aggregates Tax.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="building_safety_levy",
            name="Scottish Building Safety Levy",
            description=(
                "A levy on residential developers from April 2028, towards "
                "the cost of cladding remediation. Parliament passed it in "
                "2026, and the Budget confirms the date."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="high",
        topic="property_tax",
        basis_note="Paid by property developers, so outside the model.",
        internal_note=(
            "Budget 2027-28 chapter 2 (Scottish Building Safety Levy) and "
            "chapter 1 (royal assent in May 2026). Decided before the "
            "Budget, but not in our baseline: no such levy in the model."
        ),
        calculator=False,
        placeholder=False,
        first_year=2028,
    ),
    Measure(
        reform=Reform(
            id="council_tax_new_bands",
            name="Council tax Bands I and J",
            description=(
                "Two new council tax bands from April 2028, in a Bill "
                "introduced on 18 November 2026: Band I for homes worth £1 "
                "million to £2 million, and Band J for homes worth more."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="high",
        topic="council_tax",
        basis_note="Our model has Bands A to H only.",
        internal_note=(
            "Budget 2027-28 chapter 2, Council Tax (the 'Mansion Tax' of "
            "chapter 1). Announced in the 2026-27 Budget, but not in our "
            "baseline (issue #5). María Juaristi, 3 December 2026: every "
            "policy of the Budget we do not model has a card."
        ),
        calculator=False,
        placeholder=False,
        first_year=2028,
    ),
    Measure(
        reform=Reform(
            id="bus_fare_cap",
            name="£2 bus fare cap extended",
            description=(
                "The £2 bus fare cap extends to Aberdeen and Aberdeenshire "
                "from April 2027, after the Highlands and Islands and "
                "Strathclyde: £150 million in 2027-28 for the rollout."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="other",
        basis_note="Spending on fares, not a tax or a cash payment in the model.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="free_breakfast_clubs",
            name="Free breakfast clubs",
            description=(
                "Free breakfast clubs in primary and special schools from "
                "August 2027: over £38 million in 2027-28."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="other",
        basis_note="A service in kind, not a cash payment in the model.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="welcome_to_school_bag",
            name="'Welcome to school' bag",
            description=(
                "A bag for children starting school, from August 2027: £1.2 "
                "million in 2027-28."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="other",
        basis_note="Given in kind, not a cash payment in the model.",
        internal_note="Budget 2027-28 chapter 1, Eradicating child poverty.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="school_clothing_grant",
            name="School clothing grant uprated with inflation",
            description=(
                "The school clothing grant rises with inflation, to £15 "
                "million in 2027-28."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="social_security",
        basis_note="A grant from councils, not in the model.",
        internal_note="Budget 2027-28 chapter 1, Eradicating child poverty.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="discretionary_housing_payments",
            name="Discretionary Housing Payments",
            description=(
                "£127.2 million in 2027-28, up from £108.6 million. It "
                "mitigates the bedroom tax in full, with £5 million towards "
                "rents above the frozen Local Housing Allowance."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="social_security",
        basis_note=(
            "Councils award them case by case. Our baseline has the part "
            "that mitigates the benefit cap only."
        ),
        internal_note=(
            "Budget 2027-28 chapter 6, Table 6.02 (chapter 1 says £125 "
            "million); Scottish Fiscal Commission, December 2026, paragraphs "
            "5.24 and 5.25 (the Local Housing Allowance freeze, first "
            "announced in March 2026)."
        ),
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="scottish_welfare_fund",
            name="Scottish Welfare Fund",
            description=(
                "£36.9 million for crisis and community care grants in "
                "2027-28, up from £35.5 million in 2026-27."
            ),
        ),
        route="ledger",
        cause="coverage",
        likelihood="low",
        topic="social_security",
        basis_note="Discretionary grants from councils, not in the model.",
        internal_note="Budget 2027-28 chapter 6, Table 6.07.",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="council_tax_energy_credit",
            name="£100 Household Energy Payment extended to Bands E to H",
            description=(
                "A one-off £100 credit, paid from January 2027, on the "
                "council tax accounts of homes in Bands E to H that get "
                "Council Tax Reduction. Homes in Bands A to D get the same "
                "£100, announced before the Budget."
            ),
            simulation_modifier=functools.partial(
                energy_payment_scotland,
                amount=100,
                year=2026,
                bands=(),
                ctr_bands=("E", "F", "G", "H"),
            ),
        ),
        route="dashboard-structural",
        cause="formula",
        likelihood="high",
        topic="council_tax",
        basis_note=(
            "Measured against a baseline with the £100 for Bands A to D. "
            "Paid once, in 2026-27, so nothing in the later years."
        ),
        internal_note=(
            "Budget chapter 1: 'we will go further than the UK Government's "
            "£100 ... in council tax bands A to D, by providing this support "
            "to all households in receipt of council tax reduction in bands "
            "E to H' (also gov.scot, 30 November 2026). María Juaristi, 3 "
            "December 2026: only the extension is the Budget's. Bands A to D "
            "were announced before it and are baseline: the households' "
            "(household_baseline), not yet the population runs' (forecast), "
            "which are made again with it. Distributional analysis, Part "
            "Two: 'Payments will be made from January 2027, so this is shown "
            "below in the 2026-27 year.' No official costing. The modifier "
            "pays through ebr_council_tax_rebate, as benefit cap mitigation "
            "does; the calculator names its row "
            "(calculator.programme_changes)."
        ),
        issues=(3,),
        data_limits=("scottish_council_tax_reduction_undercounted",),
        placeholder=False,
        first_year=2026,
        last_year=2026,
    ),
    Measure(
        reform=Reform(
            id="household_energy_payment_a_to_d",
            name="£100 Household Energy Payment for Bands A to D",
            description=(
                "A one-off £100 credit, paid from January 2027, on the "
                "council tax accounts of homes in Bands A to D. It follows "
                "the UK Autumn Budget's payment in England."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="council_tax",
        basis_note=(
            "Announced before the Budget, so in the baseline of the example "
            "households and the calculator, in 2026-27. The extension to "
            "Bands E to H is the policy we model."
        ),
        internal_note=(
            "Baseline row: household_baseline.bands_a_to_d_payment, in the "
            "hand-built households' baseline. The population overlay "
            "(forecast.current_policy_modifiers) does not hold it yet. "
            "gov.scot, 'Support with energy costs', 30 November 2026; "
            "Scottish Fiscal Commission, December 2026, paragraph 2.17."
        ),
        in_baseline=True,
        origin="scottish_government_november_2026",
        calculator=False,
        placeholder=False,
        first_year=2026,
        last_year=2026,
    ),
    # UK decisions in the model that bear on Scottish households in
    # 2027-28: baseline on both sides of every comparison. Proposed on
    # 1 December 2026; María confirms the list at review.
    Measure(
        reform=Reform(
            id="uk_savings_rates",
            name="Savings income tax rates of 24%, 44% and 49%",
            description=(
                "Income tax on savings income at 24%, 44% and 49% from "
                "April 2027, across the UK."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Savings income is taxed on UK rates, so Scottish taxpayers "
            "pay the same as the rest of the UK."
        ),
        internal_note=(
            "Baseline row: in the release (gov.hmrc.income_tax.rates."
            "savings, 2027 and 2028). Budget 2026 Table 6.1 row 62."
        ),
        in_baseline=True,
        origin="uk_autumn_budget_2026",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="uk_pension_tax_allowance",
            name="Pension Tax Allowance",
            description=(
                "Lower income tax for people over State Pension age on low "
                "incomes, from 2027-28 to 2029-30: up to £94 off in "
                "2027-28, its first year."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Worked out at 20% for Scottish taxpayers too, as in HM "
            "Treasury's explainer."
        ),
        internal_note=(
            "Baseline row: in the release (pension_tax_allowance, from "
            "2.170.2), whose formula takes the allowance's own 20% rate for "
            "every taxpayer."
        ),
        in_baseline=True,
        origin="uk_autumn_budget_2026",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="ruk_property_rates",
            name="Property income tax rates of 24%, 44% and 49% outside Scotland",
            description=(
                "Income tax on property income at 24%, 44% and 49% from "
                "April 2027 for taxpayers outside Scotland."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Scottish rates on property income are Holyrood's decision; "
            "these are the rates they are compared with."
        ),
        internal_note=(
            "Baseline row: in the release (gov.hmrc.income_tax.rates."
            "property, 2027 and 2028). UK Budget 2025's 22/42/47 plus 2p "
            "at the UK Budget of 28 October 2026."
        ),
        in_baseline=True,
        origin="uk_autumn_budget_2026",
        calculator=False,
        placeholder=False,
    ),
    Measure(
        reform=Reform(
            id="uk_two_child_limit_removed",
            name="Two-child limit removed from Universal Credit",
            description=(
                "Universal Credit pays a child element for every child from "
                "April 2026, so no Scottish payment replaces the limit."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="low",
        topic="social_security",
        basis_note="",
        internal_note=(
            "Baseline row: in the release (UC child limit count infinite; "
            "the Scottish two child limit payment is off in every year)."
        ),
        in_baseline=True,
        origin="uk_budget_2025",
        calculator=False,
        placeholder=False,
    ),
)

_BY_ID = {m.id: m for m in MEASURES}


def measure(measure_id: str) -> Measure:
    try:
        return _BY_ID[measure_id]
    except KeyError as exc:
        raise KeyError(f"No measure {measure_id!r}") from exc


def signed_off(m: Measure) -> bool:
    """Whether ``m`` may have figures in the final file as far as sign-off
    goes: always with the switch off (``sign_off.REQUIRED``), otherwise
    only with ``publish=True``."""
    from scottish_budget import sign_off

    return bool(m.publish) or not sign_off.REQUIRED


def publishable() -> list[Measure]:
    """Measures cleared for public figures (none in the template): every
    measure that is not a placeholder, a baseline row or held, in full or
    from the population results, and is signed off (``signed_off``)."""
    return [
        m
        for m in MEASURES
        if not m.placeholder
        and not m.in_baseline
        and not m.held
        and not m.population_held
        and signed_off(m)
    ]


def not_computable_reason(m: Measure) -> str | None:
    """Why the engine cannot run ``m``, or None when it can.

    The one rule for what is computed: the file's status
    (``pipeline._status``), the package run (``computable``), a single run
    (``pipeline.run_one``) and a council run (``pipeline.run_councils``)
    all follow it, so none of them can disagree about a measure. The
    household calculator's placeholder mode keeps its own rule
    (``calculator.py``)."""
    if m.placeholder:
        return "it is still a placeholder"
    if m.held:
        return "it is held out of the file"
    if m.route not in ("dashboard-param", "dashboard-structural"):
        return f"its route is {m.route}"
    if blocking_limits(m.data_limits):
        return "a data limit makes it not computable"
    reform_side = (
        m.reform.parameter_changes
        or m.reform.simulation_modifier is not None
        or m.reform.parameter_changes_factory is not None
    )
    if not reform_side:
        if (
            m.reform.baseline_parameter_changes
            or m.reform.baseline_simulation_modifier is not None
        ):
            # The package run and the example households score against
            # current law, so a baseline-only change has nothing to score.
            return (
                "it changes only its baseline, and the package run and the "
                "example households score against current law"
            )
        return "it has no parameter values and no modifier yet"
    return None


def computable() -> list[Measure]:
    """Measures with real values that the engine can run (G2 onward)."""
    return [m for m in MEASURES if not_computable_reason(m) is None]
