"""Who gets the £100 energy payment in Scotland: three example households.

policyengine-uk 2.179.2, fiscal year 2026-27 (the payment is expected in
early 2027). The model pays the UK Household Energy Payment in England only,
so the Scottish payment is the announced rule applied to model outputs:
£100 if the home is in Bands A to D, or in Bands E to H with a Council Tax
Reduction award (council_tax_reduction > 0).

Run: uv run --no-project --with "policyengine[uk]==6.22.0" python -I analysis/energy-payment/households.py
"""

import json
from importlib.metadata import version
from pathlib import Path

from policyengine_uk import Simulation

YEAR = 2026
BAND_D = 1653.44  # Scotland's average Band D 2026-27 (gov.scot council tax datasets)
RATIO = {
    "A": 240 / 360,
    "B": 280 / 360,
    "C": 320 / 360,
    "D": 1,
    "E": 473 / 360,
    "F": 585 / 360,
    "G": 705 / 360,
    "H": 882 / 360,
}
STATE_PENSION = None


def bill(band, adults):
    return round(BAND_D * RATIO[band] * (0.75 if adults == 1 else 1), 2)


def situation(adults, band, region, rent=None):
    people = {
        f"p{i}": {k: {YEAR: v} for k, v in a.items()}
        for i, a in enumerate(adults)
    }
    hh = {
        "members": list(people),
        "region": {YEAR: region},
        "council_tax_band": {YEAR: band},
        "council_tax": {YEAR: bill(band, len(adults))},
    }
    if rent is not None:
        hh["rent"] = {YEAR: rent}
    bu = {
        "members": list(people),
        "would_claim_council_tax_reduction": {YEAR: True},
        "would_claim_pc": {YEAR: True},
        "would_claim_uc": {YEAR: True},
    }
    return {"people": people, "benunits": {"b": bu}, "households": {"h": hh}}


def run(name, adults, band, rent=None):
    out = {
        "example": name,
        "band": band,
        "council_tax_bill": bill(band, len(adults)),
    }
    for region, key in (
        ("SCOTLAND", "scotland"),
        ("NORTH_WEST", "england_twin"),
    ):
        sim = Simulation(situation=situation(adults, band, region, rent))

        def calc(v, sim=sim):
            return float(sim.calculate(v, YEAR).sum())

        ctr = calc("council_tax_reduction")
        uk_payment = calc("household_energy_payment")
        r = {
            "council_tax_reduction": round(ctr, 2),
            "pension_credit": round(calc("pension_credit"), 2),
            "universal_credit": round(calc("universal_credit"), 2),
            "state_pension": round(calc("state_pension"), 2),
            "model_household_energy_payment": uk_payment,
        }
        if region == "SCOTLAND":
            in_ad = band in "ABCD"
            r["rule_bands_a_to_d"] = in_ad
            r["rule_ctr_in_e_to_h"] = (not in_ad) and ctr > 0
            r["scottish_payment_by_rule"] = 100 if (in_ad or ctr > 0) else 0
            r["uk_design_payment"] = 100 if in_ad else 0
        out[key] = r
    return out


sp_sim = Simulation(situation=situation([{"age": 72}], "F", "SCOTLAND"))
FULL_NSP = (
    float(
        sp_sim.tax_benefit_system.parameters.gov.dwp.state_pension.new_state_pension.amount(
            f"{YEAR}-06-01"
        )
    )
    * 52
)
results = {
    "engine": version("policyengine-uk"),
    "year": YEAR,
    "full_new_state_pension": round(FULL_NSP, 2),
    "households": [
        run(
            "Band C renter: single employee, 30, £28,000, rent £650 a month",
            [{"age": 30, "employment_income": 28_000}],
            "C",
            rent=7_800,
        ),
        run(
            "Band F pensioner: single, 72, full new State Pension and £2,000 private pension",
            [
                {
                    "age": 72,
                    "state_pension": round(FULL_NSP, 2),
                    "private_pension_income": 2_000,
                }
            ],
            "F",
        ),
        run(
            "Band F couple: two employees, 45, £45,000 and £30,000",
            [
                {"age": 45, "employment_income": 45_000},
                {"age": 45, "employment_income": 30_000},
            ],
            "F",
        ),
    ],
}
print(json.dumps(results, indent=2))
(Path(__file__).parent / "households.json").write_text(
    json.dumps(results, indent=2) + "\n"
)
