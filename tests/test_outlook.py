"""The pre-measures outlook's arithmetic and public file, on synthetic
arrays: no engine and no data."""

import ast
import importlib
import inspect
import json
import sys
import textwrap
from pathlib import Path

import numpy as np
import pytest

from scottish_budget import fingerprint, outlook

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import check_public_data  # noqa: E402

TYPES = np.array(["CHILD", "WORKING_AGE_ADULT", "PENSIONER"])
HOUSEHOLDS = 60


def population(year, rich_poor=()):
    """Synthetic people in Scotland: each survey household has two
    Microcosm rows of two people, incomes grow 3% a year, and poverty is
    below 60% of the median. ``rich_poor`` names survey households made
    poor (after housing costs) in this year only."""
    rng = np.random.default_rng(0)
    base = rng.uniform(8_000, 60_000, HOUSEHOLDS)
    source = np.repeat(np.arange(HOUSEHOLDS), 4)
    eq_bhc = np.repeat(base, 4) * 1.03 ** (year - outlook.FIRST_YEAR)
    eq_ahc = eq_bhc * 0.85
    a = {
        "weight": np.full(len(source), 100.0),
        "source": source,
        "type": TYPES[np.arange(len(source)) % 3],
        "eq_bhc": eq_bhc,
        "eq_ahc": eq_ahc,
        "uk_median_ahc": float(np.median(eq_ahc)),
    }
    a["relative_bhc"] = eq_bhc < 0.6 * np.median(eq_bhc)
    a["relative_ahc"] = eq_ahc < 0.6 * a["uk_median_ahc"]
    for household in rich_poor:
        a["relative_ahc"][source == household] = True
    return a


def richest(k):
    rng = np.random.default_rng(0)
    return tuple(np.argsort(rng.uniform(8_000, 60_000, HOUSEHOLDS))[-k:])


def projections(flip_year=None, flipped=()):
    years, before = {}, None
    for year in outlook.YEARS:
        a = population(year, flipped if year == flip_year else ())
        figures = outlook.year_figures(a, a["uk_median_ahc"], before)
        figures["price_index"] = {
            "bhc": 1.02 ** (year - outlook.FIRST_YEAR),
            "ahc": 1.025 ** (year - outlook.FIRST_YEAR),
        }
        years[str(year)] = figures
        before = a
    meta = {
        **outlook.fingerprints(),
        "synthetic": True,
        "generated_at": "2026-12-01T09:00:00+00:00",
    }
    # As saved: through JSON.
    return json.loads(json.dumps({"meta": meta, "years": years}))


def real_projections():
    """As ``run_projections`` records a run on the certified file."""
    saved = projections()
    del saved["meta"]["synthetic"]
    saved["meta"]["runtime_dataset_sha256"] = outlook.DATA_BUILD.sha256
    return saved


def test_weighted_median_and_gini():
    assert outlook.wmedian([1, 2, 3], [1, 1, 1]) == 2
    assert outlook.wmedian([1, 2, 3], [1, 1, 10]) == 3
    assert outlook.gini([5, 5, 5], [1, 1, 1]) == pytest.approx(0)
    assert outlook.gini([0, 0, 0, 1], [1, 1, 1, 1]) == pytest.approx(0.75)


def test_survey_households_count_once_and_only_with_weight():
    source = np.array([1, 1, 2, 2, 3])
    weight = np.array([1.0, 1.0, 0.0, 0.0, 1.0])
    assert outlook.survey_count(source, weight) == 2
    now = np.array([True, True, False, False, False])
    before = np.array([False, False, False, False, False])
    assert outlook.changing(source, weight, now, before) == 1


def test_a_rate_rests_on_its_weaker_side():
    a = population(2026)
    a["relative_bhc"][:] = False
    a["relative_bhc"][a["source"] < 2] = (
        True  # two survey households, four rows
    )
    figures = outlook.year_figures(a, a["uk_median_ahc"])
    assert figures["poverty"]["relative_bhc"]["all"]["n"] == 2
    assert figures["poverty"]["relative_bhc"]["all"]["n_changing"] is None


def test_the_public_file_is_floored_banded_and_in_budget_year_prices():
    saved = projections()
    doc = outlook.build_outlook(
        saved, generated_at="2026-12-01T10:00:00+00:00"
    )
    assert set(doc) == {
        "meta",
        "median_income",
        "income_growth_by_decile",
        "inequality",
        "poverty",
        "people_in_poverty",
        "poverty_depth_ahc",
    }
    assert outlook.public_problems(doc) == []
    assert doc["meta"]["price_base"] == "2027-28"
    assert [y["label"] for y in doc["meta"]["years"]][0] == "2024-25"
    # 2027-28 prices: the price-base year is nominal; 2024-25 is scaled up.
    cells = {(c["year"], c["basis"]): c for c in doc["median_income"]}
    nominal = saved["years"]
    assert cells[(2027, "bhc")]["value"] == round(
        nominal["2027"]["median_income"]["bhc"]["value"]
    )
    assert cells[(2024, "bhc")]["value"] == round(
        nominal["2024"]["median_income"]["bhc"]["value"] * 1.02**3
    )
    # Incomes grow 3% a year and prices 2%: about 1% real growth per decile.
    shown = [c for c in doc["income_growth_by_decile"] if "withheld" not in c]
    assert shown and all(
        c["value"] == pytest.approx(1.03 / 1.02 - 1, abs=1e-3)
        for c in shown
        if c["basis"] == "bhc"
    )
    assert all(
        c["survey_households"] in ("10–29", "30+")
        for table in ("median_income", "poverty")
        for c in doc[table]
        if "withheld" not in c
    )


def test_a_change_from_the_year_before_never_withholds_a_rate():
    """Differences between a figure's years are not a disclosure concern
    (María Juaristi, 1 December 2026). A rate whose change from the year
    before rests on two survey households is shown, as each year's rate
    clears the floor on both sides, and the count of those households is
    never in the file. (A precaution withheld such rates until the first
    data run, where it removed whole years of poverty rates.)"""
    flipped = richest(2)
    doc = outlook.build_outlook(projections(flip_year=2028, flipped=flipped))
    for year in (2027, 2028, 2029):  # into poverty in 2028, out again in 2029
        cells = [
            c
            for table in ("poverty", "people_in_poverty")
            for c in doc[table]
            if c["year"] == year and c["measure"] == "relative_ahc"
        ]
        assert cells and not any("withheld" in c for c in cells), year
        assert all(c["value"] is not None for c in cells), year
    assert "n_changing" not in json.dumps(doc)


def test_stale_or_incomplete_projections_are_refused(monkeypatch):
    saved = projections()
    incomplete = json.loads(json.dumps(saved))
    del incomplete["years"]["2030"]
    with pytest.raises(outlook.OutlookError, match="2030-31"):
        outlook.build_outlook(incomplete)
    monkeypatch.setattr(
        outlook, "forecast_fingerprint", lambda: "another forecast"
    )
    with pytest.raises(outlook.OutlookError, match="forecast"):
        outlook.build_outlook(saved)


@pytest.mark.parametrize(
    "helper", outlook._run_helpers(), ids=lambda f: f.__name__
)
def test_a_change_to_a_helper_makes_the_projections_stale(monkeypatch, helper):
    """The run imports these inside functions, out of ``_describe``'s
    reach; replacing one must still change the run's code digest."""
    before = outlook.projections_code()

    def replaced(*args, **kwargs):
        return None

    module = importlib.import_module(helper.__module__)
    monkeypatch.setattr(module, helper.__name__, replaced)
    assert outlook.projections_code() != before


def _imported_inside(fn):
    """The package functions ``fn`` imports inside its body."""
    tree = ast.parse(textwrap.dedent(inspect.getsource(fn)))
    found = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.ImportFrom) and (node.module or "").startswith(
            "scottish_budget"
        ):
            module = importlib.import_module(node.module)
            for alias in node.names:
                value = getattr(module, alias.name, None)
                if inspect.isfunction(value):
                    found.add(f"{value.__module__}.{value.__qualname__}")
    return found


def test_every_function_the_run_imports_inside_a_function_is_digested(
    monkeypatch,
):
    """Whatever the run code reaches, and whatever those functions import
    inside their bodies, is in ``projections_code``: an import added inside
    a function without a line in ``_run_helpers`` fails here."""
    reached = []
    read = fingerprint._function

    def spy(fn, seen):
        reached.append(fn)
        return read(fn, seen)

    monkeypatch.setattr(fingerprint, "_function", spy)
    outlook.projections_code()
    digested = {f"{fn.__module__}.{fn.__qualname__}" for fn in reached}
    missing = {
        (f"{fn.__module__}.{fn.__qualname__}", name)
        for fn in reached
        for name in _imported_inside(fn) - digested
    }
    assert not missing, f"imported inside a function, not digested: {missing}"


def test_the_public_file_passes_the_public_data_guard(tmp_path):
    doc = outlook.build_outlook(projections())
    path = outlook.write_outlook(doc, tmp_path / "outlook.json")
    assert check_public_data.check_file(path) == []
    assert outlook.public_stale_reasons(doc["meta"]) == []


def test_an_exact_count_is_a_problem():
    doc = {"meta": {}, "poverty": [{"value": 0.2, "n_survey_households": 40}]}
    assert outlook.public_problems(doc)


def test_a_synthetic_file_is_a_placeholder_and_a_real_run_is_not():
    """The page's release check refuses ``meta.placeholder`` and
    "synthetic" in ``meta.status`` or ``meta.notice``."""
    synthetic = outlook.build_outlook(projections())["meta"]
    assert synthetic["placeholder"] is True
    assert "synthetic" in synthetic["status"]
    assert "synthetic" in synthetic["notice"].lower()
    # Without the run's dataset SHA-256 a file is synthetic, flag or not.
    unflagged = projections()
    del unflagged["meta"]["synthetic"]
    assert outlook.build_outlook(unflagged)["meta"]["placeholder"] is True
    meta = outlook.build_outlook(real_projections())["meta"]
    assert meta["placeholder"] is False
    assert meta["status"] == outlook.STATUS
    assert "notice" not in meta
    assert meta["forecast"]["vintage"]


# What the page's release check (dashboard/scripts/check-public-files.mjs,
# #32) accepts, and nothing else: written out here, not read from the
# module, so changing the writer's constant fails this file, not the release.
RELEASED_STATUS = "pre-measures outlook"


def test_a_real_run_carries_exactly_what_the_release_check_accepts():
    meta = outlook.build_outlook(real_projections())["meta"]
    assert meta["status"] == RELEASED_STATUS
    assert meta["placeholder"] is False


def test_the_committed_outlook_is_current():
    if not outlook.PUBLIC_FILE.exists():
        pytest.skip("the outlook has not been run yet (make outlook)")
    doc = json.loads(outlook.PUBLIC_FILE.read_text())
    assert outlook.public_stale_reasons(doc["meta"]) == [], (
        "the committed outlook is stale: run `make outlook` (or `make "
        "outlook-file` after a floors change)"
    )
    assert outlook.public_problems(doc) == []
    assert doc["meta"]["placeholder"] is False, "a synthetic file is committed"
    assert doc["meta"]["status"] == RELEASED_STATUS
    # A released page refuses an outlook on another forecast than the
    # results': on a switch, re-run it (or delete it) with the results.
    results = json.loads(
        (ROOT / "dashboard" / "public" / "data" / "results.json").read_text()
    )
    assert (
        doc["meta"]["forecast"]["vintage"]
        == results["meta"]["forecast"]["vintage"]
    ), "the outlook and results.json are on different forecasts"
