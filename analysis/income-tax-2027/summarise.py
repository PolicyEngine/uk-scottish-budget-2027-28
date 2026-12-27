"""Turn the cached person arrays into ``results.json`` (see ``run.py``)."""

import json
from pathlib import Path

import numpy as np

# Survey households under any published population figure: 3, as the
# dashboard (30 until 4 December 2026).
FLOOR = 3
# Weighted people are published to the nearest 10,000 only, and shares to
# three decimal places (0.1 percentage points): the precision of the post.
# Unrounded, two published figures can differ by a group under the floor
# (one or two survey households), and a withheld share can be had back from
# the totals and the shares beside it.
PEOPLE_TO = 10_000
SHARE_DP = 3
ALLOWANCE = 12_570
FROZEN = (43_662 - ALLOWANCE, 75_000 - ALLOWANCE, 125_140)
RAISED = (44_746 - ALLOWANCE, 77_177 - ALLOWANCE, 129_503)
CROSSOVER = 34_223  # where Scottish tax on earnings passes rest-of-UK tax
# Scottish Fiscal Commission, December 2026, Figure S4.4 (Chapter 4
# supplementary figures): taxpayers to the nearest 10,000, bands to the
# nearest 1,000. "higher_and_above" is the sum of the Commission's unrounded
# higher, advanced and top rate forecasts (825,213 in 2026-27 and 896,196 in
# 2027-28) to the nearest 1,000, not the sum of the rounded bands, which
# gives 895,000 in 2027-28.
SFC = {
    2026: {
        "taxpayers": 3_190_000,
        "higher": 626_000,
        "advanced": 150_000,
        "top": 49_000,
        "higher_and_above": 825_000,
    },
    2027: {
        "taxpayers": 3_300_000,
        "higher": 676_000,
        "advanced": 166_000,
        "top": 53_000,
        "higher_and_above": 896_000,
    },
}
# Scottish Government ready reckoners, 2027-28: cost of raising a threshold
# by £1,000 (higher, advanced, top), £ million.
RECKONER = (157, 5, 1)
# Scottish Fiscal Commission, January 2026, Figures A.4 to A.6: freezing
# the higher, advanced and top thresholds in 2027-28 against its baseline
# of bands raised with CPI inflation, £ million.
SFC_FREEZE = {"static": (126, 9, 4), "after_behaviour": (116, 7, 1)}
# Property income. Scottish Government, Scottish Income Tax 2027 to 2028:
# technical factsheet (3 December 2026): about 4.5% of Scottish taxpayers
# have property income, about 1.2% of their total income (2023-24 outturn).
# Scottish Fiscal Commission, December 2026: net property income of Scottish
# taxpayers of £1,664 million in 2027-28 (paragraph A.5); the 6p raises £83
# million static and £76 million after behaviour (Figure A.2).
PROPERTY_OFFICIAL = {
    "scottish_government_share_of_taxpayers_2023": 0.045,
    "scottish_government_share_of_total_income_2023": 0.012,
    "sfc_net_property_income_2027_gbp_m": 1664,
    "sfc_static_costing_2027_gbp_m": 83,
    "sfc_final_costing_2027_gbp_m": 76,
}


def households(source, mask):
    return int(len(np.unique(source[mask])))


def rounded_people(people):
    return int(PEOPLE_TO * round(float(people) / PEOPLE_TO))


def rounded_share(part, total):
    """A share from the unrounded weights, to ``SHARE_DP`` places."""
    return round(float(part / total), SHARE_DP) if total else None


def count(weight, source, mask):
    """Weighted people in ``mask`` to the nearest 10,000, withheld (None)
    under the floor. No unrounded count is written."""
    n = households(source, mask)
    people = float(weight[mask].sum())
    return {
        "people_rounded": rounded_people(people) if n >= FLOOR else None,
        "n_records": int(mask.sum()),
        "n_survey_households": n,
        "publishable": n >= FLOOR,
    }


def comparison(
    weight, source, scotland, ours, ruk, extra=None, three_way=True
):
    """Scottish income tax payers: less, the same (within £1) or more than
    the same person on the rest-of-UK schedule.

    A share is withheld (None) when it, or a share it could be had from by
    subtraction, rests on fewer than ``FLOOR`` survey households: with a
    thin "same" group, "more" goes too and "same or more" stands for both.
    ``three_way=False`` gives "less" and "same or more" only.
    """
    payer = scotland & (ours > 0)
    if extra is not None:
        payer = payer & extra
    total = weight[payer].sum()
    groups = {
        "less": payer & (ours < ruk - 1),
        "same": payer & (np.abs(ours - ruk) <= 1),
        "more": payer & (ours > ruk + 1),
    }
    groups["same_or_more"] = groups["same"] | groups["more"]
    n = {name: households(source, mask) for name, mask in groups.items()}
    two_way = min(n["less"], n["same_or_more"]) >= FLOOR
    three_way = three_way and two_way and min(n["same"], n["more"]) >= FLOOR
    shown = {
        "less": two_way,
        "same_or_more": two_way,
        "same": three_way,
        "more": three_way,
    }
    out = {"taxpayers": count(weight, source, payer)}
    for name, mask in groups.items():
        cell = count(weight, source, mask)
        share = rounded_share(weight[mask].sum(), total)
        if not shown[name]:
            cell["people_rounded"] = share = None
            cell["publishable"] = False
        out[name] = cell | {"share": share}
    return out


def assert_rounded(node, key=""):
    """No unrounded weighted count, and no share finer than ``SHARE_DP``,
    anywhere in what is written."""
    if isinstance(node, dict):
        assert "people" not in node
        for name, value in node.items():
            assert_rounded(value, name)
    elif key == "people_rounded" and node is not None:
        assert node % PEOPLE_TO == 0
    elif "share" in key and node is not None:
        assert round(node, SHARE_DP) == node


def bands(weight, source, payer, taxable, gift, thresholds):
    """Payers by the band their non-savings taxable income ends in. Gift
    aid extends the thresholds, as the model extends them."""
    higher, advanced, top = (t + gift for t in thresholds)
    masks = {
        "higher": payer & (taxable > higher) & (taxable <= advanced),
        "advanced": payer & (taxable > advanced) & (taxable <= top),
        "top": payer & (taxable > top),
    }
    out = {k: count(weight, source, m) for k, m in masks.items()}
    out["higher_and_above"] = count(weight, source, payer & (taxable > higher))
    return out


def freeze_block(w, source, scot, frozen, raised, higher_only):
    """The freeze of the upper thresholds in 2027-28: ``frozen`` against
    ``raised`` (all three thresholds up 3.5%) and ``higher_only`` (the
    higher rate threshold alone), which differ in nothing else."""
    taxable = frozen["non_savings_income_after_allowances_2027"]
    gift = frozen["gift_aid_grossed_up_2027"]
    # The same taxable income in both runs, but for one survey household
    # with savings and dividend income only, whose allowances the model
    # sets against a different income type (see static_yield below).
    taxable_raised = raised["non_savings_income_after_allowances_2027"]
    assert households(source, np.abs(taxable - taxable_raised) > 0.01) <= 1
    payer = scot & (frozen["income_tax_2027"] > 0)
    slices = {
        "higher": (FROZEN[0], RAISED[0]),
        "advanced": (FROZEN[1], RAISED[1]),
        "top": (FROZEN[2], RAISED[2]),
    }
    freeze = {
        "counterfactual_thresholds": [44_746, 77_177, 129_503],
        "brought_into_band": {
            name: count(
                w,
                source,
                payer & (taxable > low + gift) & (taxable <= high + gift),
            )
            for name, (low, high) in slices.items()
        },
        # Higher and above only: a band's count with the thresholds raised,
        # beside its frozen count, would give the withheld slices.
        "higher_and_above_with_thresholds_raised": bands(
            w, source, payer, taxable_raised, gift, RAISED
        )["higher_and_above"],
    }
    change = frozen["income_tax_2027"] - raised["income_tax_2027"]
    assert (change[~scot] == 0).all()
    # Two records of one survey household, with savings and dividend income
    # only, pay £33 less with the thresholds frozen: under £0.1 million.
    # Asserted, not published: an amount beside the £33 would give the
    # people behind one survey household.
    lower = scot & (change < -0.01)
    assert households(source, lower) <= 1
    assert (w * change)[lower].sum() > -0.1e6
    affected = scot & (change > 1)
    at_steps = affected & np.isclose(
        change[:, None], [227.64, 292.95, 423.84], atol=1.0
    ).any(axis=1)
    # The share at the three steps leaves the rest by subtraction.
    assert households(source, affected & ~at_steps) >= FLOOR
    total = float((w * change)[scot].sum())
    higher = float(
        (w * (frozen["income_tax_2027"] - higher_only["income_tax_2027"]))[
            scot
        ].sum()
    )
    freeze["static_yield"] = {
        "gbp_m": round(total / 1e6, 1),
        "gbp_m_rounded": int(5 * round(total / 5e6)),
        "higher_threshold_only_gbp_m": round(higher / 1e6, 1),
        "advanced_and_top_gbp_m": round((total - higher) / 1e6, 1),
        "higher_threshold_per_1000_gbp_m": round(higher / 1e6 / 1.084, 1),
        "taxpayers_paying_more": count(w, source, affected),
        "mean_extra_gbp": round(
            float((w * change)[affected].sum() / w[affected].sum())
        ),
        "share_of_change_at_228_293_424": rounded_share(
            w[at_steps].sum(), w[affected].sum()
        ),
    }
    freeze["official"] = {
        "ready_reckoner_per_1000_gbp_m": dict(
            zip(("higher", "advanced", "top"), RECKONER)
        ),
        "ready_reckoner_scaled_to_3_5_percent_gbp_m": round(
            RECKONER[0] * 1.084 + RECKONER[1] * 2.177 + RECKONER[2] * 4.363, 1
        ),
        "sfc_january_2026_gbp_m": 124,
        "sfc_january_2026_by_threshold_gbp_m": {
            name: dict(zip(("higher", "advanced", "top"), values))
            for name, values in SFC_FREEZE.items()
        },
    }
    return freeze


def check_provenance(cache: Path, build):
    """The bundle the cached arrays were run on: it must be the one asked
    for, and the cache folder must be that bundle's."""
    from bundle import cache_key, provenance

    found = json.loads((cache / "provenance.json").read_text())
    assert found == provenance(build), (found, provenance(build))
    assert cache.name == cache_key(build), (cache.name, cache_key(build))
    return found


def summarise(cache: Path, target: Path, build):
    ran_on = check_provenance(cache, build)
    sims = {p.stem: np.load(p) for p in sorted(cache.glob("*.npz"))}
    base = sims["current_law"]
    twin = sims["rest_of_uk"]
    announced = sims["announced"]
    main_only = sims["announced_main_rates_only"]
    raised = sims["upper_raised"]
    higher_only = sims["higher_raised"]
    main_raised = sims["main_rates_upper_raised"]
    main_higher_only = sims["main_rates_higher_raised"]

    # Checks on what was run.
    assert np.allclose(announced["scot_thresholds_2027"][1:3], [4106, 17547])
    assert np.allclose(announced["scot_thresholds_2027"][3:], FROZEN)
    assert np.allclose(raised["scot_thresholds_2027"][3:], RAISED)
    assert np.allclose(
        higher_only["scot_thresholds_2027"][3:], (RAISED[0],) + FROZEN[1:]
    )
    for frozen, both, one in (
        (announced, raised, higher_only),
        (main_only, main_raised, main_higher_only),
    ):
        assert np.allclose(frozen["scot_thresholds_2027"][1:3], [4106, 17547])
        assert np.allclose(frozen["scot_thresholds_2027"][3:], FROZEN)
        assert np.allclose(
            both["scot_thresholds_2027"][:3],
            frozen["scot_thresholds_2027"][:3],
        )
        assert np.allclose(both["scot_thresholds_2027"][3:], RAISED)
        assert np.allclose(
            one["scot_thresholds_2027"][3:], (RAISED[0],) + FROZEN[1:]
        )
    for sim in sims.values():
        assert np.allclose(
            sim["scot_thresholds_2026"], base["scot_thresholds_2026"]
        )
        assert np.allclose(sim["property_rates_2027"], [0.24, 0.44, 0.49])
    for year in (2026, 2027):
        assert (
            base[f"scotland_{year}"] == base[f"pays_scottish_{year}"]
        ).all()
        assert not twin[f"pays_scottish_{year}"].any()
        assert np.allclose(
            twin[f"income_tax_{year}"][~base[f"scotland_{year}"]],
            base[f"income_tax_{year}"][~base[f"scotland_{year}"]],
        )
    assert np.allclose(announced["income_tax_2026"], base["income_tax_2026"])

    out = {"floor_survey_households": FLOOR, "comparison": {}}
    for year, scenario, frame in (
        (2026, "current_law", base),
        (2027, "model_baseline", base),
        (2027, "announced", announced),
        (2027, "announced_main_rates_only", main_only),
    ):
        w = base[f"weight_{year}"]
        source = base[f"source_{year}"]
        scot = base[f"scotland_{year}"]
        ours = frame[f"income_tax_{year}"]
        ruk = twin[f"income_tax_{year}"]
        prop = base[f"taxable_property_income_after_allowances_{year}"] > 0
        # 2027-28 has three schedules side by side, and "pay the same"
        # under two of them differs by one survey household (a taxpayer
        # with property income), so its rows give "less" and "same or more"
        # only.
        row = comparison(w, source, scot, ours, ruk, three_way=year == 2026)
        # Shares only for the split by property income: counts beside the
        # totals above would give the thin cells by subtraction.
        for key, mask in (
            ("with_property_income", prop),
            ("without_property_income", ~prop),
        ):
            part = comparison(w, source, scot, ours, ruk, mask, False)
            row[key] = {
                name: {
                    "share": cell.get("share"),
                    "n_survey_households": cell["n_survey_households"],
                }
                for name, cell in part.items()
                # Two-way only: a "same" share for taxpayers without
                # property income, beside the one for all taxpayers, would
                # give the one survey household with property income there.
                if name in ("less", "same_or_more")
            }
        payer = scot & (ours > 0)
        below = payer & (base[f"total_income_{year}"] <= CROSSOVER)
        row["share_total_income_at_or_below_34223"] = rounded_share(
            w[below].sum(), w[payer].sum()
        )
        row["scottish_minus_rest_of_uk_gbp_m"] = round(
            float((w * (ours - ruk))[scot].sum() / 1e6), 1
        )
        out["comparison"][f"{year}_{scenario}"] = row

    # Taxpayers by band, and the freeze of the upper thresholds, 2027-28.
    w = base["weight_2027"]
    source = base["source_2027"]
    scot = base["scotland_2027"]
    out["bands"] = {}
    for year in (2026, 2027):
        frame = base if year == 2026 else announced
        payer = base[f"scotland_{year}"] & (frame[f"income_tax_{year}"] > 0)
        model = bands(
            base[f"weight_{year}"],
            base[f"source_{year}"],
            payer,
            frame[f"non_savings_income_after_allowances_{year}"],
            frame[f"gift_aid_grossed_up_{year}"],
            FROZEN,
        )
        model["taxpayers"] = count(
            base[f"weight_{year}"], base[f"source_{year}"], payer
        )
        # The post's share at the higher rate or above, from the unrounded
        # weights: the rounded counts give 26.1%, not 26.3%, in 2027-28.
        above = payer & (
            frame[f"non_savings_income_after_allowances_{year}"]
            > FROZEN[0] + frame[f"gift_aid_grossed_up_{year}"]
        )
        model["higher_and_above"]["share_of_taxpayers"] = rounded_share(
            base[f"weight_{year}"][above].sum(),
            base[f"weight_{year}"][payer].sum(),
        )
        model["sfc"] = SFC[year]
        out["bands"][str(year)] = model

    # The freeze scored on its own: frozen against raised thresholds with
    # the main Scottish rates on property income in both runs, so the
    # Budget's property income rates are in neither.
    freeze = freeze_block(
        w, source, scot, main_only, main_raised, main_higher_only
    )
    # The same with the Budget's property income rates in both runs: the
    # yield only, as a check (a second set of counts beside the first would
    # give the groups that differ, of one or two survey households).
    with_rates = freeze_block(w, source, scot, announced, raised, higher_only)
    freeze["static_yield"]["with_property_rates_in_both_runs_gbp_m"] = (
        with_rates["static_yield"]["gbp_m"]
    )
    out["freeze_of_upper_thresholds_2027"] = freeze

    # Scale checks.
    out["checks"] = {
        "scottish_survey_households": households(source, scot),
        "scottish_person_records": int(scot.sum()),
        "income_tax_all_types_gbp_bn": {
            "2026_current_law": round(
                float(
                    (base["weight_2026"] * base["income_tax_2026"])[
                        base["scotland_2026"]
                    ].sum()
                    / 1e9
                ),
                2,
            ),
            "2027_announced": round(
                float((w * announced["income_tax_2027"])[scot].sum() / 1e9), 2
            ),
        },
    }
    # Property income, 2027-28, under the announced schedule. Taxpayers with
    # it are those with taxable property income after allowances, which the
    # 6p is charged on. Taxpayers with any property income (the measure
    # behind the Scottish Government's "about 4.5 per cent") are one survey
    # household more on builds b891aa69 and 6608c43f, so the second count is not
    # written:
    # the two side by side would give that household's weight. The amounts
    # are of all property income of taxpayers, the Commission's measure.
    payer = scot & (announced["income_tax_2027"] > 0)
    taxable_property = base["taxable_property_income_after_allowances_2027"]
    property_income = base["property_income_2027"]
    landlord = payer & (taxable_property > 0)
    any_property = payer & (property_income > 0)
    assert (landlord <= any_property).all()
    wider_by = households(source, any_property) - households(source, landlord)
    paid = w[payer].sum()
    out["property_income_2027"] = {
        # From the unrounded weights: the rounded counts need not give it.
        "taxpayers_with_taxable_property_income": count(w, source, landlord)
        | {"share_of_taxpayers": rounded_share(w[landlord].sum(), paid)},
        "survey_households_with_any_property_income_less_taxable": wider_by,
        "property_income_of_taxpayers_gbp_m": round(
            float((w * property_income)[payer].sum() / 1e6)
        ),
        "property_income_share_of_taxpayers_total_income": rounded_share(
            (w * property_income)[payer].sum(),
            (w * base["total_income_2027"])[payer].sum(),
        ),
        "property_rates_static_yield_gbp_m": round(
            float(
                (
                    w
                    * (
                        announced["income_tax_2027"]
                        - main_only["income_tax_2027"]
                    )
                )[scot].sum()
                / 1e6
            ),
            1,
        ),
        "official": PROPERTY_OFFICIAL,
    }
    assert_rounded(out)
    out["provenance"] = ran_on
    target.write_text(json.dumps(out, indent=2) + "\n")
    return out


if __name__ == "__main__":
    # Rebuild results.json from the cached arrays of the dashboard's bundle,
    # or of the bundle whose cache folder is named.
    import sys

    here = Path(__file__).resolve().parent
    sys.path.insert(0, str(here.parents[1] / "src"))
    sys.path.insert(0, str(here))
    from bundle import cache_key

    from scottish_budget.data_build import DATA_BUILD, DataBuild

    caches = here.parents[1] / ".cache" / "income-tax-2027"
    if len(sys.argv) > 1:
        folder = Path(sys.argv[1])
        found = json.loads((folder / "provenance.json").read_text())
        chosen = DataBuild(
            id=found["certified_data_build_id"],
            sha256=found["certified_data_artifact_sha256"],
            revision="",
            policyengine=found["policyengine_version"],
            engine=found["model_version"],
            core="",
        )
    else:
        chosen, folder = DATA_BUILD, caches / cache_key(DATA_BUILD)
    summarise(folder, here / "results.json", chosen)
