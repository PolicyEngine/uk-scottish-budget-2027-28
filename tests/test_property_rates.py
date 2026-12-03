"""Scottish property income add-ons by band (no engine needed)."""

import numpy as np
import pytest

from scottish_budget.measures.scottish_property_rates import (
    BANDS,
    FAI_TABLE_5,
    band_add_ons,
    property_income_by_band,
)

# Lower limits above the personal allowance in 2027-28 on the forecast
# overlay: starter, basic (4,103), intermediate (17,536), higher (31,092),
# advanced (62,430), top (the £125,140 total, not above the allowance).
THRESHOLDS = [0, 4_103, 17_536, 31_092, 62_430, 125_140]
MAIN = (0.19, 0.20, 0.21, 0.42, 0.45, 0.48)


def test_one_add_on_is_the_default_path():
    assert band_add_ons(0.04) is None
    with pytest.raises(ValueError):
        band_add_ons(0.25)
    with pytest.raises(ValueError):
        band_add_ons((0.04,) * 6)


def test_a_schedule_names_every_band():
    assert band_add_ons(FAI_TABLE_5["budget_neutral_2"]) == (
        0.04,
        0.05,
        0.06,
        0.08,
        0.07,
        0.07,
    )
    with pytest.raises(ValueError, match="every band"):
        band_add_ons({"starter": 0.04})
    with pytest.raises(ValueError):
        band_add_ons({**FAI_TABLE_5["match_uk"], "top": 0.3})


def test_fai_table_5_rates_are_the_main_rates_plus_the_add_ons():
    rates = {
        "match_uk": (0.23, 0.24, 0.25, 0.46, 0.49, 0.52),
        "budget_neutral_1": (0.26, 0.27, 0.28, 0.49, 0.50, 0.50),
        "budget_neutral_2": (0.23, 0.25, 0.27, 0.50, 0.52, 0.55),
    }
    for option, expected in rates.items():
        add_ons = band_add_ons(FAI_TABLE_5[option])
        got = tuple(round(m + a, 2) for m, a in zip(MAIN, add_ons))
        assert got == expected, option


def test_property_income_is_sliced_on_top_of_other_income():
    # £40,000 earnings (27,430 above the allowance) and £10,000 property
    # income: 3,662 in the intermediate band, 6,338 in the higher.
    slices = property_income_by_band(
        THRESHOLDS, np.array([27_430.0]), np.array([10_000.0]), 0
    )
    got = dict(zip(BANDS, (float(s[0]) for s in slices)))
    assert got == {
        "starter": 0,
        "basic": 0,
        "intermediate": 3_662,
        "higher": 6_338,
        "advanced": 0,
        "top": 0,
    }


def test_gift_aid_extends_the_limits_from_the_basic_top():
    # A £1,000 gift moves the higher rate's start to 32,092, as the
    # engine's property_income_tax moves it; the basic band's start stays.
    slices = property_income_by_band(
        THRESHOLDS, np.array([27_430.0]), np.array([10_000.0]), 1_000
    )
    assert [float(s[0]) for s in slices] == [0, 0, 4_662, 5_338, 0, 0]
    slices = property_income_by_band(
        THRESHOLDS, np.array([0.0]), np.array([5_000.0]), 1_000
    )
    assert [float(s[0]) for s in slices] == [4_103, 897, 0, 0, 0, 0]


def test_slices_add_up_to_the_property_income():
    other = np.array([0.0, 3_000.0, 27_430.0, 60_000.0, 150_000.0])
    prop = np.array([20_000.0, 500.0, 10_000.0, 80_000.0, 5_000.0])
    total = sum(property_income_by_band(THRESHOLDS, other, prop, 0))
    np.testing.assert_allclose(total, prop)


def test_a_scale_without_six_bands_is_refused():
    with pytest.raises(ValueError, match="six bands"):
        property_income_by_band(
            THRESHOLDS + [140_000], np.array([0.0]), np.array([1.0]), 0
        )
