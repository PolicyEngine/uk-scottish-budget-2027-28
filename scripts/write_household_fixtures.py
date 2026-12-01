#!/usr/bin/env python3
"""Write each example household and its rest-of-UK twin as JSON.

The files are the situations G2's hand checks start from, so a checker can
run one in the PolicyEngine API or a notebook without this package. They
are generated from ``household.presets``; tests/test_household.py fails if
they drift.
"""

import json
from pathlib import Path

from scottish_budget.household import (
    not_claimed,
    presets,
    rest_of_uk_twin,
    situation_for,
)

COUNCIL_TAX_BASIS = (
    "Scotland's average Band D for 2026-27 times the band's statutory ratio, "
    "less the 25% single person discount where one adult lives there, "
    "before Council Tax Reduction; grown to the year by Scotland's council tax "
    "receipts growth net of household growth, read from each side's "
    "parameters (policyengine-uk's uprate_council_tax rule)"
)

OUT = (
    Path(__file__).resolve().parents[1] / "data_inputs" / "household_fixtures"
)


def fixtures() -> dict[str, dict]:
    out = {}
    for key, preset in presets().items():
        # situation_for applies the preset's take-up flag, so a preset
        # marked as not claiming exports (with its twin) as not claiming.
        situation = situation_for(preset)
        out[key] = {
            "label": preset["label"],
            "year": preset["year"],
            "claims": preset.get("claims", True),
            "not_claiming": list(not_claimed(preset)),
            "situation": situation,
            "rest_of_uk_twin": rest_of_uk_twin(situation, preset["year"]),
            # Not in the situation: the calculation grows this bill to the
            # year for each side (household.calculate, council_tax_bill)
            "council_tax": {
                "bill_2026_27": preset["council_tax"],
                "basis": COUNCIL_TAX_BASIS,
            },
        }
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for key, body in fixtures().items():
        (OUT / f"{key}.json").write_text(json.dumps(body, indent=2) + "\n")


if __name__ == "__main__":
    main()
