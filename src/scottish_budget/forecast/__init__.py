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

``policyengine_uk`` is imported only when a scenario is built, so the
stored values can be read and tested without the engine.
"""

import json
from decimal import ROUND_HALF_UP, Decimal
from functools import lru_cache
from importlib.resources import files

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


def forecast_parameter_changes() -> dict[str, dict[str, float]]:
    """``{parameter path: {period: value}}`` for every forecast series.

    The stored growth rates, plus current law's fuel duty RPI path on the
    forecast's RPI: policyengine-uk stores that path as values (computed
    from its own RPI forecast), so editing RPI alone would not move it.
    Each step is keyed from the day it takes effect to the next 31 March;
    before the first (1 July 2027) the engine's own rates stand.
    """
    changes = _stored_changes()
    changes[FUEL_DUTY] = {
        f"{day}.{int(day[:4]) + 1}-03-31": rate
        for day, rate in fuel_duty_rpi_steps()
    }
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
    """The processed parameter tree on the forecast, for code that reads
    current law's values to write a measure (in place of
    ``policyengine_uk.system.system``, which holds the engine's own
    forecast: October 2026 on policyengine-uk 2.179.2, without this
    file's values where the two differ)."""
    from policyengine_uk import Simulation

    situation = {
        "people": {"p": {}},
        "benunits": {"b": {"members": ["p"]}},
        "households": {"h": {"members": ["p"]}},
    }
    return Simulation(
        situation=situation, scenario=forecast_scenario()
    ).tax_benefit_system.parameters


def with_forecast(scenario=None):
    """``scenario`` on the forecast: what every simulation is built with.

    None (current law) becomes the forecast alone. Otherwise the forecast
    plus the scenario: its parameter changes are merged with the
    scenario's taking precedence, all applied before data load, and the
    scenario's modifier runs at its own time (``Scenario.__add__``).
    """
    if scenario is None:
        return forecast_scenario()
    return forecast_scenario() + scenario
