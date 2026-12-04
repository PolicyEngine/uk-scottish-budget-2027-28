"""Scottish Child Payment of £40 a week for children under one: population
estimates for Scotland, 2027-28.

Run from the repository root, in an environment with policyengine 6.22.0
(needs HUGGING_FACE_TOKEN, or ``--dataset`` with a local copy of the
certified file):

    uv run --no-project --with 'policyengine[uk]==6.22.0' --with h5py \
        python -I analysis/scp-under-one/run.py [--dataset PATH]

It builds two simulations of 2027-28 on the bundle policyengine 6.22.0
certifies (policyengine-uk 2.179.2, Microcosm build
uk-frs-calibration-attempt-20261203T195135Z-6608c43f) and the repository's
forecast overlay, through ``engine.build_microsimulation``
(``pe.uk.managed_microsimulation``). The dashboard's own pin is an earlier
release, so ``bundle.use_bundle`` points the engine's checks at 6.22.0 for
this process; the installed policyengine must certify the build and file
named below, or the run stops.

- ``standard``: a child under one is paid the standard rate, £29.20 a week;
- ``full_year``: a child under one is paid £40 a week for all 52 weeks.

The Budget's measure starts in October 2027, so its 2027-28 cost is 26/52 of
the full-year difference. It reads no dashboard results and writes only
``analysis/scp-under-one/results.json``.

The disclosure rule is the dashboard's: a figure resting on fewer than
``MIN_SURVEY_HOUSEHOLDS`` (3) survey households (unique
``source_household_id``, not Microcosm rows) is withheld, and the decile
breakdown is published only if every decile with a recipient passes.
"""

import argparse
import json
import sys
from importlib import metadata
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parents[1] / "src"), str(HERE)]

# The bundle this analysis runs on: policyengine 6.22.0's UK build and the
# SHA-256 of its file, from that release's bundle manifest.
BUNDLE = "6.22.0"
BUILD = "uk-frs-calibration-attempt-20261203T195135Z-6608c43f"
SHA256 = "96b1c955105721d3db75b0796bb441bfe39bfd9fe52cca295fb7e0ec033581a7"

YEAR = 2027
STANDARD_WEEKLY = 29.20  # SFC December 2026, Figure S5.3
UNDER_ONE_WEEKLY = 40.00  # Scottish Budget 2027-28, chapter 1
WEEKS = 52
WEEKS_IN_2027_28 = 26  # October 2027 to March 2028
MIN_SURVEY_HOUSEHOLDS = 3  # the dashboard's floor
SCP = "gov.social_security_scotland.scottish_child_payment"
CONTRIB = "gov.contrib.scotland.scottish_child_payment"

# Scottish Government and Scottish Fiscal Commission figures to compare with.
OFFICIAL = {
    "children": 12_000,  # Budget chapter 6; SFC Figure S5.9
    "cost_2027_28_gbp_m_budget": 3.5,  # Budget chapter 1
    "cost_2027_28_gbp_m_sfc": 3.4,  # SFC Figure S5.5 (3.379)
    "cost_2028_29_gbp_m_sfc": 7.0,  # SFC Figure S5.5 (6.996), at £41.35
}


def scenario(under_one: float):
    from policyengine_uk.utils.scenario import Scenario

    y = str(YEAR)
    return Scenario(
        parameter_changes={
            f"{SCP}.amount": {y: STANDARD_WEEKLY},
            f"{CONTRIB}.in_effect": {y: True},
            f"{CONTRIB}.under_one": {y: under_one},
        }
    )


def build(under_one: float, dataset):
    from scottish_budget.engine import build_microsimulation

    sim = build_microsimulation(dataset, scenario(under_one))
    p = sim.tax_benefit_system.parameters
    when = f"{YEAR}-06-01"
    read = {
        "amount": float(
            p.gov.social_security_scotland.scottish_child_payment.amount(when)
        ),
        "under_one": float(
            p.gov.contrib.scotland.scottish_child_payment.under_one(when)
        ),
        "in_effect": bool(
            p.gov.contrib.scotland.scottish_child_payment.in_effect(when)
        ),
    }
    print("parameters", read)
    assert abs(read["amount"] - STANDARD_WEEKLY) < 1e-9, read
    assert abs(read["under_one"] - under_one) < 1e-9, read
    assert read["in_effect"], read
    return sim


def values(sim, name, map_to=None):
    return np.asarray(sim.calculate(name, YEAR, map_to=map_to).values)


def weighted_deciles(x, w):
    """Decile (1 to 10) of each ``x`` by cumulative weight ``w``."""
    order = np.argsort(x, kind="stable")
    cum = np.cumsum(w[order]) / w.sum()
    out = np.empty(len(x), dtype=int)
    out[order] = np.minimum((cum * 10).astype(int), 9) + 1
    return out


def population(dataset):
    from scottish_budget.engine import survey_household_ids

    a = build(STANDARD_WEEKLY, dataset)
    b = build(UNDER_ONE_WEEKLY, dataset)

    # People
    age = values(a, "age")
    pw = values(a, "person_weight")
    scot_p = values(a, "country", map_to="person") == "SCOTLAND"
    scp_a = values(a, "scottish_child_payment")
    scp_b = values(b, "scottish_child_payment")
    survey_p = survey_household_ids(a, YEAR, map_to="person")

    baby = scot_p & (age < 1)
    receiving = baby & (scp_a > 0)
    n_babies_hh = len(np.unique(survey_p[baby]))
    n_receiving_hh = len(np.unique(survey_p[receiving]))
    print(
        "Scottish under-ones: rows",
        int(baby.sum()),
        "survey households",
        n_babies_hh,
    )
    print(
        "in receipt: rows",
        int(receiving.sum()),
        "survey households",
        n_receiving_hh,
    )

    # The contributed reform switched on: every recipient baby is paid the
    # standard rate in one run and £40 a week in the other.
    assert receiving.any()
    assert np.allclose(scp_a[receiving], STANDARD_WEEKLY * WEEKS, atol=0.01)
    assert np.allclose(scp_b[receiving], UNDER_ONE_WEEKLY * WEEKS, atol=0.01)
    # Nobody else's payment changes.
    assert np.allclose(scp_a[~receiving], scp_b[~receiving], atol=0.01)

    children = float(pw[receiving].sum())
    all_babies = float(pw[baby].sum())
    full_year = float((pw * (scp_b - scp_a)).sum())
    part_year = full_year * WEEKS_IN_2027_28 / WEEKS
    scot_scp_total = float((pw * scp_a)[scot_p].sum())
    scot_scp_children = float(pw[scot_p & (scp_a > 0)].sum())

    # Households: the change in net income equals the change in the payment.
    hid = values(a, "household_id")
    hw = values(a, "household_weight")
    scot_h = values(a, "country") == "SCOTLAND"
    net_a = values(a, "household_net_income")
    net_b = values(b, "household_net_income")
    gain_h = net_b - net_a
    scp_gain_h = np.asarray(
        b.calculate("scottish_child_payment", YEAR, map_to="household").values
    ) - np.asarray(
        a.calculate("scottish_child_payment", YEAR, map_to="household").values
    )
    net_total = float((hw * gain_h).sum())
    print("full-year cost", full_year, "change in net income", net_total)
    assert np.allclose(gain_h, scp_gain_h, atol=1.0)
    assert abs(net_total - full_year) < 1e-6 * max(full_year, 1) + 1.0

    survey_h = survey_household_ids(a, YEAR)
    gaining = gain_h > 0.5
    assert not (gaining & ~scot_h).any()

    # Deciles of equivalised household net income before housing costs,
    # among people in Scotland, without the premium.
    people = values(a, "household_count_people")
    eq = values(a, "equiv_hbai_household_net_income")
    decile = np.zeros(len(hid), dtype=int)
    decile[scot_h] = weighted_deciles(eq[scot_h], (hw * people)[scot_h])
    by_decile = []
    for d in range(1, 11):
        m = gaining & (decile == d)
        by_decile.append(
            {
                "decile": d,
                "survey_households": int(len(np.unique(survey_h[m]))),
                "rows": int(m.sum()),
                "_households": float(hw[m].sum()),
                "_full_year_gain_total": float((hw * gain_h)[m].sum()),
                "_all_households": float(hw[scot_h & (decile == d)].sum()),
            }
        )
    for row in by_decile:
        print(row)

    passes = n_receiving_hh >= MIN_SURVEY_HOUSEHOLDS
    deciles_pass = all(
        r["survey_households"] >= MIN_SURVEY_HOUSEHOLDS
        for r in by_decile
        if r["rows"] > 0
    )
    print("headline passes", passes, "deciles pass", deciles_pass)
    print(
        "children",
        children,
        "all under-ones",
        all_babies,
        "share",
        children / all_babies,
        "full year £m",
        full_year / 1e6,
        "2027-28 £m",
        part_year / 1e6,
        "Scottish SCP total £m (standard)",
        scot_scp_total / 1e6,
        "children on SCP",
        scot_scp_children,
    )

    out = {
        "survey_households": {
            "scottish_under_ones": n_babies_hh,
            "scottish_under_ones_in_receipt": n_receiving_hh,
            "minimum_to_publish": MIN_SURVEY_HOUSEHOLDS,
            "largest_decile_cell": max(
                r["survey_households"] for r in by_decile
            ),
        },
        "headline_published": passes,
        "deciles_published": deciles_pass,
        "official": OFFICIAL,
    }
    if passes:
        out["estimates"] = {
            "under_ones_in_scotland": round(all_babies, -2),
            "under_ones_in_receipt": round(children, -2),
            "share_in_receipt": round(children / all_babies, 3),
            "households_gaining": round(float(hw[gaining].sum()), -2),
            "cost_full_year_gbp_m": round(full_year / 1e6, 1),
            "cost_2027_28_gbp_m": round(part_year / 1e6, 1),
            "gain_per_child_full_year_gbp": round(
                (UNDER_ONE_WEEKLY - STANDARD_WEEKLY) * WEEKS, 2
            ),
            "gain_per_child_2027_28_gbp": round(
                (UNDER_ONE_WEEKLY - STANDARD_WEEKLY) * WEEKS_IN_2027_28, 2
            ),
            "all_children_in_receipt_scotland": round(scot_scp_children, -3),
            "scp_spending_scotland_standard_rate_gbp_m": round(
                scot_scp_total / 1e6, 0
            ),
        }
    if deciles_pass:
        out["deciles"] = [
            {
                "decile": r["decile"],
                "households_gaining": round(r["_households"], -2),
                "average_gain_all_households_full_year_gbp": round(
                    r["_full_year_gain_total"] / r["_all_households"], 2
                ),
            }
            for r in by_decile
        ]
    return out, a


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", default=None)
    args = parser.parse_args()
    from bundle import use_bundle

    build = use_bundle(BUNDLE, BUILD, SHA256)
    print("bundle", build.label, "sha256", build.sha256, flush=True)
    out, sim = population(args.dataset)
    bundle = dict(getattr(sim, "policyengine_bundle", {}) or {})
    provenance = dict(getattr(sim, "scottish_budget_provenance", {}) or {})
    out = {
        "measure": "Scottish Child Payment of £40 a week for children under one, from October 2027",
        "year": "2027-28",
        "versions": {
            "policyengine": metadata.version("policyengine"),
            "policyengine_uk": metadata.version("policyengine-uk"),
            "dataset": provenance.get("runtime_dataset"),
            "dataset_sha256": provenance.get("runtime_dataset_sha256"),
            "bundle_id": bundle.get("bundle_id"),
        },
        "rates": {
            "standard_weekly": STANDARD_WEEKLY,
            "under_one_weekly": UNDER_ONE_WEEKLY,
            "weeks_in_2027_28": WEEKS_IN_2027_28,
        },
        **out,
    }
    path = HERE / "results.json"
    existing = json.loads(path.read_text()) if path.exists() else {}
    existing = {
        "population": out,
        **{k: v for k, v in existing.items() if k != "population"},
    }
    path.write_text(json.dumps(existing, indent=2, ensure_ascii=False) + "\n")
    print("wrote", path)


if __name__ == "__main__":
    main()
