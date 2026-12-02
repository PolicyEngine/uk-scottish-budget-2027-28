"""An example household's full result, computed once and kept.

A households[] row of results.json holds five figures
(``household.household_figures``). ``example_detail`` gives the rest of
what the calculator's service answers for a visitor's household
(``calculator.household_impact``): the measures applied, each tax and
benefit under current law and with the measures, each measure's own
change and what the measures do together beyond their sum, the council
tax the result started from, and net income as the first adult's earnings
vary. It is put together by the service's own functions
(``calculator.measure_names``, ``programme_changes``, ``measure_split``
and ``council_tax_answer``) from the same runs (``household.calculate``),
so an example and the same household entered in the calculator agree.

The runs read no survey data, but an example takes about half a minute
and five seconds more for each measure, and ``combine`` runs several
times on the day. So each example's detail is kept in a JSON file under
``data_outputs/`` (git-ignored), under a digest of everything it rests on
(``detail_digest``): the household and its year, the measures in order,
the forecast, the installed engine and the code. The same digest again
returns what is kept, with no run; anything else is computed and kept
beside it, so going from the provisional file to the final one and back
costs nothing the second time.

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
    calculate as engine_calculate,
)
from scottish_budget.household import (
    earnings_grid,
    net_income_sweep,
    resident_adults,
    situation_for,
    with_earnings,
)
from scottish_budget.years import YEARS_FILE

ROOT = Path(__file__).resolve().parents[2]
# Where the details are kept. Read when ``example_detail`` is called, so a
# test can point it elsewhere.
CACHE_PATH = ROOT / "data_outputs" / "household_examples.json"

# What ``example_detail`` adds to a households[] row
DETAIL_FIELDS = (
    "measures",
    "programmes",
    "by_measure",
    "interaction",
    "council_tax",
    "earnings_curve",
)

# The code a detail is computed by: this module, the runs and the sweep
# (``household``), the answer's arithmetic (``calculator``), a measure as
# a scenario (``models``), the forecast it is laid on (``forecast``) and
# the years (``years``). A measure's own code is in its fingerprint.
CODE_MODULES = (
    "scottish_budget.household_examples",
    "scottish_budget.household",
    "scottish_budget.calculator",
    "scottish_budget.models",
    "scottish_budget.forecast",
    "scottish_budget.years",
)


def pending_detail() -> dict:
    """The detail of a row before the model runs: every field null."""
    return dict.fromkeys(DETAIL_FIELDS)


def _digest(body) -> str:
    text = json.dumps(body, sort_keys=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def code_fingerprint() -> str:
    """A digest of the code that computes a detail (``CODE_MODULES``) and
    of the years file."""
    body = {
        name: Path(importlib.util.find_spec(name).origin).read_text(
            encoding="utf-8"
        )
        for name in CODE_MODULES
    }
    body["years"] = YEARS_FILE.read_text(encoding="utf-8")
    return _digest(body)


def detail_digest(preset: dict, applied, calculator: str = "engine") -> str:
    """A digest of everything an example's detail rests on: its situation
    (with its take-up), year and council tax bill, the measures applied in
    order (each by its id, name, placeholder flag and fingerprint), the
    forecast, the installed engine and the code. ``calculator`` says what
    ran it, so a stand-in's detail is never taken for the engine's."""
    return _digest(
        {
            "situation": situation_for(preset),
            "year": preset["year"],
            "council_tax": preset.get("council_tax"),
            "measures": [
                {
                    "id": m.id,
                    "name": m.reform.name,
                    "placeholder": m.placeholder,
                    "fingerprint": measure_fingerprint(m),
                }
                for m in applied
            ],
            "forecast": forecast_fingerprint(),
            "versions": installed_versions(),
            "code": code_fingerprint(),
            "calculator": calculator,
        }
    )


def point_sweep(calculate: Callable) -> Callable:
    """An earnings sweep made of single runs of ``calculate``, one a
    point: what a stand-in for ``household.calculate`` gets in tests. The
    engine's own sweep is one simulation (``household.net_income_sweep``)."""

    def sweep(situation, year, reforms=(), council_tax_bill=None):
        extra = (
            {}
            if council_tax_bill is None
            else {"council_tax_bill": council_tax_bill}
        )
        return [
            calculate(
                with_earnings(situation, year, gross), year, reforms, **extra
            )["household_net_income"]
            for gross in earnings_grid()
        ]

    return sweep


def earnings_curve(
    situation: dict, year: int, reforms, council_tax_bill, sweep: Callable
) -> list[dict]:
    """Net income under current law and with ``reforms`` at each point of
    the first adult's earnings (``household.earnings_grid``), £ a year."""
    before = sweep(situation, year, (), council_tax_bill=council_tax_bill)
    after = (
        sweep(situation, year, reforms, council_tax_bill=council_tax_bill)
        if reforms
        else before
    )
    return [
        {"gross": gross, "baseline": round(was, 2), "reform": round(now, 2)}
        for gross, was, now in zip(earnings_grid(), before, after, strict=True)
    ]


def compute_detail(
    preset: dict, applied, calculate: Callable, sweep: Callable
) -> dict:
    """An example's detail from its runs: current law and the measures
    together, each with its taxes and benefits; each measure alone, where
    there is more than one; and the two earnings sweeps."""
    situation = situation_for(preset)
    year = preset["year"]
    bill = preset.get("council_tax")
    extra = {} if bill is None else {"council_tax_bill": bill}
    reforms = [m.reform for m in applied]

    def run(run_reforms, **wanted):
        return calculate(situation, year, run_reforms, **wanted, **extra)

    before = run((), programmes=True)
    after = run(reforms, programmes=True) if reforms else before
    base = before["household_net_income"]
    # As ``household.figures`` gives the row its change, to the penny
    change = round(after["household_net_income"] - base, 2)
    alone = (
        [run([reform])["household_net_income"] for reform in reforms]
        if len(reforms) > 1
        else None
    )
    by_measure, interaction = measure_split(applied, base, change, alone)
    council_tax = None
    if bill is not None:
        household = situation["households"]["household"]
        council_tax = {
            # Scotland's average Band D, as every example pays it
            # (``household.presets``)
            **council_tax_answer(
                bill, "scotland", resident_adults(situation, year)
            ),
            "band": household["council_tax_band"][str(year)],
        }
    return {
        "measures": measure_names(applied),
        # A stand-in with no taxes and benefits gives none
        "programmes": programme_changes(
            before.get("programmes") or [], after.get("programmes") or []
        ),
        "by_measure": by_measure,
        "interaction": interaction,
        "council_tax": council_tax,
        "earnings_curve": earnings_curve(
            situation, year, reforms, bill, sweep
        ),
    }


def read_cache(path) -> dict:
    """The kept details, by digest; none where there is no file yet or it
    cannot be read (each is then computed again)."""
    try:
        kept = json.loads(Path(path).read_text(encoding="utf-8"))
    except (FileNotFoundError, json.JSONDecodeError):
        return {}
    return kept if isinstance(kept, dict) else {}


def write_cache(path, kept: dict) -> None:
    """Write the kept details whole or not at all: to a file beside
    ``path``, then moved over it."""
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(
        dir=path.parent, prefix=f"{path.name}.", suffix=".tmp"
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as out:
            # Keys stay in the order computed, so a kept detail reads back
            # as it was returned. allow_nan=False: a NaN figure stops
            # here, never reaches a file.
            json.dump(kept, out, indent=2, allow_nan=False)
            out.write("\n")
        os.replace(temporary, path)
    except BaseException:
        with contextlib.suppress(FileNotFoundError):
            os.unlink(temporary)
        raise


def _kept_detail(entry) -> Optional[dict]:
    detail = entry.get("detail") if isinstance(entry, dict) else None
    if isinstance(detail, dict) and set(detail) == set(DETAIL_FIELDS):
        return detail
    return None


def example_detail(
    preset: dict,
    measures,
    calculate: Optional[Callable] = None,
    sweep: Optional[Callable] = None,
    cache_path=None,
) -> dict:
    """What a households[] row holds beside its five figures
    (``DETAIL_FIELDS``), for one preset (``household.presets``) and the
    scored measures: those the calculator shows (``calculator=True``) are
    applied, in the order given, as ``pipeline.household_rows`` applies
    them.

    - ``measures``: the measures applied, ``{id, name, placeholder}``.
    - ``programmes``: each tax and benefit, ``{id, label, kind, baseline,
      reform, change}``, £ a year.
    - ``by_measure``: each measure's own change in net income, in force
      alone, ``{id, name, change}``; ``interaction``: the change less
      their sum.
    - ``council_tax``: the 2026-27 bill the result started from, as the
      service's answer gives it, with the example's ``band``; null for a
      preset without a bill.
    - ``earnings_curve``: net income under current law and with the
      measures, ``{gross, baseline, reform}``, as the first adult's
      employment income runs over ``household.earnings_grid``.

    ``calculate`` is ``household.calculate`` and ``sweep``
    ``household.net_income_sweep`` (the model extra); tests pass
    stand-ins, and a stand-in for ``calculate`` alone is swept a point at
    a time (``point_sweep``).

    The engine's detail is kept in ``cache_path`` (``CACHE_PATH`` when
    left out) under ``detail_digest``, and returned from there, with no
    run, when the digest is the same. A stand-in's is kept only in a
    ``cache_path`` it is given.
    """
    applied = [m for m in measures if m.calculator]
    stand_in = (
        calculate is not None and calculate is not engine_calculate
    ) or (sweep is not None and sweep is not net_income_sweep)
    calculate = calculate or engine_calculate
    if sweep is None:
        sweep = (
            net_income_sweep
            if calculate is engine_calculate
            else point_sweep(calculate)
        )
    if cache_path is None and not stand_in:
        cache_path = CACHE_PATH
    if cache_path is None:
        return compute_detail(preset, applied, calculate, sweep)
    digest = detail_digest(
        preset, applied, "stand-in" if stand_in else "engine"
    )
    kept = _kept_detail(read_cache(cache_path).get(digest))
    if kept is not None:
        return kept
    detail = compute_detail(preset, applied, calculate, sweep)
    # Read again: another example's detail may have been kept meanwhile
    entries = read_cache(cache_path)
    entries[digest] = {"label": preset["label"], "detail": detail}
    write_cache(cache_path, entries)
    return detail
