"""Population results for Scotland from the engine, one measure per run.

This loads Microcosm and builds simulations, so it follows the heavy-run
rules in docs/RUNBOOK.md: take the lock, check free memory, and run one
measure per process (``scottish-budget generate --reforms ID``). Within a
run the baseline is built, read and released before the reform is built,
so only one simulation is held at a time.

Each run writes a partial file; ``scottish-budget combine`` merges the
partials into results.json. The arithmetic (``summarise``) is pure numpy
and is tested on synthetic arrays; the engine is never imported by tests.

Distributional basis: Scottish deciles of equivalised household net income,
ranked within Scotland and weighted by people (household weight times
household size), as the Scottish Government's distributional analysis
ranks them. Budgetary impact is static: minus the weighted change in
Scottish household net income.

The disclosure floors count survey households (``survey_households``,
``weakest_side``), not Microcosm rows: several rows share one survey
household (#22). Every floor is 3, CD171's absolute floor, read from
``dashboard/src/lib/disclosureFloors.json``: decile and band cells, and the
Scotland-wide figures (each measure's cost, winners and losers, child
poverty, Scotland against the rest of the UK).
"""

import gc

import numpy as np

from scottish_budget.engine import (
    build_microsimulation,
    simulation_provenance,
    survey_household_ids,
)
from scottish_budget.publication import (
    DISCLOSURE_FLOOR,
    HEADLINE_FLOOR,
    HEADLINE_KEYS,
    VALUE_KEYS,
    apply_floor,
    support_band,
    withhold,
)
from scottish_budget.years import POLICY_YEARS, fiscal_year_label

HOUSEHOLD_VARIABLES = (
    "household_net_income",
    "equiv_household_net_income",
    "household_count_people",
)
# Children as HBAI and the Scottish Government count them: dependent
# children. In policyengine-uk, is_child is everyone under 18.
PERSON_VARIABLES = ("is_hbai_dependent_child", "income_tax")
PACKAGE_ID = "package"
BANDS = ("A", "B", "C", "D", "E", "F", "G", "H")
# Relative poverty, as the page says: below 60% of the year's median. In
# policyengine-uk, in_poverty_bhc and in_poverty_ahc are the absolute line.
POVERTY_VARIABLES = ("in_relative_poverty_bhc", "in_relative_poverty_ahc")
# Poverty is given for all people in Scotland and for HBAI's three groups,
# which add up to them (hbai_person_type: every person is in exactly one).
# Children are the dependent children the child rows have always counted.
ADULT_GROUPS = {"working_age": "WORKING_AGE_ADULT", "pensioners": "PENSIONER"}
POVERTY_GROUPS = ("all", "children", *ADULT_GROUPS)
# Growth is given for each tenth and each fifth of people in Scotland: the
# row's key is the grouping's name.
GROWTH_GROUPINGS = {"decile": 10, "quintile": 5}
# A household gains or loses if its net income moves by more than this.
CHANGE_THRESHOLD_GBP = 1.0
# A cost in £bn is kept to the nearest £0.1m. Scottish measures are small:
# to the nearest £1m, one under £0.5m would be written as 0, and the page
# would say it changes no revenue instead of "under £1m".
COST_DECIMALS = 4
# By age: each person takes the change in the net income of the household
# they live in (the Autumn Budget dashboard's age bands).
AGE_BANDS = (
    ("0-15", 0, 15),
    ("16-24", 16, 24),
    ("25-34", 25, 34),
    ("35-49", 35, 49),
    ("50-64", 50, 64),
    ("65+", 65, 200),
)
ALL_AGES = "all"
# Inequality and growth by decile: equivalised household income as HBAI
# defines it, for each person, before and after housing costs (the incomes
# the pre-measures outlook reads).
HBAI_INCOME = {
    "bhc": "equiv_hbai_household_net_income",
    "ahc": "equiv_hbai_household_net_income_ahc",
}
# Where a household sits among people in Scotland: the mean equivalised
# income of the people in each percentile's band (one percentile wide, around
# it), as the Autumn Budget dashboard's distribution_points. Never one
# household's income; a band on fewer survey households than
# DISTRIBUTION_MIN_HOUSEHOLDS (CD171's advice for a frequency table, above its
# floor of 3) is left out.
DISTRIBUTION_PERCENTILES = tuple(range(1, 100))
DISTRIBUTION_BAND = 1.0
DISTRIBUTION_MIN_HOUSEHOLDS = 10
DISTRIBUTION_ROUND = 10
# What the survey data's household net income holds and a hand-built
# household's never does: public spending in kind, the business rates and
# stamp duty the model attributes to households, and the taxes on spending
# and gains that the calculator's form does not ask about (alcohol, tobacco
# and gambling duty, vehicle excise duty, capital gains tax; the engine counts
# each in household_tax). Taken out, so a household of the calculator can be
# placed on the distribution. Fuel duty is taken out too: the form asks
# petrol spending, so the page adds a household's own fuel duty back before it
# places it (dashboard, household/incomePlace.js, ADDED_BACK), and a household
# that gives its petrol spending sits where one that does not would.
NOT_IN_CALCULATOR_BENEFITS = (
    "nhs_spending",
    "dfe_education_spending",
    "dft_subsidy_spending",
)
# The ones a household of the calculator can have: the page adds them back.
ADDED_BACK_BY_THE_PAGE = ("fuel_duty",)
NOT_IN_CALCULATOR_TAXES = (
    "business_rates",
    "corporate_sdlt",
    "expected_sdlt",
    "expected_ltt",
    "expected_lbtt",
    "alcohol_duty",
    "tobacco_duty",
    "gambling_duty",
    "vehicle_excise_duty",
    "capital_gains_tax",
    *ADDED_BACK_BY_THE_PAGE,
)
# The household scatter's cells: £10,000 bands of net income under current
# law (the last one open, from £100,000) by bands of change in net income.
# The band from -£1 to £1 is "no change", as CHANGE_THRESHOLD_GBP.
SCATTER_INCOME_WIDTH = 10_000
SCATTER_INCOME_MAX = 100_000
SCATTER_CHANGE_EDGES = (
    -2_000,
    -1_000,
    -500,
    -200,
    -100,
    -50,
    -20,
    -1,
    1,
    20,
    50,
    100,
    200,
    500,
    1_000,
    2_000,
)
# Net income is float32 in the engine, so a change of exactly £100 can come
# out a fraction of a penny short of it. The change edges are whole pounds:
# a change this close to a whole pound beyond the band of no change is
# banded as that pound.
SCATTER_EDGE_TOLERANCE_GBP = 0.05
# Weighted households in a cell, to the nearest 100.
SCATTER_ROUND = 100
SCATTER_BINS = {
    "income_width": SCATTER_INCOME_WIDTH,
    "income_max": SCATTER_INCOME_MAX,
    "change_edges": list(SCATTER_CHANGE_EDGES),
    "households_rounded_to": SCATTER_ROUND,
}


def comparable_net_income(sim, year: int) -> np.ndarray:
    """Each household's net income as the household calculator counts it:
    without public spending in kind, and before the taxes a household of the
    calculator does not have (``NOT_IN_CALCULATOR_TAXES``)."""

    def household(name):
        return np.asarray(
            sim.calculate(name, year, map_to="household").values, dtype=float
        )

    income = household("household_net_income")
    for name in NOT_IN_CALCULATOR_BENEFITS:
        income = income - household(name)
    for name in NOT_IN_CALCULATOR_TAXES:
        income = income + household(name)
    return income


def _read(sim, years, distribution=False) -> dict:
    """The arrays a measure's results need, per year, for Scotland; with
    ``distribution``, also each household's income as the calculator counts
    it, adjusted for its size and make-up (the package run's, for where a
    household sits)."""
    out = {}
    for year in years:
        country = sim.calculate("country", year, map_to="household").values
        person_country = sim.calculate("country", year, map_to="person").values
        frame = {
            "in_scotland": country == "SCOTLAND",
            "person_in_scotland": person_country == "SCOTLAND",
            "household_weight": sim.calculate(
                "household_weight", year, map_to="household"
            ).values,
            "person_weight": sim.calculate(
                "person_weight", year, map_to="person"
            ).values,
            "survey_household": survey_household_ids(sim, year),
            "person_survey_household": survey_household_ids(
                sim, year, map_to="person"
            ),
        }
        for name in HOUSEHOLD_VARIABLES:
            frame[name] = sim.calculate(name, year, map_to="household").values
        for name in PERSON_VARIABLES:
            frame[name] = sim.calculate(name, year, map_to="person").values
        for name in POVERTY_VARIABLES:
            frame[name] = sim.calculate(name, year, map_to="person").values
        frame["hbai_person_type"] = np.asarray(
            sim.calculate(
                "hbai_person_type", year, map_to="person"
            ).values.astype(str)
        )
        frame["council_tax_band"] = np.asarray(
            sim.calculate(
                "council_tax_band", year, map_to="household"
            ).values.astype(str)
        )
        # For the tables by age, inequality and growth by decile
        # (``distribution_tables``): each person's age, the net income of
        # the household they live in, and its equivalised HBAI incomes.
        frame["age"] = sim.calculate("age", year, map_to="person").values
        frame["person_household_net_income"] = sim.calculate(
            "household_net_income", year, map_to="person"
        ).values
        for basis, name in HBAI_INCOME.items():
            frame[f"equiv_hbai_{basis}"] = sim.calculate(
                name, year, map_to="person"
            ).values
        if distribution:
            frame["equiv_comparable_net_income"] = comparable_net_income(
                sim, year
            ) / np.asarray(
                sim.calculate(
                    "household_equivalisation_bhc", year, map_to="household"
                ).values,
                dtype=float,
            )
        out[year] = frame
    return out


def scottish_deciles(income, weight) -> np.ndarray:
    """Decile (1 to 10) of each record, by weighted rank of ``income``."""
    income = np.asarray(income, dtype=float)
    weight = np.asarray(weight, dtype=float)
    order = np.argsort(income, kind="stable")
    cumulative = np.cumsum(weight[order])
    total = cumulative[-1] if len(cumulative) else 0.0
    if total <= 0:
        return np.ones(len(income), dtype=int)
    ranks = np.empty(len(income), dtype=int)
    # The decile a record falls in is set by the weight below its midpoint.
    midpoint = (cumulative - weight[order] / 2) / total
    ranks[order] = np.minimum(np.floor(midpoint * 10).astype(int) + 1, 10)
    return ranks


def _resting(weight, change):
    """The rows a value rests on: those with weight whose net income
    changes by more than £1 (``CHANGE_THRESHOLD_GBP``); where none changes
    that much, those whose income changes at all, so a value made of pennies
    rests on the households that make it, not on everyone in the cell."""
    present = np.asarray(weight, dtype=float) > 0
    size = np.abs(np.asarray(change, dtype=float))
    moved = present & (size > CHANGE_THRESHOLD_GBP)
    return moved if moved.any() else present & (size > 0)


def survey_households(source, weight, change) -> int:
    """The number of distinct survey households a cell's value rests on.

    Rows made from one survey household share its ``source`` id and count
    once (#22). A change rests on the households with weight whose net
    income changes by more than £1 (``CHANGE_THRESHOLD_GBP``): as
    ``policyengine.disclosure`` counts support, smaller changes count for
    nothing beside them. A decile where two survey households gain rests on
    those two, however many others it holds or move by pennies. Where none
    changes by more than £1, the value rests on those whose income changes
    at all (one household's 50p rests on that one), and only where none
    changes, so the value is 0, on every household with weight in the cell:
    an empty or thin cell is still withheld, never shown as 0. A row
    without weight counts for nothing.
    """
    source = np.asarray(source)
    rows = _resting(weight, change)
    if not rows.any():
        rows = np.asarray(weight, dtype=float) > 0
    return int(len(np.unique(source[rows])))


def cell_movers(source, weight, change) -> set:
    """The survey households a cell's value rests on, for the partner rule
    (``remainder_partners``): as ``survey_households`` counts them, and none
    where no income changes, since that cell's value is 0."""
    return set(np.asarray(source)[_resting(weight, change)].tolist())


def weakest_side(source, weight, *groups) -> int:
    """The fewest survey households any non-empty group rests on.

    A share or rate splits its rows into groups (gain, lose, little or no
    change), and any group's share can be had from the others by
    subtraction, so every side must clear the floor, as
    ``policyengine.disclosure`` binds a share to its weaker side. Counted
    as ``survey_households`` counts: rows with weight, each survey
    household once. 0 when every group is empty.
    """
    source = np.asarray(source)
    present = np.asarray(weight, dtype=float) > 0
    counts = [
        len(np.unique(source[present & np.asarray(group, dtype=bool)]))
        for group in groups
    ]
    return int(min([c for c in counts if c], default=0))


PARTNER = "withheld with another cell, so subtraction cannot recover it"


def remainder_partners(counts, movers, floor) -> set:
    """Shown cells to withhold with the cells under ``floor``.

    A measure's deciles add up to its cost, which is published, so the
    cost minus the shown deciles gives back the withheld ones together.
    Their movers (``movers``: the survey households whose net income
    changes, one set per cell) must then be none or at least ``floor``.
    While they are not, the shown cell with the fewest movers is withheld
    too, as ``policyengine.disclosure`` resolves a recoverable remainder.
    If no shown cell has movers and they are still fewer than ``floor``,
    the measure's movers are all in withheld cells: a cost published on a
    lower floor than the cells' would give them back, and the cells
    showing 0 would say where they are. So every cell is withheld. (With
    the floors equal, the cost is then withheld too.) ``counts`` are
    the cells' ``survey_households``.
    """
    under = {i for i, n in enumerate(counts) if n < floor}
    extra = set()
    while True:
        hidden = set().union(*(movers[i] for i in under | extra))
        if not hidden or len(hidden) >= floor:
            return extra
        shown = [
            i
            for i in range(len(counts))
            if i not in under | extra and movers[i]
        ]
        if not shown:
            return set(range(len(counts))) - under
        extra.add(min(shown, key=lambda i: (len(movers[i]), i)))


def summarise(measure_id: str, base: dict, reform: dict) -> dict:
    """Costs, decile cells, winners and losers, child poverty, and whether
    any Scottish household's income changes by more than £1 in each year
    (``any_change``, never published: a run that changes nobody is
    flagged, by ``generate`` and in the receipt's ``changes_nobody``)."""
    figures, cells, winners, poverty = [], [], [], []
    any_change = {}
    for year in POLICY_YEARS:
        b, r = base[year], reform[year]
        scot = b["in_scotland"]
        w = b["household_weight"][scot]
        source = b["survey_household"][scot]
        change = (r["household_net_income"] - b["household_net_income"])[scot]
        figures.append(
            {
                "year": year,
                "label": fiscal_year_label(year),
                "value_bn": round(
                    -float((change * w).sum()) / 1e9, COST_DECIMALS
                ),
                "n_survey_households": survey_households(source, w, change),
            }
        )
        people_w = w * b["household_count_people"][scot]
        decile = scottish_deciles(
            b["equiv_household_net_income"][scot], people_w
        )
        net = b["household_net_income"][scot]
        moved = (w > 0) & (np.abs(change) > CHANGE_THRESHOLD_GBP)
        any_change[str(year)] = bool(moved.any())
        year_cells, movers = [], []
        for d in range(1, 11):
            mask = decile == d
            wd = w[mask]
            total_w = wd.sum()
            avg = (
                float((change[mask] * wd).sum() / total_w) if total_w else 0.0
            )
            base_total = float((net[mask] * wd).sum())
            pct = (
                100 * float((change[mask] * wd).sum()) / base_total
                if base_total
                else None
            )
            year_cells.append(
                {
                    "measure_id": measure_id,
                    "year": year,
                    "decile": d,
                    "avg_change_gbp": round(avg, 2),
                    "pct_change": None if pct is None else round(pct, 3),
                    "n_records": int(mask.sum()),
                    "n_survey_households": survey_households(
                        source[mask], wd, change[mask]
                    ),
                }
            )
            movers.append(cell_movers(source[mask], wd, change[mask]))
        counts = [c["n_survey_households"] for c in year_cells]
        for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
            year_cells[i] = withhold(year_cells[i], VALUE_KEYS, PARTNER)
        cells += year_cells
        gain = change > CHANGE_THRESHOLD_GBP
        lose = change < -CHANGE_THRESHOLD_GBP
        winners.append(
            {
                "measure_id": measure_id,
                "year": year,
                "gain_share": round(
                    float(people_w[gain].sum() / people_w.sum()), 4
                ),
                "lose_share": round(
                    float(people_w[lose].sum() / people_w.sum()), 4
                ),
                "n_records": int(scot.sum()),
                "n_survey_households": weakest_side(
                    source, w, gain, lose, ~(gain | lose)
                ),
            }
        )
        pscot = np.asarray(b["person_in_scotland"], dtype=bool)
        pw = b["person_weight"]
        kind = np.asarray(b["hbai_person_type"]).astype(str)
        groups = {
            "all": pscot,
            "children": pscot & b["is_hbai_dependent_child"].astype(bool),
            **{g: pscot & (kind == t) for g, t in ADULT_GROUPS.items()},
        }
        for basis, name in (
            ("bhc", "in_relative_poverty_bhc"),
            ("ahc", "in_relative_poverty_ahc"),
        ):
            for group, mask in groups.items():
                before = float((b[name][mask] * pw[mask]).sum())
                after = float((r[name][mask] * pw[mask]).sum())
                people = float(pw[mask].sum())
                was = b[name][mask].astype(bool)
                now = r[name][mask].astype(bool)
                poverty.append(
                    {
                        "measure_id": measure_id,
                        "year": year,
                        "group": group,
                        "basis": basis,
                        "baseline_rate": round(before / people, 4)
                        if people > 0
                        else None,
                        "reform_rate": round(after / people, 4)
                        if people > 0
                        else None,
                        "change_count": round(after - before),
                        "n_records": int(mask.sum()),
                        # Poor and not poor before and after, and the
                        # people whose status changes (the change count
                        # rests on them, and the two rates give it back).
                        "n_survey_households": weakest_side(
                            b["person_survey_household"][mask],
                            pw[mask],
                            was,
                            ~was,
                            now,
                            ~now,
                            was != now,
                        ),
                    }
                )
    return {
        "measure_id": measure_id,
        "budgetary_impact": apply_floor(
            figures, HEADLINE_FLOOR, HEADLINE_KEYS
        ),
        "decile_impact": apply_floor(cells, DISCLOSURE_FLOOR),
        "winners_losers": apply_floor(winners, HEADLINE_FLOOR, HEADLINE_KEYS),
        "poverty": apply_floor(poverty, HEADLINE_FLOOR, HEADLINE_KEYS),
        "any_change": any_change,
    }


def group_means(income, weight, count) -> tuple[np.ndarray, np.ndarray]:
    """Each income group's mean income, and each person's group (1 is the
    lowest). ``count`` is 10 (tenths) or 5 (fifths, two tenths each), people
    ranked by ``income`` and weighted as ``scottish_deciles`` ranks them. A
    group's mean is the weighted mean income of the people in it; a group
    without weight has nan."""
    income = np.asarray(income, dtype=float)
    weight = np.asarray(weight, dtype=np.float64)
    decile = scottish_deciles(income, weight)
    group = decile if count == 10 else (decile + 1) // 2
    means = np.full(count, np.nan)
    for g in range(1, count + 1):
        members = (group == g) & (weight > 0)
        if members.any():
            means[g - 1] = np.average(income[members], weights=weight[members])
    return means, group


def gini(values, weights) -> float:
    """Weighted Gini from the Lorenz curve, as ``outlook.gini``."""
    values = np.asarray(values, dtype=float)
    weights = np.asarray(weights, dtype=float)
    order = np.argsort(values, kind="stable")
    v, w = values[order], weights[order]
    share = w / w.sum()
    lorenz = np.cumsum(v * w) / np.sum(v * w)
    before = np.concatenate([[0.0], lorenz[:-1]])
    return float(1 - np.sum(share * (lorenz + before)))


def _age_cell(measure_id, year, band, change, weight, source) -> dict:
    total = weight.sum()
    return {
        "measure_id": measure_id,
        "year": year,
        "age_band": band,
        "avg_change_gbp": round(float((change * weight).sum() / total), 2)
        if total
        else 0.0,
        "n_survey_households": survey_households(source, weight, change),
    }


def by_age(measure_id, year, b, r) -> list:
    """The mean change in the net income of the household each person
    lives in, by age band and for everyone, for people in Scotland. The
    bands and their populations give the row for everyone back, so a band
    under the floor takes a partner with it (``remainder_partners``)."""
    scot = b["person_in_scotland"]
    weight = np.asarray(b["person_weight"], dtype=float)[scot]
    source = np.asarray(b["person_survey_household"])[scot]
    age = np.asarray(b["age"], dtype=float)[scot]
    change = (
        np.asarray(r["person_household_net_income"], dtype=float)
        - np.asarray(b["person_household_net_income"], dtype=float)
    )[scot]
    cells, movers = [], []
    for band, low, high in AGE_BANDS:
        mask = (age >= low) & (age <= high)
        cells.append(
            _age_cell(
                measure_id,
                year,
                band,
                change[mask],
                weight[mask],
                source[mask],
            )
        )
        movers.append(cell_movers(source[mask], weight[mask], change[mask]))
    counts = [c["n_survey_households"] for c in cells]
    for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
        cells[i] = withhold(cells[i], VALUE_KEYS, PARTNER)
    cells.append(_age_cell(measure_id, year, ALL_AGES, change, weight, source))
    return cells


def inequality_and_growth(
    measure_id, year, b, r, ratio_before, moved_before
) -> tuple:
    """For each income basis: the change in the Gini coefficient, and the
    change the measure makes to each income group's growth on the year
    before, for tenths (``decile``) and fifths (``quintile``) of people.

    A group's figure is its mean income: the people in it, ranked by income
    under current law each year (10 tenths, or 5 fifths of two tenths each;
    people in Scotland, weighted), so the two sides hold the same people and
    nobody crosses a group's edge. Ranked afresh on each side, a few heavily
    weighted people crossing an edge moved the means even in a year with no
    policy change (PolicyEngine/uk-scottish-budget-2027-28#65, review of 4
    December 2026). ``ratio`` is that mean with the measure over the one
    under current law; the effect on the year's growth is this year's ratio
    over last year's, less one (``ratio_before``: all ones before the first
    policy year, when the two sides are the same). Growth with the measure
    is then ``(1 + baseline growth) * (1 + value) - 1``. A figure rests on
    the group's survey households whose equivalised income changes. (The
    Gini rests on all of Scotland's.)

    Where nobody in a group changes, a 0 rests on everyone in it. A figure
    that is not 0 then comes from the year before, whose ratio it undoes,
    and rests on the group's households that changed in that year
    (``moved_before``).

    Returns ``(gini_rows, growth_rows, ratios, moved)``."""
    scot = b["person_in_scotland"]
    weight = np.asarray(b["person_weight"], dtype=float)[scot]
    source = np.asarray(b["person_survey_household"])[scot]
    gini_rows, growth_rows, ratios, moved = [], [], {}, {}
    for basis in HBAI_INCOME:
        before = np.asarray(b[f"equiv_hbai_{basis}"], dtype=float)[scot]
        after = np.asarray(r[f"equiv_hbai_{basis}"], dtype=float)[scot]
        change = after - before
        gini_rows.append(
            {
                "measure_id": measure_id,
                "year": year,
                "basis": basis,
                "value": round(gini(after, weight) - gini(before, weight), 5),
                "n_survey_households": survey_households(
                    source, weight, change
                ),
            }
        )
        ratios[basis], moved[basis] = {}, {}
        for grouping, count in GROWTH_GROUPINGS.items():
            # A fifth is two tenths: 1 and 2, 3 and 4, ... Ranked under
            # current law: with the measure, each group holds the same people.
            under, member = group_means(before, weight, count)
            earlier = ratio_before[basis][grouping]
            ratio = np.ones(count)
            movers = np.zeros(count, dtype=int)
            for g in range(1, count + 1):
                in_group = member == g
                people = in_group & (weight > 0)
                if under[g - 1] > 0 and people.any():
                    over = np.average(after[people], weights=weight[people])
                    ratio[g - 1] = over / under[g - 1]
                value = round(float(ratio[g - 1] / earlier[g - 1] - 1), 5)
                cell = source[in_group], weight[in_group], change[in_group]
                movers[g - 1] = len(cell_movers(*cell))
                rests = survey_households(*cell)
                if value and not movers[g - 1]:
                    rests = int(moved_before[basis][grouping][g - 1])
                growth_rows.append(
                    {
                        "measure_id": measure_id,
                        "year": year,
                        "basis": basis,
                        grouping: g,
                        "value": value,
                        "n_survey_households": rests,
                    }
                )
            ratios[basis][grouping] = ratio
            moved[basis][grouping] = movers
    return gini_rows, growth_rows, ratios, moved


def scatter_cells(measure_id, year, b, r) -> list:
    """Households in Scotland by band of net income under current law and
    band of change in net income: the weighted households in each cell, to
    the nearest ``SCATTER_ROUND``. A cell resting on fewer than the floor
    of survey households is left out, never written as a withheld row, so
    the table holds no count for it.

    An income band holds the same households in every measure's run, so a
    run that shows the whole band gives its total, and that total less
    another run's shown cells gives that run's left-out cells together.
    They must then rest on no survey household or on at least the floor:
    while they do not, the shown cell on the fewest survey households is
    left out too (``remainder_partners``)."""
    scot = b["in_scotland"]
    weight = np.asarray(b["household_weight"], dtype=float)[scot]
    source = np.asarray(b["survey_household"])[scot]
    income = np.asarray(b["household_net_income"], dtype=float)[scot]
    change = np.asarray(r["household_net_income"], dtype=float)[scot] - income
    present = weight > 0
    band = np.minimum(
        np.floor(np.maximum(income, 0) / SCATTER_INCOME_WIDTH)
        * SCATTER_INCOME_WIDTH,
        SCATTER_INCOME_MAX,
    ).astype(int)
    edges = np.asarray(SCATTER_CHANGE_EDGES, dtype=float)
    # A float a fraction of a penny off a whole pound is that pound
    # (SCATTER_EDGE_TOLERANCE_GBP), so the £100 payment is never banded
    # as £50 to £100. Not at ±£1: a loss of just over £1 stays a loss.
    whole = np.round(change)
    banded = np.where(
        (np.abs(change - whole) < SCATTER_EDGE_TOLERANCE_GBP)
        & (np.abs(whole) > CHANGE_THRESHOLD_GBP),
        whole,
        change,
    )
    # The band from -1 to 1 holds a change of exactly £1 either way, as a
    # household gains or loses only by more than £1.
    step = np.where(
        np.abs(change) <= CHANGE_THRESHOLD_GBP,
        int(np.searchsorted(edges, 0.0)),
        np.searchsorted(edges, banded, side="right"),
    )
    rows = []
    for income_band in sorted(set(band[present].tolist())):
        in_band = present & (band == income_band)
        steps = sorted(set(step[in_band].tolist()))
        sources, households = [], []
        for index in steps:
            cell = in_band & (step == index)
            sources.append(set(np.unique(source[cell]).tolist()))
            households.append(
                int(
                    round(float(weight[cell].sum()) / SCATTER_ROUND)
                    * SCATTER_ROUND
                )
            )
        # A cell that rounds to no households is left out as well; it
        # counts with the cells under the floor.
        counts = [
            len(found) if shown > 0 else 0
            for found, shown in zip(sources, households, strict=True)
        ]
        left_out = {
            i for i, n in enumerate(counts) if n < DISCLOSURE_FLOOR
        } | remainder_partners(counts, sources, DISCLOSURE_FLOOR)
        for i, index in enumerate(steps):
            if i in left_out:
                continue
            rows.append(
                {
                    "measure_id": measure_id,
                    "year": year,
                    "income_band": int(income_band),
                    "change_band": None
                    if index == 0
                    else SCATTER_CHANGE_EDGES[index - 1],
                    "change_band_upper": None
                    if index == len(SCATTER_CHANGE_EDGES)
                    else SCATTER_CHANGE_EDGES[index],
                    "households": households[i],
                    "survey_households": support_band(len(sources[i])),
                }
            )
    return rows


def distribution_tables(measure_id: str, base: dict, reform: dict) -> dict:
    """The tables beside ``summarise``'s: by age, the Gini coefficient,
    growth by tenth and by fifth, and the household scatter, for each
    policy year."""
    ages, ginis, growth, scatter = [], [], [], []
    ratio_before = {
        basis: {g: np.ones(n) for g, n in GROWTH_GROUPINGS.items()}
        for basis in HBAI_INCOME
    }
    moved_before = {
        basis: {g: np.zeros(n, int) for g, n in GROWTH_GROUPINGS.items()}
        for basis in HBAI_INCOME
    }
    for year in POLICY_YEARS:
        b, r = base[year], reform[year]
        ages += by_age(measure_id, year, b, r)
        gini_rows, growth_rows, ratio_before, moved_before = (
            inequality_and_growth(
                measure_id, year, b, r, ratio_before, moved_before
            )
        )
        ginis += gini_rows
        growth += growth_rows
        scatter += scatter_cells(measure_id, year, b, r)
    return {
        "age_impact": apply_floor(ages, DISCLOSURE_FLOOR),
        "gini_change": apply_floor(ginis, HEADLINE_FLOOR),
        "growth_effect": apply_floor(growth, DISCLOSURE_FLOOR),
        "household_scatter": scatter,
    }


def percentile_bands(income, people) -> np.ndarray:
    """Each household's percentile in a person-weighted income distribution
    (the whole percentile its middle person is nearest to, 0 to 100).
    ``people`` is each household's weight times its size; a household with
    none is in no band (-1)."""
    income = np.asarray(income, dtype=float)
    people = np.asarray(people, dtype=float)
    bands = np.full(len(income), -1)
    keep = np.flatnonzero(people > 0)
    if not len(keep):
        return bands
    order = keep[np.argsort(income[keep], kind="stable")]
    upper = np.cumsum(people[order]) / people[order].sum() * 100
    middle = upper - people[order] / people[order].sum() * 100 / 2
    bands[order] = np.floor(middle / DISTRIBUTION_BAND + 0.5).astype(int)
    return bands


def income_distribution(base: dict, reform: dict) -> list:
    """Percentiles of equivalised household net income among people in
    Scotland, for each policy year: ``baseline`` ranks everyone's income
    under current law, ``reform`` everyone's with every measure. A
    percentile's income is the person-weighted mean of the households in its
    band (``percentile_bands``), to the nearest £10, so it is never one
    household's own. A band on fewer survey households than
    ``DISTRIBUTION_MIN_HOUSEHOLDS`` is left out; so is a ``reform`` band
    where the income of one or two survey households changes, as its gap to
    the ``baseline`` band would rest on them. The page places a household on
    the two curves."""
    rows = []
    for year in POLICY_YEARS:
        scot = base[year]["in_scotland"]
        source = np.asarray(base[year]["survey_household"])[scot]
        people = (
            np.asarray(base[year]["household_weight"], dtype=float)
            * np.asarray(base[year]["household_count_people"], dtype=float)
        )[scot]
        incomes = {
            side: np.asarray(
                frame[year]["equiv_comparable_net_income"], dtype=float
            )[scot]
            for side, frame in (("baseline", base), ("reform", reform))
        }
        bands = {
            side: percentile_bands(income, people)
            for side, income in incomes.items()
        }
        change = incomes["reform"] - incomes["baseline"]
        for side, income in incomes.items():
            for percentile in DISTRIBUTION_PERCENTILES:
                band = bands[side] == percentile
                households = len(np.unique(source[band]))
                if households < DISTRIBUTION_MIN_HOUSEHOLDS:
                    continue
                either = band | (bands["baseline"] == percentile)
                movers = len(
                    cell_movers(source[either], people[either], change[either])
                )
                if side == "reform" and 0 < movers < DISCLOSURE_FLOOR:
                    continue
                weight = people[band]
                mean = float((income[band] * weight).sum() / weight.sum())
                rows.append(
                    {
                        "year": year,
                        "side": side,
                        "percentile": percentile,
                        "value": int(
                            round(mean / DISTRIBUTION_ROUND)
                            * DISTRIBUTION_ROUND
                        ),
                        "survey_households": support_band(households),
                    }
                )
    return rows


def run_measure(measure, dataset_path=None) -> dict:
    """One measure against its baseline (custom if the measure has one)."""
    reform = measure.reform
    baseline_scenario = (
        reform.to_baseline_scenario() if reform.has_custom_baseline() else None
    )
    sim = build_microsimulation(dataset_path, baseline_scenario)
    provenance = simulation_provenance(sim)
    base = _read(sim, POLICY_YEARS)
    del sim
    gc.collect()
    reform_scenario = reform.to_scenario()
    if baseline_scenario is not None:
        # The reform is scored against the custom baseline, so it runs on
        # top of it.
        reform_scenario = baseline_scenario + reform_scenario
    sim = build_microsimulation(dataset_path, reform_scenario)
    changed = _read(sim, POLICY_YEARS)
    del sim
    gc.collect()
    out = summarise(measure.id, base, changed)
    out.update(distribution_tables(measure.id, base, changed))
    out["provenance"] = provenance
    out["custom_baseline"] = baseline_scenario is not None
    return out


def by_council_tax_band(measure_id: str, base: dict, reform: dict) -> list:
    """Average change in household net income by council tax band."""
    cells = []
    for year in POLICY_YEARS:
        b, r = base[year], reform[year]
        scot = b["in_scotland"]
        w = b["household_weight"][scot]
        change = (r["household_net_income"] - b["household_net_income"])[scot]
        source = b["survey_household"][scot]
        band = b["council_tax_band"][scot]
        year_cells, movers = [], []
        for name in BANDS:
            mask = band == name
            total = w[mask].sum()
            year_cells.append(
                {
                    "measure_id": measure_id,
                    "year": year,
                    "band": name,
                    "avg_change_gbp": round(
                        float((change[mask] * w[mask]).sum() / total), 2
                    )
                    if total
                    else None,
                    "n_records": int(mask.sum()),
                    "n_survey_households": survey_households(
                        source[mask], w[mask], change[mask]
                    ),
                }
            )
            movers.append(cell_movers(source[mask], w[mask], change[mask]))
        # The bands add up to the package's change, which the measures'
        # costs come close to: a withheld band must not come back.
        counts = [c["n_survey_households"] for c in year_cells]
        for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
            year_cells[i] = withhold(year_cells[i], VALUE_KEYS, PARTNER)
        cells += year_cells
    return apply_floor(cells, DISCLOSURE_FLOOR)


def scotland_vs_rest_of_uk(base: dict, reform: dict, twin: dict) -> list:
    """Share of Scottish income taxpayers paying less, the same or more
    income tax than on the rest-of-UK schedule, before and after."""
    rows = []
    for year in POLICY_YEARS:
        b = base[year]
        payer = b["person_in_scotland"] & (b["income_tax"] > 0)
        w = b["person_weight"][payer]
        source = b["person_survey_household"][payer]
        ruk = twin[year]["income_tax"][payer]
        for scenario, frame in (
            ("current_law", b),
            ("with_measures", reform[year]),
        ):
            ours = frame["income_tax"][payer]
            less = ours < ruk - 1
            more = ours > ruk + 1
            rows.append(
                {
                    "year": year,
                    "scenario": scenario,
                    "share_paying_less": round(
                        float(w[less].sum() / w.sum()), 4
                    ),
                    "share_paying_more": round(
                        float(w[more].sum() / w.sum()), 4
                    ),
                    "taxpayers": round(float(w.sum())),
                    "n_records": int(payer.sum()),
                    "n_survey_households": weakest_side(
                        source, w, less, more, ~(less | more)
                    ),
                }
            )
    return apply_floor(rows, HEADLINE_FLOOR, HEADLINE_KEYS)


def _rest_of_uk_schedule(sim):
    """Every person taxed on the rest-of-UK income tax schedule."""
    count = sim.populations["person"].count
    for year in POLICY_YEARS:
        sim.set_input(
            "pays_scottish_income_tax", year, np.zeros(count, dtype=bool)
        )
    return sim


def run_package(measures, dataset_path=None) -> dict:
    """Every scored measure together, against current law: the figures
    that do not add up across measures (winners and losers, poverty,
    council tax bands, Scotland against the rest of the UK), and the income
    distribution a household is placed on. Three simulations, built and
    released one at a time."""
    from policyengine_uk.utils.scenario import Scenario

    scenario = None
    for m in measures:
        part = m.reform.to_scenario()
        scenario = part if scenario is None else scenario + part
    sim = build_microsimulation(dataset_path, None)
    provenance = simulation_provenance(sim)
    base = _read(sim, POLICY_YEARS, distribution=True)
    del sim
    gc.collect()
    sim = build_microsimulation(dataset_path, scenario)
    changed = _read(sim, POLICY_YEARS, distribution=True)
    del sim
    gc.collect()
    sim = build_microsimulation(
        dataset_path, Scenario(simulation_modifier=_rest_of_uk_schedule)
    )
    twin = _read(sim, POLICY_YEARS)
    del sim
    gc.collect()
    out = summarise(PACKAGE_ID, base, changed)
    out.update(distribution_tables(PACKAGE_ID, base, changed))
    out["council_tax_bands"] = by_council_tax_band(PACKAGE_ID, base, changed)
    out["scotland_vs_rest_of_uk"] = scotland_vs_rest_of_uk(base, changed, twin)
    out["income_distribution"] = income_distribution(base, changed)
    out["measures"] = [m.id for m in measures]
    out["provenance"] = provenance
    return out
