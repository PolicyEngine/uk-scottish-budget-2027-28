"""The pre-measures outlook for Scotland: the baseline, year by year,
computed once and kept.

The Outlook tab's Living standards and Poverty sub-tabs show current law in
Scotland from 2024-25 to 2031-32: policyengine-uk's current law on the
forecast overlay, with the decisions made before the 3 December 2026
statement that the overlay adds (``scottish_budget.forecast``). None of it
depends on the Budget's measures, so it is computed once, kept as a file,
and never re-run with the measures.

Two stages, as the Autumn Budget 2026 dashboard's living-standards outlook
(``uk_budget_data.living_standards``: ``projections.py`` and ``build.py``):

1. ``run_projections``: one current-law simulation on the certified bundle
   (``engine.build_microsimulation(dataset, None)``, so ``with_forecast``),
   read year by year for the people in Scotland. Exact figures, each with
   the distinct survey households on every side it rests on, and the
   forecast's price indices. Saved to ``data_outputs/outlook/`` (git-ignored:
   exact counts are never committed). Heavy: run it under the lock
   (``make outlook``), one simulation of about 4 minutes.
2. ``build_outlook``: no engine, seconds. Every figure is floored on survey
   households, counts become bands, incomes are put in 2027-28 prices, and
   the document is written to ``dashboard/public/data/outlook.json``
   (``make outlook-file``).

Measures. Incomes follow HBAI: equivalised household net income before and
after housing costs, with the person as the unit (each household counted
once per member). Absolute poverty is policyengine-uk's ``in_poverty_bhc``
and ``in_poverty_ahc``: below 60% of the 2024-25 UK median, held constant
in real terms. Relative poverty is ``in_relative_poverty_bhc`` and
``in_relative_poverty_ahc``: below 60% of the year's UK median, as the
Scottish Government measures it. The page opens on absolute poverty before
housing costs (María Juaristi, 2 December 2026), as the Autumn Budget
dashboard does. Depth is the share of people in Scotland below 40%, 50% and
60% of the same median. Deciles rank people in Scotland against each other
(``national.scottish_deciles``), as the rest of the dashboard does. Median
income and the Gini coefficient are also given for the UK, for comparison.

Disclosure. Every figure needs 3 survey households (not Microcosm rows) on
each side it rests on: a rate on the people in and out of poverty, a decile
on its own households. Figures published side by side in one year can be
subtracted, so:
- the depth shares are nested, and every slice between them (below 40%,
  40% to 50%, 50% to 60%, above 60%) must clear the floor;
- where one group's rate is withheld, the rest of that year's groups go
  with it, so the total cannot give it back.
Differences between a figure's years are not a disclosure concern (María's
ruling, 1 December 2026). As a precaution, a rate whose change from the
year before rests on one or two survey households (those whose status
changes, as the package run counts "changing status") is still withheld.
That check compares each year with the one before only: it does not look
across a withheld year, or follow people who move between groups.

Stale files. The projections and the public file record the engine pair,
the dataset, the forecast with the baseline layer it carries, and the code
that made them (``fingerprints``), including the engine and forecast
helpers the run imports inside functions (``_run_helpers``).
``build_outlook`` refuses projections
from another engine, dataset, forecast or run code, and a default test
refuses a committed file whose fingerprints are not the repository's
(``stale_reasons``). A change of floors or of this module's second stage
needs ``make outlook-file`` only.
"""

import json
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

from scottish_budget.data_build import DATA_BUILD
from scottish_budget.fingerprint import (
    _describe,
    _digest,
    forecast_fingerprint,
)
from scottish_budget.forecast import forecast_record
from scottish_budget.national import scottish_deciles, weakest_side
from scottish_budget.publication import (
    BAND_MOST,
    DISCLOSURE_FLOOR,
    FLOORS_FILE,
    HEADLINE_FLOOR,
    apply_floor,
    withhold,
)
from scottish_budget.years import BUDGET_YEAR, fiscal_year_label

ROOT = Path(__file__).resolve().parents[2]
PROJECTIONS_FILE = ROOT / "data_outputs" / "outlook" / "projections.json"
PUBLIC_FILE = ROOT / "dashboard" / "public" / "data" / "outlook.json"

# 2024-25, the data year, to 2031-32, the last policy year (2030-31 is the
# year of the child poverty targets).
FIRST_YEAR = 2024
END_YEAR = 2031
YEARS = tuple(range(FIRST_YEAR, END_YEAR + 1))
# Incomes in 2027-28 prices, the Budget year, as on the rest of the page.
PRICE_BASE_YEAR = BUDGET_YEAR
BASES = ("bhc", "ahc")
INCOME_VARIABLES = {
    "bhc": "equiv_hbai_household_net_income",
    "ahc": "equiv_hbai_household_net_income_ahc",
}
POVERTY_VARIABLES = {
    "absolute_bhc": "in_poverty_bhc",
    "absolute_ahc": "in_poverty_ahc",
    "relative_bhc": "in_relative_poverty_bhc",
    "relative_ahc": "in_relative_poverty_ahc",
}
# The absolute lines: 60% of the 2024-25 median, held in real terms.
ABSOLUTE_LINES = {
    "bhc": "poverty_threshold_bhc",
    "ahc": "poverty_threshold_ahc",
}
POVERTY_LINE_SHARE = 0.6
# hbai_person_type: each person in one group, as HBAI counts them.
PERSON_TYPES = {
    "children": "CHILD",
    "working_age": "WORKING_AGE_ADULT",
    "pensioners": "PENSIONER",
}
GROUPS = ("all", *PERSON_TYPES)
# Poverty by group, as the Autumn Budget 2026 dashboard's outlook splits it
# (uk_budget_data.living_standards.projections): tenure and family type
# divide all people; two more divide children. ``of`` is the group in
# ``poverty`` that a split divides.
TENURE = {
    "OWNED_OUTRIGHT": "owned_outright",
    "OWNED_WITH_MORTGAGE": "mortgage",
    "RENT_FROM_COUNCIL": "social_rent",
    "RENT_FROM_HA": "social_rent",
    "RENT_PRIVATELY": "private_rent",
}
POVERTY_SPLITS = (
    {
        "id": "tenure",
        "label": "Tenure",
        "of": "all",
        "groups": (
            ("owned_outright", "Outright owners"),
            ("mortgage", "Mortgage holders"),
            ("social_rent", "Social renters"),
            ("private_rent", "Private renters"),
        ),
    },
    {
        "id": "family_type",
        "label": "Family type",
        "of": "all",
        "groups": (
            ("lone_parent", "People in lone-parent families"),
            (
                "couple_with_children",
                "People in couple families with children",
            ),
            ("single_no_children", "Single adults without children"),
            ("couple_no_children", "Couples without children"),
            ("pensioner", "People in pensioner families"),
        ),
    },
    {
        "id": "children_by_parents",
        "label": "Children: lone parent or couple",
        "of": "children",
        "groups": (
            ("lone_parent", "Children in lone-parent families"),
            ("couple", "Children in couple families"),
        ),
    },
    {
        "id": "children_by_number",
        "label": "Children by number of children",
        "of": "children",
        "groups": (
            ("one_child", "Children in one-child families"),
            ("two_children", "Children in two-child families"),
            (
                "three_plus_children",
                "Children in families with three or more children",
            ),
        ),
    },
)
# A split is published only when every one of its groups rests on this many
# survey households in every year: a smaller group's rate moves by points
# when one or two households cross the line (María Juaristi, 2 December
# 2026).
SPLIT_MIN_HOUSEHOLDS = 30
# Growth is given for tenths and for fifths of people (a fifth is two
# tenths); each has its own table.
GROWTH_GROUPINGS = {"decile": 10, "quintile": 5}
# Depth: shares of the median income each poverty measure is drawn from.
DEPTH_PERCENTS = (40, 50, 60)
# The forecast's price indices (gov.economic_assumptions.indices.obr).
PRICE_INDICES = {
    "bhc": "consumer_price_index",
    "ahc": "consumer_price_index_ahc",
}
STATUS = "pre-measures outlook"
# A file not made from a run on the certified data (a test's synthetic
# projections through --projections): the page's release check refuses it
# (meta.placeholder, and "synthetic" in status and notice).
SYNTHETIC_STATUS = "synthetic test file: never release"
SYNTHETIC_NOTICE = (
    "Synthetic figures for testing the page, not results from the data."
)
VALUE = ("value",)
PARTNER_REASON = (
    "withheld with another group, so the total cannot give it back"
)


class OutlookError(ValueError):
    pass


# --- arithmetic on arrays (pure numpy; tested on synthetic arrays) ---------


def wquantile(values, weights, q) -> float:
    """Weighted quantile; the running total in float64 (in float32 it ends
    short)."""
    values = np.asarray(values, dtype=float)
    weights = np.asarray(weights, dtype=np.float64)
    order = np.argsort(values, kind="stable")
    ordered, running = values[order], np.cumsum(weights[order])
    at = np.searchsorted(running, q * running[-1])
    return float(ordered[min(at, len(ordered) - 1)])


def wmedian(values, weights) -> float:
    return wquantile(values, weights, 0.5)


def gini(values, weights) -> float:
    """Weighted Gini from the Lorenz curve (trapezoid rule), incomes as
    they are (negative incomes included, as HBAI's)."""
    values = np.asarray(values, dtype=float)
    weights = np.asarray(weights, dtype=float)
    order = np.argsort(values, kind="stable")
    v, w = values[order], weights[order]
    share = w / w.sum()
    lorenz = np.cumsum(v * w) / np.sum(v * w)
    before = np.concatenate([[0.0], lorenz[:-1]])
    return float(1 - np.sum(share * (lorenz + before)))


def survey_count(source, weight, mask=None) -> int:
    """Distinct survey households among the rows with weight (in ``mask``)."""
    rows = np.asarray(weight, dtype=float) > 0
    if mask is not None:
        rows = rows & np.asarray(mask, dtype=bool)
    return int(len(np.unique(np.asarray(source)[rows])))


def changing(source, weight, now, before, mask=None) -> int:
    """Survey households whose status differs from the year before."""
    moved = np.asarray(now, dtype=bool) != np.asarray(before, dtype=bool)
    if mask is not None:
        moved = moved & np.asarray(mask, dtype=bool)
    return survey_count(source, weight, moved)


def family_arrays(benunit, child, kind) -> dict:
    """Each person's benefit unit: its dependent children, its adults and
    whether a pensioner is in it."""
    _, index = np.unique(np.asarray(benunit), return_inverse=True)
    size = np.bincount(index)
    children = np.bincount(index, weights=np.asarray(child, dtype=float))
    pensioners = np.bincount(
        index,
        weights=(np.asarray(kind) == PERSON_TYPES["pensioners"]).astype(float),
    )
    return {
        "bu_children": children[index].astype(int),
        "bu_adults": (size - children)[index].astype(int),
        "bu_has_pensioner": pensioners[index] > 0,
    }


def split_groups(a: dict) -> dict:
    """Each split's groups, as masks over the people in ``a``. A person in
    none of a split's groups (a benefit unit with no adult) is left out of
    that split."""
    child = np.asarray(a["type"]) == PERSON_TYPES["children"]
    children = np.asarray(a["bu_children"])
    adults = np.asarray(a["bu_adults"])
    pensioner = np.asarray(a["bu_has_pensioner"], dtype=bool)
    tenure = np.array([TENURE.get(t, "") for t in a["tenure"]], dtype=object)
    return {
        "tenure": {g: tenure == g for g in dict.fromkeys(TENURE.values())},
        "family_type": {
            "lone_parent": ~pensioner & (children > 0) & (adults == 1),
            "couple_with_children": ~pensioner
            & (children > 0)
            & (adults >= 2),
            "single_no_children": ~pensioner & (children == 0) & (adults == 1),
            "couple_no_children": ~pensioner & (children == 0) & (adults >= 2),
            "pensioner": pensioner,
        },
        "children_by_parents": {
            "lone_parent": child & (adults == 1),
            "couple": child & (adults >= 2),
        },
        "children_by_number": {
            "one_child": child & (children == 1),
            "two_children": child & (children == 2),
            "three_plus_children": child & (children >= 3),
        },
    }


def poverty_by_group(a: dict) -> dict:
    """Each split's groups on each poverty measure: the rate, ``n`` (the
    fewer survey households in or out of poverty) and ``size`` (the survey
    households the group rests on)."""
    w = np.asarray(a["weight"], dtype=float)
    src = np.asarray(a["source"])
    out = {}
    for split, groups in split_groups(a).items():
        out[split] = {}
        for measure in POVERTY_VARIABLES:
            flag = np.asarray(a[measure], dtype=bool)
            cells = {}
            for g, mask in groups.items():
                people = float(w[mask].sum())
                cells[g] = {
                    "rate": float(w[mask & flag].sum()) / people
                    if people > 0
                    else None,
                    "n": weakest_side(src, w, mask & flag, mask & ~flag),
                    "size": survey_count(src, w, mask),
                }
            out[split][measure] = cells
    return out


def poverty_by_depth(a: dict, before: dict | None = None) -> dict:
    """For each poverty measure, the shares of people below 40%, 50% and 60%
    of the median it is drawn from (``a["poverty_median"]``: the year's UK
    median, or 2024-25's held in real terms). The shares are nested, so each
    rests on the weakest slice between them (``depth_slices``)."""
    w = np.asarray(a["weight"], dtype=float)
    src = np.asarray(a["source"])
    out = {}
    for measure in POVERTY_VARIABLES:
        eq = f"eq_{measure.rsplit('_', 1)[1]}"
        below, slices = depth_slices(
            np.asarray(a[eq], dtype=float), a["poverty_median"][measure]
        )
        n_slices = weakest_side(src, w, *slices)
        prior = None
        if before is not None:
            prior, _ = depth_slices(
                np.asarray(before[eq], dtype=float),
                before["poverty_median"][measure],
            )
        out[measure] = {
            f"below_{pct}": {
                "rate": float(w[below[i]].sum() / w.sum()),
                "n": n_slices,
                "n_changing": (
                    None
                    if prior is None
                    else changing(src, w, below[i], prior[i])
                ),
            }
            for i, pct in enumerate(DEPTH_PERCENTS)
        }
    return out


def depth_slices(income, median):
    """Below 40%, 40% to 50%, 50% to 60% and above 60% of ``median``: the
    slices the nested depth shares can be subtracted into."""
    cuts = [median * pct / 100 for pct in DEPTH_PERCENTS]
    below = [income < cut for cut in cuts]
    slices = [below[0]]
    slices += [below[i] & ~below[i - 1] for i in range(1, len(below))]
    slices.append(~below[-1])
    return below, slices


def year_figures(a: dict, before: dict | None = None):
    """One year's exact figures for the people in Scotland, and the UK's
    median income and Gini coefficient (``a["uk"]``, ``uk_figures``).

    ``a`` holds person arrays: ``weight``, ``source`` (survey household),
    ``type`` (hbai_person_type), ``eq_bhc``, ``eq_ahc``, the poverty flags,
    ``tenure`` and each person's benefit unit (``family_arrays``), and the
    median each poverty measure is drawn from (``poverty_median``).
    ``before`` is the year before's arrays, in the same order (one
    simulation, so the same people), for the changing-status counts. Each
    figure carries ``n``, the fewest survey households on any side it
    rests on, and a rate also ``n_changing``.
    """
    w = np.asarray(a["weight"], dtype=float)
    src = np.asarray(a["source"])
    groups = {"all": np.ones(len(w), dtype=bool)}
    groups |= {g: np.asarray(a["type"]) == t for g, t in PERSON_TYPES.items()}
    n_all = survey_count(src, w)
    out = {
        "people": float(w.sum()),
        "median_income": {},
        "gini": {},
        "decile_medians": {},
        "quintile_medians": {},
        "poverty": {},
    }
    for basis in BASES:
        income = np.asarray(a[f"eq_{basis}"], dtype=float)
        out["median_income"][basis] = {"value": wmedian(income, w), "n": n_all}
        out["gini"][basis] = {"value": gini(income, w), "n": n_all}
        decile = scottish_deciles(income, w)
        cells = []
        for d in range(1, 11):
            mask = (decile == d) & (w > 0)
            cells.append(
                {
                    "decile": d,
                    "value": wmedian(income[mask], w[mask])
                    if mask.any()
                    else None,
                    "n": survey_count(src, w, mask),
                }
            )
        out["decile_medians"][basis] = cells
        # A fifth is two tenths: 1 and 2, 3 and 4, ...
        fifth = (decile + 1) // 2
        cells = []
        for q in range(1, 6):
            mask = (fifth == q) & (w > 0)
            cells.append(
                {
                    "quintile": q,
                    "value": wmedian(income[mask], w[mask])
                    if mask.any()
                    else None,
                    "n": survey_count(src, w, mask),
                }
            )
        out["quintile_medians"][basis] = cells
    for measure in POVERTY_VARIABLES:
        flag = np.asarray(a[measure], dtype=bool)
        cells = {}
        for g, mask in groups.items():
            people = float(w[mask].sum())
            poor = float(w[mask & flag].sum())
            cells[g] = {
                "rate": poor / people if people > 0 else None,
                "people": poor,
                "n": weakest_side(src, w, mask & flag, mask & ~flag),
                "n_changing": (
                    None
                    if before is None
                    else changing(src, w, flag, before[measure], mask)
                ),
            }
        out["poverty"][measure] = cells
    out["depth"] = poverty_by_depth(a, before)
    out["poverty_by_group"] = poverty_by_group(a)
    out["uk"] = a["uk"]
    return out


def uk_figures(incomes: dict, weight, source) -> dict:
    """The UK's median income and Gini coefficient, before and after housing
    costs, over all people."""
    n = survey_count(source, weight)
    return {
        "median_income": {
            basis: {"value": wmedian(incomes[basis], weight), "n": n}
            for basis in BASES
        },
        "gini": {
            basis: {"value": gini(incomes[basis], weight), "n": n}
            for basis in BASES
        },
    }


# --- stage 1: the run (engine, heavy) ---------------------------------------


def person_arrays(sim, year):
    """The arrays ``year_figures`` reads, for the people in Scotland, the
    UK's own figures (``uk_figures``), and the median each poverty measure
    is drawn from: the year's UK median (all people) for the relative
    measures, and the 2024-25 one held in real terms for the absolute ones
    (the engine's line over 60%)."""
    from scottish_budget.engine import survey_household_ids

    def calc(name):
        return sim.calculate(name, year, map_to="person").values

    weight = np.asarray(calc("person_weight"), dtype=float)
    source = np.asarray(survey_household_ids(sim, year, map_to="person"))
    incomes = {
        basis: np.asarray(calc(name), dtype=float)
        for basis, name in INCOME_VARIABLES.items()
    }
    scotland = np.asarray(calc("country") == "SCOTLAND")
    uk = uk_figures(incomes, weight, source)
    a = {
        "weight": weight[scotland],
        "source": source[scotland],
        "type": np.asarray(calc("hbai_person_type").astype(str))[scotland],
        "eq_bhc": incomes["bhc"][scotland],
        "eq_ahc": incomes["ahc"][scotland],
        "uk": uk,
        "poverty_median": {
            # The same line for everyone in a year
            f"absolute_{basis}": float(
                np.asarray(calc(name), dtype=float).max() / POVERTY_LINE_SHARE
            )
            for basis, name in ABSOLUTE_LINES.items()
        }
        | {
            f"relative_{basis}": uk["median_income"][basis]["value"]
            for basis in BASES
        },
    }
    for measure, name in POVERTY_VARIABLES.items():
        a[measure] = np.asarray(calc(name), dtype=bool)[scotland]
    # For poverty by group: tenure, and each person's benefit unit.
    a["tenure"] = np.asarray(calc("tenure_type").astype(str))[scotland]
    a |= family_arrays(
        np.asarray(calc("person_benunit_id"))[scotland],
        np.asarray(calc("is_hbai_dependent_child"), dtype=bool)[scotland],
        a["type"],
    )
    return a


def run_projections(dataset_path=None, log=print) -> dict:
    """The baseline, year by year, on the certified bundle: one simulation,
    held while every year is read (heavy: under the lock)."""
    from scottish_budget.engine import (
        build_microsimulation,
        simulation_provenance,
    )
    from scottish_budget.forecast import forecast_parameters

    started = datetime.now(UTC)
    sim = build_microsimulation(dataset_path, None)
    provenance = simulation_provenance(sim)
    indices = forecast_parameters().gov.economic_assumptions.indices.obr
    projections = {
        "meta": {
            **fingerprints(),
            "runtime_dataset_sha256": provenance.get("runtime_dataset_sha256"),
            "generated_at": started.isoformat(timespec="seconds"),
        },
        "years": {},
    }
    before = None
    for year in YEARS:
        a = person_arrays(sim, year)
        figures = year_figures(a, before)
        figures["price_index"] = {
            basis: float(getattr(indices, name)(f"{year}-01-01"))
            for basis, name in PRICE_INDICES.items()
        }
        projections["years"][str(year)] = figures
        before = a
        log(f"{fiscal_year_label(year)} read")
    return projections


def save_projections(projections: dict, path: Path = PROJECTIONS_FILE) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(projections, indent=1) + "\n")
    return path


# --- what the files depend on -----------------------------------------------


def _run_helpers() -> tuple:
    """The package functions the run reaches through imports made inside a
    function: here (``person_arrays``, ``run_projections``) and in
    ``engine.build_microsimulation`` (``with_forecast``). ``_describe``
    follows module-level names only, so they are listed; a test checks the
    list against those imports."""
    from scottish_budget.engine import (
        build_microsimulation,
        simulation_provenance,
        survey_household_ids,
    )
    from scottish_budget.forecast import forecast_parameters, with_forecast

    return (
        build_microsimulation,
        simulation_provenance,
        survey_household_ids,
        forecast_parameters,
        with_forecast,
    )


def projections_code() -> str:
    """A digest of the run code: ``run_projections``, the helpers it
    imports inside functions (``_run_helpers``), and the functions and
    settings they reach in this package."""
    return _digest(_describe([run_projections, *_run_helpers()], set()))


def public_code() -> str:
    """A digest of the second stage and the floors it applies."""
    return _digest(
        {
            "build": _describe(build_outlook, set()),
            "floors": FLOORS_FILE.read_text(),
        }
    )


def fingerprints() -> dict:
    """What the projections depend on, recorded in both files."""
    return {
        "engine": {
            "policyengine": DATA_BUILD.policyengine,
            "policyengine_uk": DATA_BUILD.engine,
            "policyengine_core": DATA_BUILD.core,
        },
        "dataset": DATA_BUILD.id,
        "dataset_sha256": DATA_BUILD.sha256,
        "forecast": forecast_fingerprint(),
        "projections_code": projections_code(),
    }


STALE_NAMES = {
    "engine": "the engine pair",
    "dataset": "the dataset",
    "dataset_sha256": "the dataset file",
    "forecast": "the forecast overlay or the baseline layer",
    "projections_code": "the outlook's run code",
}


def stale_reasons(recorded: dict) -> list[str]:
    """What has changed since a file was made: empty when it is current."""
    now = fingerprints()
    return [
        f"{name} changed"
        for key, name in STALE_NAMES.items()
        if recorded.get(key) != now[key]
    ]


def public_stale_reasons(meta: dict) -> list[str]:
    """``stale_reasons`` for the public file's meta, plus its second stage."""
    recorded = {
        "engine": meta.get("engine"),
        "dataset": meta.get("dataset"),
        "dataset_sha256": meta.get("dataset_sha256"),
        "forecast": (meta.get("forecast") or {}).get("fingerprint"),
        "projections_code": (meta.get("fingerprints") or {}).get(
            "projections_code"
        ),
    }
    reasons = stale_reasons(recorded)
    if (meta.get("fingerprints") or {}).get("public_code") != public_code():
        reasons.append("the outlook's second stage or the floors changed")
    return reasons


# --- stage 2: the public file (no engine) -----------------------------------


def _without_change_counts(cells):
    """Drop ``n_changing``, the count of survey households whose status
    changes from the year before: it is never published and no longer
    withholds a figure. Differences between a figure's years are not a
    disclosure concern (María Juaristi, 1 December 2026), and each year's
    rate still needs the floor on both sides. A precaution here withheld a
    rate whose change rested on one or two survey households; on the first
    data run (2 December) it withheld a large share of the poverty rates,
    whole years among them, so it is gone. The run still records the count
    in the projections, which are never committed."""
    for cell in cells:
        cell.pop("n_changing", None)
    return cells


def _partners(cells, keys=("year", "measure")):
    """Where one group's figure is withheld, withhold the others that share
    its year and measure, so the total cannot give it back."""
    withheld = {
        tuple(cell[k] for k in keys) for cell in cells if "withheld" in cell
    }
    return [
        withhold(cell, VALUE, PARTNER_REASON)
        if "withheld" not in cell and tuple(cell[k] for k in keys) in withheld
        else cell
        for cell in cells
    ]


def _floored(cells, floor):
    """``n`` becomes the exact count ``apply_floor`` reads, then a band."""
    for cell in cells:
        cell["n_survey_households"] = cell.pop("n")
    return apply_floor(_without_change_counts(cells), floor, keys=VALUE)


def public_problems(doc: dict) -> list[str]:
    """Every figure is shown with a band at or above its floor, or withheld;
    no exact count is left."""
    problems = []
    for table, cells in doc.items():
        if table == "meta":
            continue
        floor = (
            DISCLOSURE_FLOOR
            if table.startswith("income_growth_by_")
            else HEADLINE_FLOOR
        )
        for i, cell in enumerate(cells):
            where = f"{table}[{i}]"
            if any(key.startswith("n_") or key == "n" for key in cell):
                problems.append(f"{where}: an exact count")
            if "withheld" in cell:
                if cell.get("value") is not None:
                    problems.append(f"{where}: withheld with a value")
                continue
            band = cell.get("survey_households")
            if band not in BAND_MOST or BAND_MOST[band] < floor:
                problems.append(f"{where}: no band at the floor of {floor}")
    return problems


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def build_outlook(projections: dict, generated_at: str | None = None) -> dict:
    """The public document from saved projections, floored and in 2027-28
    prices. Refuses stale or incomplete projections."""
    run_meta = projections.get("meta") or {}
    reasons = stale_reasons(run_meta)
    if reasons:
        raise OutlookError(
            "The saved projections are stale ("
            + "; ".join(reasons)
            + "): run `make outlook` again."
        )
    missing = [y for y in YEARS if str(y) not in projections.get("years", {})]
    if missing:
        raise OutlookError(
            "The projections lack "
            + ", ".join(fiscal_year_label(y) for y in missing)
            + "."
        )

    def year(y):
        return projections["years"][str(y)]

    base = year(PRICE_BASE_YEAR)["price_index"]

    def real(value, y, basis):
        return value * base[basis] / year(y)["price_index"][basis]

    def median_rows(figures):
        return [
            {
                "year": y,
                "basis": b,
                "value": round(
                    real(figures(y)["median_income"][b]["value"], y, b)
                ),
                "n": figures(y)["median_income"][b]["n"],
            }
            for y in YEARS
            for b in BASES
        ]

    def gini_rows(figures):
        return [
            {
                "year": y,
                "basis": b,
                "measure": "gini",
                "value": round(figures(y)["gini"][b]["value"], 4),
                "n": figures(y)["gini"][b]["n"],
            }
            for y in YEARS
            for b in BASES
        ]

    def uk(y):
        return year(y)["uk"]

    growth = {grouping: [] for grouping in GROWTH_GROUPINGS}
    for grouping, cells in growth.items():
        medians = f"{grouping}_medians"
        for y in YEARS[1:]:
            for b in BASES:
                pairs = zip(year(y)[medians][b], year(y - 1)[medians][b])
                for now, before in pairs:
                    value = None
                    if now["value"] and before["value"]:
                        value = round(
                            real(now["value"], y, b)
                            / real(before["value"], y - 1, b)
                            - 1,
                            4,
                        )
                    cells.append(
                        {
                            "year": y,
                            "basis": b,
                            grouping: now[grouping],
                            "value": value,
                            "n": min(now["n"], before["n"]),
                        }
                    )
    poverty, people = [], []
    for y in YEARS:
        for measure in POVERTY_VARIABLES:
            for g in GROUPS:
                cell = year(y)["poverty"][measure][g]
                common = {
                    "year": y,
                    "measure": measure,
                    "group": g,
                    "n": cell["n"],
                    "n_changing": cell["n_changing"],
                }
                rate = cell["rate"]
                poverty.append(
                    {
                        **common,
                        "value": None if rate is None else round(rate, 4),
                    }
                )
                people.append({**common, "value": round(cell["people"] / 1e3)})
    depth = []
    for y in YEARS:
        for measure in POVERTY_VARIABLES:
            for pct in DEPTH_PERCENTS:
                cell = year(y)["depth"][measure][f"below_{pct}"]
                depth.append(
                    {
                        "year": y,
                        "measure": measure,
                        "line": pct,
                        "value": round(cell["rate"], 4),
                        "n": cell["n"],
                        "n_changing": cell["n_changing"],
                    }
                )
    # Poverty by group: a split only where every group is large enough in
    # every year, so a split is whole or absent.
    splits, by_group = [], []
    for split in POVERTY_SPLITS:
        cells = {
            (y, measure, g): year(y)["poverty_by_group"][split["id"]][measure][
                g
            ]
            for y in YEARS
            for measure in POVERTY_VARIABLES
            for g, _ in split["groups"]
        }
        if min(c["size"] for c in cells.values()) < SPLIT_MIN_HOUSEHOLDS:
            continue
        splits.append(
            {
                "id": split["id"],
                "label": split["label"],
                "of": split["of"],
                "groups": [
                    {"id": g, "label": label} for g, label in split["groups"]
                ],
            }
        )
        by_group += [
            {
                "year": y,
                "measure": measure,
                "split": split["id"],
                "group": g,
                "value": None if c["rate"] is None else round(c["rate"], 4),
                "n": c["n"],
            }
            for (y, measure, g), c in cells.items()
        ]
    doc = {
        "meta": {
            **_public_meta(run_meta, generated_at),
            "poverty_splits": splits,
        },
        "median_income": _floored(median_rows(year), HEADLINE_FLOOR),
        "median_income_uk": _floored(median_rows(uk), HEADLINE_FLOOR),
        "income_growth_by_decile": _floored(
            growth["decile"], DISCLOSURE_FLOOR
        ),
        "income_growth_by_quintile": _floored(
            growth["quintile"], DISCLOSURE_FLOOR
        ),
        "inequality": _floored(gini_rows(year), HEADLINE_FLOOR),
        "inequality_uk": _floored(gini_rows(uk), HEADLINE_FLOOR),
        "poverty": _partners(_floored(poverty, HEADLINE_FLOOR)),
        "people_in_poverty": _partners(_floored(people, HEADLINE_FLOOR)),
        "poverty_by_group": _partners(
            _floored(by_group, HEADLINE_FLOOR),
            keys=("year", "measure", "split"),
        ),
        "poverty_depth": _partners(_floored(depth, HEADLINE_FLOOR)),
    }
    problems = public_problems(doc)
    if problems:
        raise OutlookError("; ".join(problems[:5]))
    return doc


def is_synthetic(run_meta: dict) -> bool:
    """Projections not read from a run on the certified file: marked
    synthetic by a test, or without the run's dataset SHA-256 (which
    ``run_projections`` records from the simulation it read)."""
    return bool(run_meta.get("synthetic")) or (
        run_meta.get("runtime_dataset_sha256") != DATA_BUILD.sha256
    )


def _public_meta(run_meta: dict, generated_at: str | None) -> dict:
    record = forecast_record()
    synthetic = is_synthetic(run_meta)
    notice = {"notice": SYNTHETIC_NOTICE} if synthetic else {}
    return {
        "status": SYNTHETIC_STATUS if synthetic else STATUS,
        "placeholder": synthetic,
        **notice,
        "description": (
            "Current law in Scotland before any measure in the Scottish "
            "Budget 2027-28: policyengine-uk's current law on the forecast, "
            "with the decisions made before 3 December 2026 that the "
            "baseline adds. Not re-run with the Budget's measures."
        ),
        "years": [{"year": y, "label": fiscal_year_label(y)} for y in YEARS],
        "price_base": fiscal_year_label(PRICE_BASE_YEAR),
        "deflators": {
            "bhc": "the forecast's consumer price index",
            "ahc": "the forecast's consumer price index after housing costs",
        },
        "poverty_lines": {
            "absolute": (
                "60% of the 2024-25 UK median equivalised household income, "
                "held constant in real terms"
            ),
            "relative": (
                "60% of the year's UK median equivalised household income"
            ),
        },
        "forecast": {
            "vintage": record.get("vintage"),
            "source_url": record.get("source_url"),
            "fingerprint": run_meta["forecast"],
        },
        "engine": run_meta["engine"],
        "dataset": run_meta["dataset"],
        "dataset_sha256": run_meta["dataset_sha256"],
        "label": DATA_BUILD.label,
        "fingerprints": {
            "projections_code": run_meta["projections_code"],
            "public_code": public_code(),
        },
        "floors": {
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
            "split_floor": SPLIT_MIN_HOUSEHOLDS,
        },
        "projections_generated_at": run_meta.get("generated_at"),
        "generated_at": generated_at or _now(),
    }


def write_outlook(doc: dict, path: Path = PUBLIC_FILE) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(doc, indent=2) + "\n")
    return path
