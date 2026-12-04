"""The example households' results, computed once and kept.

``example_rows`` gives results.json's ``households[]`` rows: each example's
card text, its five figures, and the rest of what the calculator's service
answers for a visitor's household (``calculator.household_impact``): the
measures applied, what makes up its net income under current law and with
the measures, each measure's own part and what the measures do together
beyond their sum, the council tax the result started from, and net income
and marginal tax rates as the first adult's earnings vary; and the same
household in each policy year. It is put together by the service's own
functions (``calculator.programme_changes``, ``measure_split``,
``council_tax_answer`` and ``sweep.sweep_answer``) from the same runs
(``household.calculate_together``), so an example and the same household
entered in the calculator agree.

Building a simulation takes several seconds and its arithmetic little more
for many households and years than for one. So the examples run together:
one simulation a policy side (current law, the measures together, each
measure alone), holding all of them, in every policy year.

The runs read no survey data, but ``combine`` runs several times on the
day. So each side's runs are kept in a JSON file under ``data_outputs/``
(git-ignored), under a digest of everything they rest on
(``side_digest``): the households and years, the measures in force, the
forecast, the installed engine and the code that runs them. The same digest
again returns what is kept, with no run; anything else is computed and kept
beside it, so going from the provisional file to the final one and back
costs nothing the second time, and a measure whose values change is run
again without the others.

Nothing here needs the engine except the runs themselves.
"""

import contextlib
import hashlib
import importlib.util
import json
import os
import tempfile
from pathlib import Path
from typing import Callable, Optional

from scottish_budget.calculator import (
    council_tax_answer,
    measure_names,
    measure_split,
    programme_changes,
)
from scottish_budget.engine import installed_versions
from scottish_budget.fingerprint import (
    forecast_fingerprint,
    measure_fingerprint,
)
from scottish_budget.household import (
    FIGURES,
    FULL_NEW_STATE_PENSION_2027,
    calculate_together,
    figures,
    first_earnings,
    household_people,
    in_years,
    pounds_change,
    resident_adults,
    rest_of_uk_twin,
    with_earnings,
)
from scottish_budget.sweep import (
    LEVEL_VARIABLES,
    OWN_RATE_STEP,
    sweep_answer,
    sweep_grid,
)
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS, YEARS_FILE

ROOT = Path(__file__).resolve().parents[2]
# Where the runs are kept. Read when ``example_rows`` is called, so a test
# can point it elsewhere.
CACHE_PATH = ROOT / "data_outputs" / "household_examples.json"

# The years an example's whole result is worked out in: every policy year,
# so the page's Year pill shows the examples in each (María Juaristi,
# 4 December 2026), the Budget year first, which the page opens on.
EXAMPLE_YEARS = (
    BUDGET_YEAR,
    *(y for y in POLICY_YEARS if y != BUDGET_YEAR),
)

# What a households[] row says of its household, model or no model
FIXED_FIELDS = ("short", "description", "icon", "people", "earnings")
# What it holds beside its five figures, once the model has run
DETAIL_FIELDS = (
    "measures",
    "programmes",
    "by_measure",
    "interaction",
    "council_tax",
    "sweep",
    "by_year",
)

# The code a side's runs are computed by: the runs and the points of the
# sweep (``household``, ``sweep``), a measure as a scenario (``models``),
# the forecast it is laid on (``forecast``) and the years (``years``). A
# measure's own code is in its fingerprint. What is put together from the
# runs (here and in ``calculator``) is put together each time.
CODE_MODULES = (
    "scottish_budget.household",
    "scottish_budget.sweep",
    "scottish_budget.models",
    "scottish_budget.forecast",
    "scottish_budget.years",
)


def fixed_fields(preset: dict) -> dict:
    """What a row says of its household before the model runs and after:
    its card text, who lives there and the first adult's earnings."""
    situation, year = preset["situation"], preset["year"]
    return {
        "short": preset["short"],
        "description": preset["description"],
        "icon": preset["icon"],
        "people": household_people(situation, year),
        "earnings": first_earnings(situation, year),
    }


def pending_detail() -> dict:
    """The detail of a row before the model runs: every field null."""
    return dict.fromkeys(DETAIL_FIELDS)


def pending_rows(presets: dict, year: Optional[int] = None) -> list[dict]:
    """The rows before the model runs: who each household is, and every
    result null. ``year`` as in ``example_rows``."""
    return [
        {
            "id": key,
            "label": preset["label"],
            **fixed_fields(preset),
            "year": preset["year"] if year is None else year,
            **dict.fromkeys(FIGURES),
            **pending_detail(),
        }
        for key, preset in presets.items()
    ]


def _digest(body) -> str:
    text = json.dumps(body, sort_keys=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def code_fingerprint() -> str:
    """A digest of the code that runs a side (``CODE_MODULES``) and of the
    years file."""
    body = {
        name: Path(importlib.util.find_spec(name).origin).read_text(
            encoding="utf-8"
        )
        for name in CODE_MODULES
    }
    body["years"] = YEARS_FILE.read_text(encoding="utf-8")
    return _digest(body)


def side_digest(
    households: list[dict], year: int, in_force, calculator: str = "engine"
) -> str:
    """A digest of everything one side's runs rest on: the households (their
    situations in every year, with their take-up, their council tax bills,
    and what is asked of each), the year, the measures in force in order
    (each by its fingerprint), the forecast, the installed engine and the
    code. ``calculator`` says what ran it, so a stand-in's runs are never
    taken for the engine's."""
    return _digest(
        {
            "households": households,
            "year": year,
            "years": list(POLICY_YEARS),
            "measures": [[m.id, measure_fingerprint(m)] for m in in_force],
            "forecast": forecast_fingerprint(),
            "versions": installed_versions(),
            "code": code_fingerprint(),
            "calculator": calculator,
        }
    )


def one_at_a_time(calculate: Callable) -> Callable:
    """``household.calculate_together`` made of single runs of
    ``calculate``: what a stand-in for ``household.calculate`` gets in
    tests. The engine's own is one simulation."""

    def together(households, year, reforms=(), years=()):
        return [one(h, year, reforms, years) for h in households]

    def one(household, year, reforms, years):
        own, bill = household["situation"], household["council_tax_bill"]
        extra = {} if bill is None else {"council_tax_bill": bill}

        def run(situation, in_year=year, **wanted):
            return calculate(situation, in_year, reforms, **wanted, **extra)

        def at(situation):
            out = run(situation)
            levels = out.get("levels", {})
            return {
                "net": out["household_net_income"],
                "levels": {n: levels.get(n, 0.0) for n in LEVEL_VARIABLES},
            }

        first = run(own, programmes=True)
        answer = {
            "household_net_income": first["household_net_income"],
            # A stand-in with no taxes and benefits gives none
            "programmes": first.get("programmes") or [],
        }
        if household.get("twin"):
            # With the household's own council tax, Council Tax Reduction
            # and the rest a comparison leaves out (``ruk_left_out``; a
            # stand-in has none)
            twin = run(rest_of_uk_twin(own, year))
            answer["twin_net_income"] = (
                twin["household_net_income"]
                - twin.get("ruk_left_out", 0.0)
                + first.get("ruk_left_out", 0.0)
            )
        if household.get("sweep"):
            earnings = first_earnings(own, year)
            grid = sweep_grid(earnings)
            points = [at(with_earnings(own, year, x)) for x in grid]
            answer["sweep"] = {
                "earnings": earnings,
                "grid": grid,
                "net": [point["net"] for point in points],
                "levels": {
                    name: [point["levels"][name] for point in points]
                    for name in LEVEL_VARIABLES
                },
                "own": at(own),
                "raised": at(
                    with_earnings(own, year, earnings + OWN_RATE_STEP)
                ),
            }
        if years:
            answer["net_income_by_year"] = {
                str(y): run(own, y)["household_net_income"] for y in years
            }
        return answer

    return together


def read_cache(path) -> dict:
    """The kept runs, by digest; none where there is no file yet or it
    cannot be read (each is then computed again)."""
    try:
        kept = json.loads(Path(path).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}
    return kept if isinstance(kept, dict) else {}


def write_cache(path, kept: dict) -> None:
    """Write the kept runs whole or not at all: to a file beside ``path``,
    then moved over it."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(
        dir=path.parent, prefix=f"{path.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            # Keys stay in the order computed, so kept runs read back as
            # they were returned. allow_nan=False: a NaN figure stops here,
            # never reaches a file.
            json.dump(kept, out, allow_nan=False)
            out.write("\n")
        os.replace(temporary, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(temporary)
        raise


def _kept_runs(entry, count: int) -> Optional[list]:
    runs = entry.get("runs") if isinstance(entry, dict) else None
    return runs if isinstance(runs, list) and len(runs) == count else None


def run_side(
    households: list[dict],
    year: int,
    in_force,
    together: Callable,
    calculator: str,
    cache_path=None,
) -> list[dict]:
    """One side's runs: every household with the measures ``in_force``, in
    ``year`` and in every policy year; from ``cache_path`` when it keeps
    them."""
    digest = side_digest(households, year, in_force, calculator)
    if cache_path is not None:
        kept = read_cache(cache_path).get(digest)
        runs = _kept_runs(kept, len(households))
        if runs is not None:
            return runs
    runs = together(
        households, year, [m.reform for m in in_force], list(POLICY_YEARS)
    )
    if cache_path is not None:
        # Read again: another side's runs may have been kept meanwhile
        entries = read_cache(cache_path)
        entries[digest] = {"measures": [m.id for m in in_force], "runs": runs}
        write_cache(cache_path, entries)
    return runs


def by_year(applied, before: dict, after: dict, alone) -> list[dict]:
    """The same household in each policy year: its net income under current
    law and with the measures, the change, and each measure's own."""
    nets = [run["net_income_by_year"] for run in (before, after)]
    singles = [after] * len(applied) if alone is None else alone
    rows = []
    for year in POLICY_YEARS:
        base, new = (net[str(year)] for net in nets)
        rows.append(
            {
                "year": year,
                "baseline": round(base, 2),
                "reform": round(new, 2),
                "change": pounds_change(base, new),
                "by_measure": {
                    m.id: pounds_change(
                        base, run["net_income_by_year"][str(year)]
                    )
                    for m, run in zip(applied, singles, strict=True)
                },
            }
        )
    return rows


def example_row(
    key: str,
    preset: dict,
    year: int,
    applied,
    before: dict,
    after: dict,
    alone: Optional[list[dict]],
) -> dict:
    """An example's households[] row for ``year``, from its runs under
    current law, with the measures, and with each measure alone (None where
    there is one measure or none: its own effect is the change itself)."""
    situation, own = preset["situation"], preset["year"]
    bill = preset.get("council_tax")
    council_tax = None
    if bill is not None:
        household = situation["households"]["household"]
        council_tax = {
            # Scotland's average Band D, as every example pays it
            # (``household.presets``)
            **council_tax_answer(
                bill, "scotland", resident_adults(situation, own)
            ),
            "band": household["council_tax_band"][str(own)],
        }
    split, interaction = measure_split(applied, before, after, alone)
    return {
        "id": key,
        "label": preset["label"],
        **fixed_fields(preset),
        "year": year,
        **figures(
            before["household_net_income"],
            after["household_net_income"],
            after["twin_net_income"],
        ),
        "measures": measure_names(applied),
        "programmes": programme_changes(before, after),
        "by_measure": split,
        "interaction": interaction,
        "council_tax": council_tax,
        "sweep": sweep_answer(before["sweep"], after["sweep"]),
        "by_year": by_year(applied, before, after, alone),
    }


def example_rows(
    presets: dict,
    measures,
    calculate: Optional[Callable] = None,
    cache_path=None,
    year: Optional[int] = None,
) -> list[dict]:
    """The households[] rows for ``presets`` (``household.presets``, all for
    one year) and the scored measures: those the calculator shows
    (``calculator=True``) are applied, in the order given. The results are
    for ``year``, the presets' own when left out; in another year each
    household is the same one (``household.in_years``). Beside its card
    text (``fixed_fields``) and five figures, a row holds (``DETAIL_FIELDS``,
    docs/RESULTS_SCHEMA.md):

    - ``measures``: the measures applied, ``{id, name, placeholder}``.
    - ``programmes``: what makes up its net income
      (``calculator.programme_changes``).
    - ``by_measure``: each measure's own change in net income, in force
      alone, and the rows it moves; ``interaction``: the change less their
      sum.
    - ``council_tax``: the 2026-27 bill the result started from, as the
      service's answer gives it, with the example's ``band``; null for a
      preset without a bill.
    - ``sweep``: net income and marginal tax rates as the first adult's
      earnings vary (``sweep.sweep_answer``).
    - ``by_year``: the same household in each policy year.

    ``calculate`` is a stand-in for ``household.calculate`` (tests); the
    engine's runs are ``household.calculate_together``'s (the model extra).

    The engine's runs are kept in ``cache_path`` (``CACHE_PATH`` when left
    out) under ``side_digest``, and returned from there, with no run, when
    the digest is the same. A stand-in's are kept only in a ``cache_path``
    it is given.
    """
    if not presets:
        return []
    applied = [m for m in measures if m.calculator]
    stand_in = calculate is not None
    together = one_at_a_time(calculate) if stand_in else calculate_together
    calculator = "stand-in" if stand_in else "engine"
    if cache_path is None and not stand_in:
        cache_path = CACHE_PATH
    (own,) = {preset["year"] for preset in presets.values()}
    year = own if year is None else year
    # A stand-in has no engine to read another year's State Pension from
    pension = (lambda _: FULL_NEW_STATE_PENSION_2027) if stand_in else None

    def side(in_force, **wanted):
        households = [
            {
                "situation": in_years(preset, POLICY_YEARS, pension),
                "council_tax_bill": preset.get("council_tax"),
                **wanted,
            }
            for preset in presets.values()
        ]
        return run_side(
            households, year, in_force, together, calculator, cache_path
        )

    # With no measures the two sides are one run, twin included
    before = side([], sweep=True, twin=not applied)
    after = side(applied, sweep=True, twin=True) if applied else before
    alone = [side([m]) for m in applied] if len(applied) > 1 else None
    return [
        example_row(
            key,
            preset,
            year,
            applied,
            before[i],
            after[i],
            None if alone is None else [runs[i] for runs in alone],
        )
        for i, (key, preset) in enumerate(presets.items())
    ]
