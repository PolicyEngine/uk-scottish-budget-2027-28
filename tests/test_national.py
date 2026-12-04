import numpy as np

from scottish_budget.national import (
    PARTNER,
    cell_movers,
    remainder_partners,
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
        "is_hbai_dependent_child": np.tile([False, True], n),
        "hbai_person_type": np.tile(["WORKING_AGE_ADULT", "CHILD"], n),
        "in_relative_poverty_bhc": np.full(2 * n, poverty),
        "in_relative_poverty_ahc": np.full(2 * n, poverty),
    }


def test_summarise_costs_a_gain_and_counts_scotland_only():
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    out = summarise("m", base, reform)
    # 200 Scottish households x weight 100 x £10 = £200,000 cost: kept to
    # the nearest £0.1m, so a measure under £0.5m is never written as 0.
    assert out["budgetary_impact"][0]["value_bn"] == -0.0002
    cells = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert len(cells) == 10
    assert all(c["avg_change_gbp"] == 10.0 for c in cells)
    assert all(c["pct_change"] > 0 for c in cells)
    assert out["winners_losers"][0]["gain_share"] == 1.0
    child = [p for p in out["poverty"] if p["basis"] == "ahc"][0]
    assert child["change_count"] == 0


def test_a_cell_on_enough_rows_but_too_few_survey_households_is_withheld():
    # Twenty Microcosm rows to a survey household: each Scottish decile has
    # 20 rows but 2 survey households, under the floor of 3 (#22).
    base = {y: _frame(400, rows_per_survey_household=20) for y in POLICY_YEARS}
    reform = {
        y: _frame(400, change=10.0, rows_per_survey_household=20)
        for y in POLICY_YEARS
    }
    cells = summarise("m", base, reform)["decile_impact"]
    assert all(c["n_records"] == 20 for c in cells)
    assert all(c["avg_change_gbp"] is None for c in cells)
    assert all(c["pct_change"] is None for c in cells)
    assert all(c["survey_households"] is None for c in cells)
    assert all("n_survey_households" not in c for c in cells)
    assert all(
        c["withheld"] == "fewer than 3 survey households" for c in cells
    )
    # One survey household per row: 20 survey households, shown.
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    cells = summarise("m", base, reform)["decile_impact"]
    # Shown with a band, never an exact count.
    assert all(c["survey_households"] == "10–29" for c in cells)
    assert all("n_survey_households" not in c for c in cells)
    assert all(c["avg_change_gbp"] == 10.0 for c in cells)


def test_a_change_rests_on_the_survey_households_it_moves():
    # Every decile has 20 survey households. In the bottom one only two
    # gain, so that cell rests on two and is withheld; the others all gain.
    # Decile 2 then goes as its partner, so the cost cannot give decile 1
    # back, and deciles 3 to 10 show.
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    for frame in reform.values():
        bottom = list(range(4, 40, 2))  # decile 1 but its first two rows
        frame["household_net_income"][bottom] -= 10.0
    year = POLICY_YEARS[0]
    cells = [
        c
        for c in summarise("m", base, reform)["decile_impact"]
        if c["year"] == year
    ]
    assert cells[0]["withheld"] == "fewer than 3 survey households"
    assert cells[1]["withheld"] == PARTNER
    for c in cells[2:]:
        assert c["avg_change_gbp"] == 10.0
        assert c["survey_households"] == "10–29"


def test_a_measure_on_fewer_movers_than_the_floor_shows_no_decile():
    """Two survey households gain, both in decile 1: their cost is withheld,
    and so is every decile, so the zeros cannot say where they are."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][[0, 2]] += 50.0
    out = summarise("m", base, reform)
    assert all(c["avg_change_gbp"] is None for c in out["decile_impact"])
    assert out["budgetary_impact"][0]["value_bn"] is None


def test_changes_of_pennies_are_not_support():
    """Vahid's case on #30: two survey households gain £500 and everyone
    else £0.004. Only the two count, so their decile, the cost and the
    winners row are all withheld."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=0.004) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][[396, 398]] += 500.0  # decile 10
    out = summarise("m", base, reform)
    deciles = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert deciles[9]["avg_change_gbp"] is None
    assert out["budgetary_impact"][0]["value_bn"] is None
    assert out["winners_losers"][0]["gain_share"] is None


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


def test_changes_under_a_pound_rest_on_those_they_move():
    """Max's review of #36 (Codex's case): where nobody moves by more than
    £1, a value rests on the households whose income changes at all, not on
    everyone with weight; only where no income changes does it rest on all
    of them. The movers the partner rule reads are the same households."""
    source = np.array([1, 1, 2, 3, 3, 4])
    weight = np.array([1.0, 1.0, 1.0, 0.0, 1.0, 1.0])
    # One household at 50p, the rest at 0: it rests on that one
    assert survey_households(source, weight, [0.5, 0, 0, 0, 0, 0]) == 1
    assert cell_movers(source, weight, [0.5, 0, 0, 0, 0, 0]) == {1}
    # Everyone at pennies: all of them
    assert survey_households(source, weight, np.full(6, 0.01)) == 4
    assert cell_movers(source, weight, np.full(6, 0.01)) == {1, 2, 3, 4}
    # Nobody changes: every household with weight, and no movers
    assert survey_households(source, weight, np.zeros(6)) == 4
    assert cell_movers(source, weight, np.zeros(6)) == set()
    # Over £1 beside pennies: only those over £1, as before
    assert cell_movers(source, weight, [5, 5, 0.01, 0, 0.01, 0]) == {1}


def test_one_household_at_50p_is_withheld_with_its_cost():
    """One Scottish household's 50p is the whole change: its decile and the
    cost rest on one survey household and are withheld, and as no shown
    decile has movers, every decile is withheld with it."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][320] += 0.5  # decile 9
    out = summarise("m", base, reform)
    cells = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert cells[8]["withheld"] == "fewer than 3 survey households"
    assert all(c["withheld"] == PARTNER for i, c in enumerate(cells) if i != 8)
    assert out["budgetary_impact"][0]["value_bn"] is None


def test_a_cell_of_pennies_needs_a_partner_like_any_other():
    """Decile 9's only change is one household's 50p and decile 10's ten
    households gain £5,000: the cost less decile 10 would give decile 9
    back, so decile 10 is withheld with it. The cost rests on the ten."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][320] += 0.5
        frame["household_net_income"][list(range(360, 380, 2))] += 5_000.0
    out = summarise("m", base, reform)
    cells = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert cells[8]["withheld"] == "fewer than 3 survey households"
    assert cells[9]["withheld"] == PARTNER
    assert out["budgetary_impact"][0]["survey_households"] == "10–29"


def test_a_withheld_decile_cannot_come_back_from_the_cost():
    """The cost minus the shown deciles is the withheld ones (#30 review):
    two survey households gain in decile 9 and ten in decile 10, so
    decile 10 is withheld too. The cost rests on twelve and is shown."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        # Scottish rows are the even ones, twenty to a decile.
        frame["household_net_income"][[320, 322]] += 5_000.0
        frame["household_net_income"][list(range(360, 380, 2))] += 5_000.0
    out = summarise("m", base, reform)
    cells = [c for c in out["decile_impact"] if c["year"] == POLICY_YEARS[0]]
    assert cells[8]["withheld"] == "fewer than 3 survey households"
    assert cells[9]["withheld"] == PARTNER
    assert cells[9]["avg_change_gbp"] is None
    assert cells[9]["survey_households"] is None
    assert all(c["avg_change_gbp"] == 0.0 for c in cells[:8])
    cost = out["budgetary_impact"][0]
    assert (
        cost["value_bn"] is not None and cost["survey_households"] == "10–29"
    )
    # With no movers in decile 9, decile 10 is shown.
    reform = {y: _frame(400) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][list(range(360, 380, 2))] += 5_000.0
    cells = summarise("m", base, reform)["decile_impact"]
    assert cells[9]["avg_change_gbp"] == 5_000.0 * 10 / 20


def test_a_withheld_council_tax_band_cannot_come_back():
    """Band B's change rests on two survey households, so band A, the only
    other band that moves, is withheld too (Vahid's review of #30)."""
    from scottish_budget.national import by_council_tax_band

    def frame(change):
        f = _frame(400, change=change)
        bands = np.array(["A"] * 400)
        bands[[0, 2]] = "B"  # two Scottish households in band B
        f["council_tax_band"] = bands
        return f

    base = {y: frame(0.0) for y in POLICY_YEARS}
    reform = {y: frame(10.0) for y in POLICY_YEARS}
    cells = by_council_tax_band("package", base, reform)
    a, b = (
        next(
            c
            for c in cells
            if c["band"] == name and c["year"] == POLICY_YEARS[0]
        )
        for name in ("A", "B")
    )
    assert b["withheld"] == "fewer than 3 survey households"
    assert a["withheld"] == PARTNER and a["avg_change_gbp"] is None


def test_remainder_partners_hide_the_fewest_movers_until_the_floor():
    movers = [set(range(12)), {100, 101}, set(range(200, 205)), set()]
    counts = [12, 2, 5, 40]
    # Cells 1 and 2 are under 10; together 7 movers, so the shown cell with
    # movers (0) goes too. Cell 3 has no movers and stays.
    assert remainder_partners(counts, movers, 10) == {0}
    # Enough movers in the withheld cells together: nothing more.
    assert (
        remainder_partners(
            [12, 2, 9], [set(range(12)), {1, 2}, set(range(50, 59))], 10
        )
        == set()
    )
    # Nothing withheld, or nothing withheld that moves: nothing more.
    assert remainder_partners([12, 30], [set(range(12)), set()], 10) == set()
    assert remainder_partners([12, 4], [set(range(12)), set()], 10) == set()
    # The movers are all in withheld cells and still under the floor:
    # every cell goes, so a cost on a lower floor cannot place them.
    assert remainder_partners([40, 5], [set(), set(range(5))], 10) == {0}
    # A survey household with copies in two cells counts once.
    assert remainder_partners(
        [12, 5, 5], [set(range(12)), set(range(5)), set(range(5))], 10
    ) == {0}


def test_poverty_rests_on_the_children_whose_status_changes():
    """Poor and not poor clear 3 before and after; only the changers are
    two, so the change count and the rates are withheld (#30 review)."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400) for y in POLICY_YEARS}
    # Person 4k + 1 is the child of Scottish household 2k: the first 100
    # Scottish households' children are poor.
    poor = [4 * k + 1 for k in range(100)]
    for frames in (base, reform):
        for frame in frames.values():
            for name in ("in_relative_poverty_bhc", "in_relative_poverty_ahc"):
                frame[name][poor] = 1
    for frame in reform.values():
        for name in ("in_relative_poverty_bhc", "in_relative_poverty_ahc"):
            frame[name][[1, 5]] = 0
    rows = summarise("m", base, reform)["poverty"]
    # Each basis has a row for all people and for each of HBAI's groups.
    assert [r["group"] for r in rows[:4]] == [
        "all",
        "children",
        "working_age",
        "pensioners",
    ]
    for row in rows:
        if row["group"] in ("all", "children"):
            assert row["change_count"] is None and "withheld" in row
        if row["group"] == "working_age":
            # No adult is poor or changes: a nil change, shown.
            assert row["change_count"] == 0 and row["reform_rate"] == 0
    # Ten change status: shown.
    for frame in reform.values():
        for name in ("in_relative_poverty_bhc", "in_relative_poverty_ahc"):
            frame[name][[4 * k + 1 for k in range(10)]] = 0
    row = summarise("m", base, reform)["poverty"][0]
    assert row["change_count"] == -10 * 100


def test_winners_rest_on_the_little_change_side_too():
    """Every Scottish household gains but two: the little-change side rests
    on two, and 1 minus the shares would give it back."""
    base = {y: _frame(400) for y in POLICY_YEARS}
    reform = {y: _frame(400, change=10.0) for y in POLICY_YEARS}
    for frame in reform.values():
        frame["household_net_income"][[0, 2]] -= 10.0
    row = summarise("m", base, reform)["winners_losers"][0]
    assert row["gain_share"] is None and "withheld" in row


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
    assert cost["value_bn"] is None and cost["survey_households"] is None
    assert cost["withheld"] == "fewer than 3 survey households"
    # Winners and losers rest on the two who gain, so they go too.
    row = out["winners_losers"][0]
    assert row["gain_share"] is None and row["lose_share"] is None
    # On three survey households the cost is shown.
    cost = summarise("m", *_gain([0, 2, 4]))["budgetary_impact"][0]
    assert cost["value_bn"] is not None and cost["survey_households"] == "<10"
    assert "withheld" not in cost
    # Three rows of one survey household are one, not three.
    shared = summarise("m", *_gain([0, 2, 4], rows_per_survey_household=5))
    assert shared["budgetary_impact"][0]["value_bn"] is None


def test_child_poverty_on_two_survey_households_is_withheld():
    base = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    reform = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    for frame in reform.values():
        # The children of Scottish households 0 and 2 leave poverty.
        for name in ("in_relative_poverty_bhc", "in_relative_poverty_ahc"):
            frame[name][[1, 5]] = 0
    for row in summarise("m", base, reform)["poverty"]:
        if row["group"] not in ("all", "children"):
            continue
        assert row["change_count"] is None and row["reform_rate"] is None
        assert row["baseline_rate"] is None and "withheld" in row
    # Nobody moves, but only one survey household's child is not poor.
    base = {y: _frame(400, poverty=1) for y in POLICY_YEARS}
    for frame in base.values():
        for name in ("in_relative_poverty_bhc", "in_relative_poverty_ahc"):
            frame[name][1] = 0
    row = summarise("m", base, base)["poverty"][0]
    assert row["baseline_rate"] is None and "withheld" in row
    # Twenty children leave poverty, with their twenty parents: shown.
    rows = summarise(
        "m",
        {y: _frame(40, poverty=1) for y in POLICY_YEARS},
        {y: _frame(40, poverty=0) for y in POLICY_YEARS},
    )["poverty"]
    counts = {r["group"]: r["change_count"] for r in rows[:4]}
    assert counts == {
        "all": -4000,
        "children": -2000,
        "working_age": -2000,
        # Nobody is a pensioner: a group with no people is withheld.
        "pensioners": None,
    }
    assert rows[1]["survey_households"] == "10–29"


def test_summarise_counts_children_lifted_out_of_poverty():
    base = {y: _frame(40, poverty=1) for y in POLICY_YEARS}
    reform = {y: _frame(40, poverty=0) for y in POLICY_YEARS}
    out = summarise("m", base, reform)
    row = [
        p
        for p in out["poverty"]
        if p["basis"] == "bhc" and p["group"] == "children"
    ][0]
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
    assert a[0]["survey_households"] == "30+"
    # Band H has no records, so it is withheld, never shown as 0.
    h = [c for c in bands if c["band"] == "H"][0]
    assert h["avg_change_gbp"] is None and "withheld" in h
    assert h["survey_households"] is None
    rows = scotland_vs_rest_of_uk(base, reform, twin)
    now = [r for r in rows if r["scenario"] == "current_law"][0]
    after = [r for r in rows if r["scenario"] == "with_measures"][0]
    assert now["share_paying_more"] == 1.0
    assert after["share_paying_less"] == 1.0
    assert now["survey_households"] == "30+"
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


# --- The tables beside summarise's: by age, Gini, growth, scatter ----------


def _wide(n=600, change=0.0, movers=None):
    """Synthetic arrays for ``distribution_tables``: n households of two
    people (an adult whose age rises with the household, and a child), two
    rows to each survey household, every one in Scotland."""
    hh = np.arange(n)
    income = 12_000 + 150.0 * hh
    delta = np.zeros(n)
    if movers is None:
        delta += change
    else:
        delta[list(movers)] = change
    after = income + delta
    return {
        "in_scotland": np.ones(n, dtype=bool),
        "person_in_scotland": np.ones(2 * n, dtype=bool),
        "survey_household": hh // 2,
        "person_survey_household": np.repeat(hh // 2, 2),
        "household_weight": np.full(n, 100.0),
        "person_weight": np.full(2 * n, 100.0),
        "household_net_income": after,
        "age": np.column_stack([20 + hh % 60, np.full(n, 8)]).ravel(),
        "person_household_net_income": np.repeat(after, 2),
        "equiv_hbai_bhc": np.repeat(after / 1.5, 2),
        "equiv_hbai_ahc": np.repeat(after / 1.5 - 3_000, 2),
    }


def test_by_age_gives_each_person_their_households_change():
    from scottish_budget.national import AGE_BANDS, distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    reform = {y: _wide(change=50.0) for y in POLICY_YEARS}
    cells = distribution_tables("m", base, reform)["age_impact"]
    year = [c for c in cells if c["year"] == POLICY_YEARS[0]]
    assert [c["age_band"] for c in year] == [b[0] for b in AGE_BANDS] + ["all"]
    assert all(c["avg_change_gbp"] == 50.0 for c in year)
    assert all(c["survey_households"] == "30+" for c in year)
    assert not any("n_survey_households" in c for c in cells)


def test_the_gini_falls_and_low_deciles_grow_most_under_a_flat_gain():
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    reform = {y: _wide(change=50.0) for y in POLICY_YEARS}
    out = distribution_tables("m", base, reform)
    first, second = POLICY_YEARS[0], POLICY_YEARS[1]
    assert all(r["value"] < 0 for r in out["gini_change"])
    growth = {
        (r["year"], r["decile"]): r["value"]
        for r in out["growth_effect"]
        if r["basis"] == "bhc" and "decile" in r
    }
    # The first year takes the whole lift; a flat £50 is worth most to the
    # lowest decile.
    assert growth[(first, 1)] > growth[(first, 10)] > 0
    # The same lift in the next year changes nothing in that year's growth.
    assert all(growth[(second, d)] == 0 for d in range(1, 11))
    # The same by fifth: a row has a tenth or a fifth, never both, and a
    # fifth's effect lies between its two tenths'.
    fifths = {
        (r["year"], r["quintile"]): r["value"]
        for r in out["growth_effect"]
        if r["basis"] == "bhc" and "quintile" in r
    }
    assert len(fifths) == 5 * len(POLICY_YEARS)
    assert not any(
        "decile" in r and "quintile" in r for r in out["growth_effect"]
    )
    assert growth[(first, 1)] > fifths[(first, 1)] > growth[(first, 2)]
    assert fifths[(first, 1)] > fifths[(first, 5)] > 0
    assert all(fifths[(second, q)] == 0 for q in range(1, 6))


def test_a_groups_mean_is_the_weighted_mean_of_its_people():
    from scottish_budget.national import group_means

    means, group = group_means([10, 20, 30, 40], [1, 1, 1, 1], 5)
    # Two people to each end fifth, one to the next; an empty fifth has nan.
    assert group.tolist() == [1, 2, 4, 5]
    assert means[0] == 10 and means[1] == 20 and np.isnan(means[2])
    # A person without weight counts for nothing.
    means, _ = group_means([10, 999, 30], [1, 0, 1], 5)
    assert np.nanmax(means) == 30
    # A weight moves the mean: the people ranked 1 and 2 in a fifth of 10.
    income = np.arange(1.0, 101.0)
    means, group = group_means(income, np.full(100, 2.0), 10)
    assert means[0] == 5.5 and means[9] == 95.5
    assert means.shape == (10,) and group.max() == 10


def test_a_groups_growth_is_its_mean_not_one_percentile():
    """The upper half of one tenth gains: its mean rises by half of that;
    its middle does not move at all if only the far end of it does."""
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    first = POLICY_YEARS[0]
    # Households 270 to 299 are the upper half of tenth 5 (240 to 299).
    reform = {
        y: _wide(change=20.0, movers=range(270, 300))
        if y == first
        else _wide()
        for y in POLICY_YEARS
    }
    out = distribution_tables("m", base, reform)
    tenth = _first_tenths(out, first)[5]
    # The tenth's mean income before is 12,000 + 150 * 269.5 over 1.5, and
    # £20 for half of it is £10 a household: £6.67 a person in that scale.
    before = (12_000 + 150 * 269.5) / 1.5
    expected = (20.0 / 1.5 / 2) / before
    assert tenth["value"] == round(expected, 5)
    # Every household of the group's upper half changes: 30 rows, 15 survey
    # households.
    assert tenth["survey_households"] == "10–29"
    # A tenth with none of the gainers does not grow differently.
    assert _first_tenths(out, first)[2]["value"] == 0


def _first_tenths(out, year, basis="bhc"):
    return {
        r["decile"]: r
        for r in out["growth_effect"]
        if r["year"] == year and r["basis"] == basis and "decile" in r
    }


def test_a_household_that_crosses_an_edge_moves_only_its_own_group():
    """One household of tenth 1 gains enough to rank among the tenths
    above, where nobody's income changes. Groups are ranked under current
    law, so it stays in tenth 1: that figure rests on it alone and is
    withheld, and every other tenth is 0 and shown."""
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    reform = {y: _wide(change=30_000.0, movers=[10]) for y in POLICY_YEARS}
    out = distribution_tables("m", base, reform)
    first = [r for r in out["growth_effect"] if r["year"] == POLICY_YEARS[0]]
    shown = [r for r in first if "withheld" not in r]
    assert shown and all(r["value"] == 0 for r in shown)
    tenths = _first_tenths(out, POLICY_YEARS[0])
    assert [d for d, r in tenths.items() if "withheld" in r] == [1]
    held = [
        r["quintile"] for r in first if "quintile" in r and "withheld" in r
    ]
    assert held == [1, 1]


def test_a_growth_figure_that_undoes_the_year_before_rests_on_that_year():
    """A measure in force in the first year only. Nobody's income changes in
    the second, whose figure is the first year's undone: it rests on the
    households that changed in the first."""
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    first, second, third = POLICY_YEARS[:3]

    def lowest(movers):
        reform = {
            y: _wide(change=60.0, movers=movers) if y == first else _wide()
            for y in POLICY_YEARS
        }
        out = distribution_tables("m", base, reform)
        return [_first_tenths(out, y)[1] for y in (first, second, third)]

    # Two survey households, one of them at tenth 1's middle.
    one, two, three = lowest([29, 33])
    assert "withheld" in one and "withheld" in two
    assert three["value"] == 0 and three["survey_households"] == "30+"
    # Thirty: both years are shown with that band.
    one, two, three = lowest(range(60))
    assert one["value"] > 0 > two["value"]
    assert one["survey_households"] == two["survey_households"] == "30+"
    # Twelve, with the band of twelve in both years.
    one, two, _ = lowest(range(18, 42))
    assert one["survey_households"] == two["survey_households"] == "10–29"


def test_a_change_on_two_survey_households_is_withheld_in_every_new_table():
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    # Households 0 to 3 are survey households 0 and 1.
    reform = {y: _wide(change=500.0, movers=range(4)) for y in POLICY_YEARS}
    out = distribution_tables("m", base, reform)
    assert all(c["avg_change_gbp"] is None for c in out["age_impact"])
    assert all("withheld" in c for c in out["age_impact"])
    assert all(r["value"] is None for r in out["gini_change"])
    lowest = [r for r in out["growth_effect"] if r.get("decile") == 1]
    assert lowest and all(r["value"] is None for r in lowest)
    lowest_fifth = [r for r in out["growth_effect"] if r.get("quintile") == 1]
    assert lowest_fifth and all(r["value"] is None for r in lowest_fifth)
    # A decile nobody's change falls in still shows its nil effect.
    top = [r for r in out["growth_effect"] if r.get("decile") == 10]
    assert all(r["value"] == 0 for r in top)
    # The scatter has no cell for the two that move: only "no change" ones.
    assert out["household_scatter"]
    assert all(
        (c["change_band"], c["change_band_upper"]) == (-1, 1)
        for c in out["household_scatter"]
    )
    # Their income band's other cell is left out with them: a run that
    # changes nobody shows the band's total, and that total less this cell
    # would give the two back.
    bands = {c["income_band"] for c in out["household_scatter"]}
    assert 10_000 not in bands and 20_000 in bands
    nobody = distribution_tables("m", base, base)["household_scatter"]
    assert 10_000 in {c["income_band"] for c in nobody}


def test_the_scatter_keeps_a_band_whose_left_out_cells_reach_the_floor():
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}
    # Households 0 to 5 are survey households 0, 1 and 2: on the floor.
    reform = {y: _wide(change=500.0, movers=range(6)) for y in POLICY_YEARS}
    lowest = [
        (c["change_band"], c["change_band_upper"])
        for c in distribution_tables("m", base, reform)["household_scatter"]
        if c["year"] == POLICY_YEARS[0] and c["income_band"] == 10_000
    ]
    assert sorted(lowest) == [(-1, 1), (500, 1000)]


def test_the_scatter_counts_households_by_income_and_change_band():
    from scottish_budget.national import (
        SCATTER_INCOME_MAX,
        SCATTER_ROUND,
        distribution_tables,
    )

    base = {y: _wide() for y in POLICY_YEARS}
    reform = {y: _wide(change=-75.0) for y in POLICY_YEARS}
    cells = [
        c
        for c in distribution_tables("m", base, reform)["household_scatter"]
        if c["year"] == POLICY_YEARS[0]
    ]
    # Every household loses £75: one change band, every income band.
    assert {(c["change_band"], c["change_band_upper"]) for c in cells} == {
        (-100, -50)
    }
    assert max(c["income_band"] for c in cells) == SCATTER_INCOME_MAX
    assert all(c["households"] % SCATTER_ROUND == 0 for c in cells)
    assert sum(c["households"] for c in cells) == 600 * 100
    assert all(
        c["survey_households"] in ("<10", "10–29", "30+") for c in cells
    )
    # A change of exactly £1 either way is no change, as for gains and
    # losses.
    pound = {y: _wide(change=1.0) for y in POLICY_YEARS}
    assert {
        (c["change_band"], c["change_band_upper"])
        for c in distribution_tables("m", base, pound)["household_scatter"]
    } == {(-1, 1)}


def test_the_scatter_bands_a_float_a_penny_off_an_edge_at_the_edge():
    from scottish_budget.national import distribution_tables

    base = {y: _wide() for y in POLICY_YEARS}

    def bands(change):
        reform = {y: _wide(change=change) for y in POLICY_YEARS}
        return {
            (c["change_band"], c["change_band_upper"])
            for c in distribution_tables("m", base, reform)[
                "household_scatter"
            ]
            if c["year"] == POLICY_YEARS[0]
        }

    # The engine's net income is float32: a flat £100 can come out a
    # fraction of a penny short of it, and a £50 loss a fraction over.
    assert bands(100.0 - 0.004) == {(100, 200)}
    assert bands(-50.0 - 0.004) == {(-50, -20)}
    # A change that is really short of an edge keeps its band, and a loss
    # of just over £1 is still a loss.
    assert bands(99.5) == {(50, 100)}
    assert bands(-1.03) == {(-20, -1)}


def _incomes(n, change=None):
    """``n`` rows in Scotland, two to a survey household, with equivalised
    incomes £100 apart (£50 apart within a survey household's two rows), and
    ``change`` added to the rows given."""
    row = np.arange(n)
    income = 10_000 + 50.0 * row
    after = income.copy()
    for rows, amount in (change or {}).items():
        after[list(rows)] += amount
    frame = {
        "in_scotland": np.ones(n, dtype=bool),
        "survey_household": row // 2,
        "household_weight": np.full(n, 100.0),
        "household_count_people": np.full(n, 2.0),
    }
    return (
        {**frame, "equiv_comparable_net_income": income},
        {**frame, "equiv_comparable_net_income": after},
    )


def _distribution(n, change=None):
    from scottish_budget.national import income_distribution

    before, after = _incomes(n, change)
    return income_distribution(
        {y: before for y in POLICY_YEARS}, {y: after for y in POLICY_YEARS}
    )


def test_a_percentile_is_the_mean_income_of_its_band():
    """Each percentile from the 1st to the 99th, on both sides of each year:
    the mean of the people around it, to the nearest £10, with a band of
    survey households, never one household's income or a count."""
    rows = _distribution(3_000)
    assert len(rows) == 99 * 2 * len(POLICY_YEARS)
    assert {r["side"] for r in rows} == {"baseline", "reform"}
    assert {tuple(sorted(r)) for r in rows} == {
        ("percentile", "side", "survey_households", "value", "year")
    }
    # 30 rows to a percentile, 15 survey households; the median is £84,975
    assert {r["survey_households"] for r in rows} == {"10–29"}
    median = [r["value"] for r in rows if r["percentile"] == 50]
    assert all(abs(value - 84_975) <= 25 for value in median)
    assert all(r["value"] % 10 == 0 for r in rows)
    values = [
        r["value"]
        for r in rows
        if r["side"] == "baseline" and r["year"] == POLICY_YEARS[0]
    ]
    assert values == sorted(values)


def test_a_percentile_on_under_ten_survey_households_is_left_out():
    # Ten rows to a percentile, five survey households
    assert _distribution(1_000) == []


def test_a_percentile_one_or_two_survey_households_move_shows_one_side():
    """Where one or two survey households' incomes change in a band, its
    mean with the measures less its mean under current law would be theirs:
    the band with the measures is left out. Three change: both are shown."""
    # Rows 1500 to 1529 are around the 50th percentile (30 rows each)
    first = 1_500
    for households, shown in ((1, False), (2, False), (3, True)):
        moved = {tuple(range(first, first + 2 * households)): 20.0}
        rows = _distribution(3_000, moved)
        sides = {
            r["side"]
            for r in rows
            if r["percentile"] == 50 and r["year"] == POLICY_YEARS[0]
        }
        assert "baseline" in sides
        assert ("reform" in sides) is shown, households
        # Every other percentile keeps both sides
        assert (
            sum(
                r["side"] == "reform" and r["year"] == POLICY_YEARS[0]
                for r in rows
            )
            == 98 + shown
        )


def test_comparable_income_leaves_out_what_a_calculator_household_never_has():
    """Public spending in kind comes out, and each tax the calculator's form
    does not ask about goes back, so a household of the calculator is placed
    on the income the survey's households are ranked on (review of 2
    December 2026: the duties were left in, and a household read high)."""
    from types import SimpleNamespace

    from scottish_budget.national import (
        ADDED_BACK_BY_THE_PAGE,
        NOT_IN_CALCULATOR_BENEFITS,
        NOT_IN_CALCULATOR_TAXES,
        comparable_net_income,
    )

    asked = []

    def calculate(name, year, map_to=None):
        asked.append((name, year, map_to))
        if name == "household_net_income":
            value = 30_000.0
        elif name in NOT_IN_CALCULATOR_BENEFITS:
            value = 100.0
        else:
            value = 10.0
        return SimpleNamespace(values=np.array([value, value]))

    income = comparable_net_income(SimpleNamespace(calculate=calculate), 2027)
    assert (
        list(income)
        == [
            30_000
            - 100 * len(NOT_IN_CALCULATOR_BENEFITS)
            + 10 * len(NOT_IN_CALCULATOR_TAXES)
        ]
        * 2
    )
    assert {(year, map_to) for _, year, map_to in asked} == {
        (2027, "household")
    }
    assert len(set(NOT_IN_CALCULATOR_TAXES)) == len(NOT_IN_CALCULATOR_TAXES)
    for duty in (
        "fuel_duty",
        "alcohol_duty",
        "tobacco_duty",
        "gambling_duty",
        "vehicle_excise_duty",
        "capital_gains_tax",
    ):
        assert duty in NOT_IN_CALCULATOR_TAXES
    # The page adds back only what the pipeline takes out
    assert set(ADDED_BACK_BY_THE_PAGE) <= set(NOT_IN_CALCULATOR_TAXES)


# --- The package run's store, and the rest of the UK's rules ---------------


class _FakeSim:
    """Answers ``calculate(name, year, map_to=...)`` as a Microsimulation
    does (``.values``) from fixed arrays, and keeps what is set as input.
    A household's array is ``households[name]``, else its row number plus
    one; a person's ``people[name]``, else their row number."""

    def __init__(self, n, households=None, people=None):
        self.n = n
        self.households = households or {}
        self.people = people or {}
        self.inputs = {}

    def calculate(self, name, year, map_to=None):
        import types

        if (name, year) in self.inputs:
            values = self.inputs[(name, year)]
        elif map_to == "person":
            values = self.people.get(name, np.arange(2 * self.n, dtype=float))
        else:
            values = self.households.get(name, np.arange(self.n) + 1.0)
        return types.SimpleNamespace(values=np.asarray(values))

    def set_input(self, name, year, values):
        self.inputs[(name, year)] = np.asarray(values)


def test_the_rest_of_the_uk_is_each_scottish_home_under_englands_rules():
    from scottish_budget.national import _rest_of_uk_rules

    countries = np.array(["SCOTLAND", "WALES", "ENGLAND", "SCOTLAND"], object)
    sim = _FakeSim(4, households={"country": countries})
    assert _rest_of_uk_rules(sim) is sim
    for year in POLICY_YEARS:
        assert sim.inputs[("country", year)].tolist() == [
            "ENGLAND",
            "WALES",
            "ENGLAND",
            "ENGLAND",
        ]


def test_the_store_keeps_the_scottish_rows_of_every_side_and_reads_back_without_pickle():
    import base64
    import io

    from scottish_budget.national import (
        ONE_SIDE_ONLY,
        STORE_FORMAT,
        STORE_HOUSEHOLD,
        STORE_PERSON,
        STORE_PERSON_FIXED,
        STORE_PERSON_FLAGS,
        _store_fixed,
        _store_side,
        encode_store,
    )

    n = 4  # Households 0 and 2 are in Scotland (``_frame``), two people each
    base = {y: _frame(n) for y in POLICY_YEARS}
    for frame in base.values():
        frame["council_tax_band"] = np.array(["A", "B", "C", "D"])
        frame["survey_household"] = np.array([7, 7, 9, 9], dtype=object)
    people = {
        "person_household_id": np.repeat([10, 11, 12, 13], 2),
        "person_benunit_id": np.repeat([20, 21, 22, 23], 2),
        "family_type": np.repeat(["SINGLE", "LONE_PARENT"] * 2, 2),
        "in_relative_poverty_bhc": np.tile([1.0, 0.0], n),
    }
    households = {
        "household_id": np.array([10, 11, 12, 13]),
        "tenure_type": np.array(["RENT_PRIVATELY", "OWNED_OUTRIGHT"] * 2),
        "household_equivalisation_bhc": np.full(n, 1.5),
        "household_net_income": np.array([100.004, 1.0, 300.0, 1.0]),
    }
    sim = _FakeSim(n, households, people)
    arrays = _store_fixed(sim, base)
    for side in ("current_law", "rest_of_uk"):
        arrays.update(_store_side(sim, base, side))
    year = POLICY_YEARS[0]
    h, p = f"{year}.household.", f"{year}.person."
    # The Scottish rows only, in order, each person placed in their household
    assert arrays[h + "survey_household"].tolist() == [7, 9]
    assert arrays[h + "tenure_type"].tolist() == ["RENT_PRIVATELY"] * 2
    assert arrays[p + "household"].tolist() == [0, 0, 1, 1]
    assert arrays[p + "benunit"].tolist() == [0, 0, 1, 1]
    assert (
        arrays[p + "family_type"].tolist() == ["SINGLE"] * 2 + ["SINGLE"] * 2
    )
    for name in STORE_PERSON_FIXED:
        assert arrays[p + name].shape == (4,)
    for side in ("current_law", "rest_of_uk"):
        for name in (
            *STORE_HOUSEHOLD,
            "comparable_net_income",
            "one_side_only",
        ):
            assert arrays[f"{h}{side}.{name}"].shape == (2,)
        assert arrays[f"{h}{side}.household_net_income"].tolist() == [
            100.0,
            300.0,
        ]
        # Each of ONE_SIDE_ONLY is its row number plus one here: one sum
        assert arrays[f"{h}{side}.one_side_only"].tolist() == [
            len(ONE_SIDE_ONLY) * 1.0,
            len(ONE_SIDE_ONLY) * 3.0,
        ]
        for name in STORE_PERSON:
            assert arrays[f"{p}{side}.{name}"].shape == (4,)
        for name in STORE_PERSON_FLAGS:
            assert arrays[f"{p}{side}.{name}"].dtype == bool
        assert (
            arrays[f"{p}{side}.in_relative_poverty_bhc"].tolist()
            == [True, False] * 2
        )
    store = encode_store(arrays)
    assert store["format"] == STORE_FORMAT
    assert store["years"] == list(POLICY_YEARS)
    read = np.load(
        io.BytesIO(base64.b64decode(store["data"])), allow_pickle=False
    )
    assert sorted(read.files) == sorted(arrays)
    for key, values in arrays.items():
        assert read[key].tolist() == values.tolist()
