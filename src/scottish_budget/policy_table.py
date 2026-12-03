"""What each measure changes: its values under current law and with it.

Ported from the Autumn Budget repo's ``uk_budget_data.policy_table``, which
writes each Policies card's "What changes" data. Here ``what_changes``
returns one measure's entry for ``results.json`` (``measures[].what_changes``):
``{"display": ..., "rows": [{"label", "unit", "primary", "points",
"source"}]}``, one point per policy year, ``before`` current law and
``after`` with the measure. It needs no survey data: only the measure's
definition and the parameter tree on the forecast.

Where the values come from:

- current law, from the parameter tree the caller passes
  (``scottish_budget.forecast.forecast_parameters()``), read on 1 June of
  each policy year, as ``tests/test_engine.py`` reads it;
- the measure, from its parameter changes in the registry
  (``reform.parameter_changes``, or ``reform.parameter_changes_factory()``
  for the council tax freeze), or from its modifier's keyword defaults,
  read with ``inspect`` (through ``functools.partial``), never by running
  the modifier.

Values are written as a reader meets them, not as the engine stores them:
a Scottish income tax threshold is stored above the personal allowance and
shown as the income at which the next rate starts; the council tax freeze
changes a growth rate that includes growth in the number of households and
is shown as the rise in a household's bill.

``LABELS`` gives each path the registry uses a label in plain English. A
path it does not know takes the engine parameter's own label, so a measure
added on the day still gets a chart.

This module imports nothing from the engine and nothing from
``scottish_budget.measures`` (the day may delete a measure's module): a
modifier is known by its function's name.
"""

from __future__ import annotations

import functools
import inspect
from collections.abc import Callable, Mapping
from typing import Any

from scottish_budget.years import fiscal_year_label

# Units, as the engine's parameter metadata writes them.
RATE = "/1"
POUNDS = "currency-GBP"
SWITCH_UNIT = "bool"
TEXT = "text"
PLOTTED_UNITS = (RATE, POUNDS)

# How the page shows a measure, from the shape of its main row.
BEFORE_AFTER, PATH, SWITCH, SCHEDULE = (
    "before-after",
    "path",
    "switch",
    "schedule",
)

# The routes the dashboard models: a ledger row, a baseline row and a
# not-computable line have nothing to chart.
CHARTED_ROUTES = ("dashboard-param", "dashboard-structural")

PERSONAL_ALLOWANCE = "gov.hmrc.income_tax.allowances.personal_allowance.amount"
SCOT_RATES = "gov.hmrc.income_tax.rates.scotland.rates"
SCP_AMOUNT = "gov.social_security_scotland.scottish_child_payment.amount"
SCP_UNDER_ONE = "gov.contrib.scotland.scottish_child_payment.under_one"
SCP_UNDER_ONE_SWITCH = "gov.contrib.scotland.scottish_child_payment.in_effect"
CARER_SUPPLEMENT = (
    "gov.social_security_scotland.carer_support_payment.supplement"
)
ADS_RATE = (
    "gov.revenue_scotland.lbtt.residential.additional_residence_surcharge"
)
COUNCIL_TAX_GROWTH = "gov.economic_assumptions.yoy_growth.obr.council_tax."
HOUSEHOLD_GROWTH = "gov.economic_assumptions.yoy_growth.ons.population"

# Each known path's label and unit. An amount says whether it is a week or
# a year. Scottish bands: starter, basic, intermediate, higher, advanced, top.
LABELS: dict[str, tuple[str, str]] = {
    f"{SCOT_RATES}[1].threshold": (
        "Top of the starter rate band, £ of income a year",
        POUNDS,
    ),
    f"{SCOT_RATES}[2].threshold": (
        "Top of the basic rate band, £ of income a year",
        POUNDS,
    ),
    f"{SCOT_RATES}[3].threshold": (
        "Higher rate threshold, £ of income a year",
        POUNDS,
    ),
    f"{SCOT_RATES}[4].threshold": (
        "Advanced rate threshold, £ of income a year",
        POUNDS,
    ),
    f"{SCOT_RATES}[5].threshold": (
        "Top rate threshold, £ of income a year",
        POUNDS,
    ),
    f"{SCOT_RATES}[0].rate": ("Starter rate of Scottish income tax", RATE),
    f"{SCOT_RATES}[1].rate": ("Basic rate of Scottish income tax", RATE),
    f"{SCOT_RATES}[2].rate": (
        "Intermediate rate of Scottish income tax",
        RATE,
    ),
    f"{SCOT_RATES}[3].rate": ("Higher rate of Scottish income tax", RATE),
    f"{SCOT_RATES}[4].rate": ("Advanced rate of Scottish income tax", RATE),
    f"{SCOT_RATES}[5].rate": ("Top rate of Scottish income tax", RATE),
    PERSONAL_ALLOWANCE: ("Personal allowance, £ a year", POUNDS),
    SCP_AMOUNT: ("Scottish Child Payment, £ a week for each child", POUNDS),
    SCP_UNDER_ONE: (
        "Scottish Child Payment for a child under one, £ a week",
        POUNDS,
    ),
    CARER_SUPPLEMENT: ("Scottish Carer Supplement, £ a week", POUNDS),
    ADS_RATE: ("Additional Dwelling Supplement rate", RATE),
    f"{COUNCIL_TAX_GROWTH}scotland": (
        "Rise in council tax bills on the year before",
        RATE,
    ),
}

# Thresholds the engine stores above the personal allowance: the page shows
# the income level, so the allowance for the same year is added on both
# sides. The top rate threshold is stored as the income level itself.
ABOVE_PERSONAL_ALLOWANCE = frozenset(
    f"{SCOT_RATES}[{band}].threshold" for band in (1, 2, 3, 4)
)

_PERIOD_WORDS = {"week": "a week", "month": "a month", "year": "a year"}


# --- Reading the model ------------------------------------------------------


def parameter_node(parameters, path: str):
    """The parameter at ``path``, with bracket indexes
    (``...rates[1].threshold``), as ``tests/test_engine.py`` reads one."""
    node = parameters
    for part in path.replace("]", "").replace("[", ".").split("."):
        node = (
            node.brackets[int(part)] if part.isdigit() else getattr(node, part)
        )
    return node


def instant(year: int) -> str:
    """The day a policy year's values are read on."""
    return f"{year}-06-01"


def current_law(parameters, path: str, year: int):
    """A parameter under current law in a policy year."""
    return parameter_node(parameters, path)(instant(year))


def measure_changes(measure) -> dict[str, dict[str, Any]]:
    """A measure's parameter changes, the factory's included."""
    reform = measure.reform
    changes = dict(reform.parameter_changes or {})
    if reform.parameter_changes_factory is not None:
        changes.update(reform.parameter_changes_factory())
    return changes


def value_in_year(values: Mapping, year: int) -> tuple[bool, Any]:
    """Whether a change's values cover a policy year, and the value.

    A key is a year (``"2027"``) or a period (``"2027-01-01.2027-12-31"``,
    as the council tax freeze writes it), which covers the year when the
    day the year is read on falls in it. A year the change does not cover
    stays on current law (a bounded change returns to the old path).
    """
    day = instant(year)
    for key, value in values.items():
        key = str(key)
        if key == str(year):
            return True, value
        start, dot, end = key.partition(".")
        if dot and start <= day <= end:
            return True, value
    return False, None


def modifier_constants(modifier: Callable) -> tuple[str, dict[str, Any]]:
    """A modifier's function name and its keyword defaults, as the registry
    would run it: a ``functools.partial`` gives its own keywords in place
    of the function's."""
    function = modifier
    while isinstance(function, functools.partial):
        function = function.func
    try:
        signature = inspect.signature(modifier)
    except (TypeError, ValueError):
        return getattr(function, "__name__", ""), {}
    defaults = {
        name: parameter.default
        for name, parameter in signature.parameters.items()
        if parameter.default is not inspect.Parameter.empty
    }
    return getattr(function, "__name__", ""), defaults


# --- Points and rows --------------------------------------------------------


def _is_number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _number_words(value) -> str:
    """A number as text: 16, not 16.0, and no float noise."""
    number = round(float(value), 6)
    return str(int(number)) if number.is_integer() else repr(number)


def _clean(value, unit: str):
    """A value as the file holds it: no float noise (29.200000000000003),
    pence kept on an amount, a switch true or false, text as written."""
    if value is None:
        return None
    if unit == SWITCH_UNIT:
        return bool(value)
    if unit == TEXT:
        return _number_words(value) if _is_number(value) else str(value)
    # + 0.0 turns a negative zero into zero.
    return round(float(value), 2 if unit == POUNDS else 6) + 0.0


def _differs(point: dict) -> bool:
    before, after = point["before"], point["after"]
    if _is_number(before) and _is_number(after):
        return abs(before - after) > 1e-9
    return before != after


def _points(years, unit: str, before: Callable, after: Callable) -> list[dict]:
    return [
        {
            "key": str(year),
            "label": fiscal_year_label(year),
            "year": year,
            "before": _clean(before(year), unit),
            "after": _clean(after(year), unit),
        }
        for year in years
    ]


def _row(label: str, unit: str, points: list[dict]) -> dict:
    return {
        "label": label,
        "unit": unit,
        "primary": False,
        "points": points,
        "source": None,
    }


def _tidy(path: str) -> str:
    """A label from a path's last two parts, where the engine gives none:
    ``...carer_support_payment.supplement`` reads "Carer support payment:
    supplement"."""
    parts = [
        part.replace("_", " ").replace("[", " ").replace("]", "")
        for part in path.split(".")[-2:]
    ]
    text = ": ".join(parts)
    return text[:1].upper() + text[1:]


def _metadata(parameters, path: str) -> dict:
    return getattr(parameter_node(parameters, path), "metadata", None) or {}


def label_and_unit(parameters, path: str, sample) -> tuple[str, str]:
    """A path's label and unit: ``LABELS`` first, else the engine
    parameter's own label (or a tidy form of the path) and unit, with "£ a
    week" or "£ a year" said for an amount whose period the engine gives."""
    if path in LABELS:
        return LABELS[path]
    metadata = _metadata(parameters, path)
    unit = metadata.get("unit")
    if isinstance(sample, bool) or unit == SWITCH_UNIT:
        unit = SWITCH_UNIT
    elif not _is_number(sample) or unit not in PLOTTED_UNITS:
        # A number in another unit (hours, years of age) is written as it
        # is, never as pounds or a rate.
        unit = TEXT
    label = metadata.get("label") or _tidy(path)
    words = _PERIOD_WORDS.get(metadata.get("period"))
    if unit == POUNDS and words and words not in label:
        label = f"{label}, £ {words}"
    return label, unit


def _changed(changes: Mapping, parameters, path: str) -> Callable:
    """A path's value with the measure: its change where it covers the
    year, else current law."""

    def after(year: int):
        found, value = value_in_year(changes.get(path, {}), year)
        return value if found else current_law(parameters, path, year)

    return after


def _threshold_row(path, changes, parameters, years) -> dict:
    """A Scottish threshold as an income level: the personal allowance for
    the same year added on both sides."""
    label, unit = LABELS[path]
    threshold = _changed(changes, parameters, path)
    allowance = _changed(changes, parameters, PERSONAL_ALLOWANCE)
    return _row(
        label,
        unit,
        _points(
            years,
            unit,
            lambda y: (
                current_law(parameters, PERSONAL_ALLOWANCE, y)
                + current_law(parameters, path, y)
            ),
            lambda y: allowance(y) + threshold(y),
        ),
    )


def _under_one_row(changes, parameters, years) -> dict:
    """What a child under one gets a week: the under-one total where its
    switch is on, else the standard Scottish Child Payment (the engine's
    rule). Current law has the switch off, so "before" is the standard
    payment; the switch has no row of its own."""
    label, unit = LABELS[SCP_UNDER_ONE]
    switch = _changed(changes, parameters, SCP_UNDER_ONE_SWITCH)
    total = _changed(changes, parameters, SCP_UNDER_ONE)
    standard = _changed(changes, parameters, SCP_AMOUNT)

    def before(year):
        on = current_law(parameters, SCP_UNDER_ONE_SWITCH, year)
        path = SCP_UNDER_ONE if on else SCP_AMOUNT
        return current_law(parameters, path, year)

    def after(year):
        return total(year) if switch(year) else standard(year)

    return _row(label, unit, _points(years, unit, before, after))


def _council_tax_row(path, changes, parameters, years) -> dict:
    """The rise in a household's council tax bill. The engine's growth rate
    g includes growth in the number of households w, and a bill grows by
    (1 + g) / (1 + w) (``measures/council_tax_freeze.py``), so a freeze
    reads 0%, not w."""
    label, unit = LABELS.get(
        path, ("Rise in council tax bills on the year before", RATE)
    )
    growth = _changed(changes, parameters, path)

    def bill(g, year):
        w = current_law(parameters, HOUSEHOLD_GROWTH, year)
        # To a hundredth of a percentage point: the freeze's g is rounded.
        return round((1 + float(g)) / (1 + float(w)) - 1, 4)

    return _row(
        label,
        unit,
        _points(
            years,
            unit,
            lambda y: bill(current_law(parameters, path, y), y),
            lambda y: bill(growth(y), y),
        ),
    )


def _parameter_row(path, changes, parameters, years) -> dict | None:
    """Any other path: its values as stored. None for a parameter that is
    not one value (a list, a group of parameters)."""
    after = _changed(changes, parameters, path)
    values = [current_law(parameters, path, year) for year in years]
    values += [after(year) for year in years]
    if not all(isinstance(v, (bool, int, float, str)) for v in values):
        return None
    label, unit = label_and_unit(parameters, path, values[-1])
    return _row(
        label,
        unit,
        _points(
            years, unit, lambda y: current_law(parameters, path, y), after
        ),
    )


def _parameter_rows(changes, parameters, years) -> list[dict]:
    rows = []
    under_one = {SCP_UNDER_ONE, SCP_UNDER_ONE_SWITCH}
    under_one_written = False
    for path in changes:
        if path in under_one:
            if not under_one_written:
                rows.append(_under_one_row(changes, parameters, years))
                under_one_written = True
        elif path in ABOVE_PERSONAL_ALLOWANCE:
            rows.append(_threshold_row(path, changes, parameters, years))
        elif path.startswith(COUNCIL_TAX_GROWTH):
            rows.append(_council_tax_row(path, changes, parameters, years))
        else:
            row = _parameter_row(path, changes, parameters, years)
            if row is not None:
                rows.append(row)
    return rows


# --- Modifiers --------------------------------------------------------------
#
# A modifier pays or charges something current law does not have, so
# "before" is 0 and "after" is its keyword default from its start year. Each
# builder returns no row when the modifier no longer has the arguments it
# reads (renamed on the day): the card then has no chart, never a wrong one.


def _from(years, unit, value, start) -> list[dict]:
    """0 under current law; ``value`` with the measure from ``start``."""
    return _points(
        years,
        unit,
        lambda y: 0,
        lambda y: value if start is None or y >= start else 0,
    )


def _property_rates_rows(constants, years) -> list[dict]:
    from scottish_budget.measures.scottish_property_rates import (
        BANDS,
        band_add_ons,
    )

    add_on, start = constants.get("add_on"), constants.get("start_year")
    if _is_number(add_on):
        return [
            _row(
                "Extra rate on property income, on top of each Scottish rate",
                RATE,
                _from(years, RATE, add_on, start),
            )
        ]
    try:
        by_band = band_add_ons(add_on)
    except ValueError:
        return []
    if by_band is None:
        return []
    return [
        _row(
            f"Extra rate on property income in the {band} band",
            RATE,
            _from(years, RATE, rate, start),
        )
        for band, rate in zip(BANDS, by_band, strict=True)
    ]


def _young_parent_rows(constants, years) -> list[dict]:
    amount, max_age = constants.get("weekly_amount"), constants.get("max_age")
    if not _is_number(amount) or not _is_number(max_age):
        return []
    return [
        _row(
            "Top-up for Universal Credit families with a parent under "
            f"{_number_words(max_age)}, £ a week",
            POUNDS,
            _from(years, POUNDS, amount, constants.get("start_year")),
        )
    ]


def _bands_words(bands) -> str:
    """("A", "B", "C", "D") as "A to D"; a broken run as "A, B and E"."""
    names = [str(band) for band in bands]
    letters = "ABCDEFGHIJ"
    run = "".join(names)
    if len(names) > 2 and all(len(n) == 1 for n in names) and run in letters:
        return f"{names[0]} to {names[-1]}"
    if len(names) > 1:
        return f"{', '.join(names[:-1])} and {names[-1]}"
    return run


def _energy_payment_rows(constants, years) -> list[dict]:
    amount, year = constants.get("amount"), constants.get("year")
    bands, reduced = constants.get("bands"), constants.get("ctr_bands")
    if not _is_number(amount) or not _is_number(year):
        return []
    paid = []
    if bands:
        paid.append(f"each home in council tax Bands {_bands_words(bands)}")
    if reduced:
        paid.append(
            f"homes on Council Tax Reduction in Bands {_bands_words(reduced)}"
        )
    if not paid:
        return []
    words = f"Payment to {', and to '.join(paid)}"
    return [
        _row(
            f"{words}, £ paid once",
            POUNDS,
            _points(
                years,
                POUNDS,
                lambda y: 0,
                lambda y: amount if y == year else 0,
            ),
        )
    ]


def _benefit_cap_rows(constants, years) -> list[dict]:
    take_up = constants.get("take_up")
    if not _is_number(take_up):
        return []
    return [
        _row(
            "Share of the benefit cap reduction paid back to capped families",
            RATE,
            _from(years, RATE, take_up, constants.get("start_year")),
        )
    ]


# Each known modifier's rows, by its function's name.
MODIFIER_ROWS: dict[str, Callable[[dict, list[int]], list[dict]]] = {
    "scottish_property_rates": _property_rates_rows,
    "young_parent_top_up": _young_parent_rows,
    "energy_payment_scotland": _energy_payment_rows,
    "benefit_cap_mitigation": _benefit_cap_rows,
}


def _modifier_rows(modifier, years) -> list[dict]:
    if modifier is None:
        return []
    name, constants = modifier_constants(modifier)
    builder = MODIFIER_ROWS.get(name)
    return builder(constants, years) if builder else []


# --- How the page shows a measure -------------------------------------------


def display_for(rows: list[dict]) -> str:
    """The display a measure's rows call for, from the shape of its main
    row, as the Autumn Budget's ``display_for`` chooses it (with one point
    a policy year here, never a dated schedule):

    - "switch": in force for some years, then back to current law (a
      one-off payment, one year's freeze);
    - "before-after": one lasting change, current law the same in every
      year and the measure the same from its first year on;
    - "path": values that part from current law over the years.
    """
    points = next(row for row in rows if row["primary"])["points"]
    moved = [point for point in points if _differs(point)]
    if not _differs(points[-1]):
        return SWITCH
    since = points[points.index(moved[0]) :]
    if (
        all(point["before"] == points[0]["before"] for point in points)
        and len(moved) == len(since)
        and all(point["after"] == moved[0]["after"] for point in since)
    ):
        return BEFORE_AFTER
    return PATH


def what_changes(measure, parameters, years) -> dict | None:
    """One measure's "What changes" entry, or None with nothing to chart.

    ``measure`` is a ``scottish_budget.reforms.Measure``; ``parameters``
    the parameter tree on the forecast with current policy
    (``scottish_budget.forecast.forecast_parameters()``); ``years`` the
    policy years (``scottish_budget.years.POLICY_YEARS``).

    None for a ledger row, a baseline row, a not-computable line, a measure
    with no values yet, and one that changes nothing in the policy years.
    Rows that do not change in any policy year are left out; the first row
    that can be plotted (a rate or an amount) is the main one.
    """
    if measure.in_baseline or measure.route not in CHARTED_ROUTES:
        return None
    years = [int(year) for year in years]
    if not years:
        return None
    rows = _parameter_rows(measure_changes(measure), parameters, years)
    rows += _modifier_rows(measure.reform.simulation_modifier, years)
    rows = [row for row in rows if any(map(_differs, row["points"]))]
    if not rows:
        return None
    main = next((r for r in rows if r["unit"] in PLOTTED_UNITS), rows[0])
    main["primary"] = True
    return {"display": display_for(rows), "rows": rows}
