"""Scottish Child Payment of £40 a week for children under one: example
families in Scotland, 2027-28.

Run from the repository root:

    uv run --no-project --with 'policyengine[uk]==6.22.0' --with h5py \
        python -I analysis/scp-under-one/households.py

Household simulations with the repository's household code
(``scottish_budget.household``: policyengine-uk 2.179.2 on the forecast
overlay). No survey data is read. Each family is run three ways:

- ``standard``: the baby is paid the standard rate, £29.20 a week, all year;
- ``budget_2027_28``: £29.20 for 26 weeks and £40 for 26 (October 2027 to
  March 2028), entered as the year's average of £34.60 a week;
- ``full_year``: £40 a week for 52 weeks.

The model treats the baby as under one for the whole year. Writes the
``households`` part of ``analysis/scp-under-one/results.json``.
"""

import json
import sys
from importlib import metadata
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))

from scottish_budget.household import _adult, _child, _simulation, _situation
from scottish_budget.measure_templates import switch_change, threshold_change
from scottish_budget.models import Reform

Y = 2027
y = str(Y)
STANDARD, UNDER_ONE, WEEKS, WEEKS_2027_28 = 29.20, 40.00, 52, 26
SCP = "gov.social_security_scotland.scottish_child_payment"
CONTRIB = "gov.contrib.scotland.scottish_child_payment"
HERE = Path(__file__).resolve().parent
VARS = [
    "scottish_child_payment",
    "universal_credit",
    "child_benefit",
    "council_tax_reduction",
    "household_net_income",
]


def under_one(weekly, name):
    return Reform(
        id=name,
        name=name,
        parameter_changes={
            **threshold_change(f"{SCP}.amount", {y: STANDARD}),
            **switch_change(f"{CONTRIB}.in_effect", {y: True}),
            **threshold_change(f"{CONTRIB}.under_one", {y: weekly}),
        },
    )


PART_YEAR_AVERAGE = round(
    STANDARD + (UNDER_ONE - STANDARD) * WEEKS_2027_28 / WEEKS, 2
)
RUNS = {
    "standard": under_one(STANDARD, "standard"),
    "budget_2027_28": under_one(PART_YEAR_AVERAGE, "budget_2027_28"),
    "full_year": under_one(UNDER_ONE, "full_year"),
}


def lone_parent(earnings=10_000):
    return _situation(
        {
            "parent": _adult(24, y, employment_income=earnings),
            "baby": _child(0, y),
        },
        ["parent"],
        ["baby"],
        y,
        rent=6_600,
        band="A",
    )


def couple(earnings=18_000):
    return _situation(
        {
            "adult_1": _adult(34, y, employment_income=earnings),
            "adult_2": _adult(32, y),
            "baby": _child(0, y),
            "child": _child(4, y),
        },
        ["adult_1", "adult_2"],
        ["baby", "child"],
        y,
        rent=7_800,
        band="B",
    )


def run(situation, reform):
    sim = _simulation(situation, [Y], [reform])
    return {v: round(float(sim.calculate(v, Y).sum()), 2) for v in VARS}


def three(situation):
    out = {name: run(situation, reform) for name, reform in RUNS.items()}
    base = out["standard"]
    for name in ("budget_2027_28", "full_year"):
        out[name]["gain_net_income"] = round(
            out[name]["household_net_income"] - base["household_net_income"], 2
        )
        out[name]["gain_scp"] = round(
            out[name]["scottish_child_payment"]
            - base["scottish_child_payment"],
            2,
        )
        # Nothing else changes with the payment.
        assert abs(out[name]["gain_net_income"] - out[name]["gain_scp"]) < 0.01
    return out


def last_earnings_with_uc(family, lo, hi, step=100):
    """The highest earnings (to ``step``) at which Universal Credit is paid."""
    while hi - lo > step:
        mid = (lo + hi) // (2 * step) * step
        if run(family(mid), RUNS["standard"])["universal_credit"] > 0:
            lo = mid
        else:
            hi = mid
    return lo, hi


def main():
    print("policyengine-uk", metadata.version("policyengine-uk"))
    out = {
        "versions": {
            "policyengine": metadata.version("policyengine"),
            "policyengine_uk": metadata.version("policyengine-uk"),
        },
        "part_year_average_weekly": PART_YEAR_AVERAGE,
        "families": {
            "lone_parent_baby_10k": three(lone_parent()),
            "couple_baby_and_4_18k": three(couple()),
        },
    }
    lo, hi = last_earnings_with_uc(couple, 30_000, 150_000)
    out["cliff_edge_couple"] = {
        "last_earnings_with_uc": lo,
        "first_earnings_without": hi,
        "at_last": three(couple(lo)),
        "at_first_without": three(couple(hi)),
    }
    edge = out["cliff_edge_couple"]
    edge["fall_in_net_income"] = {
        name: round(
            edge["at_last"][name]["household_net_income"]
            - edge["at_first_without"][name]["household_net_income"],
            2,
        )
        for name in RUNS
    }
    print(json.dumps(out, indent=2))
    path = HERE / "results.json"
    existing = json.loads(path.read_text()) if path.exists() else {}
    existing["households"] = out
    path.write_text(json.dumps(existing, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
