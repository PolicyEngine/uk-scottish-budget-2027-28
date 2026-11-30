import numpy as np

from scottish_budget.national import (
    scottish_deciles,
    summarise,
    survey_households,
    weakest_side,
)
from scottish_budget.years import POLICY_YEARS


def test_deciles_split_weight_evenly():
    income = np.arange(100.0)
    deciles = scottish_deciles(income, np.ones(100))
    assert list(np.bincount(deciles)[1:]) == [10] * 10
    assert deciles[0] == 1 and deciles[-1] == 10


def test_deciles_follow_weights():
    deciles = scottish_deciles([1.0, 2.0], [9.0, 1.0])
    assert deciles[0] < deciles[1]


def _frame(n, change=0.0, poverty=0, rows_per_survey_household=1):
    rng = np.arange(n, dtype=float)
    return {
        "in_scotland": rng % 2 == 0,
        "person_in_scotland": np.repeat(rng % 2 == 0, 2),
        "survey_household": np.arange(n) // rows_per_survey_household,
        "person_survey_household": np.repeat(
            np.arange(n) // rows_per_survey_household, 2
        ),
        "household_weight": np.full(n, 100.0),
        "person_weight": np.full(2 * n, 100.0),
        "household_net_income": 20_000 + 100 * rng + change,
        "equiv_household_net_income": 20_000 + 100 * rng,
        "household_count_people": np.full(n, 2.0),
        "is_child": np.tile([False, True], n),
        "in_poverty_bhc": np.full(2 * n, poverty),
        "in_poverty_ahc": np.full(2 * n, poverty),
    }


def test_summarise_costs_a_gain_and_counts_scotland_only():
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    out = summarise("m", base, reform)
    # 200 Scottish households x weight 100 x £10 = £200,000 cost.
    assert out["budgetary_impact"][0]["value_bn"] == round(-200_000 / 1e9, 3)
    cells = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert len(cells) == 10
    assert all(c["avg_change_gbp"] == 10.0 for c in cells)
    assert all(c["pct_change"] > 0 for c in cells)
    assert out["winners_losers"][0]["gain_share"] == 1.0
    child = [p for p in out["poverty"] if p["basis"] == "ahc"][0]
    assert child["change_count"] == 0


def test_a_cell_on_enough_rows_but_too_few_survey_households_is_withheld():
    # Five Microcosm rows to a survey household: each Scottish decile has
    # 20 rows but 8 survey households, under the floor of 10 (#22).
    base = {y: _frame(400, rows_per_survey_household=5) for y in POLICY_YEARS}
    reform = {
        y: _frame(400, change=10.0, rows_per_survey_household=5)
        for y in POLICY_YEARS
    }
    cells = summarise("m", base, reform)["decile_impact"]
    assert all(c["n_records"] == 20 for c in cells)
    assert all(c["avg_change_gbp"] is None for c in cells)
    assert all(c["pct_change"] is None for c in cells)
    assert all(c["n_survey_households"] is None for c in cells)
    assert all(
        c["withheld"] == "fewer than 10 survey households" for c in cells
    )
    # One survey household per row: 20 survey households, shown.
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    cells = summarise("m", base, reform)["decile_impact"]
    assert all(c["n_survey_households"] == 20 for c in cells)
    assert all(c["avg_change_gbp"] == 10.0 for c in cells)


def test_a_change_rests_on_the_survey_households_it_moves():
    # Every decile has 20 survey households, but in the bottom one only two
    # gain: that cell rests on two and is withheld. Where nobody gains the
    # cell shows 0, resting on all 20.
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][[0, 2]] += 50.0
    year = POLICY_YEARS[0]
    cells = [
        c
        for c in summarise("m", base, reform)["decile_impact"]
        if c["year"] == year
    ]
    assert cells[0]["decile"] == 1 and cells[0]["avg_change_gbp"] is None
    assert cells[0]["n_survey_households"] is None
    for c in cells[1:]:
        assert c["avg_change_gbp"] == 0.0 and c["n_survey_households"] == 20


def test_survey_households_count_sources_with_weight():
    source = np.array([1, 1, 2, 3, 3, 4])
    weight = np.array([1.0, 1.0, 1.0, 0.0, 1.0, 1.0])
    # Rows of survey households 1 and 3 change: two survey households.
    assert survey_households(source, weight, [5, 5, 0, 0, 5, 0]) == 2
    # The only row that changes has no weight, so the value is 0 and rests
    # on every survey household with weight.
    assert survey_households(source, weight, [0, 0, 0, 5, 0, 0]) == 4
    assert survey_households(source, weight, np.zeros(6)) == 4
    assert survey_households([], [], []) == 0


def test_survey_households_on_the_weakest_side():
    source = np.array([1, 1, 2, 3, 4, 5])
    weight = np.array([1.0, 1.0, 1.0, 0.0, 1.0, 1.0])
    gain = np.array([True, True, False, True, False, False])
    # Gainers: survey household 1 (two rows) and 3 (no weight): one.
    assert weakest_side(source, weight, gain, ~gain) == 1
    # An empty side does not bind.
    assert (
        weakest_side(source, weight, np.ones(6, bool), np.zeros(6, bool)) == 4
    )
    assert weakest_side(source, weight, np.zeros(6, bool)) == 0


def _gain(rows, amount=50.0, rows_per_survey_household=1):
    """Base and reform where only ``rows`` (Scottish: even) gain."""
    base = {
        y: _frame(400, rows_per_survey_household=rows_per_survey_household)
        for y in POLICY_YEARS
    }
    reform = {
        y: _frame(400, rows_per_survey_household=rows_per_survey_household)
        for y in POLICY_YEARS
    }
    for frame in reform.values():
        frame["household_net_income"][rows] += amount
    return base, reform


def test_a_cost_on_two_survey_households_is_withheld():
    out = summarise("m", *_gain([0, 2]))
    cost = out["budgetary_impact"][0]
    assert cost["value_bn"] is None and cost["n_survey_households"] is None
    assert cost["withheld"] == "fewer than 3 survey households"
    # Winners and losers rest on the two who gain, so they go too.
    row = out["winners_losers"][0]
    assert row["gain_share"] is None and row["lose_share"] is None
    # On three survey households the cost is shown.
    cost = summarise("m", *_gain([0, 2, 4]))["budgetary_impact"][0]
    assert cost["value_bn"] is not None and cost["n_survey_households"] == 3
    assert "withheld" not in cost
    # Three rows of one survey household are one, not three.
    shared = summarise("m", *_gain([0, 2, 4], rows_per_survey_household=5))
    assert shared["budgetary_impact"][0]["value_bn"] is None


def test_child_poverty_on_two_survey_households_is_withheld():
    base = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    reform = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    for frame in reform.values():
        # The children of Scottish households 0 and 2 leave poverty.
        for name in ("in_poverty_bhc", "in_poverty_ahc"):
            frame[name][[1, 5]] = 0
    for row in summarise("m", base, reform)["poverty"]:
        assert row["change_count"] is None and row["reform_rate"] is None
        assert row["baseline_rate"] is None and "withheld" in row
    # Nobody moves, but only one survey household's child is not poor.
    base = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    for frame in base.values():
        for name in ("in_poverty_bhc", "in_poverty_ahc"):
            frame[name][1] = 0
    row = summarise("m", base, base)["poverty"][0]
    assert row["baseline_rate"] is None and "withheld" in row
    # Twenty children leave poverty: shown.
    row = summarise(
        "m",
        {y: _frame(40, poverty=1) for y in POLICY_YEARS},
        {y: _frame(40, poverty=0) for y in POLICY_YEARS},
    )["poverty"][0]
    assert row["change_count"] == -2000 and row["n_survey_households"] == 20


def test_summarise_counts_children_lifted_out_of_poverty():
    base = {y: _frame(40, poverty=1) for y in POLICY_YEARS}
    reform = {y: _frame(40, poverty=0) for y in POLICY_YEARS}
    out = summarise("m", base, reform)
    row = [p for p in out["poverty"] if p["basis"] == "bhc"][0]
    assert row["baseline_rate"] == 1.0 and row["reform_rate"] == 0.0
    assert row["change_count"] == -20 * 100


def test_band_cells_and_scotland_against_rest_of_uk():
    from scottish_budget.national import (
        by_council_tax_band,
        scotland_vs_rest_of_uk,
    )

    def frame(n, tax):
        f = _frame(n)
        f["council_tax_band"] = np.array(["A", "B"] * (n // 2))
        f["income_tax"] = np.full(2 * n, tax)
        return f

    base = {y: frame(400, 1000.0) for y in POLICY_YEARS}
    reform = {y: frame(400, 900.0) for y in POLICY_YEARS}
    twin = {y: frame(400, 950.0) for y in POLICY_YEARS}
    bands = by_council_tax_band("package", base, reform)
    a = [c for c in bands if c["band"] == "A" and c["year"] == POLICY_YEARS[0]]
    assert a[0]["n_records"] == 200
    assert a[0]["n_survey_households"] == 200
    # Band H has no records, so it is withheld, never shown as 0.
    h = [c for c in bands if c["band"] == "H"][0]
    assert h["avg_change_gbp"] is None and "withheld" in h
    assert h["n_survey_households"] is None
    rows = scotland_vs_rest_of_uk(base, reform, twin)
    now = [r for r in rows if r["scenario"] == "current_law"][0]
    after = [r for r in rows if r["scenario"] == "with_measures"][0]
    assert now["share_paying_more"] == 1.0
    assert after["share_paying_less"] == 1.0
    assert now["n_survey_households"] == 200
    # The taxpayers of two survey households pay the same as in the rest
    # of the UK today: that side rests on two, so the row is withheld.
    for frame in twin.values():
        frame["income_tax"][[0, 1, 4, 5]] = 1000.0
    rows = scotland_vs_rest_of_uk(base, reform, twin)
    now = [r for r in rows if r["scenario"] == "current_law"][0]
    after = [r for r in rows if r["scenario"] == "with_measures"][0]
    assert now["share_paying_more"] is None and now["taxpayers"] is None
    assert now["withheld"] == "fewer than 3 survey households"
    assert after["share_paying_less"] == 1.0
