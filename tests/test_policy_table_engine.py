"""What each measure changes, on the pinned engine (parameters only).

Run with the model extra: ``uv run --extra model pytest -m engine -k
policy_table``. It builds the one-person simulation behind
``forecast_parameters()`` and reads parameters: no microdata.

As ``test_engine.py``: the values checked are explicit amounts written
here, not the registry's, which G1 edits; the live registry is only run
through for the shape of what it gives.
"""

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget import policy_table as table  # noqa: E402
from scottish_budget.measure_templates import threshold_change  # noqa: E402
from scottish_budget.models import Reform  # noqa: E402
from scottish_budget.policy_table import what_changes  # noqa: E402
from scottish_budget.reforms import MEASURES, Measure  # noqa: E402
from scottish_budget.years import (  # noqa: E402
    POLICY_YEARS,
    fiscal_year_label,
)


def test_what_changes_on_the_forecast_parameters():
    from scottish_budget.forecast import forecast_parameters

    params = forecast_parameters()
    first = POLICY_YEARS[0]

    # The starter band's top is the personal allowance plus the stored
    # threshold, under current law and with an explicit new threshold.
    path = f"{table.SCOT_RATES}[1].threshold"
    stored = table.current_law(params, path, first)
    allowance = table.current_law(params, table.PERSONAL_ALLOWANCE, first)
    raised = float(round(stored) + 500)
    starter = Measure(
        reform=Reform(
            id="t",
            name="t",
            parameter_changes=threshold_change(
                path, {str(year): raised for year in POLICY_YEARS}
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="high",
        topic="income_tax",
        basis_note="",
    )
    (row,) = what_changes(starter, params, POLICY_YEARS)["rows"]
    assert row["label"].startswith("Top of the starter rate band")
    assert row["points"][0]["before"] == pytest.approx(
        allowance + stored, abs=0.01
    )
    assert row["points"][0]["after"] == pytest.approx(allowance + raised)
    assert allowance > 0 and stored > 0

    # Every measure in the live registry: nothing, or an entry of the
    # contract's shape with a point for each policy year.
    for m in MEASURES:
        entry = what_changes(m, params, POLICY_YEARS)
        if m.in_baseline or m.route not in table.CHARTED_ROUTES:
            assert entry is None, m.id
        if entry is None:
            continue
        assert entry["display"] in ("before-after", "path", "switch"), m.id
        assert [row["primary"] for row in entry["rows"]].count(True) == 1
        for row in entry["rows"]:
            assert row["label"] and row["source"] is None, m.id
            assert row["unit"] in ("currency-GBP", "/1", "bool", "text"), m.id
            assert [
                (p["key"], p["label"], p["year"]) for p in row["points"]
            ] == [(str(y), fiscal_year_label(y), y) for y in POLICY_YEARS]
            assert any(p["before"] != p["after"] for p in row["points"]), m.id
            for p in row["points"]:
                assert p["before"] is not None and p["after"] is not None
