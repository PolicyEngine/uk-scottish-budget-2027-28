"""Turn the cached person arrays into ``results.json`` (see ``run.py``)."""

import json
from pathlib import Path

import numpy as np

FLOOR = 30  # survey households under any published population figure
# Weighted people are published to the nearest 10,000 only, and shares to
# three decimal places (0.1 percentage points): the precision of the post.
# Unrounded, two published figures can differ by a group under the floor
# (the taxpayers the property rates add, on 4 survey households), and a
# withheld share can be had back from the totals and the shares beside it.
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


def comparison(weight, source, scotland, ours, ruk, extra=None):
    """Scottish income tax payers: less, the same (within £1) or more than
    the same person on the rest-of-UK schedule.

    A share is withheld (None) when it, or a share it could be had from by
    subtraction, rests on fewer than ``FLOOR`` survey households: with a
    thin "same" group, "more" goes too and "same or more" stands for both.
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
    three_way = two_way and min(n["same"], n["more"]) >= FLOOR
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


def summarise(cache: Path, target: Path):
    sims = {p.stem: np.load(p) for p in sorted(cache.glob("*.npz"))}
    base = sims["current_law"]
    twin = sims["rest_of_uk"]
    announced = sims["announced"]
    main_only = sims["announced_main_rates_only"]
    raised = sims["upper_raised"]
    higher_only = sims["higher_raised"]

    # Checks on what was run.
    assert np.allclose(announced["scot_thresholds_2027"][1:3], [4106, 17547])
    assert np.allclose(announced["scot_thresholds_2027"][3:], FROZEN)
    assert np.allclose(raised["scot_thresholds_2027"][3:], RAISED)
    assert np.allclose(
        higher_only["scot_thresholds_2027"][3:], (RAISED[0],) + FROZEN[1:]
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
        row = comparison(w, source, scot, ours, ruk)
        # Shares only for the split by property income: counts beside the
        # totals above would give the thin cells by subtraction.
        for key, mask in (
            ("with_property_income", prop),
            ("without_property_income", ~prop),
        ):
            part = comparison(w, source, scot, ours, ruk, mask)
            row[key] = {
                name: {
                    "share": cell.get("share"),
                    "n_survey_households": cell["n_survey_households"],
                }
                for name, cell in part.items()
                if name != "taxpayers"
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

    taxable = announced["non_savings_income_after_allowances_2027"]
    gift = announced["gift_aid_grossed_up_2027"]
    # The same taxable income in both runs, but for one survey household
    # with savings and dividend income only, whose allowances the model
    # sets against a different income type (see static_yield below).
    taxable_raised = raised["non_savings_income_after_allowances_2027"]
    assert households(source, np.abs(taxable - taxable_raised) > 0.01) <= 1
    payer = scot & (announced["income_tax_2027"] > 0)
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
    change = announced["income_tax_2027"] - raised["income_tax_2027"]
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
        (w * (announced["income_tax_2027"] - higher_only["income_tax_2027"]))[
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
    }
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
        "property_rates_static_yield_2027_gbp_m": round(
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
    }
    # With its share of taxpayers from the unrounded weights: the rounded
    # counts give 6.3%, not the 6.4% the post cites.
    landlord = payer & (
        base["taxable_property_income_after_allowances_2027"] > 0
    )
    out["checks"]["taxpayers_with_property_income_2027"] = count(
        w, source, landlord
    ) | {
        "share_of_taxpayers": rounded_share(w[landlord].sum(), w[payer].sum())
    }
    assert_rounded(out)
    provenance = cache / "provenance.json"
    if provenance.exists():
        out["provenance"] = json.loads(provenance.read_text())
    target.write_text(json.dumps(out, indent=2) + "\n")
    return out


if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    summarise(
        here.parents[1] / ".cache" / "income-tax-2027", here / "results.json"
    )
