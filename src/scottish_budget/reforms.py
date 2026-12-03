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

from dataclasses import dataclass, field

from scottish_budget.data_limits import blocking_limits
from scottish_budget.measure_templates import (
    rate_change,
    threshold_change,
)
from scottish_budget.measures.council_tax_freeze import (
    council_tax_growth_change,
)
from scottish_budget.measures.scottish_property_rates import (
    scottish_property_rates,
)
from scottish_budget.measures.young_parent_top_up import young_parent_top_up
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
    internal_note: str = ""
    """For the integrator only: never written to results.json."""
    placeholder_sign: int = 0
    """Sign of the placeholder figure: -1 a cost, +1 a yield, 0 none."""
    first_year: int | None = None
    """First fiscal year the measure applies in, if after the Budget year."""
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
            id="starter_basic_thresholds",
            name="Starter and basic rate thresholds raised",
            description=(
                "Top of the starter band to £17,116 and top of the basic "
                "band to £30,559, held to 2030-31; in 2031-32 both rise with "
                "the personal allowance."
            ),
            parameter_changes={
                **threshold_change(f"{SCOT_RATES}[1].threshold", _flat(4_546)),
                **threshold_change(
                    f"{SCOT_RATES}[2].threshold", _flat(17_989)
                ),
            },
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="high",
        topic="income_tax",
        basis_note=(
            "Measured against thresholds uprated by CPI on the October 2026 "
            "forecast."
        ),
        internal_note=(
            "Thresholds are entered above the personal allowance. Baseline "
            "4,046 / 17,295 on 2.151.0 with the March forecast; 4,103 / "
            "17,536 with the October forecast overlay or on 2.165.1+ "
            "(forecast vintage, not a model change)."
        ),
        issues=(1,),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="starter_basic_thresholds_frozen",
            name="Starter and basic rate thresholds frozen",
            description=(
                "Top of the starter band held at £16,537 and top of the "
                "basic band at £29,526, their 2026-27 levels, to 2030-31; "
                "in 2031-32 both rise with the personal allowance."
            ),
            parameter_changes={
                **threshold_change(f"{SCOT_RATES}[1].threshold", _flat(3_967)),
                **threshold_change(
                    f"{SCOT_RATES}[2].threshold", _flat(16_956)
                ),
            },
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Measured against thresholds uprated by CPI on the October 2026 "
            "forecast."
        ),
        internal_note=(
            "The alternative to starter_basic_thresholds (raised): keep "
            "one of the two at G1, never both, as they set the same paths. "
            "2026-27 values above the personal allowance on 2.179.2 "
            "(3,967 / 16,956); the baseline is 4,103 / 17,536 in 2027-28. "
            "A freeze for 2027-28 only needs each later year's value (the "
            "frozen level uprated by CPI), or it is scored as frozen to "
            "2031-32. A cash freeze through 2031-32 takes the allowance "
            "rise off the 2031 values (3,707 / 16,696 with the allowance "
            "at 12,830). Sources: FAI 27 Nov and 1 Dec 2026 (the open "
            "question is the starter and basic thresholds); Scottish Daily "
            "Express 2 Dec 2026 (a 'stealth' threshold change)."
        ),
        issues=(1,),
        placeholder_sign=1,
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
            id="upper_thresholds_freeze_extended",
            name="Higher and advanced thresholds frozen for longer",
            description=(
                "The higher and advanced rate thresholds stay at £43,662 and "
                "£75,000 beyond 2028-29, to 2030-31; in 2031-32 both rise "
                "with the personal allowance."
            ),
            parameter_changes={
                **threshold_change(
                    f"{SCOT_RATES}[3].threshold", _flat(31_092)
                ),
                **threshold_change(
                    f"{SCOT_RATES}[4].threshold", _flat(62_430)
                ),
            },
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="medium",
        topic="income_tax",
        basis_note=(
            "The freeze to 2028-29 is already current law, so the measure "
            "changes tax from 2029-30 only."
        ),
        internal_note=(
            "Extends the baseline row upper_thresholds_frozen, which the "
            "release holds to 2028 (31,092 / 62,430 above the allowance; "
            "uprated from 2029: 31,745 / 63,741 in 2029-30). 2027 and 2028 "
            "values equal the baseline, so first_year=2029. The release "
            "also uprates the top threshold ([5], 125,140, not above the "
            "allowance) from 2029: add it if the statement freezes it too. "
            "A freeze that ends before 2031-32 needs each later year's "
            "value (the frozen level uprated by CPI). Lowering a threshold "
            "is the same paths with lower values. Sources: IFS's David "
            "Phillips, reported by the Scottish Daily Express 2 Dec 2026 "
            "(the manifesto leaves freezing or lowering the higher or "
            "advanced threshold open); FAI 27 Nov 2026."
        ),
        placeholder_sign=1,
        first_year=2029,
    ),
    Measure(
        reform=Reform(
            id="higher_threshold_48k",
            name="Higher rate threshold raised to £48,000",
            description=(
                "The higher rate starts at £48,000 in place of £43,662 from "
                "2027-28, held to 2030-31; in 2031-32 it rises with the "
                "personal allowance."
            ),
            parameter_changes=threshold_change(
                f"{SCOT_RATES}[3].threshold", _flat(48_000 - 12_570)
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Measured against the threshold frozen at £43,662 to 2028-29 "
            "and uprated by CPI on the October 2026 forecast after that."
        ),
        internal_note=(
            "Option from the Fraser of Allander Institute, Scotland's "
            "Budget report 2027-28 (27 Nov 2026), p. 20 Table 3 and p. 12: "
            "about -£670m in 2027-28 after behaviour, leaving a net "
            "position of about £232m. "
            f"{FAI_REPORT} . Entered above the personal allowance: 48,000 - "
            "12,570 = 35,430, flat to 2031-32 like the other threshold "
            "rows (so the total rises with the allowance in 2031-32; a "
            "cash £48,000 then needs 48,000 less that year's allowance). "
            "Baseline 31,092 to 2028, uprated from 2029 (31,745 in "
            "2029-30). Clashes with upper_thresholds_freeze_extended (same "
            "path, rates[3].threshold): keep one at G1, never both. It "
            "leaves the advanced threshold (rates[4]) as it is."
        ),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="new_band_before_higher",
            name="New band before the higher rate",
            description=(
                "A new band between the intermediate and higher rates."
            ),
        ),
        route="dashboard-structural",
        cause="formula",
        likelihood="low",
        topic="income_tax",
        basis_note="",
        internal_note=(
            "Bracket insert into the Scottish scale: parameter changes "
            "cannot add a bracket, so it needs a modifier in measures/."
        ),
        placeholder_sign=1,
    ),
    Measure(
        reform=Reform(
            id="intermediate_rate_plus_1p",
            name="Intermediate rate up 1p",
            description="Intermediate rate from 21% to 22%.",
            parameter_changes=rate_change(
                f"{SCOT_RATES}[2].rate", _flat(0.22)
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Static, like the Commission's static costing it is compared "
            "with; its figure after behaviour shows beside it."
        ),
        issues=(7,),
        placeholder_sign=1,
    ),
    Measure(
        reform=Reform(
            id="starter_rate_20",
            name="Starter rate up 1p",
            description=(
                "Starter rate from 19% to 20% from 2027-28: up to about £41 "
                "a year more for each taxpayer with income above the "
                "personal allowance."
            ),
            parameter_changes=rate_change(
                f"{SCOT_RATES}[0].rate", _flat(0.20)
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="low",
        topic="income_tax",
        basis_note=(
            "Static, like the Commission's static costing it is compared "
            "with; its figure after behaviour shows beside it."
        ),
        internal_note=(
            "Option from the Fraser of Allander Institute, Scotland's "
            "Budget report 2027-28 (27 Nov 2026), p. 20 Table 3 and p. 12: "
            "about +£107m in 2027-28 after behaviour, up to about £40 a "
            "year each on 2026-27 thresholds (3,967 x 1p); on the 2027-28 "
            f"baseline band (4,103) it is up to about £41. {FAI_REPORT} . "
            "Clashes with no other measure's paths."
        ),
        issues=(7,),
        placeholder_sign=1,
    ),
    Measure(
        reform=Reform(
            id="scottish_property_income_rates",
            name="Scottish property income rates",
            description=(
                "Rates on property income set 4p above the main Scottish "
                "rates from 2027-28."
            ),
            simulation_modifier=scottish_property_rates,
        ),
        route="dashboard-structural",
        cause="formula",
        likelihood="medium",
        topic="income_tax",
        basis_note="",
        internal_note=(
            "No Scottish property rate parameter on any release (issue #2): "
            "measures/scottish_property_rates.py adds a uniform add-on to "
            "property_income_tax for Scottish taxpayers. Placeholder +4p "
            "(add_on=0.04, the module default): the rest of the UK pays "
            "24/44/49 on property income from April 2027, 4p above its "
            "main rates (inferred from those rates, not from a forecast). "
            "Alternatives: +2p (add_on=0.02, the earlier placeholder) or "
            "0 (no change: delete the entry, or record a restatement on "
            "the ledger). Set it with functools.partial in this entry or "
            "by changing the module default. By band: add_on takes a "
            "mapping from each band's name (starter, basic, intermediate, "
            "higher, advanced, top) to its rate, applied to the slice of "
            "property income in that band (FAI_TABLE_5 in the module). "
            "FAI Table 5 (p. 23), alternatives: match the UK +4pp "
            "(23/24/25/46/49/52%, the default, about £45m); 'budget "
            "neutral' 1 (26/27/28/49/50/50%, about £70m); 'budget "
            "neutral' 2 (23/25/27/50/52/55%, about £68m). "
            f"{FAI_REPORT} ."
        ),
        issues=(2,),
        data_limits=("thin_scottish_property_income",),
        placeholder_sign=1,
    ),
    Measure(
        reform=Reform(
            id="scp_increase",
            name="Scottish Child Payment raised",
            description=(
                "Scottish Child Payment of £30.00 a week in 2027-28, "
                "uprated each year to 2031-32."
            ),
            parameter_changes={
                **threshold_change(
                    f"{SCP}.amount", _years(30.00, 31.00, 31.60, 32.30, 32.95)
                ),
                # A child under one is paid the under-one total in place
                # of the standard rate, so the rise reaches babies only
                # here. The premium tops a baby up to £40 a week, whatever
                # the standard rate: in 2027-28 the baby is on the new
                # standard rate for the part of the year before the premium
                # starts (30.00 and 40.00, half a year each), and from
                # 2028-29 its total is the baseline's (or the standard
                # rate, if that is ever higher).
                **threshold_change(
                    f"{SCP_CONTRIB}.under_one",
                    _years(35.00, 41.35, 42.15, 43.10, 44.00),
                ),
            },
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="low",
        topic="social_security",
        basis_note=(
            "Measured against CPI uprating to £29.20 a week, which is "
            "already current law."
        ),
        internal_note=(
            "Weekly amount; rounded to 5p. The engine pays a child under "
            "one the under-one total in place of this amount, so this "
            "measure sets under_one too (listed in tests/test_forecast.py "
            "DELIBERATE). The premium tops a baby up to £40 a week, so in "
            "2027-28 under_one is the new rate plus the share of the year "
            "(forecast UNDER_ONE_SHARE_OF_2027) of £40 less that rate, and "
            "from 2028-29 it is the baseline's total (forecast "
            "UNDER_ONE_WEEKLY), or the standard rate if that is higher. "
            "With the statement's rate, recompute every year of both: the "
            "standard rate's later years by the rises in _years' note; "
            "pytest -m engine checks under_one. The overlay stays as it is."
        ),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="scp_under_one_premium",
            name="Scottish Child Payment premium for children under one",
            description=(
                "Scottish Child Payment of £40 a week in total for each "
                "child under one, from a date during 2027-28."
            ),
        ),
        route="ledger",
        cause="baseline_mismatch",
        likelihood="high",
        topic="social_security",
        basis_note=(
            "In the baseline for part of 2027-28 on the Scottish Fiscal "
            "Commission's timing, an average of £34.60 a week over the "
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
            id="council_tax_freeze",
            name="Council tax freeze",
            description="Council tax bills held flat in cash terms in 2027-28.",
            parameter_changes_factory=freeze_2027,
        ),
        route="dashboard-structural",
        cause="data_calibration",
        likelihood="low",
        topic="council_tax",
        basis_note=(
            "Council tax is a cost to councils; any Scottish Government "
            "funding to councils for the freeze is not modelled."
        ),
        internal_note=(
            "A freeze is g = weight growth, not g = 0: "
            "measures/council_tax_freeze.py, applied before data load."
        ),
        issues=(4,),
        data_limits=("council_tax_is_an_input",),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="council_tax_cap",
            name="Council tax rises capped",
            description=(
                "Council tax bills rise by no more than 3% in 2027-28; "
                "every council is assumed to raise them by the full 3%."
            ),
            parameter_changes_factory=cap_2027,
        ),
        route="dashboard-structural",
        cause="data_calibration",
        likelihood="low",
        topic="council_tax",
        basis_note=(
            "Measured against the OBR's forecast growth in Scottish council "
            "tax receipts, 3.86% in 2027-28: about 3.7% on each bill, as "
            "the number of homes grows too. Council tax is a cost to "
            "councils; any Scottish Government funding to councils for the "
            "cap is not modelled."
        ),
        internal_note=(
            "The alternative to council_tax_freeze: keep one at G1, never "
            "both (same path). Scored as every council rising to the cap "
            "(g from council_tax_growth_change, as the freeze). The "
            "baseline g is 3.86% for 2027-28 (bills about 3.73% with "
            "weight growth 0.13%), so this 3% cap binds: bills about 0.7% "
            "below the baseline, a cost (placeholder_sign -1). A cap at "
            "or above about 3.7% changes no bill here: don't run it, "
            "record it on the ledger. If the statement sets a cap below "
            "that, change 0.03 in cap_2027 and the description. FAI "
            "(1 Dec 2026) expects no explicit cap; last year's rise was "
            "7.1% on average Band D."
        ),
        issues=(4,),
        data_limits=("council_tax_is_an_input",),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="carer_supplement_increase",
            name="Scottish Carer Supplement raised",
            description=(
                "Carer Supplement of £12.50 in 2027-28, uprated each year "
                "to 2031-32."
            ),
            parameter_changes=threshold_change(
                f"{CARER}.supplement",
                _years(12.50, 12.95, 13.20, 13.50, 13.75),
            ),
        ),
        route="dashboard-param",
        cause="baseline_mismatch",
        likelihood="low",
        topic="social_security",
        basis_note=(
            "The current-law supplement depends on the model release, "
            "which the Methodology tab names."
        ),
        internal_note=(
            "2.151.0 holds it at £11.70; 2.165.1 and later uprate it to "
            "£12.10 (2027) and £12.50 (2028)."
        ),
        issues=(1, 6),
        data_limits=("scottish_disability_carer_caseloads",),
        model_limits=("carer_supplement_not_uprated",),
        placeholder_sign=-1,
    ),
    Measure(
        reform=Reform(
            id="adp_changes",
            name="Adult Disability Payment changes",
            description="Changes to Adult Disability Payment eligibility.",
        ),
        route="not-computable",
        cause="coverage",
        likelihood="low",
        topic="social_security",
        basis_note="",
        internal_note=(
            "ADP is carried as PIP; rate changes could pass through PIP, "
            "rule changes cannot."
        ),
        issues=(6,),
        data_limits=(
            "adp_carried_as_pip",
            "scottish_disability_carer_caseloads",
        ),
        model_limits=("no_scottish_payments",),
        calculator=False,
    ),
    Measure(
        reform=Reform(
            id="young_parent_top_up",
            name="Top-up for young parents on Universal Credit",
            description=(
                "A weekly top-up for Universal Credit families with a "
                "parent under 25."
            ),
            simulation_modifier=young_parent_top_up,
        ),
        route="dashboard-structural",
        cause="formula",
        likelihood="low",
        topic="social_security",
        basis_note="",
        internal_note=(
            "No variable exists: measures/young_parent_top_up.py pays it "
            "through scottish_child_payment."
        ),
        issues=(6,),
        placeholder_sign=-1,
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
            "the cap. In the figures for Scotland we model it as 27% of "
            "each family's cap reduction, or of the rent it still has to "
            "meet if that is lower: the share at which the modelled cost in "
            "2025-26 matches the £5.4m councils spent of a £9.5m budget. It "
            "is not what one family gets: under Scottish Government guidance, "
            "a family that applies should get the most the scheme allows. "
            "The example households and the calculator show the full amount, "
            "if the council awards it."
        ),
        internal_note=(
            "Baseline row: no DHP variable, so the forecast overlay's "
            "current_policy_modifiers runs measures/benefit_cap_mitigation.py "
            "(DHP eligibility for each benefit unit, up to its own rent, at "
            "CAP_MITIGATION_TAKE_UP, from 2024) in every run. No modifier "
            "here: it would pay it twice. If the share changes, change the "
            "27% in the basis note and in the docs (a test checks them)."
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
            id="lbtt_ads_increase",
            name="Additional Dwelling Supplement raised",
            description=(
                "Additional Dwelling Supplement on second homes and buy-to-"
                "let purchases from 8% to 10%."
            ),
            parameter_changes=rate_change(
                f"{LBTT}.additional_residence_surcharge", _flat(0.10)
            ),
        ),
        route="dashboard-param",
        cause="data_calibration",
        likelihood="low",
        topic="property_tax",
        basis_note=(
            "Static: the number of purchases does not change. Purchases "
            "are modelled, not observed."
        ),
        calculator=False,
        placeholder_sign=1,
    ),
    Measure(
        reform=Reform(
            id="air_departure_tax",
            name="Air Departure Tax rates",
            description="Rates of Air Departure Tax on flights from Scotland.",
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="Not a household tax in the model; the official costing is recorded.",
        calculator=False,
    ),
    Measure(
        reform=Reform(
            id="non_domestic_rates",
            name="Non-domestic rates poundage and reliefs",
            description="Business rates poundage and reliefs.",
        ),
        route="ledger",
        cause="coverage",
        likelihood="medium",
        topic="other",
        basis_note="A business tax, outside the model; the official costing is recorded.",
        calculator=False,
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
    measure that is not a placeholder, a baseline row or held, and is
    signed off (``signed_off``)."""
    return [
        m
        for m in MEASURES
        if not m.placeholder
        and not m.in_baseline
        and not m.held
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
