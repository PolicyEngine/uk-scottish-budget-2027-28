"""The post's household figures: a single adult aged 40 with earnings only
in Scotland (the dashboard's single earner) and the same person taxed on the
rest-of-UK schedule.

    uv run --extra model python analysis/income-tax-2027/households.py

Engine only: it builds each person by hand and reads no survey data, so the
figures depend on policyengine-uk (the version the bundle pins, checked
before anything runs) and not on the Microcosm build. ``--bundle``,
``--build`` and ``--sha256`` work as in ``run.py``. It writes
``households.json`` beside this file.
"""

import argparse
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(HERE))

from run import ALLOWANCE, ANNOUNCED, RAISED, _thresholds  # noqa: E402

# The starter and basic limits of 2026-27 (band tops of £16,537 and
# £29,526), for the freeze the Budget did not make.
LIMITS_2026 = {1: 16_537 - ALLOWANCE, 2: 29_526 - ALLOWANCE}
THRESHOLDS = (12_570, 16_537, 16_676, 29_526, 30_117, 43_662, 44_746)
THRESHOLDS += (50_270, 75_000, 77_177, 100_000, 125_140, 129_503)
# The post's points: every £1,000, each threshold and the break-even.
GRID = sorted({0, *range(13_000, 150_001, 1_000), *THRESHOLDS, 34_223})
FINE = list(range(30_000, 40_001))  # every £1, for the break-even
# Where a marginal rate changes on either schedule in 2027-28, and the last
# £100 of the axis. The rate from each point is measured over the next £100.
RATE_FROM = (0, 12_570, 16_676, 30_117, 43_662, 50_270, 75_000, 100_000)
RATE_FROM += (125_140, 149_900)
RATE_STEP = 100


def situation(incomes, year):
    """Each income twice: taxed in Scotland, then on the rest-of-UK
    schedule."""
    people, benunits, households = {}, {}, {}
    for scottish in (True, False):
        for income in incomes:
            name = f"p{len(people)}"
            people[name] = {
                "age": {year: 40},
                "employment_income": {year: income},
                "pays_scottish_income_tax": {year: scottish},
            }
            benunits[f"b{name}"] = {"members": [name]}
            households[f"h{name}"] = {
                "members": [name],
                "region": {year: "SCOTLAND"},
            }
    return {"people": people, "benunits": benunits, "households": households}


def taxes(incomes, year, changes=None):
    """Income tax and employee National Insurance by income: Scotland and
    the rest-of-UK twin."""
    from policyengine_uk import Simulation
    from policyengine_uk.utils.scenario import Scenario

    from scottish_budget.household import household_scenario

    scenario = Scenario(parameter_changes=changes) if changes else None
    sim = Simulation(
        situation=situation(incomes, str(year)),
        scenario=household_scenario(scenario),
    )
    n = len(incomes)
    tax = np.asarray(sim.calculate("income_tax", year), float)
    ni = np.asarray(sim.calculate("ni_employee", year), float)
    return {
        "scotland": tax[:n],
        "rest_of_uk": tax[n:],
        "ni": ni[:n],
        "ni_rest_of_uk": ni[n:],
    }


def break_even(year, changes=None):
    """The first whole pound of earnings at which income tax in Scotland is
    above the rest-of-UK twin's, and the largest saving below it."""
    found = taxes(FINE, year, changes)
    gap = found["scotland"] - found["rest_of_uk"]
    wide = taxes(GRID, year, changes)
    saving = float((wide["rest_of_uk"] - wide["scotland"]).max())
    return {
        "first_pound_with_more_tax_in_scotland": FINE[int(np.argmax(gap > 0))],
        "largest_saving_gbp": round(saving, 2),
    }


def marginal_rates(year, changes):
    """The income tax rate on the next £100 of earnings from each point in
    ``RATE_FROM``, per cent, in Scotland and on the rest-of-UK schedule."""
    low = taxes(list(RATE_FROM), year, changes)
    high = taxes([x + RATE_STEP for x in RATE_FROM], year, changes)
    return [
        {
            "from": x,
            "scotland": round(
                float(high["scotland"][i] - low["scotland"][i]), 2
            ),
            "rest_of_uk": round(
                float(high["rest_of_uk"][i] - low["rest_of_uk"][i]), 2
            ),
        }
        for i, x in enumerate(RATE_FROM)
    ]


def main():
    from bundle import provenance, use_bundle

    from scottish_budget.engine import check_engine, deepen_recursion_limit

    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--bundle")
    parser.add_argument("--build")
    parser.add_argument("--sha256")
    parser.add_argument("--out", default=str(HERE / "households.json"))
    args = parser.parse_args()
    build = use_bundle(args.bundle, args.build, args.sha256)
    check_engine()
    deepen_recursion_limit()

    announced = _thresholds(ANNOUNCED)
    budget = taxes(GRID, 2027, announced)
    # Current law: the model's baseline, which raises the starter and basic
    # limits by CPI (the dashboard's "current law" line).
    current = taxes(GRID, 2027)
    assert np.allclose(current["rest_of_uk"], budget["rest_of_uk"])
    raised = taxes(GRID, 2027, _thresholds({**ANNOUNCED, **RAISED}))
    held = taxes(GRID, 2027, _thresholds(LIMITS_2026))
    assert np.allclose(budget["ni"], budget["ni_rest_of_uk"])
    assert np.allclose(budget["rest_of_uk"], raised["rest_of_uk"])
    rows = [
        {
            "gross": gross,
            "income_tax_scotland": round(float(budget["scotland"][i]), 2),
            "income_tax_scotland_current_law": round(
                float(current["scotland"][i]), 2
            ),
            "income_tax_rest_of_uk": round(float(budget["rest_of_uk"][i]), 2),
            "employee_ni": round(float(budget["ni"][i]), 2),
            "extra_from_upper_threshold_freeze": round(
                float(budget["scotland"][i] - raised["scotland"][i]), 2
            ),
            "extra_if_starter_and_basic_frozen": round(
                float(held["scotland"][i] - budget["scotland"][i]), 2
            ),
        }
        for i, gross in enumerate(GRID)
    ]
    out = {
        "household": "single adult aged 40, employment income only",
        "year": "2027-28",
        "thresholds": {
            "announced_band_tops": [16_676, 30_117, 43_662, 75_000, 125_140],
            "upper_raised_3_5_percent": [44_746, 77_177, 129_503],
        },
        "break_even": {
            "2026-27": break_even(2026),
            "2027-28": break_even(2027, announced),
        },
        "largest_difference_current_law_gbp": round(
            float(np.abs(current["scotland"] - budget["scotland"]).max()), 2
        ),
        "marginal_rates_per_cent": marginal_rates(2027, announced),
        "rows": rows,
        "provenance": {
            k: v
            for k, v in provenance(build).items()
            if k in ("policyengine_version", "model_version")
        },
    }
    Path(args.out).write_text(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    main()
