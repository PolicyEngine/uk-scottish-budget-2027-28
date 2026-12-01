"""Scottish council tax growth in the forecast overlay, on the pinned release.

2025 and 2026 (2025-26 and 2026-27) are the published average Band D rises;
from 2027 the OBR's receipts line stands. policyengine-uk grows each bill
by (1 + g) / (1 + w), with w the household weight growth of the same year
(``uprate_council_tax``), so the overlay stores g = (1 + b)(1 + w) - 1 for a
Band D rise b. w differs by release, so these run on the installed engine.
Household situations and hand-built tables only, no microdata.
"""

from types import SimpleNamespace

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

import pandas as pd  # noqa: E402

from scottish_budget.forecast import (  # noqa: E402
    forecast_parameter_changes,
    forecast_parameters,
)
from scottish_budget.measures.council_tax_freeze import (  # noqa: E402
    GROWTH,
    WEIGHT_GROWTH,
    calendar_key,
    growth_for_cash_change,
)

PATH = GROWTH.format(country="scotland")
# Scotland's average Band D (£, excluding water and sewerage), cell values
# to the penny: Scottish Government, council tax datasets, "Band D council
# tax 1996-97 to 2026-27: data" (file dated 26 March 2026), read
# 1 December 2026. https://www.gov.scot/publications/council-tax-datasets/
BAND_D = {2024: 1418.11, 2025: 1543.30, 2026: 1653.44}
OUTTURN_YEARS = (2025, 2026)
# OBR EFO October 2026, expenditure detailed forecast tables, Table 5.1.
OBR_SCOTLAND = 0.0386


def _band_d_rise(year):
    return BAND_D[year] / BAND_D[year - 1] - 1


def test_outturn_years_hold_the_band_d_rise_net_of_weight_growth():
    from policyengine_uk.data.economic_assumptions import (
        household_weight_growth_path,
    )
    from policyengine_uk.system import system

    # The conversion holds only while weights grow by this series.
    assert household_weight_growth_path() == WEIGHT_GROWTH
    stored = forecast_parameter_changes()[PATH]
    for year in OUTTURN_YEARS:
        w = float(system.parameters.get_child(WEIGHT_GROWTH)(f"{year}-01-01"))
        expected = round(growth_for_cash_change(_band_d_rise(year), w), 6)
        assert stored[calendar_key(year)] == expected, year


def test_the_obr_line_stands_from_2027():
    stored = forecast_parameter_changes()[PATH]
    later = {k: v for k, v in stored.items() if k >= calendar_key(2027)}
    assert later == {calendar_key(y): OBR_SCOTLAND for y in range(2027, 2032)}


def test_a_scottish_bill_follows_band_d_through_the_engine_uprating():
    """The engine's own uprating on the overlay's parameters takes a
    Scottish bill at the 2024-25 Band D to each later year's, to the penny."""
    from policyengine_uk.data.economic_assumptions import uprate_council_tax

    parameters = forecast_parameters()
    bill = BAND_D[2024]
    for year in OUTTURN_YEARS:
        previous = SimpleNamespace(
            household=pd.DataFrame(
                {"household_id": [1], "council_tax": [bill]}
            ),
            person=pd.DataFrame(),
        )
        current = SimpleNamespace(
            time_period=str(year),
            household=pd.DataFrame(
                {
                    "household_id": [1],
                    "region": ["SCOTLAND"],
                    "council_tax": [0.0],
                }
            ),
            person=pd.DataFrame(),
        )
        uprate_council_tax(current, previous, parameters)
        bill = float(current.household["council_tax"].iloc[0])
        assert round(bill, 2) == BAND_D[year], (year, bill)
