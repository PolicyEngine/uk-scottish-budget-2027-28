import json
from pathlib import Path

import pytest

from scottish_budget.pipeline import CombineError, combine, placeholder_results
from scottish_budget.publication import (
    HEADLINE_FLOOR,
    HEADLINE_KEYS,
    PublicationError,
    apply_floor,
    validate_results,
)
from scottish_budget.reforms import MEASURES

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "dashboard" / "public" / "data" / "results.json"


def test_placeholder_file_is_flagged_everywhere(template):
    results = placeholder_results()
    assert results["meta"]["placeholder"] is True
    assert "placeholder" in results["meta"]["notice"].lower()
    # Every measure but the baseline rows, which are decided and carry no
    # figure.
    for m in results["measures"]:
        assert m["placeholder"] or m["in_baseline"], m["id"]
    assert not any(m["publish"] for m in results["measures"])


def test_a_placeholder_has_no_figure_before_its_first_year(
    template, monkeypatch
):
    """A measure that starts after the Budget year shows zero before it,
    as a run would (its values equal current law's), in the £bn row and
    the decile and council cells alike."""
    import dataclasses

    from scottish_budget import pipeline, reforms

    later = tuple(
        dataclasses.replace(m, first_year=2029)
        if m.id == "starter_basic_thresholds"
        else m
        for m in template
    )
    monkeypatch.setattr(reforms, "MEASURES", later)
    monkeypatch.setattr(reforms, "_BY_ID", {m.id: m for m in later})
    monkeypatch.setattr(pipeline, "MEASURES", later)
    results = placeholder_results()
    (row,) = [
        m for m in results["measures"] if m["id"] == "starter_basic_thresholds"
    ]
    assert row["status"] == "placeholder"
    by_year = {f["year"]: f["value_bn"] for f in row["budgetary_impact"]}
    assert by_year[2027] == by_year[2028] == 0.0
    assert all(by_year[y] < 0 for y in by_year if y >= 2029)
    for key in ("decile_impact", "council_impact"):
        cells = [
            c
            for c in results[key]
            if c["measure_id"] == "starter_basic_thresholds"
        ]
        assert cells, key
        for c in cells:
            change = c["avg_change_gbp"]
            if c["year"] < 2029:
                assert change in (0.0, None), (key, c)
        assert any(c["avg_change_gbp"] for c in cells if c["year"] >= 2029), (
            key
        )


def test_baseline_rows_name_their_origin_and_carry_no_figure():
    from scottish_budget.reforms import ORIGINS

    rows = placeholder_results()["measures"]
    assert any(row["in_baseline"] for row in rows)
    for row in rows:
        if row["in_baseline"]:
            assert row["origin_label"] == ORIGINS[row["origin"]], row["id"]
            assert row["status"] == "ledger", row["id"]
            assert row["budgetary_impact"] is None, row["id"]
            assert row["placeholder"] is False, row["id"]
        else:
            assert row["origin"] is None and row["origin_label"] is None


@pytest.mark.parametrize(
    "run, module, heavy",
    [
        ("run_one", "scottish_budget.national", "run_measure"),
        ("run_councils", "scottish_budget.councils", "run_council_measure"),
    ],
)
def test_a_baseline_row_is_never_run(
    template, tmp_path, monkeypatch, run, module, heavy
):
    """Not a placeholder, so G1 keeps it, but never a heavy run, national
    or by council. The runs are stubbed: without the guard this fails at
    once instead of starting a run on the data."""
    import importlib

    from scottish_budget import pipeline

    def started(*args, **kwargs):
        raise AssertionError(f"{run} started a run for a baseline row")

    monkeypatch.setattr(importlib.import_module(module), heavy, started)
    with pytest.raises(CombineError, match="decided before the statement"):
        getattr(pipeline, run)("upper_thresholds_frozen", out_dir=tmp_path)
    assert not list(tmp_path.iterdir())


def test_validation_refuses_a_baseline_row_without_origin_or_with_a_figure(
    template,
):
    def problems_with(**changes):
        results = placeholder_results()
        rows = results["measures"]
        baseline = next(m for m in rows if m["in_baseline"])
        other = next(m for m in rows if not m["in_baseline"])
        for key, value in changes.items():
            row, field = key.split("__")
            {"baseline": baseline, "other": other}[row][field] = value
        with pytest.raises(PublicationError) as raised:
            validate_results(results)
        return str(raised.value)

    assert "without a known origin" in problems_with(baseline__origin=None)
    assert "origin_label is not" in problems_with(
        baseline__origin_label="UK Budget 2025"
    )
    figure = [{"year": 2027, "value_bn": 0.0, "survey_households": "30+"}]
    assert "a baseline row with a figure" in problems_with(
        baseline__budgetary_impact=figure
    )
    assert "not in the baseline" in problems_with(
        other__origin="uk_budget_2025"
    )


def test_every_registry_measure_is_in_the_file():
    ids = [m["id"] for m in placeholder_results()["measures"]]
    assert ids == [m.id for m in MEASURES]


def test_not_computable_is_never_zero():
    for m in placeholder_results()["measures"]:
        if m["status"] == "not-computable":
            assert m["budgetary_impact"] is None
            assert m["reason"]


def test_committed_file_matches_the_generator():
    """dashboard/public/data/results.json is generated, never hand-edited.

    Only while the registry is the template: from G1 the integrator fills
    the registry, and from G2 ``combine`` writes the file. Baseline rows
    are never placeholders, so they do not end the template."""
    if not all(m.placeholder for m in MEASURES if not m.in_baseline):
        pytest.skip("registry filled at G1; combine writes the file")
    committed = json.loads(PUBLIC.read_text())
    assert committed == json.loads(json.dumps(placeholder_results())), (
        "The registry and the committed placeholder file differ. Before "
        "the day: run `make placeholder`. At G1: this passes once a kept "
        "measure has placeholder=False."
    )


def test_committed_file_passes_validation():
    """Whatever wrote the committed file (the generator before G1,
    ``combine`` from G2), it keeps every rule ``validate_results`` holds,
    so a hand edit or a merge cannot publish what the writers refuse (a
    council row for the package, say). The public-data guards check the
    rest."""
    validate_results(json.loads(PUBLIC.read_text()))


def test_combine_refuses_without_partials(tmp_path):
    with pytest.raises(CombineError, match="No partial"):
        combine(out_dir=tmp_path)


def test_placeholder_signs_follow_the_measure():
    for row in placeholder_results()["measures"]:
        from scottish_budget.reforms import measure

        m = measure(row["id"])
        for f in row["budgetary_impact"] or []:
            if m.first_year and f["year"] < m.first_year:
                # Zero before the measure applies
                assert f["value_bn"] == 0, row["id"]
            else:
                assert f["value_bn"] * m.placeholder_sign > 0, row["id"]


def test_placeholder_households_say_who_they_are_and_no_result():
    from scottish_budget.household import FIGURES
    from scottish_budget.household_examples import DETAIL_FIELDS
    from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS

    results = placeholder_results()
    # A row an example in each year the reader can choose, the Budget
    # year's first
    years = [h["year"] for h in results["households"]]
    assert years[0] == BUDGET_YEAR and set(years) == set(POLICY_YEARS)
    ids = [h["id"] for h in results["households"]]
    assert len(set(ids)) * len(POLICY_YEARS) == len(ids)
    for h in results["households"]:
        assert h["short"] and h["description"] and h["icon"]
        assert h["people"]["adults"] >= 1
        assert isinstance(h["earnings"], float)
        for field in (*FIGURES, *DETAIL_FIELDS):
            assert h[field] is None, (h["id"], field)
    assert results["income_tax_curve"] == []
    assert results["income_tax_curves"] == []


def test_no_internal_notes_or_jargon_in_public_text():
    import re

    for row in placeholder_results()["measures"]:
        assert "internal_note" not in row
        texts = {k: row.get(k) or "" for k in ("name", "description")}
        texts |= {k: row.get(k) or "" for k in ("reason", "basis_note")}
        texts |= {f"caveat {i}": c for i, c in enumerate(row["caveats"])}
        for key, text in texts.items():
            assert not re.search(
                r"PLACEHOLDER|TRAP|measures/|\w+_\w+", text
            ), (
                row["id"],
                key,
                text,
            )
        if row["reason"] and row["basis_note"]:
            assert row["reason"] != row["basis_note"]


def test_floor_counts_survey_households_not_rows():
    thin, uncounted, enough = apply_floor(
        [
            {"avg_change_gbp": 5.0, "n_records": 40, "n_survey_households": 2},
            {"avg_change_gbp": 5.0, "n_records": 40},
            {
                "avg_change_gbp": 5.0,
                "n_records": 12,
                "n_survey_households": 3,
            },
        ]
    )
    assert thin["avg_change_gbp"] is None
    assert thin["withheld"] == "fewer than 3 survey households"
    assert uncounted["avg_change_gbp"] is None
    assert uncounted["withheld"] == "no survey-household count"
    assert enough["avg_change_gbp"] == 5.0 and "withheld" not in enough
    # No exact count is published: a band, and none on a withheld cell.
    assert all("n_survey_households" not in c for c in (thin, enough))
    assert thin["survey_households"] is None
    assert enough["survey_households"] == "<10"
    (many,) = apply_floor([{"avg_change_gbp": 1.0, "n_survey_households": 30}])
    assert many["survey_households"] == "30+"
    # A Scotland-wide figure on 3 to 9 is shown too, under 10.
    (cost,) = apply_floor(
        [{"value_bn": -0.1, "n_survey_households": 3}],
        HEADLINE_FLOOR,
        HEADLINE_KEYS,
    )
    assert cost["value_bn"] == -0.1 and cost["survey_households"] == "<10"


def test_validation_checks_each_table_against_the_codes_floors(template):
    """Winners and rest-of-UK rows are checked too, on the floor of 3, and
    a file cannot lower its own floors."""
    results = placeholder_results()
    results["winners_losers"] = [
        {"measure_id": "package", "year": 2027, "gain_share": 0.3}
    ]
    results["scotland_vs_rest_of_uk"] = [
        {
            "year": 2027,
            "scenario": "current_law",
            "share_paying_less": 0.5,
            "survey_households": "<10",
        }
    ]
    results["meta"]["disclosure_floor"] = 2
    with pytest.raises(PublicationError) as raised:
        validate_results(results)
    problems = str(raised.value)
    assert "winners_losers 2027: no survey-household band" in problems
    assert "scotland_vs_rest_of_uk" not in problems
    assert "meta.disclosure_floor is 2, not 3" in problems


def test_one_file_sets_every_floor():
    """María's ruling: every floor is 3, set in one file that the pipeline,
    the Python guard and the dashboard's guard read."""
    import sys

    from scottish_budget import publication

    floors = json.loads(publication.FLOORS_FILE.read_text())
    assert floors == {"disclosure_floor": 3, "headline_floor": 3}
    assert (
        publication.DISCLOSURE_FLOOR == 3 and publication.HEADLINE_FLOOR == 3
    )
    sys.path.insert(0, str(ROOT / "scripts"))
    import check_public_data

    assert (check_public_data.FLOOR, check_public_data.HEADLINE_FLOOR) == (
        3,
        3,
    )
    guard = (ROOT / "dashboard/scripts/check-public-files.mjs").read_text()
    assert "../src/lib/disclosureFloors.json" in guard


def test_validation_rejects_a_zero_for_a_not_computable_measure(template):
    # On the template: G1 may delete every not-computable entry.
    results = placeholder_results()
    row = next(
        m for m in results["measures"] if m["status"] == "not-computable"
    )
    row["budgetary_impact"] = [{"year": 2027, "value_bn": 0.0}]
    with pytest.raises(PublicationError, match="not computable"):
        validate_results(results)


def test_validation_rejects_weights():
    results = placeholder_results()
    results["households"][0]["household_weight"] = 1.0
    with pytest.raises(PublicationError, match="weight"):
        validate_results(results)


def test_caveats_reach_the_file():
    """Each data limit that leaves a measure computable is a caveat on its
    row, which the Method tab states; a blocking limit is the reason
    instead (review of #28 at db1be33). After G1 the registry may hold no
    row with a caveat, which is correct, so none is required here."""
    from scottish_budget.data_limits import data_limit

    rows = {m["id"]: m for m in placeholder_results()["measures"]}
    for m in MEASURES:
        expected = [
            data_limit(i).reason
            for i in m.data_limits
            if not data_limit(i).blocks
        ]
        assert rows[m.id]["caveats"] == expected, m.id


def test_public_text_says_person_rows_not_survey_records():
    """Microcosm's rows are not survey records (María's review, #18)."""
    assert "survey records" not in json.dumps(placeholder_results())


def test_the_recorded_sha256_is_the_file_as_written(tmp_path):
    """``results_sha256`` and the printed ``sha256`` are what ``shasum -a
    256 results.json`` gives (review of #28)."""
    import hashlib

    from scottish_budget.pipeline import write
    from scottish_budget.publication import manifest

    results = placeholder_results()
    path = write(results, tmp_path / "results.json")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    assert manifest(results)["sha256"] == digest


def test_no_partials_names_the_folder_inside_the_repository():
    from scottish_budget import engine

    folder = engine.ROOT / "partials_for_a_test_that_never_exist"
    with pytest.raises(CombineError) as caught:
        combine(out_dir=folder)
    assert str(engine.ROOT) not in str(caught.value)
    assert "partials_for_a_test_that_never_exist" in str(caught.value)


def test_generate_refuses_a_measure_and_the_package_together(capsys, template):
    from scottish_budget import cli

    code = cli.main(
        [
            "generate",
            "--reforms",
            "starter_basic_thresholds",
            "--package",
            "provisional",
        ]
    )
    assert code == 2
    assert "not both" in capsys.readouterr().err


def _poverty_row(
    measure_id, basis, base, reform, withheld=None, group="children"
):
    row = {
        "measure_id": measure_id,
        "year": 2027,
        "group": group,
        "basis": basis,
        "baseline_rate": base,
        "reform_rate": reform,
        "change_count": 0 if withheld is None else None,
        "survey_households": "30+" if withheld is None else None,
    }
    if withheld is not None:
        row.update(baseline_rate=None, reform_rate=None, withheld=withheld)
    return row


def test_each_measures_poverty_rows_sit_beside_the_packages_on_their_own_floor():
    """A measure's row is withheld by its own floor only: neither the
    package's row nor another measure's changes it. Child rows only, as in
    partials from before the groups."""
    from types import SimpleNamespace

    from scottish_budget.pipeline import poverty_table

    scored = [SimpleNamespace(id=i) for i in ("a", "b", "c")]
    partials = {
        "a": {"poverty": [_poverty_row("a", "ahc", 0.2, 0.19)]},
        "b": {"poverty": [_poverty_row("b", "ahc", 0.2, 0.2)]},
        "c": {"poverty": [_poverty_row("c", "ahc", 0, 0, "fewer than 3")]},
    }
    package = [
        _poverty_row("package", "ahc", 0.2, 0.188),
        _poverty_row("package", "bhc", 0, 0, "fewer than 3"),
    ]
    table = poverty_table(scored, partials, package)
    # The package's rows come first, as they were.
    assert table[:2] == package
    rows = {r["measure_id"]: r for r in table[2:]}
    assert all(r["change_count"] is None for r in rows.values())
    assert rows["a"]["reform_rate"] == 0.19
    assert rows["b"]["reform_rate"] == 0.2
    assert rows["c"]["withheld"] == "fewer than 3"
    assert "withheld" not in rows["a"] and "withheld" not in rows["b"]


def _group_rows(measure_id, **groups):
    """One run's rows after housing costs: a group's two rates, or "thin"
    for a row under its own floor."""
    return [
        _poverty_row(measure_id, "ahc", 0, 0, "fewer than 3", group=group)
        if rates == "thin"
        else _poverty_row(measure_id, "ahc", *rates, group=group)
        for group, rates in groups.items()
    ]


def _poverty_cells(scored_ids, partial_rows, package):
    from types import SimpleNamespace

    from scottish_budget.pipeline import poverty_table

    scored = [SimpleNamespace(id=i) for i in scored_ids]
    partials = {i: {"poverty": partial_rows[i]} for i in scored_ids}
    table = poverty_table(scored, partials, package)
    cell = {(r["measure_id"], r["group"]): r for r in table}

    def held(run, group):
        return "withheld" in cell[(run, group)]

    parts = ("children", "working_age", "pensioners")
    # In a run whose row for all people is shown, the groups are withheld
    # together, so the row less the shown groups gives none of them back.
    for run in {run for run, _ in cell}:
        if not held(run, "all") and any(held(run, g) for g in parts):
            assert all(held(run, g) for g in parts), run
    return cell


NIL = (0.2, 0.2)


def test_a_withheld_group_takes_the_other_groups_of_its_run():
    """The three groups add up to all people, so one withheld group could
    be had from the row for all people less the other two."""
    from scottish_budget.pipeline import GROUP_PARTNER

    package = _group_rows(
        "package",
        all=(0.2, 0.18),
        children="thin",
        working_age=(0.2, 0.19),
        pensioners=NIL,
    )
    cell = _poverty_cells([], {}, package)
    assert "withheld" not in cell[("package", "all")]
    assert cell[("package", "children")]["withheld"] == "fewer than 3"
    assert cell[("package", "working_age")]["withheld"] == GROUP_PARTNER
    assert cell[("package", "pensioners")]["withheld"] == GROUP_PARTNER
    assert cell[("package", "working_age")]["reform_rate"] is None
    # With the row for all people withheld there is nothing to subtract
    # from: the other groups stay.
    package = _group_rows(
        "package",
        all="thin",
        children="thin",
        working_age=NIL,
        pensioners=NIL,
    )
    cell = _poverty_cells([], {}, package)
    assert "withheld" not in cell[("package", "working_age")]
    assert "withheld" not in cell[("package", "pensioners")]


def test_a_policys_withheld_group_leaves_the_other_policies_rows():
    """A policy's thin group takes that policy's other groups, and nothing
    of another policy's or of the package's."""
    from scottish_budget.pipeline import GROUP_PARTNER

    package = _group_rows(
        "package",
        all=(0.2, 0.18),
        children=(0.3, 0.25),
        working_age=(0.2, 0.19),
        pensioners=NIL,
    )
    rows = {
        "a": _group_rows(
            "a",
            all=(0.2, 0.19),
            children="thin",
            working_age=(0.2, 0.195),
            pensioners=NIL,
        ),
        "b": _group_rows(
            "b",
            all=(0.2, 0.19),
            children=(0.3, 0.26),
            working_age=(0.2, 0.195),
            pensioners=NIL,
        ),
        "c": _group_rows(
            "c", all="thin", children="thin", working_age=NIL, pensioners=NIL
        ),
    }
    cell = _poverty_cells(["a", "b", "c"], rows, package)
    assert "withheld" not in cell[("a", "all")]
    assert cell[("a", "children")]["withheld"] == "fewer than 3"
    assert cell[("a", "working_age")]["withheld"] == GROUP_PARTNER
    assert cell[("a", "pensioners")]["withheld"] == GROUP_PARTNER
    for group in ("all", "children", "working_age", "pensioners"):
        assert "withheld" not in cell[("b", group)]
        assert "withheld" not in cell[("package", group)]
    # c's row for all people is withheld: its other groups stay.
    assert "withheld" not in cell[("c", "working_age")]
    assert "withheld" not in cell[("c", "pensioners")]


def test_validation_floors_the_new_tables(template):
    """By age, growth by decile, the Gini and the scatter are held to the
    floors like every other table."""
    results = placeholder_results()
    measure_id = results["measures"][0]["id"]
    good = {
        "age_impact": {
            "measure_id": measure_id,
            "year": 2027,
            "age_band": "16-24",
            "avg_change_gbp": 5.0,
            "survey_households": "30+",
        },
        "growth_effect": {
            "measure_id": measure_id,
            "year": 2027,
            "basis": "bhc",
            "decile": 1,
            "value": 0.001,
            "survey_households": "10–29",
        },
        "gini_change": {
            "measure_id": "package",
            "year": 2027,
            "basis": "ahc",
            "value": -0.0002,
            "survey_households": "30+",
        },
        "household_scatter": {
            "measure_id": measure_id,
            "year": 2027,
            "income_band": 20_000,
            "change_band": 50,
            "change_band_upper": 100,
            "households": 1_200,
            "survey_households": "<10",
        },
    }
    for table, row in good.items():
        validate_results({**results, table: [row]})
        with pytest.raises(PublicationError, match="band"):
            validate_results(
                {**results, table: [{**row, "survey_households": None}]}
            )
        with pytest.raises(
            PublicationError, match="exact survey-household count"
        ):
            validate_results(
                {**results, table: [{**row, "n_survey_households": 4}]}
            )
        with pytest.raises(PublicationError, match="unknown measure"):
            validate_results(
                {**results, table: [{**row, "measure_id": "nobody"}]}
            )
    # The income distribution has no measure: it is the package's two sides
    percentile = {
        "year": 2027,
        "side": "reform",
        "percentile": 50,
        "value": 38_210,
        "survey_households": "10–29",
    }
    validate_results({**results, "income_distribution": [percentile]})
    for bad in ({"survey_households": None}, {"n_survey_households": 12}):
        with pytest.raises(PublicationError, match="survey-household"):
            validate_results(
                {**results, "income_distribution": [{**percentile, **bad}]}
            )
    with pytest.raises(PublicationError, match="left out of the table"):
        validate_results(
            {
                **results,
                "household_scatter": [
                    {
                        **good["household_scatter"],
                        "households": None,
                        "survey_households": None,
                        "withheld": "fewer than 3 survey households",
                    }
                ],
            }
        )
