"""Scotland and the rest of the UK, from the package run's store.

``national.run_package`` keeps, for every Scottish household and the people
in it, the figures under current law, with every measure and under the rest
of the UK's rules (England's), year by year: the store, private, in the
package partial (``national.encode_store``). ``combine`` makes the published
comparisons from it here, so a new comparison or chart needs ``combine``
only, never another run. This module is not in the pipeline fingerprint;
the store it reads is (``national.py``).

A comparison is fair only on what the model works out on both sides. The
net income compared (``comparison_income``) is the household's as the
calculator counts it, and leaves out on both sides:

- council tax and Council Tax Reduction (``LEFT_OUT_TAXES``,
  ``LEFT_OUT_BENEFITS``): the model has the household's Scottish bill, not
  what its home would pay elsewhere, and no Council Tax Reduction for most
  of England, where each council sets its own scheme for working-age
  households;
- what the model gives one side only (``national.ONE_SIDE_ONLY``, one sum):
  England's funded childcare and student support, Wales's childcare offer
  and Healthy Start vouchers, whose Scottish counterparts it does not
  model.

Results for Scotland alone (the Budget's own) keep Council Tax Reduction.
Every figure here is floored as the package run's are: a share or average
on fewer than 3 survey households is withheld.
"""

import base64
import io

import numpy as np

from scottish_budget.national import (
    CHANGE_THRESHOLD_GBP,
    PARTNER,
    STORE_FORMAT,
    cell_movers,
    remainder_partners,
    scottish_deciles,
    survey_households,
    weakest_side,
)
from scottish_budget.publication import (
    DISCLOSURE_FLOOR,
    HEADLINE_FLOOR,
    _floor_problem,
    apply_floor,
    withhold,
)

RUK = "rest_of_uk"
# Scotland's sides, each compared with the rest of the UK's
COMPARED = ("current_law", "with_measures")
LEFT_OUT_TAXES = (
    "council_tax",
    "high_value_council_tax_surcharge",
    "domestic_rates",
)
LEFT_OUT_BENEFITS = ("council_tax_benefit", "one_side_only")

# ``ruk_better_off``: people better or worse off than under the rest of the
# UK's rules (by more than £1 a year, as winners and losers count), and the
# average difference, for all of Scotland and each tenth of income
BETTER_OFF_TABLE = "ruk_better_off"
BETTER_OFF_KEYS = (
    "better_off_share",
    "worse_off_share",
    "avg_difference_gbp",
    "pct_difference",
)
BETTER_OFF_FIELDS = (
    "year",
    "scenario",
    "group",
    *BETTER_OFF_KEYS,
    "survey_households",
    "withheld",
)
ALL = "all"

# ``ruk_income_histogram``: how many people have each income, on the income
# tax curves' axis (``household.CURVE_MAX``), so a reader sees how many sit
# where a household type is better or worse off. One population for each
# kind of curve: who it is, by what income.
HISTOGRAM_TABLE = "ruk_income_histogram"
HISTOGRAM_WIDTH = 5_000
HISTOGRAM_TOP = 150_000
HISTOGRAM_ROUND = 100
HISTOGRAM_KEYS = ("people_in_band",)
HISTOGRAM_FIELDS = (
    "year",
    "population",
    "band_from",
    "band_to",
    "people_in_band",
    "survey_households",
    "withheld",
)
POPULATIONS = {
    "earners": "Adults with earnings, by their own gross earnings",
    "couples": "Couples with earnings, by their joint gross earnings",
    "pensioners": "Pensioners with a private pension, by it",
    "landlords": "Adults with rental profit, by their rental profit",
}


class StoreError(ValueError):
    """The package run's store is not one this module reads."""


def read_store(store: dict) -> dict:
    """The store's arrays by key (``{year}.household.{side}.{name}`` and
    so on), read without pickle."""
    if not isinstance(store, dict) or store.get("format") != STORE_FORMAT:
        raise StoreError(
            f"The package run's store is not in format {STORE_FORMAT}: "
            "re-run the package."
        )
    data = np.load(
        io.BytesIO(base64.b64decode(store["data"])), allow_pickle=False
    )
    return {key: data[key] for key in data.files}


def years_of(arrays: dict) -> list[int]:
    return sorted({int(key.split(".", 1)[0]) for key in arrays})


def household(arrays, year, name, side=None):
    middle = f"{side}." if side else ""
    return arrays[f"{year}.household.{middle}{name}"]


def person(arrays, year, name, side=None):
    middle = f"{side}." if side else ""
    return arrays[f"{year}.person.{middle}{name}"]


def comparison_income(arrays, year, side) -> np.ndarray:
    """Each Scottish household's net income on ``side`` as a comparison
    with the rest of the UK counts it: as the calculator counts it, before
    council tax and without Council Tax Reduction or what the model gives
    one side only."""
    income = np.asarray(
        household(arrays, year, "comparable_net_income", side), dtype=float
    )
    for name in LEFT_OUT_TAXES:
        income = income + household(arrays, year, name, side)
    for name in LEFT_OUT_BENEFITS:
        income = income - household(arrays, year, name, side)
    return income


def _better_off_row(
    year, scenario, group, difference, ruk, weight, people, source
):
    better = difference > CHANGE_THRESHOLD_GBP
    worse = difference < -CHANGE_THRESHOLD_GBP
    total_people = float(people.sum())
    total_weight = float(weight.sum())
    ruk_total = float((ruk * weight).sum())
    row = {
        "year": year,
        "scenario": scenario,
        "group": group,
        "better_off_share": round(
            float(people[better].sum()) / total_people, 4
        )
        if total_people
        else None,
        "worse_off_share": round(float(people[worse].sum()) / total_people, 4)
        if total_people
        else None,
        "avg_difference_gbp": round(
            float((difference * weight).sum()) / total_weight, 2
        )
        if total_weight
        else None,
        "pct_difference": round(
            100 * float((difference * weight).sum()) / ruk_total, 3
        )
        if ruk_total
        else None,
        # The shares rest on their weakest side (better, worse, about the
        # same), the average on the households whose income differs.
        "n_survey_households": min(
            weakest_side(source, weight, better, worse, ~(better | worse)),
            survey_households(source, weight, difference),
        ),
    }
    return row


def outcome_partners(counts, families, floor) -> set:
    """The shown tenths to withhold with those under ``floor``, so that
    subtraction gives none of them back. Scotland's row less the shown
    tenths gives each outcome's total for the withheld tenths together: the
    people better off, worse off and about the same, and the households'
    difference. So for each family of sets (one set of survey households a
    tenth for each outcome, and one for the households whose income differs)
    the households in the withheld tenths together must be none or at least
    ``floor``; while they are not, the shown tenth with the fewest of that
    outcome is withheld too (``national.remainder_partners``), until every
    family holds. A tenth withheld for one outcome counts as withheld for
    the others (review of #74: one worse-off household in a tenth whose
    income changes for five others was given back by the other tenths)."""
    under = {i for i, n in enumerate(counts) if n < floor}
    withheld = set(under)
    while True:
        extra = set()
        for sets in families:
            shown = [0 if i in withheld else n for i, n in enumerate(counts)]
            extra |= remainder_partners(shown, sets, floor)
        extra -= withheld
        if not extra:
            return withheld - under
        withheld |= extra


def better_off(arrays) -> list[dict]:
    """``ruk_better_off``: for each year and each of Scotland's sides
    (current law, every measure), the people in Scotland whose household is
    better or worse off than under the rest of the UK's rules by more than
    £1 a year (shares of people), and the average difference a household
    (£ a year, and as a share of its income under the rest of the UK's
    rules), for all of Scotland and each tenth of income (people's tenths of
    equivalised household net income under current law, as the Budget's
    tenths are). Scotland-wide rows take the headline floor, tenths the
    cell floor; a tenth that subtraction from Scotland's row and the other
    tenths could give back is withheld with its partners, outcome by outcome
    (``outcome_partners``)."""
    rows = []
    for year in years_of(arrays):
        weight = np.asarray(household(arrays, year, "household_weight"), float)
        people = weight * household(arrays, year, "household_count_people")
        source = household(arrays, year, "survey_household")
        equivalised = household(
            arrays, year, "household_net_income", "current_law"
        ) / np.maximum(
            household(arrays, year, "household_equivalisation_bhc"), 1e-9
        )
        tenth = scottish_deciles(equivalised, people)
        ruk = comparison_income(arrays, year, RUK)
        for scenario in COMPARED:
            difference = comparison_income(arrays, year, scenario) - ruk
            everyone = np.ones(len(difference), dtype=bool)
            groups = [(ALL, everyone)] + [
                (str(d), tenth == d) for d in range(1, 11)
            ]
            better = difference > CHANGE_THRESHOLD_GBP
            worse = difference < -CHANGE_THRESHOLD_GBP
            present = weight > 0
            cells, movers, outcomes = [], [], []
            for group, mask in groups:
                cells.append(
                    _better_off_row(
                        year,
                        scenario,
                        group,
                        difference[mask],
                        ruk[mask],
                        weight[mask],
                        people[mask],
                        source[mask],
                    )
                )
                movers.append(
                    cell_movers(source[mask], weight[mask], difference[mask])
                )
                outcomes.append(
                    [
                        set(source[mask & present & side].tolist())
                        for side in (better, worse, ~(better | worse))
                    ]
                )
            tenths = cells[1:]
            counts = [c["n_survey_households"] for c in tenths]
            families = [movers[1:]] + [
                [sides[k] for sides in outcomes[1:]] for k in range(3)
            ]
            partners = outcome_partners(counts, families, DISCLOSURE_FLOOR)
            for i in partners:
                tenths[i] = withhold(tenths[i], BETTER_OFF_KEYS, PARTNER)
            rows += apply_floor(cells[:1], HEADLINE_FLOOR, BETTER_OFF_KEYS)
            rows += apply_floor(tenths, DISCLOSURE_FLOOR, BETTER_OFF_KEYS)
    return rows


def populations(arrays, year) -> dict:
    """Each population of ``POPULATIONS`` as ``(income, weight, survey
    household)`` arrays, one entry a person (a couple for ``couples``)."""
    source = household(arrays, year, "survey_household")[
        person(arrays, year, "household")
    ]
    weight = np.asarray(person(arrays, year, "person_weight"), dtype=float)
    adult = ~np.asarray(person(arrays, year, "is_hbai_dependent_child"), bool)
    earnings = person(arrays, year, "employment_income") + person(
        arrays, year, "self_employment_income"
    )
    out = {}
    earner = adult & (earnings > 0)
    out["earners"] = (earnings[earner], weight[earner], source[earner])
    # A couple counts once, by its first adult, with both adults' earnings
    family = person(arrays, year, "family_type").astype(str)
    in_couple = adult & np.char.startswith(family, "COUPLE")
    unit = person(arrays, year, "benunit")
    joint = np.bincount(
        unit,
        weights=np.where(in_couple, earnings, 0.0),
        minlength=int(unit.max()) + 1 if len(unit) else 0,
    )
    members = np.flatnonzero(in_couple)
    _, first = np.unique(unit[members], return_index=True)
    head = members[first]
    joint_earnings = joint[unit[head]]
    earning = joint_earnings > 0
    out["couples"] = (
        joint_earnings[earning],
        weight[head][earning],
        source[head][earning],
    )
    # Pensioners with a private pension: those with none would fill the
    # first band, and the curve is of a private pension on top of the State
    # Pension (as the other populations hold those with the income only)
    pension = person(arrays, year, "private_pension_income")
    pensioner = (
        person(arrays, year, "hbai_person_type").astype(str) == "PENSIONER"
    ) & (pension > 0)
    out["pensioners"] = (
        pension[pensioner],
        weight[pensioner],
        source[pensioner],
    )
    rent = person(arrays, year, "property_income")
    landlord = adult & (rent > 0)
    out["landlords"] = (rent[landlord], weight[landlord], source[landlord])
    return out


def bands() -> list[tuple[int, int | None]]:
    """The histogram's bands: £5,000 wide up to the curves' top, then one
    open band."""
    edges = list(range(0, HISTOGRAM_TOP, HISTOGRAM_WIDTH))
    return [(lo, lo + HISTOGRAM_WIDTH) for lo in edges] + [
        (HISTOGRAM_TOP, None)
    ]


def income_histogram(arrays) -> list[dict]:
    """``ruk_income_histogram``: for each year and population, the people
    (couples for ``couples``) in each band of income, rounded to the nearest
    100. A band on fewer than 3 survey households is withheld, with a
    partner where the others and a total could give it back."""
    rows = []
    for year in years_of(arrays):
        for name, (income, weight, source) in populations(
            arrays, year
        ).items():
            cells, movers = [], []
            for lo, hi in bands():
                inside = (income >= lo) & ((income < hi) if hi else True)
                inside &= weight > 0
                cells.append(
                    {
                        "year": year,
                        "population": name,
                        "band_from": lo,
                        "band_to": hi,
                        "people_in_band": int(
                            round(
                                float(weight[inside].sum()) / HISTOGRAM_ROUND
                            )
                            * HISTOGRAM_ROUND
                        ),
                        "n_survey_households": int(
                            len(np.unique(source[inside]))
                        ),
                    }
                )
                movers.append(set(np.unique(source[inside]).tolist()))
            counts = [c["n_survey_households"] for c in cells]
            for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
                cells[i] = withhold(cells[i], HISTOGRAM_KEYS, PARTNER)
            rows += apply_floor(cells, DISCLOSURE_FLOOR, HISTOGRAM_KEYS)
    return rows


def tables(store: dict | None) -> dict[str, list]:
    """The published tables made from the package run's store; empty
    while there is none (a package made before the store, or none)."""
    if store is None:
        return {BETTER_OFF_TABLE: [], HISTOGRAM_TABLE: []}
    arrays = read_store(store)
    return {
        BETTER_OFF_TABLE: better_off(arrays),
        HISTOGRAM_TABLE: income_histogram(arrays),
    }


def floor_problems(results: dict) -> list[str]:
    """The tables' rows that break their floor or carry a field that is not
    theirs (an exact count, an id, anything else)."""
    problems = []
    for table, fields, keys in (
        (BETTER_OFF_TABLE, BETTER_OFF_FIELDS, BETTER_OFF_KEYS),
        (HISTOGRAM_TABLE, HISTOGRAM_FIELDS, HISTOGRAM_KEYS),
    ):
        for row in results.get(table, []):
            where = "{} {} {}".format(
                table,
                row.get("year"),
                "/".join(
                    str(row.get(k))
                    for k in ("scenario", "group", "population", "band_from")
                    if k in row
                ),
            )
            extra = sorted(set(row) - set(fields))
            if extra:
                problems.append(f"{where}: fields not published: {extra}")
            floor = (
                HEADLINE_FLOOR
                if table == BETTER_OFF_TABLE and row.get("group") == ALL
                else DISCLOSURE_FLOOR
            )
            problem = _floor_problem(where, row, floor, keys)
            if problem:
                problems.append(problem)
    return problems
