"""Scottish income tax in 2027-28 against the rest-of-UK schedule, and the
freeze of the higher, advanced and top rate thresholds.

Run from the repository root, in the repository's environment (certified
bundle: policyengine 6.20.3, policyengine-uk 2.179.2, Microcosm build
b891aa69), with HUGGING_FACE_TOKEN set:

    uv run --extra model python analysis/income-tax-2027/run.py [dataset.h5]

It builds six simulations, one at a time, with the dashboard's own engine
(``scottish_budget.engine.build_microsimulation``: the certified data on the
October 2026 forecast), keeps each one's person arrays in ``.cache/`` (never
committed) and writes ``results.json`` beside this file. It reads ``src/``
and changes nothing in it.
"""

import functools
import gc
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "src"))

CACHE = ROOT / ".cache" / "income-tax-2027"
SCOT = "gov.hmrc.income_tax.rates.scotland.rates"
ALLOWANCE = 12_570
YEARS = (2026, 2027)

# Scottish Budget 2027-28, Table 2.01: band tops of £16,676 and £30,117.
ANNOUNCED = {1: 16_676 - ALLOWANCE, 2: 30_117 - ALLOWANCE}
# Upper thresholds raised by 3.5% (£44,746, £77,177, £129,503). The top
# rate threshold is on taxable income with no allowance left.
RAISED = {3: 44_746 - ALLOWANCE, 4: 77_177 - ALLOWANCE, 5: 129_503}
FROZEN = {3: 43_662 - ALLOWANCE, 4: 75_000 - ALLOWANCE, 5: 125_140}
PROPERTY_ADD_ON = 0.06  # 25/26/27/48/51/54% on property income
PERSON = (
    "income_tax",
    "earned_taxable_income",
    "non_savings_income_after_allowances",
    "gift_aid_grossed_up",
    "total_income",
    "adjusted_net_income",
    "employment_income",
    "taxable_property_income_after_allowances",
    "property_income_tax",
)


def _thresholds(values):
    return {
        f"{SCOT}[{i}].threshold": {"2027": float(v)} for i, v in values.items()
    }


def _rest_of_uk(sim):
    count = sim.populations["person"].count
    for year in YEARS:
        sim.set_input(
            "pays_scottish_income_tax", year, np.zeros(count, dtype=bool)
        )
    return sim


def scenarios():
    from policyengine_uk.utils.scenario import Scenario

    from scottish_budget.measures.scottish_property_rates import (
        scottish_property_rates,
    )

    prop = functools.partial(scottish_property_rates, add_on=PROPERTY_ADD_ON)
    return {
        "current_law": None,
        "rest_of_uk": Scenario(simulation_modifier=_rest_of_uk),
        "announced": Scenario(
            parameter_changes=_thresholds(ANNOUNCED), simulation_modifier=prop
        ),
        "announced_main_rates_only": Scenario(
            parameter_changes=_thresholds(ANNOUNCED)
        ),
        "upper_raised": Scenario(
            parameter_changes=_thresholds({**ANNOUNCED, **RAISED}),
            simulation_modifier=prop,
        ),
        "higher_raised": Scenario(
            parameter_changes=_thresholds({**ANNOUNCED, 3: RAISED[3]}),
            simulation_modifier=prop,
        ),
    }


def simulate(name, scenario, dataset_path):
    from scottish_budget.engine import (
        build_microsimulation,
        survey_household_ids,
    )

    target = CACHE / f"{name}.npz"
    if target.exists():
        return
    sim = build_microsimulation(dataset_path, scenario)
    out = {}
    scale = sim.tax_benefit_system.parameters.gov.hmrc.income_tax.rates
    for year in YEARS:
        at = f"{year}-06-01"
        out[f"scot_thresholds_{year}"] = np.array(
            [b.threshold(at) for b in scale.scotland.rates.brackets]
        )
        out[f"scot_rates_{year}"] = np.array(
            [b.rate(at) for b in scale.scotland.rates.brackets]
        )
        out[f"ruk_thresholds_{year}"] = np.array(
            [b.threshold(at) for b in scale.uk.brackets]
        )
        out[f"property_rates_{year}"] = np.array(
            [
                scale.property.basic(at),
                scale.property.higher(at),
                scale.property.additional(at),
            ]
        )
        for variable in PERSON:
            out[f"{variable}_{year}"] = np.asarray(
                sim.calculate(variable, year, map_to="person").values, float
            )
        out[f"pays_scottish_{year}"] = np.asarray(
            sim.calculate("pays_scottish_income_tax", year).values, bool
        )
        if name == "current_law":
            out[f"weight_{year}"] = np.asarray(
                sim.calculate("person_weight", year, map_to="person").values,
                float,
            )
            out[f"scotland_{year}"] = (
                sim.calculate("country", year, map_to="person").values
                == "SCOTLAND"
            )
            out[f"source_{year}"] = survey_household_ids(
                sim, year, map_to="person"
            )
            out[f"age_{year}"] = np.asarray(
                sim.calculate("age", year, map_to="person").values, float
            )
    if name == "current_law":
        bundle = dict(getattr(sim, "policyengine_bundle", {}) or {})
        keys = (
            "policyengine_version",
            "model_version",
            "certified_data_build_id",
            "certified_data_artifact_sha256",
            "runtime_dataset",
        )
        (CACHE / "provenance.json").write_text(
            json.dumps({k: bundle.get(k) for k in keys}, default=str)
        )
    np.savez_compressed(target, **out)
    del sim
    gc.collect()


def main():
    dataset_path = sys.argv[1] if len(sys.argv) > 1 else None
    CACHE.mkdir(parents=True, exist_ok=True)
    for name, scenario in scenarios().items():
        simulate(name, scenario, dataset_path)
        print("done", name, flush=True)
    from summarise import summarise

    summarise(CACHE, HERE / "results.json")


if __name__ == "__main__":
    main()
