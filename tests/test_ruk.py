"""Scotland and the rest of the UK from the package run's store
(``scottish_budget.ruk``), on an invented store laid out as
``national.run_package`` writes it."""

import numpy as np
import pytest

from scottish_budget import ruk
from scottish_budget.national import (
    STORE_HOUSEHOLD,
    STORE_PERSON,
    STORE_PERSON_FIXED,
    STORE_PERSON_FLAGS,
    STORE_SIDES,
    encode_store,
)
from scottish_budget.publication import PublicationError  # noqa: F401

YEARS = (2026, 2027)
N = 60  # households, two adults each, one survey household each


def _arrays(difference=100.0, ruk_extra=None, earnings=None):
    """Every household's net income is 30,000 under the rest of the UK's
    rules and ``difference`` more on Scotland's sides; ``ruk_extra`` adds
    named amounts on the rest of the UK's side only."""
    arrays = {}
    difference = np.broadcast_to(np.asarray(difference, float), (N,))
    for year in YEARS:
        h, p = f"{year}.household.", f"{year}.person."
        arrays[h + "household_weight"] = np.full(N, 100.0)
        arrays[h + "survey_household"] = np.arange(N) + 1000
        arrays[h + "household_count_people"] = np.full(N, 2.0)
        arrays[h + "household_equivalisation_bhc"] = np.full(N, 1.5)
        arrays[h + "council_tax_band"] = np.array(["C"] * N)
        arrays[h + "tenure_type"] = np.array(["OWNED_OUTRIGHT"] * N)
        arrays[p + "person_weight"] = np.full(2 * N, 100.0)
        arrays[p + "household"] = np.repeat(np.arange(N), 2).astype(np.int32)
        arrays[p + "benunit"] = np.repeat(np.arange(N), 2).astype(np.int32)
        arrays[p + "is_hbai_dependent_child"] = np.zeros(2 * N, bool)
        arrays[p + "hbai_person_type"] = np.array(
            ["WORKING_AGE_ADULT"] * 2 * N
        )
        arrays[p + "family_type"] = np.array(["COUPLE_NO_CHILDREN"] * 2 * N)
        for name in STORE_PERSON_FIXED:
            arrays[p + name] = np.zeros(2 * N)
        arrays[p + "employment_income"] = (
            np.asarray(earnings, float)
            if earnings is not None
            else np.repeat(np.arange(N) * 1_000.0, 2)
        )
        for side in STORE_SIDES:
            base = 30_000.0 + 10 * np.arange(N)
            for name in STORE_HOUSEHOLD:
                arrays[f"{h}{side}.{name}"] = np.zeros(N)
            net = base + (0 if side == "rest_of_uk" else difference)
            arrays[f"{h}{side}.household_net_income"] = net
            arrays[f"{h}{side}.comparable_net_income"] = net.copy()
            arrays[f"{h}{side}.one_side_only"] = np.zeros(N)
            for name in STORE_PERSON:
                arrays[f"{p}{side}.{name}"] = np.zeros(2 * N)
            for name in STORE_PERSON_FLAGS:
                arrays[f"{p}{side}.{name}"] = np.zeros(2 * N, bool)
        for name, amount in (ruk_extra or {}).items():
            key = f"{h}rest_of_uk.{name}"
            arrays[key] = arrays[key] + amount
            if name in ruk.LEFT_OUT_BENEFITS:
                arrays[f"{h}rest_of_uk.comparable_net_income"] += amount
    return arrays


def _rows(table, **where):
    return [r for r in table if all(r.get(k) == v for k, v in where.items())]


def test_the_store_reads_back_and_another_format_is_refused():
    arrays = _arrays()
    assert set(ruk.read_store(encode_store(arrays))) == set(arrays)
    with pytest.raises(ruk.StoreError):
        ruk.read_store({"format": "json/0", "data": ""})
    assert ruk.tables(None) == {
        ruk.BETTER_OFF_TABLE: [],
        ruk.HISTOGRAM_TABLE: [],
    }


def test_what_one_side_alone_has_is_left_out_of_both():
    # Council Tax Reduction and England's childcare in kind on the rest of
    # the UK's side only: the comparison does not count them
    arrays = _arrays(
        difference=0.0,
        ruk_extra={"council_tax_benefit": 900.0, "one_side_only": 2_000.0},
    )
    year = YEARS[0]
    assert ruk.comparison_income(arrays, year, "rest_of_uk") == pytest.approx(
        ruk.comparison_income(arrays, year, "current_law")
    )
    rows = ruk.better_off(arrays)
    scotland = _rows(rows, year=year, scenario="current_law", group="all")[0]
    assert (
        scotland["better_off_share"] == 0 and scotland["worse_off_share"] == 0
    )
    # Council tax, on both sides, is left out too: the same bill changes nothing
    arrays = _arrays()
    for side in STORE_SIDES:
        arrays[f"{year}.household.{side}.council_tax"] += 1_500.0
        arrays[f"{year}.household.{side}.comparable_net_income"] -= 1_500.0
    assert ruk.comparison_income(
        arrays, year, "current_law"
    ) - ruk.comparison_income(arrays, year, "rest_of_uk") == pytest.approx(
        np.full(N, 100.0)
    )


def test_better_off_shares_and_the_average_difference_for_scotland_and_each_tenth():
    rows = ruk.better_off(_arrays(difference=100.0))
    # Two years, two of Scotland's sides, Scotland and ten tenths
    assert len(rows) == len(YEARS) * 2 * 11
    scotland = _rows(
        rows, year=YEARS[0], scenario="with_measures", group="all"
    )[0]
    assert scotland["better_off_share"] == 1.0
    assert scotland["worse_off_share"] == 0.0
    assert scotland["avg_difference_gbp"] == 100.0
    assert scotland["pct_difference"] > 0
    assert scotland["survey_households"] == "30+"
    assert "n_survey_households" not in scotland
    tenths = _rows(rows, year=YEARS[0], scenario="with_measures")[1:]
    assert [r["group"] for r in tenths] == [str(d) for d in range(1, 11)]
    assert all(r["avg_difference_gbp"] == 100.0 for r in tenths)
    assert ruk.floor_problems({ruk.BETTER_OFF_TABLE: rows}) == []


def test_a_side_on_two_survey_households_withholds_the_row_and_never_shows_it():
    difference = np.full(N, 100.0)
    difference[[0, 1]] = -500.0  # two households worse off
    rows = ruk.better_off(_arrays(difference=difference))
    scotland = _rows(rows, year=YEARS[0], scenario="current_law", group="all")[
        0
    ]
    assert scotland["withheld"] == "fewer than 3 survey households"
    assert all(scotland[k] is None for k in ruk.BETTER_OFF_KEYS)
    # The lowest tenth holds them: withheld, with a partner
    withheld = [
        r
        for r in _rows(rows, year=YEARS[0], scenario="current_law")
        if "withheld" in r
    ]
    assert len(withheld) >= 2
    assert ruk.floor_problems({ruk.BETTER_OFF_TABLE: rows}) == []


def test_the_histogram_bands_people_by_income_and_withholds_thin_bands():
    # Two adults a household with the same earnings: £0 to £59,000
    rows = ruk.income_histogram(_arrays())
    earners = _rows(rows, year=YEARS[0], population="earners")
    assert [(r["band_from"], r["band_to"]) for r in earners] == ruk.bands()
    assert earners[-1]["band_to"] is None
    # £5,000 to £10,000: five households, ten adults of weight 100
    five = _rows(earners, band_from=5_000)[0]
    assert (
        five["people_in_band"] == 1_000 and five["survey_households"] == "<10"
    )
    # Nobody earns over £60,000: those bands are withheld, never 0
    assert _rows(earners, band_from=100_000)[0]["people_in_band"] is None
    # Couples count once, by joint earnings
    couples = _rows(rows, year=YEARS[0], population="couples")
    assert _rows(couples, band_from=10_000)[0]["people_in_band"] == 300
    assert ruk.floor_problems({ruk.HISTOGRAM_TABLE: rows}) == []


def test_a_band_on_two_survey_households_is_withheld_with_a_partner():
    earnings = np.repeat(np.arange(N) * 100.0 + 1.0, 2)  # all under £6,000
    earnings[[0, 1, 2, 3]] = 40_000.0  # two households alone in their band
    rows = ruk.income_histogram(_arrays(earnings=earnings))
    earners = _rows(rows, year=YEARS[0], population="earners")
    alone = _rows(earners, band_from=40_000)[0]
    assert (
        alone["people_in_band"] is None and alone["survey_households"] is None
    )
    shown = [r for r in earners if r["people_in_band"] is not None]
    # The other bands with people would give it back from a total: one goes too
    assert len(shown) == 1


def test_floor_problems_catch_an_exact_count_and_a_field_not_published():
    row = {
        "year": 2027,
        "scenario": "with_measures",
        "group": "all",
        "better_off_share": 0.5,
        "worse_off_share": 0.2,
        "avg_difference_gbp": 10.0,
        "pct_difference": 0.1,
        "n_survey_households": 40,
    }
    problems = ruk.floor_problems({ruk.BETTER_OFF_TABLE: [row]})
    assert any("exact survey-household count" in p for p in problems)
    assert any("fields not published" in p for p in problems)


def test_a_tenth_withheld_for_one_outcome_takes_a_partner_for_that_outcome():
    """The review of #74: in 60 equally weighted survey households, the
    lowest tenth has one worse-off household and five better off. It is
    withheld, and Scotland's row less the other nine tenths would give its
    worse-off share back: another tenth is withheld with it, so the
    withheld tenths' worse-off households are at least 3."""
    difference = np.full(N, 50.0)
    # The other tenths: three worse off and three better off each
    worse = [0] + [6 * t + k for t in range(1, 10) for k in (0, 1, 2)]
    difference[worse] = -50.0
    arrays = _arrays(difference=difference)
    for year in YEARS:
        # Tenths by the household's place, whatever its difference
        income = 30_000.0 + 1_000 * np.arange(N)
        for side in ("current_law", "with_measures", "rest_of_uk"):
            arrays[f"{year}.household.{side}.household_net_income"] = income
    rows = ruk.better_off(arrays)
    year_rows = _rows(rows, year=YEARS[0], scenario="with_measures")
    scotland, tenths = year_rows[0], year_rows[1:]
    assert scotland["worse_off_share"] is not None
    withheld = [r for r in tenths if "withheld" in r]
    reasons = sorted(r["withheld"] for r in withheld)
    assert reasons == sorted(
        [
            "fewer than 3 survey households",
            "withheld with another cell, so subtraction cannot recover it",
        ]
    )
    assert tenths[0]["withheld"] == "fewer than 3 survey households"
    # Together the withheld tenths hold at least 3 worse-off survey
    # households: the lowest tenth's one and the partner's three
    hidden = {int(r["group"]) for r in withheld}
    worse_hidden = [h for h in worse if h // 6 + 1 in hidden]
    assert len(worse_hidden) >= 3
    assert ruk.floor_problems({ruk.BETTER_OFF_TABLE: rows}) == []
