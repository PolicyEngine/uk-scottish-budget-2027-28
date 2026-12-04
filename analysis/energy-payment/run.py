"""The £100 energy payment in Scotland, 2026-27: PolicyEngine population estimate.

policyengine 6.22.0 (policyengine-uk 2.179.2), certified dataset, through
pe.uk.managed_microsimulation(). The model pays the UK Household Energy
Payment in England only, so Scotland's payment runs as a PolicyEngine
scenario: a second simulation whose ``ebr_council_tax_rebate`` (the council
tax rebate the model counts in household net income) also pays £100 in
fiscal year 2026 to a Scottish household in bands A to D, or in bands E to H
with council_tax_reduction > 0. It is the rule of the dashboard's measure
``council_tax_energy_credit`` (``measures/energy_payment_scotland.py``).
Every figure is the change in household net income between the two
simulations.

Both simulations are built on the dashboard's baseline
(``scottish_budget.forecast.with_forecast``), and income deciles are tenths
of people in Scotland, so the figures are the dashboard's for the measure.

The dataset holds each survey household as several weighted records (2 to 139
each), so sample sizes count distinct survey households (source_household_id),
never records.

Run from the repository root (needs HUGGING_FACE_TOKEN):
uv run --no-project --with "policyengine[uk]==6.22.0" python -I analysis/energy-payment/run.py
"""

import hashlib
import json
import sys
from importlib.metadata import version
from pathlib import Path

import numpy as np
import pandas as pd
import policyengine as pe

YEAR = 2026
AMOUNT = 100.0
# Distinct survey households; no population figure is published below this.
# The dashboard's floor.
MIN_SURVEY_HOUSEHOLDS = 3
REBATE = "ebr_council_tax_rebate"


def scottish_payment(sim):
    """Pay Scotland's £100 through the model's council tax rebate, on this
    simulation only."""
    from policyengine_core.reforms import Reform
    from policyengine_uk.model_api import Variable
    from policyengine_uk.utils.scenario import _apply_reform_class

    system = sim.tax_benefit_system
    native = system.get_variable(REBATE)
    assert not (native.adds or native.subtracts)
    assert not set(sim.get_holder(REBATE).get_input_periods(sim.branch_name))
    countries = system.get_variable("country").possible_values
    bands = system.get_variable("council_tax_band").possible_values

    def formula(household, period, parameters):
        previous = native.get_formula(period)
        current = (
            household.filled_array(native.default_value)
            if previous is None
            else previous(household, period, parameters)
        )
        if period.start.year != YEAR:
            return current
        band = household("council_tax_band", period)

        def among(names):
            found = np.zeros(household.count, dtype=bool)
            for name in names:
                found = found | (band == bands[name])
            return found

        reduced = household("council_tax_reduction", period) > 0
        eligible = among("ABCD") | (among("EFGH") & reduced)
        eligible = eligible & (
            household("country", period) == countries["SCOTLAND"]
        )
        return current + eligible * AMOUNT

    replacement = type(
        REBATE, (Variable,), {"formula": formula, "__module__": __name__}
    )

    class ScottishPayment(Reform):
        def apply(self):
            self.update_variable(replacement)

    _apply_reform_class(ScottishPayment, sim)
    return sim


def scenario():
    from policyengine_uk.utils.scenario import Scenario

    return Scenario(simulation_modifier=scottish_payment)


# Both simulations are built on the dashboard's baseline: the OBR forecast
# and the current policy the release lacks (``scottish_budget.forecast``).
sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src"))
from scottish_budget.forecast import with_forecast  # noqa: E402

sim = pe.uk.managed_microsimulation(scenario=with_forecast(None))
reform = pe.uk.managed_microsimulation(scenario=with_forecast(scenario()))
tbs = sim.tax_benefit_system
VARIABLES = (
    "council_tax_band",
    "council_tax_reduction",
    "country",
    "household_net_income",
    "equiv_household_net_income",
    "household_weight",
    "household_count_people",
    "household_energy_payment",
    "household_id",
)
for v in VARIABLES:
    assert v in tbs.variables, v


def arr(v):
    # Plain arrays; every statistic below is weighted explicitly with household_weight.
    return np.asarray(sim.calculate(v, YEAR, map_to="household"))


# Each record's survey household, from the file the simulation loaded.
bundle = dict(getattr(sim, "policyengine_bundle", None) or {})
# The file loaded is the one this policyengine release certifies: hash it.
digest = hashlib.sha256()
with open(bundle["runtime_dataset_source"], "rb") as f:
    for chunk in iter(lambda: f.read(1 << 20), b""):
        digest.update(chunk)
assert digest.hexdigest() == bundle["certified_data_artifact_sha256"], bundle
assert digest.hexdigest() == bundle["runtime_dataset_sha256"], bundle
with pd.HDFStore(bundle["runtime_dataset_source"], mode="r") as store:
    table = store["household"]
source = table.set_index("household_id")["source_household_id"]
assert source.index.is_unique

df = pd.DataFrame(
    {
        "source": source.reindex(arr("household_id")).to_numpy(),
        "country": arr("country"),
        "band": arr("council_tax_band"),
        "ctr": arr("council_tax_reduction"),
        "net": arr("household_net_income"),
        "equiv": arr("equiv_household_net_income"),
        "w": arr("household_weight"),
        "people": arr("household_count_people"),
        "uk_payment": arr("household_energy_payment"),
        "net_reform": np.asarray(
            reform.calculate("household_net_income", YEAR, map_to="household")
        ),
        "ctr_reform": np.asarray(
            reform.calculate("council_tax_reduction", YEAR, map_to="household")
        ),
    }
)
assert (
    np.asarray(reform.calculate("household_id", YEAR, map_to="household"))
    == arr("household_id")
).all()
df["country"] = df["country"].astype(str)
df["band"] = df["band"].astype(str)
assert df.source.notna().all()
england = df[df.country == "ENGLAND"]
s = df[df.country == "SCOTLAND"].copy()
s["ad"] = s.band.isin(list("ABCD"))
s["eh"] = s.band.isin(list("EFGH"))
s["eh_ctr"] = s.eh & (s.ctr > 0)
# The payment is the change in household net income in the scenario. It is
# £100 or nothing, goes to exactly the households the rule names, changes no
# Council Tax Reduction award and reaches nobody outside Scotland.
df["pay"] = (df.net_reform - df.net).round(2)
s["pay"] = (s.net_reform - s.net).round(2)
assert np.allclose(s.pay, AMOUNT * (s.ad | s.eh_ctr), atol=0.01)
assert np.allclose(df.pay[df.country != "SCOTLAND"], 0, atol=0.01)
assert np.allclose(df.ctr_reform, df.ctr, atol=0.01)

# Deciles of equivalised household net income, ranked within Scotland,
# each holding a tenth of people (household weight times household size),
# as the dashboard ranks them (``scottish_budget.national.scottish_deciles``).
# Averages within a decile are per household.
s = s.sort_values("equiv", kind="stable")
pw = s.w * s.people
cum = (pw.cumsum() - pw / 2) / pw.sum()
s["decile"] = np.minimum((cum * 10).astype(int) + 1, 10)


def survey(g):
    """Distinct survey households behind the records in ``g``."""
    return int(g.source.nunique())


def shown(n):
    """An unweighted count of survey households, or None below the floor
    (which also hides whether it is zero)."""
    return int(n) if n >= MIN_SURVEY_HOUSEHOLDS else None


def published(households, n):
    """A weighted count, or None when it rests on too few survey households."""
    return float(households) if n >= MIN_SURVEY_HOUSEHOLDS else None


# Band E, and bands F to H together: one band alone below the floor could
# otherwise be found by subtraction from the total.
extension_by_band = {}
for label, group in (("E", "E"), ("F_to_H", "FGH")):
    g = s[s.band.isin(list(group)) & s.eh_ctr]
    extension_by_band[label] = {
        "survey_households": shown(survey(g)),
        "records": int(len(g)) if shown(survey(g)) else None,
        "households": published(g.w.sum(), survey(g)),
        "cost_gbp": published((g.w * g.pay).sum(), survey(g)),
    }

out = {
    "versions": {p: version(p) for p in ("policyengine", "policyengine-uk")},
    "bundle": {
        k: bundle.get(k)
        for k in (
            "bundle_id",
            "model_version",
            "default_dataset",
            "certified_data_build_id",
            "certified_data_artifact_sha256",
            "runtime_dataset_sha256",
        )
    }
    if isinstance(bundle, dict)
    else str(bundle),
    "year": YEAR,
    "min_survey_households": MIN_SURVEY_HOUSEHOLDS,
    "scotland": {
        "survey_households": survey(s),
        "records": int(len(s)),
        "households": float(s.w.sum()),
        "recipients": float((s.w * (s.pay > 0)).sum()),
        "recipients_survey_households": survey(s[s.pay > 0]),
        "cost_gbp": float((s.w * s.pay).sum()),
        "method": "scenario: change in household_net_income",
        "bands_a_d_households": float((s.w * s.ad).sum()),
        "bands_a_d_survey_households": survey(s[s.ad]),
        "bands_e_h_survey_households": survey(s[s.eh]),
        "bands_e_h_on_ctr_households": published(
            (s.w * s.eh_ctr).sum(), survey(s[s.eh_ctr])
        ),
        "bands_e_h_on_ctr_survey_households": survey(s[s.eh_ctr]),
        "bands_e_h_on_ctr_records": int(s.eh_ctr.sum()),
        "bands_e_h_on_ctr_by_band": extension_by_band,
        "ctr_households": float((s.w * (s.ctr > 0)).sum()),
        "ctr_survey_households": survey(s[s.ctr > 0]),
        "other_band_households": float((s.w * ~(s.ad | s.eh)).sum()),
    },
    "england_check": {
        "model_uk_payment_gbp": float((england.w * england.uk_payment).sum()),
        "recipients": float((england.w * (england.uk_payment > 0)).sum()),
    },
    "deciles": [],
}
for d, g in s.groupby("decile"):
    out["deciles"].append(
        {
            "decile": int(d),
            "survey_households": survey(g),
            "records": int(len(g)),
            "households": float(g.w.sum()),
            "avg_gain_gbp": float((g.w * g.pay).sum() / g.w.sum()),
            "share_receiving": float((g.w * (g.pay > 0)).sum() / g.w.sum()),
            # Total payments in the decile over its total net income.
            "gain_pct_of_net_income": float(
                100 * (g.w * g.pay).sum() / (g.w * g.net).sum()
            ),
            "avg_net_income": float((g.w * g.net).sum() / g.w.sum()),
            # None where fewer than 3. A survey household's records can
            # fall in more than one decile, so the cells do not add up to
            # the 21 behind the extension and none can be found by
            # subtraction.
            "e_h_on_ctr_survey_households": shown(survey(g[g.eh_ctr])),
        }
    )
(Path(__file__).parent / "results.json").write_text(
    json.dumps(out, indent=2, default=float) + "\n"
)
print(json.dumps(out, indent=2, default=float))
