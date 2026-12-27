"""Scottish income tax rates on property income, 2027-28: example landlords.

Run from the repository root:

    uv run --extra model python analysis/property-income-households/households.py

Household simulations with the repository's household code
(``scottish_budget.household``: policyengine-uk 2.179.2, certified in
policyengine 6.22.0, on the forecast overlay). No survey data is read, and
there is no population figure here.

Each landlord is a single adult, run four ways:

- ``main_rates``: Scottish taxpayer, property income taxed at the main
  Scottish rates (19/20/21/42/45/48%), as it would be with no separate
  Scottish property rates;
- ``budget_rates``: Scottish taxpayer, six points more on taxable property
  income (25/26/27/48/51/54%), the Scottish Budget 2027-28, Table 2.01;
- ``england``: the same person on the rest-of-UK schedule, with property
  rates of 24/44/49% from April 2027;
- ``no_rent``: the same Scottish taxpayer without the rental profit.

Both Scottish runs use the band limits the Budget announced (£16,676 and
£30,117). Writes ``analysis/property-income-households/results.json``.
"""

import functools
import json
from importlib import metadata
from pathlib import Path

from scottish_budget import household as H
from scottish_budget.measure_templates import threshold_change
from scottish_budget.measures.scottish_property_rates import (
    scottish_property_rates,
)
from scottish_budget.models import Reform

Y = 2027
ALLOWANCE = 12_570
ADD_ON = 0.06
SCOT = "gov.hmrc.income_tax.rates.scotland.rates"
# Scottish Budget 2027-28, Table 2.01: band tops of £16,676 and £30,117.
ANNOUNCED = {1: 16_676 - ALLOWANCE, 2: 30_117 - ALLOWANCE}
HERE = Path(__file__).resolve().parent
SP = round(H.state_pension_amount(Y), 2)
CASES = [
    ("emp30_rent10", 45, {"employment_income": 30_000}, 10_000),
    ("emp45_rent5", 45, {"employment_income": 45_000}, 5_000),
    ("emp50_rent15", 45, {"employment_income": 50_000}, 15_000),
    ("emp90_rent10", 45, {"employment_income": 90_000}, 10_000),
    ("emp130_rent20", 45, {"employment_income": 130_000}, 20_000),
    ("retired_rent25", 70, {"state_pension": SP}, 25_000),
    ("rent_only_20", 45, {}, 20_000),
]
VARS = [
    "income_tax",
    "property_income_tax",
    "taxable_property_income_after_allowances",
    "household_net_income",
]

thresholds = {}
for index, value in ANNOUNCED.items():
    thresholds.update(
        threshold_change(f"{SCOT}[{index}].threshold", {str(Y): value})
    )
LIMITS = Reform(id="limits", name="limits", parameter_changes=thresholds)
BUDGET = Reform(
    id="property_6p",
    name="property_6p",
    simulation_modifier=functools.partial(
        scottish_property_rates, add_on=ADD_ON, start_year=Y
    ),
)


def situation(age, incomes):
    return H._situation({"you": H._adult(age, Y, **incomes)}, ["you"], [], Y)


def run(sit, reforms):
    sim = H._simulation(sit, [Y], reforms)
    return {v: round(float(sim.calculate(v, Y).sum()), 2) for v in VARS}


def main():
    out = {
        "versions": {
            "policyengine": metadata.version("policyengine"),
            "policyengine_uk": metadata.version("policyengine-uk"),
        },
        "year": "2027-28",
        "add_on": ADD_ON,
        "state_pension": SP,
        "landlords": {},
    }
    for name, age, incomes, rent in CASES:
        with_rent = situation(age, {**incomes, "property_income": rent})
        runs = {
            "main_rates": run(with_rent, [LIMITS]),
            "budget_rates": run(with_rent, [LIMITS, BUDGET]),
            "england": run(H.rest_of_uk_twin(with_rent, Y), [LIMITS]),
            "no_rent": run(situation(age, incomes), [LIMITS]),
        }
        taxable = runs["main_rates"][
            "taxable_property_income_after_allowances"
        ]
        tax = {k: runs[k]["property_income_tax"] for k in runs}
        # The Budget's rates add six points on taxable property income and
        # change nothing else.
        assert (
            abs(tax["budget_rates"] - tax["main_rates"] - ADD_ON * taxable)
            < 0.01
        )
        assert (
            abs(
                (
                    runs["budget_rates"]["income_tax"]
                    - runs["main_rates"]["income_tax"]
                )
                - ADD_ON * taxable
            )
            < 0.01
        )
        assert tax["no_rent"] == 0
        out["landlords"][name] = {
            "age": age,
            "other_income": incomes,
            "rental_profit": rent,
            "taxable_rental_profit": taxable,
            "tax_on_rental_profit": {
                k: tax[k] for k in ("main_rates", "budget_rates", "england")
            },
            "rise_from_budget_rates": round(
                tax["budget_rates"] - tax["main_rates"], 2
            ),
            "budget_rates_less_england": round(
                tax["budget_rates"] - tax["england"], 2
            ),
            "main_rates_less_england": round(
                tax["main_rates"] - tax["england"], 2
            ),
            "runs": runs,
        }
        print(name, out["landlords"][name]["tax_on_rental_profit"])
    path = HERE / "results.json"
    path.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
    print("wrote", path)


if __name__ == "__main__":
    main()
