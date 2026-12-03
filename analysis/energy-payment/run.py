"""The £100 energy payment in Scotland, 2026-27: PolicyEngine population estimate.

policyengine 6.20.3 (policyengine-uk 2.179.2), certified dataset, through
pe.uk.managed_microsimulation(). The model pays the UK Household Energy
Payment in England only, so Scotland's payment is the announced rule applied
to model outputs: £100 if the household's council tax band is A to D, or E to
H with council_tax_reduction > 0.

Run from the repository root (needs HUGGING_FACE_TOKEN):
uv run --no-project --with "policyengine[uk]==6.20.3" python -I analysis/energy-payment/run.py
"""

import json
from importlib.metadata import version
from pathlib import Path

import numpy as np
import pandas as pd
import policyengine as pe

YEAR = 2026
AMOUNT = 100.0
MIN_SURVEY_HOUSEHOLDS = 30  # no population figure is published below this

sim = pe.uk.managed_microsimulation()
tbs = sim.tax_benefit_system
VARIABLES = (
    "council_tax_band",
    "council_tax_reduction",
    "country",
    "household_net_income",
    "equiv_household_net_income",
    "household_weight",
    "household_energy_payment",
)
for v in VARIABLES:
    assert v in tbs.variables, v


def arr(v):
    # Plain arrays; every statistic below is weighted explicitly with household_weight.
    return np.asarray(sim.calculate(v, YEAR, map_to="household"))


df = pd.DataFrame(
    {
        "country": arr("country"),
        "band": arr("council_tax_band"),
        "ctr": arr("council_tax_reduction"),
        "net": arr("household_net_income"),
        "equiv": arr("equiv_household_net_income"),
        "w": arr("household_weight"),
        "uk_payment": arr("household_energy_payment"),
    }
)
df["country"] = df["country"].astype(str)
df["band"] = df["band"].astype(str)
england = df[df.country == "ENGLAND"]
s = df[df.country == "SCOTLAND"].copy()
s["ad"] = s.band.isin(list("ABCD"))
s["eh"] = s.band.isin(list("EFGH"))
s["eh_ctr"] = s.eh & (s.ctr > 0)
s["pay"] = AMOUNT * (s.ad | s.eh_ctr)

# Deciles of equivalised household net income, ranked within Scotland,
# each holding a tenth of weighted households.
s = s.sort_values("equiv")
cum = (s.w.cumsum() - s.w / 2) / s.w.sum()
s["decile"] = np.minimum((cum * 10).astype(int) + 1, 10)


def published(households, n):
    """A weighted count, or None when it rests on too few survey households."""
    return float(households) if n >= MIN_SURVEY_HOUSEHOLDS else None


extension_by_band = {}
for b in "EFGH":
    g = s[(s.band == b) & s.eh_ctr]
    extension_by_band[b] = {
        "survey_households": int(len(g)),
        "households": published(g.w.sum(), len(g)),
    }

bundle = getattr(sim, "policyengine_bundle", None) or {}
out = {
    "versions": {p: version(p) for p in ("policyengine", "policyengine-uk")},
    "bundle": {
        k: bundle.get(k)
        for k in (
            "bundle_id",
            "model_version",
            "default_dataset",
            "certified_data_build_id",
        )
    }
    if isinstance(bundle, dict)
    else str(bundle),
    "year": YEAR,
    "min_survey_households": MIN_SURVEY_HOUSEHOLDS,
    "scotland": {
        "survey_households": int(len(s)),
        "households": float(s.w.sum()),
        "recipients": float((s.w * (s.pay > 0)).sum()),
        "cost_gbp": float((s.w * s.pay).sum()),
        "bands_a_d_households": float((s.w * s.ad).sum()),
        "bands_a_d_survey_households": int(s.ad.sum()),
        "bands_e_h_households": float((s.w * s.eh).sum()),
        "bands_e_h_survey_households": int(s.eh.sum()),
        "bands_e_h_on_ctr_households": float((s.w * s.eh_ctr).sum()),
        "bands_e_h_on_ctr_survey_households": int(s.eh_ctr.sum()),
        "bands_e_h_on_ctr_by_band": extension_by_band,
        "ctr_households": float((s.w * (s.ctr > 0)).sum()),
        "ctr_survey_households": int((s.ctr > 0).sum()),
        "other_band_households": float((s.w * ~(s.ad | s.eh)).sum()),
        "bands": {
            b: float(s.w[s.band == b].sum()) for b in sorted(s.band.unique())
        },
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
            "survey_households": int(len(g)),
            "households": float(g.w.sum()),
            "avg_gain_gbp": float((g.w * g.pay).sum() / g.w.sum()),
            "share_receiving": float((g.w * (g.pay > 0)).sum() / g.w.sum()),
            "gain_pct_of_net_income": float(
                100 * (g.w * g.pay).sum() / (g.w * g.net).sum()
            ),
            "avg_net_income": float((g.w * g.net).sum() / g.w.sum()),
            "e_h_on_ctr_survey_households": int(g.eh_ctr.sum()),
        }
    )
(Path(__file__).parent / "results.json").write_text(
    json.dumps(out, indent=2, default=float) + "\n"
)
print(json.dumps(out, indent=2, default=float))
