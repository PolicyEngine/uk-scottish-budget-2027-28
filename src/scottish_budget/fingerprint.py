"""What a partial was computed from, so that a stale one is refused.

``combine`` matches a partial to its measure by id. Without more, a figure
made before a correction (G5), or before the forecast overlay or its
current-policy layer changed, would still pass. So each partial records
fingerprints: one of its measure's definition and one of the forecast
(with the current-policy layer's parameter changes and modifiers).
``combine`` refuses a partial whose fingerprints no longer match the
registry and the forecast as they stand. Structural measures keep their
values in their modifier's code and defaults, so a modifier is read by its
source, defaults and captured values, and a measure module's whole source
is read. Nothing here needs the engine: the engine and data pair is
checked separately.
"""

import functools
import hashlib
import importlib.util
import inspect
import json
import sys
from pathlib import Path

from scottish_budget.forecast import (
    current_policy_modifiers,
    forecast_parameter_changes,
)

PACKAGE = "scottish_budget"
MEASURE_MODULES = "scottish_budget.measures."
SIMPLE = (str, int, float, bool, type(None))


def _digest(body) -> str:
    text = json.dumps(body, sort_keys=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def _source(obj):
    try:
        return inspect.getsource(obj)
    except (OSError, TypeError):
        return None


def _ours(value, fn) -> bool:
    """A function of this package, or of the module ``fn`` is in."""
    target = value.func if isinstance(value, functools.partial) else value
    if not inspect.isfunction(target):
        return False
    module = target.__module__ or ""
    return module.startswith(PACKAGE) or module == fn.__module__


def _names(code) -> list[str]:
    """The names ``code`` uses, and those of the functions defined inside
    it: a measure's nested ``formula`` calls helpers such as
    ``formula_tools.call_formula`` that its outer function never names."""
    names = list(code.co_names)
    for const in code.co_consts:
        if inspect.iscode(const):
            names += _names(const)
    return list(dict.fromkeys(names))


def _function(fn, seen):
    """``fn`` by its source, defaults, captured values and the package
    globals it or its nested functions use. ``seen`` guards against a
    cycle only: a function met again elsewhere (a second closure from the
    same factory, with other captured values) is read again."""
    name = f"{fn.__module__}.{fn.__qualname__}"
    if id(fn) in seen:
        return name
    seen.add(id(fn))
    try:
        return _read_function(fn, name, seen)
    finally:
        seen.discard(id(fn))


def _package_module(value) -> bool:
    return inspect.ismodule(value) and (value.__name__ or "").startswith(
        PACKAGE
    )


def _read_function(fn, name, seen):
    module = fn.__module__ or ""
    if module.startswith(MEASURE_MODULES) and module in sys.modules:
        source = _source(sys.modules[module])
    else:
        source = _source(fn)
    used = {}
    names = _names(fn.__code__)
    for global_name in names:
        if global_name not in fn.__globals__:
            continue
        value = fn.__globals__[global_name]
        if isinstance(value, (*SIMPLE, list, tuple, dict)) or _ours(value, fn):
            used[global_name] = _describe(value, seen)
        elif _package_module(value):
            # A helper called as ``module.attr`` (``formula_tools.call_formula``
            # after ``from scottish_budget import formula_tools``): read the
            # module's values and functions the code names.
            attrs = {}
            for attr in names:
                if attr == global_name or not hasattr(value, attr):
                    continue
                found = getattr(value, attr)
                if isinstance(found, (*SIMPLE, list, tuple, dict)) or _ours(
                    found, fn
                ):
                    attrs[attr] = _describe(found, seen)
            used[global_name] = attrs
    closure = []
    for cell in fn.__closure__ or ():
        try:
            closure.append(_describe(cell.cell_contents, seen))
        except ValueError:  # an empty cell
            closure.append(None)
    return {
        "function": name,
        "source": source,
        "defaults": _describe(fn.__defaults__, seen),
        "kwdefaults": _describe(fn.__kwdefaults__, seen),
        "closure": closure,
        "globals": used,
    }


def _describe(obj, seen):
    """What ``obj`` computes, as JSON-able data that is the same in every
    process (no object ids)."""
    if isinstance(obj, SIMPLE):
        return obj
    if isinstance(obj, (list, tuple)):
        return [_describe(x, seen) for x in obj]
    if isinstance(obj, (set, frozenset)):
        items = (_describe(x, seen) for x in obj)
        return sorted(
            json.dumps(x, sort_keys=True, default=str) for x in items
        )
    if isinstance(obj, dict):
        return {str(k): _describe(v, seen) for k, v in obj.items()}
    if isinstance(obj, functools.partial):
        return {
            "partial": _describe(obj.func, seen),
            "args": _describe(obj.args, seen),
            "keywords": _describe(obj.keywords, seen),
        }
    if inspect.isfunction(obj):
        return _function(obj, seen)
    kind = obj if isinstance(obj, type) else type(obj)
    return f"{kind.__module__}.{kind.__qualname__}"


def measure_fingerprint(measure) -> str:
    """A digest of what a measure's figures are computed from."""
    reform = measure.reform
    seen = set()
    return _digest(
        {
            field: _describe(getattr(reform, field), seen)
            for field in (
                "parameter_changes",
                "baseline_parameter_changes",
                "parameter_changes_factory",
                "simulation_modifier",
                "baseline_simulation_modifier",
            )
        }
    )


# The code that builds the simulations on the forecast, turns them into a
# partial's figures and floors them, nationally and by council: ``engine``
# writes the Scottish rows and reads each household's council and survey
# household (``engine.survey_household_ids``, which every floor counts),
# ``models`` turns a measure into its scenarios (``Reform.to_scenario``),
# ``forecast`` lays each one on the forecast (``with_forecast``) and
# ``years`` sets the policy years.
PIPELINE_MODULES = (
    "scottish_budget.engine",
    "scottish_budget.models",
    "scottish_budget.forecast",
    "scottish_budget.national",
    "scottish_budget.publication",
    "scottish_budget.councils",
    "scottish_budget.years",
)


def pipeline_fingerprint() -> str:
    """A digest of the code that computes and floors a partial's figures,
    of the floors, of the council list and of the policy years, so
    partials made under other rules are refused."""
    from scottish_budget.publication import COUNCILS_FILE, FLOORS_FILE
    from scottish_budget.years import YEARS_FILE

    body = {
        name: Path(importlib.util.find_spec(name).origin).read_text(
            encoding="utf-8"
        )
        for name in PIPELINE_MODULES
    }
    body["floors"] = FLOORS_FILE.read_text(encoding="utf-8")
    body["councils"] = COUNCILS_FILE.read_text(encoding="utf-8")
    body["years"] = YEARS_FILE.read_text(encoding="utf-8")
    return _digest(body)


def forecast_fingerprint() -> str:
    """A digest of the forecast overlay every simulation is built on: its
    parameter changes, current policy's included, and the current-policy
    modifiers, read as a measure's modifier is (their module whole)."""
    return _digest(
        {
            "parameter_changes": forecast_parameter_changes(),
            "modifiers": _describe(current_policy_modifiers(), set()),
        }
    )
