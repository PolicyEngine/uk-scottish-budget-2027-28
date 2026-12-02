"""The economic forecast every simulation is built on.

Copied from the Autumn Budget 2026 dashboard (``uk_budget_data.forecast``).
policyengine-uk 2.151.0 shipped the OBR's March 2026 forecast; 2.174.1
(and 2.179.2, which this repo runs) ships October 2026 for the main series, so most overlay values now equal the
engine's (docs/METHOD.md). This repo scores on the OBR's October 2026 forecast (``obr_october_2026.json``,
the same file the Autumn Budget dashboard uses): its growth rates go into
every simulation, the baseline and the reform alike, through
``with_forecast``. A measure's own changes are added on top, so they win
where they overlap (only the council tax freeze helper changes a forecast
path, on purpose).

The forecast is a scenario applied before data load, keyed by calendar
year, so the dataset's projected years follow it, and the statutory
uprating inputs' forecast years (September CPI, May-July earnings) follow
its calendar-year growth.

Scottish Fiscal Commission forecasts come out with the Budget on
3 December 2026. Whether Scottish earnings and prices should follow the
SFC rather than the OBR is decided on the day and stated in docs/METHOD.md;
until then the OBR October 2026 forecast is the overlay.

The overlay also carries current policy the release lacks: decisions made
before the 3 December statement, which are baseline in every run and never
a policy in the dashboard's dropdown (María Juaristi, 1 December 2026).
Their parameter changes (``CURRENT_POLICY``) are merged into
``forecast_parameter_changes``, as the fuel duty steps are; their
modifiers (``current_policy_modifiers``) run after data load, in a part of
their own that ``with_forecast`` adds left of every measure.

``policyengine_uk`` is imported only when a scenario is built, so the
stored values can be read and tested without the engine.
"""

import functools
import json
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from importlib.resources import files

from scottish_budget.measure_templates import switch_change, threshold_change
from scottish_budget.measures.benefit_cap_mitigation import (
    benefit_cap_mitigation,
)

FORECAST_FILE = "obr_october_2026.json"

OBR = "gov.economic_assumptions.yoy_growth.obr."
FUEL_DUTY = "gov.hmrc.fuel_duty.petrol_and_diesel"
# The first RPI rise, on 1 July 2027 as the OBR states it: "on 1 July 2027
# the temporary five pence cut ... will be reversed in full alongside an
# uprating of fuel duty rates ... rising from 52.95 pence per litre to 60.59
# pence per litre" (EFO October 2026, paragraph 3.19, PDF page 73). Budget
# 2026 keeps the cut to that date and defers the planned RPI increase from
# April to it (costings document, "Fuel Duty: Extend the temporary
# 5p-per-litre duty cut and defer the planned RPI increase"). The engine
# carries that timetable (52.95p to 30 June 2027) from policyengine-uk
# 2.174.1, so the path starts on 1 July and the days before it stay the
# engine's. Fuel duty is blended by days across the fiscal year, so a step
# from 1 April taxed 1 April to 30 June 2027 at 60.59p too (#17).
# policyengine-uk's note on the step reads the rise (57.95p to 60.59p,
# +4.56%) as RPI growth in the year to 2027 Q1.
FUEL_DUTY_FIRST_RPI_STEP = ("2027-07-01", 0.6059)
# Later 1 April steps: the previous calendar year's RPI growth on the
# forecast, rounded to the nearest hundredth of a penny, as policyengine-uk's
# calculate_fuel_duty_rates.py writes its own path.
FUEL_DUTY_RPI_YEARS = range(2028, 2033)
PENNY_HUNDREDTH = Decimal("0.0001")

# Current policy the release lacks: decisions made before the 3 December
# statement, so baseline in every run (María Juaristi, 1 December 2026).
# Each entry names when it was decided and its sources. Its parameter
# changes are spelled as the measure templates spell them (a bare year:
# the UK fiscal year from 6 April), so a Thursday measure on the same path
# replaces the same periods when the scenarios are added; a deliberate one
# is listed in tests/test_forecast.py with its reason. docs/METHOD.md
# ("Baseline") lists these items and the ones not modelled.
SCP_CONTRIB = "gov.contrib.scotland.scottish_child_payment"
# The last year the dashboard shows: 2031-32, the last policy year and the
# outlook's last year. Current policy runs to it.
CURRENT_POLICY_LAST_YEAR = 2031
# The under-one total a week is the standard rate plus the premium, kept
# apart here as (standard rate, premium) on this forecast. 2027-28 is a part
# year on the SFC's timing (María, 1 December): half the £10.80 premium
# (£40 less the £29.20 standard rate) over the year
# (``UNDER_ONE_SHARE_OF_2027``). The premium then rises each April by
# September CPI to the nearest 5p, as the standard rate does (the SFC's
# method, its Figure A.13); the SFC costs it in every year to 2030-31, and
# 2031-32 follows by the same method. The engine needs one total, and the
# overlay is read without the engine, so both parts are stored:
# tests/test_engine.py checks each against the forecast, so a change to its
# CPI fails there until both are recomputed.
#
# What a statement can move, and where it goes (docs/RUNBOOK.md):
# - the start date: change ``UNDER_ONE_SHARE_OF_2027`` (1.0 for 1 April
#   2027); the 2027-28 total and the tests follow it;
# - the standard rate: NOT here. The engine pays a child under one this
#   total in place of the standard rate, so a higher standard rate reaches
#   babies only through this path. The measure that raises the rate sets
#   ``under_one`` too, for the same years (``scp_increase`` in reforms.py,
#   listed in tests/test_forecast.py ``DELIBERATE``), so the rise for
#   babies is scored with the measure, not hidden in the baseline.
UNDER_ONE_SHARE_OF_2027 = 0.5
UNDER_ONE_PARTS = {
    "2027": (29.20, round(10.80 * UNDER_ONE_SHARE_OF_2027, 2)),
    "2028": (30.20, 11.15),
    "2029": (30.80, 11.35),
    "2030": (31.50, 11.60),
    "2031": (32.15, 11.85),
}
UNDER_ONE_WEEKLY = {
    year: round(standard + premium, 2)
    for year, (standard, premium) in UNDER_ONE_PARTS.items()
}
CURRENT_POLICY = {
    "scp_under_one_premium": {
        "decided": "Scottish Budget 2026-27 (13 January 2026)",
        "sources": (
            # The premium: £40 a week in total for a child under one.
            "https://www.gov.scot/publications/scottish-budget-2026-2027/pages/7/",
            # Its timing: £3.5m in 2027-28 against about £7m a year after
            # (paras A.64 to A.70), so half a year in 2027-28; its rates to
            # 2030-31 (Figure A.13).
            "https://fiscalcommission.scot/wp-content/uploads/2026/02/Scotlands-Economic-and-Fiscal-Forecasts-January-2026-revised-11-02-2026.pdf",
            # Start date still open: draft regulations sent to SCoSS.
            "https://www.parliament.scot/-/media/files/committees/session-7/social-justice-housing-and-local-government-committee/correspondence/2026/the-scottish-child-payment-amendment-regulations-2027.pdf",
        ),
        # The release has the premium as a contributed reform, off by
        # default, whose ``under_one`` is the total paid for a child under
        # one (``UNDER_ONE_WEEKLY``). Its own later values are the SFC's,
        # on the SFC's inflation, so the overlay sets every year to the
        # last the dashboard shows.
        "parameter_changes": {
            **switch_change(
                f"{SCP_CONTRIB}.in_effect",
                {year: True for year in UNDER_ONE_WEEKLY},
            ),
            **threshold_change(f"{SCP_CONTRIB}.under_one", UNDER_ONE_WEEKLY),
        },
    },
}
# Benefit cap mitigation through Discretionary Housing Payments (existing
# policy; the Scottish Government mitigates the cap as fully as devolved
# powers allow). The release has no DHP variable, so a modifier pays it
# (María, 1 December: up to each family's own rent; the share paid is
# ``CAP_MITIGATION_TAKE_UP``), to families that qualify for a DHP. From
# 2024-25,
# the first year the dashboard shows, when the Scottish Government funded
# £7.8m of benefit cap mitigation (£6.2m in the first tranche):
# https://www.gov.scot/publications/discretionary-housing-payments-in-scotland-1-april-2024-to-31-march-2025/pages/funding-for-2024-25/
# In 2025-26 councils spent £5.4m of £9.5m:
# https://www.gov.scot/publications/discretionary-housing-payments-in-scotland-1-april-2025-to-31-march-2026/pages/funding-for-2025-26/
# The published budget for 2026-27 is £15.5m:
# https://www.gov.scot/publications/discretionary-housing-payments-in-scotland-1-april-2026-to-30-september-2026/pages/funding-for-2026-27/
CAP_MITIGATION_START = 2024
# The share of each eligible family's cap reduction, or of the rent it
# still has to meet if that is lower, that is paid. Full payment was the
# starting point (María, 1 December). On the first data run of the baseline
# (2 December 2026, build b891aa69) the model at full payment paid several
# times what councils spent in 2025-26 (£5.4m of £9.5m). So the share is
# that outturn over the modelled 2025-26 cost, to two places (María's rule,
# 2 December; Vahid Ahmadi's review of #40). Fitted again after the rent
# limit moved to each family's own rent less the Housing Benefit it is paid
# (2 December): the modelled cost, and so the share, did not change. The
# gap has two parts (docs/METHOD.md): the model's cap reductions in Scotland
# are larger than DWP's statistics show, and councils paid less than the
# reductions DWP recorded. The share scales every eligible family's payment;
# it is not a draw. Check it again on a new build, and after a change to
# what the modifier pays (RUNBOOK).
CAP_MITIGATION_TAKE_UP = 0.27


@lru_cache(maxsize=None)
def forecast_record() -> dict:
    """The forecast file as stored: sources, notes and values."""
    return json.loads(
        files("scottish_budget.forecast")
        .joinpath(FORECAST_FILE)
        .read_text(encoding="utf-8")
    )


def _stored_changes() -> dict[str, dict[str, float]]:
    return {
        path: dict(entry["values"])
        for path, entry in forecast_record()["parameter_changes"].items()
    }


def forecast_rpi(year: int) -> float:
    """Calendar-year RPI growth in ``year`` on the forecast."""
    return _stored_changes()[OBR + "rpi"][f"{year}-01-01.{year}-12-31"]


def fuel_duty_rpi_steps() -> tuple:
    """Current law's fuel duty steps from 1 July 2027, ``(date, rate)``:
    the OBR's 60.59p on 1 July 2027 (``FUEL_DUTY_FIRST_RPI_STEP``), then
    the forecast's RPI each 1 April from 2028. The baseline reads them
    through ``forecast_parameter_changes``."""
    rate = Decimal(str(FUEL_DUTY_FIRST_RPI_STEP[1]))
    steps = [FUEL_DUTY_FIRST_RPI_STEP]
    for year in FUEL_DUTY_RPI_YEARS:
        growth = Decimal(str(forecast_rpi(year - 1)))
        rate = (rate * (1 + growth)).quantize(
            PENNY_HUNDREDTH, rounding=ROUND_HALF_UP
        )
        steps.append((f"{year}-04-01", float(rate)))
    return tuple(steps)


def current_policy_parameter_changes() -> dict[str, dict]:
    """``{parameter path: {period: value}}`` of ``CURRENT_POLICY``."""
    changes: dict[str, dict] = {}
    for entry in CURRENT_POLICY.values():
        for path, values in entry["parameter_changes"].items():
            if path in changes:
                raise ValueError(f"{path} is set twice in CURRENT_POLICY")
            changes[path] = dict(values)
    return changes


def forecast_parameter_changes() -> dict[str, dict[str, float]]:
    """``{parameter path: {period: value}}`` for every forecast series,
    and for the current policy the release lacks.

    The stored growth rates, plus current law's fuel duty RPI path on the
    forecast's RPI: policyengine-uk stores that path as values (computed
    from its own RPI forecast), so editing RPI alone would not move it.
    Each step is keyed from the day it takes effect to the next 31 March;
    before the first (1 July 2027) the engine's own rates stand. Then the
    parameter changes of ``CURRENT_POLICY``.
    """
    changes = _stored_changes()
    changes[FUEL_DUTY] = {
        f"{day}.{int(day[:4]) + 1}-03-31": rate
        for day, rate in fuel_duty_rpi_steps()
    }
    current_policy = current_policy_parameter_changes()
    overlap = set(changes) & set(current_policy)
    if overlap:
        raise ValueError(f"CURRENT_POLICY sets forecast paths: {overlap}")
    changes.update(current_policy)
    return changes


def forecast_scenario():
    """The forecast on its own: a scenario applied before data load."""
    from policyengine_uk.utils.scenario import Scenario

    return Scenario(
        parameter_changes=forecast_parameter_changes(),
        applied_before_data_load=True,
    )


@lru_cache(maxsize=None)
def forecast_parameters():
    """The processed parameter tree on the forecast, with the current
    policy's parameter changes, for code that reads current law's values
    to write a measure (in place of ``policyengine_uk.system.system``,
    which holds the engine's own forecast: October 2026 on policyengine-uk
    2.179.2, without this file's values where the two differ, and without
    ``CURRENT_POLICY``)."""
    from policyengine_uk import Simulation

    situation = {
        "people": {"p": {}},
        "benunits": {"b": {"members": ["p"]}},
        "households": {"h": {"members": ["p"]}},
    }
    return Simulation(
        situation=situation, scenario=forecast_scenario()
    ).tax_benefit_system.parameters


def current_policy_modifiers() -> tuple:
    """The modifiers for current policy the release lacks, in the order
    they run: benefit cap mitigation for families that can get a DHP, up
    to the rent, at ``CAP_MITIGATION_TAKE_UP``, from 2024-25
    (``CAP_MITIGATION_START``). Read whole by ``forecast_fingerprint``."""
    return (
        functools.partial(
            benefit_cap_mitigation,
            take_up=CAP_MITIGATION_TAKE_UP,
            start_year=CAP_MITIGATION_START,
            limit_to_rent=True,
        ),
    )


def current_policy_scenario():
    """The current-policy modifiers as one scenario of default timing:
    they replace formulas, so they run after data load."""
    from policyengine_uk.utils.scenario import Scenario

    scenario = None
    for modifier in current_policy_modifiers():
        part = Scenario(simulation_modifier=modifier)
        scenario = part if scenario is None else scenario + part
    return scenario


def baseline_scenario():
    """Current law on the forecast: the forecast with the current policy's
    parameter changes, applied before data load, then its modifiers."""
    base = forecast_scenario()
    current_policy = current_policy_scenario()
    return base if current_policy is None else base + current_policy


def with_forecast(scenario=None):
    """``scenario`` on the forecast: what every simulation is built with.

    None (current law) becomes the baseline: the forecast with the current
    policy the release lacks (``baseline_scenario``). Otherwise the
    baseline plus the scenario: its parameter changes are merged with the
    scenario's taking precedence, all applied before data load, and each
    part's modifier runs at its own time (``Scenario.__add__``), the
    current-policy modifiers first, so a measure's modifier on the same
    variable adds to theirs.
    """
    if scenario is None:
        return baseline_scenario()
    return baseline_scenario() + scenario
