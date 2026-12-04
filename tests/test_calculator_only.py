"""The calculator-only file: what ``combine`` writes while the published
views leave out Population impact (``published_views``). Nothing is scored,
no population run is read, and the measures are in the household calculator
and the example households. The examples' runs are a stand-in's."""

import dataclasses
import json

import pytest

from scottish_budget import pipeline, published_views, reforms
from scottish_budget.calculator import PAYMENT_ROW, programme_changes
from scottish_budget.data_limits import DATA_LIMITS
from scottish_budget.household import FIGURES, presets
from scottish_budget.household_examples import DETAIL_FIELDS, EXAMPLE_YEARS
from scottish_budget.pipeline import CombineError, combine
from scottish_budget.publication import validate_results
from scottish_budget.years import POLICY_YEARS

# Every table that rests on survey data or on a population run
SURVEY_TABLES = (
    "decile_impact",
    "winners_losers",
    "poverty",
    "council_tax_bands",
    "scotland_vs_rest_of_uk",
    "council_impact",
    "age_impact",
    "gini_change",
    "growth_effect",
    "household_scatter",
    "income_distribution",
)


def calculate(
    situation, year, reforms=(), council_tax_bill=None, programmes=False
):
    out = {
        "household_net_income": 20_000.0 + 100 * len(reforms),
        "income_tax": 1_000.0,
    }
    if programmes:
        out["programmes"] = [
            {
                "id": "employment_income",
                "label": "Employment income",
                "group": "income",
                "kind": "income",
                "value": out["household_net_income"],
                "children": [],
            }
        ]
    return out


def write(out_dir, **wanted):
    return combine(
        out_dir=out_dir, calculate=calculate, curve=lambda *_: [], **wanted
    )


@pytest.fixture
def nothing(tmp_path):
    """A folder with no partials."""
    return tmp_path / "no-partials"


def test_the_committed_setting_names_a_phase_and_everything_is_every_view():
    setting = json.loads(published_views.SETTING_FILE.read_text())
    assert setting["published"] in setting["phases"]
    everything = setting["phases"]["everything"]
    for phase in setting["phases"].values():
        for view, subs in phase.items():
            assert set(subs) <= set(everything[view]), view


def test_the_population_results_follow_the_published_views(phase_one):
    assert not published_views.population_published()
    assert set(published_views.published_views()) == {
        "household",
        "outlook",
        "policies",
    }


def test_the_file_needs_no_run_and_scores_nothing(phase_one, nothing):
    results, receipt = write(nothing)
    validate_results(results)
    assert results["meta"]["status"] == "published"
    assert results["meta"]["placeholder"] is False
    assert results["meta"]["local_area_dataset"] is None
    for table in SURVEY_TABLES:
        assert results[table] == [], table
    assert results["income_tax_curve"] == []
    assert results["income_tax_curves"] == []
    assert all(m["budgetary_impact"] is None for m in results["measures"])
    assert receipt["calculator_only"] is True
    assert receipt["measures_scored"] == [] and not receipt["package_run"]


def test_every_modelled_measure_is_in_the_calculator_and_says_when(
    phase_one, nothing
):
    results, receipt = write(nothing)
    rows = {m["id"]: m for m in results["measures"]}
    modelled = [m.id for m in reforms.computable()]
    assert receipt["measures_held"] == modelled and modelled
    for measure_id in modelled:
        assert rows[measure_id]["status"] == "held", measure_id
        assert rows[measure_id]["calculator"] is True, measure_id
    reason = {i: rows[i]["reason"] for i in modelled}
    assert reason["scottish_property_income_rates"] == (
        "For the example households and your own, from 2027-28."
    )
    assert reason["council_tax_energy_credit"] == (
        "For the example households and your own, in 2026-27."
    )
    assert rows["council_tax_energy_credit"]["last_year"] == 2026


def test_nothing_in_the_file_says_what_the_survey_data_hold(
    phase_one, nothing
):
    """The data limits and the notes on the population results state
    survey-derived figures: none of them is in the file."""
    results, _ = write(nothing)
    text = json.dumps(results, ensure_ascii=False)
    assert all(m["caveats"] == [] for m in results["measures"])
    for limit in DATA_LIMITS:
        assert limit.reason not in text, limit.id
    for m in reforms.MEASURES:
        for note in (m.population_note, m.population_held):
            assert not note or note not in text, m.id
    for words in ("under review", "reviewing", "our data", "survey data"):
        assert words not in text.lower(), words


def test_the_example_households_are_there_in_each_year(phase_one, nothing):
    results, _ = write(nothing)
    rows = results["households"]
    assert [(h["id"], h["year"]) for h in rows] == [
        (key, year) for year in EXAMPLE_YEARS for key in presets()
    ]
    for h in rows:
        assert all(
            h[field] is not None for field in (*FIGURES, *DETAIL_FIELDS)
        )
        assert [m["id"] for m in h["measures"]] == [
            "scottish_property_income_rates",
            "council_tax_energy_credit",
        ]
        assert [y["year"] for y in h["by_year"]] == list(POLICY_YEARS)


def test_partials_beside_it_are_never_read(phase_one, tmp_path):
    """A run made for later, in the same folder, stays out of the file."""
    figure = {"year": 2026, "value_bn": -0.123, "survey_households": "30+"}
    partial = {
        "measure_id": "council_tax_energy_credit",
        "budgetary_impact": [figure],
        "decile_impact": [{"decile": 1, "avg_change_gbp": 9.87}],
    }
    (tmp_path / "council_tax_energy_credit.json").write_text(
        json.dumps(partial)
    )
    (tmp_path / "package.json").write_text(
        json.dumps({**partial, "measure_id": "package", "measures": []})
    )
    (tmp_path / "councils").mkdir()
    (tmp_path / "councils" / "package.json").write_text(
        json.dumps({**partial, "measure_id": "package"})
    )
    results, receipt = write(tmp_path)
    text = json.dumps(results)
    assert "-0.123" not in text and "9.87" not in text
    assert receipt["package_run"] is False


def test_it_is_the_published_views_that_decide(nothing):
    # Every view published: the runs are needed
    with pytest.raises(CombineError, match="No partial files"):
        write(nothing)
    # Asked for by name, whatever is published
    results, _ = write(nothing, calculator_only=True)
    assert results["decile_impact"] == []


def test_a_modelled_measure_outside_the_calculator_is_refused(
    phase_one, nothing, monkeypatch
):
    measures = tuple(
        dataclasses.replace(m, calculator=False)
        if m.id == "council_tax_energy_credit"
        else m
        for m in reforms.MEASURES
    )
    monkeypatch.setattr(reforms, "MEASURES", measures)
    monkeypatch.setattr(pipeline, "MEASURES", measures)
    with pytest.raises(CombineError, match="not in the calculator"):
        write(nothing)


def test_the_committed_file_is_the_phases_own():
    """The public file holds no population result while the committed
    setting hides them."""
    setting = json.loads(published_views.SETTING_FILE.read_text())
    if "dashboard" in setting["phases"][setting["published"]]:
        pytest.skip("population results are published")
    results = json.loads(
        (pipeline.ROOT / "dashboard/public/data/results.json").read_text()
    )
    for table in SURVEY_TABLES:
        assert results[table] == [], table
    for m in results["measures"]:
        assert m["budgetary_impact"] is None, m["id"]
        assert m["caveats"] == [], m["id"]


# --- The payment's own row ------------------------------------------------


def _side(net, **rows):
    return {
        "household_net_income": net,
        "programmes": [
            {
                "id": key,
                "label": {"energy_bills_rebate": "Benefit cap mitigation"}.get(
                    key, key
                ),
                "group": "benefit",
                "kind": "benefit",
                "value": value,
                "children": [],
            }
            for key, value in rows.items()
        ],
    }


def test_the_payment_has_its_own_row():
    before = _side(50.0, child_benefit=50.0, energy_bills_rebate=0.0)
    after = _side(150.0, child_benefit=50.0, energy_bills_rebate=100.0)
    rows = {r["id"]: r for r in programme_changes(before, after)}
    assert set(rows) == {"child_benefit", PAYMENT_ROW}
    paid = rows[PAYMENT_ROW]
    assert (paid["baseline"], paid["reform"], paid["change"]) == (0, 100, 100)
    assert paid["label"] == "Household Energy Payment"
    assert paid["group"] == "benefit"


def test_the_payment_is_apart_from_benefit_cap_mitigation():
    before = _side(
        650.0, energy_bills_rebate=600.0, household_energy_payment=0.0, x=50.0
    )
    after = _side(
        750.0, energy_bills_rebate=700.0, household_energy_payment=0.0, x=50.0
    )
    rows = {r["id"]: r for r in programme_changes(before, after)}
    assert rows["energy_bills_rebate"]["change"] == 0
    assert rows["energy_bills_rebate"]["label"] == "Benefit cap mitigation"
    assert rows[PAYMENT_ROW]["change"] == 100
    total = sum(r["reform"] for r in rows.values())
    assert total == 750.0


def test_mitigation_that_falls_is_not_a_payment():
    before = _side(600.0, energy_bills_rebate=600.0)
    after = _side(500.0, energy_bills_rebate=500.0)
    (row,) = programme_changes(before, after)
    assert row["id"] == "energy_bills_rebate" and row["change"] == -100
