"""The model path: stub partials through combine() to a valid file."""

import dataclasses
import json

import pytest

from scottish_budget import partials, pipeline, sign_off
from scottish_budget.publication import validate_results
from scottish_budget.years import POLICY_YEARS

SHA = "ae116bc3cff798fe68df253083f0b26d779e02a0a818ee68df7d29fbc557165a"
BUILD = "uk-frs-calibration-attempt-20261122T100732Z-b891aa69"
REVISION = "a80a4bf70ab4ffeac77357fe0633d3cee4ce7401"
LABEL = (
    "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3"
)


def _fingerprint(measure_id):
    """What a run of the measure as the registry holds it records."""
    return pipeline.partial_fingerprint(pipeline.measure(measure_id))


def _partial(measure_id):
    return {
        "measure_id": measure_id,
        "fingerprint": None
        if measure_id == "package"
        else _fingerprint(measure_id),
        "budgetary_impact": [
            {
                "year": y,
                "label": f"{y}-{str(y + 1)[-2:]}",
                "value_bn": -0.1,
                "survey_households": "30+",
            }
            for y in POLICY_YEARS
        ],
        "decile_impact": [
            {
                "measure_id": measure_id,
                "year": y,
                "decile": d,
                "avg_change_gbp": 10.0,
                "pct_change": 0.1,
                "n_records": 500,
                "survey_households": "30+",
            }
            for y in POLICY_YEARS
            for d in range(1, 11)
        ],
        "winners_losers": [
            {
                "measure_id": measure_id,
                "year": y,
                "gain_share": 0.3,
                "lose_share": 0.0,
                "n_records": 9000,
                "survey_households": "30+",
            }
            for y in POLICY_YEARS
        ],
        "poverty": [],
        "versions": {
            "policyengine": "6.20.3",
            "policyengine-uk": "2.179.2",
            "policyengine-core": "3.34.10",
        },
        "provenance": {
            "runtime_dataset": BUILD,
            "runtime_dataset_revision": REVISION,
            "runtime_dataset_sha256": SHA,
            "label": LABEL,
        },
    }


@pytest.fixture
def day(monkeypatch, tmp_path, template):
    """The registry as on the day, built on the frozen template: the two
    threshold-style measures real, one signed off; everything else
    dropped as not in the statement. The sign-off switch is on here; the
    tests named ``..._switch_off`` turn it off, as main has it."""
    monkeypatch.setattr(sign_off, "REQUIRED", True)
    real = {
        "starter_basic_thresholds": True,
        "scp_increase": False,
        "council_tax_bands_i_j": False,
        "upper_thresholds_frozen": False,
    }
    measures = tuple(
        dataclasses.replace(m, placeholder=False, publish=real[m.id])
        if m.id in real
        else m
        for m in template
    )
    monkeypatch.setattr(pipeline, "MEASURES", measures)
    by_id = {m.id: m for m in measures}
    monkeypatch.setattr(pipeline, "measure", lambda i: by_id[i])
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        (tmp_path / f"{measure_id}.json").write_text(
            json.dumps(_partial(measure_id))
        )
    return tmp_path


def fake_calculate(
    situation, year, reforms=(), council_tax_bill=None, programmes=False
):
    scottish = not any(
        p.get("pays_scottish_income_tax") == {str(year): False}
        for p in situation["people"].values()
    )
    return {
        "household_net_income": 20_000.0 + 100 * len(reforms) - 50 * scottish,
        "income_tax": 1_000.0,
    }


def fake_curves(year, reforms):
    return [
        {"id": "single_earner", "rows": [{"gross": 0}]},
        {"id": "landlord", "rows": [{"gross": 1_000}]},
    ]


def test_provisional_file_passes_validation(day):
    results, receipt = pipeline.combine(
        provisional=True,
        out_dir=day,
        calculate=fake_calculate,
        curve=fake_curves,
    )
    # Every household type's curve, and the single adult's as the table the
    # marginal-rate card reads
    assert results["income_tax_curve"] == [{"year": 2027, "gross": 0}]
    assert [c["id"] for c in results["income_tax_curves"]] == [
        "single_earner",
        "landlord",
    ]
    validate_results(results)
    assert results["meta"]["status"] == "provisional"
    assert results["meta"]["placeholder"] is False
    assert results["meta"]["dataset_sha256"] == SHA
    assert results["meta"]["dataset"] == BUILD
    assert results["meta"]["engine_label"] == LABEL
    statuses = {m["id"]: m["status"] for m in results["measures"]}
    # Provisional mode never marks a measure published, signed off or not.
    assert statuses["starter_basic_thresholds"] == "provisional"
    assert statuses["scp_increase"] == "provisional"
    assert statuses["council_tax_bands_i_j"] == "not-computable"
    assert statuses["upper_thresholds_frozen"] == "ledger"
    assert len(results["measures"]) == 4
    assert "energy_payment_bands_a_d" in receipt["placeholders_dropped"]
    assert receipt["results_sha256"]
    h = results["households"][0]
    assert h["change"] == h["reform_net_income"] - h["baseline_net_income"]
    # Who it is, its sweep and the policy years beside the figures
    assert h["id"] == "single_25k" and h["short"] and h["description"]
    assert h["people"] == {"adults": 1, "child_ages": []}
    assert h["sweep"]["own_point"]["employment_income"] == h["earnings"]
    assert [y["year"] for y in h["by_year"]] == list(POLICY_YEARS)
    assert {m["id"] for m in h["by_measure"]} == {
        "starter_basic_thresholds",
        "scp_increase",
    }


def test_what_changes_is_written_when_there_is_a_parameter_tree(
    day, monkeypatch
):
    """Null without the engine or a tree (the fake calculator stands for
    the engine here), each measure's entry with one."""
    from scottish_budget import policy_table

    without, _ = pipeline.combine(
        provisional=True,
        out_dir=day,
        calculate=fake_calculate,
        curve=lambda y, r: [],
    )
    assert {m["what_changes"] for m in without["measures"]} == {None}

    tree = object()
    seen = []

    def entry(measure, parameters, years):
        seen.append((parameters, list(years)))
        return {"display": "path", "rows": [{"label": measure.id}]}

    monkeypatch.setattr(policy_table, "what_changes", entry)
    results, _ = pipeline.combine(
        provisional=True,
        out_dir=day,
        calculate=fake_calculate,
        curve=lambda y, r: [],
        parameters=tree,
    )
    assert {
        m["id"]: m["what_changes"]["rows"][0]["label"]
        for m in results["measures"]
    } == {m["id"]: m["id"] for m in results["measures"]}
    assert all(p is tree and y == list(POLICY_YEARS) for p, y in seen)


def test_final_file_shows_only_signed_off_figures(day):
    # The final package covers the signed-off measures only.
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds"]))
    )
    results, _ = pipeline.combine(
        out_dir=day, calculate=fake_calculate, curve=lambda y, r: []
    )
    rows = {m["id"]: m for m in results["measures"]}
    assert rows["starter_basic_thresholds"]["status"] == "published"
    assert rows["starter_basic_thresholds"]["budgetary_impact"]
    assert rows["scp_increase"]["status"] == "provisional"
    assert rows["scp_increase"]["budgetary_impact"] is None
    ids = {c["measure_id"] for c in results["decile_impact"]}
    assert ids == {"starter_basic_thresholds"}


def test_with_the_switch_off_every_computed_measure_is_published_switch_off(
    day, monkeypatch
):
    monkeypatch.setattr(sign_off, "REQUIRED", False)
    both = ["starter_basic_thresholds", "scp_increase"]
    (day / "package.json").write_text(json.dumps(_package(both)))
    results, _ = pipeline.combine(
        out_dir=day, calculate=fake_calculate, curve=lambda y, r: []
    )
    rows = {m["id"]: m for m in results["measures"]}
    for measure_id in both:
        assert rows[measure_id]["status"] == "published"
        assert rows[measure_id]["budgetary_impact"]
    assert {c["measure_id"] for c in results["decile_impact"]} == set(both)
    validate_results(results)  # raises on a problem


def test_with_the_switch_off_the_final_file_still_needs_each_run_switch_off(
    day, monkeypatch
):
    monkeypatch.setattr(sign_off, "REQUIRED", False)
    (day / "scp_increase.json").unlink()
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds", "scp_increase"]))
    )
    with pytest.raises(pipeline.CombineError, match="scp_increase"):
        pipeline.combine(
            out_dir=day, calculate=fake_calculate, curve=lambda y, r: []
        )


def test_a_final_file_needs_the_package_run(day):
    """Without it, winners and losers, poverty, the council tax bands and
    the rest-of-UK table would come out empty (review of #28)."""
    with pytest.raises(pipeline.CombineError, match="MODE=final"):
        pipeline.combine(
            out_dir=day, calculate=fake_calculate, curve=lambda y, r: []
        )


def test_mixed_engine_pairs_are_refused(day):
    other = _partial("scp_increase")
    other["provenance"]["runtime_dataset_sha256"] = "0" * 64
    (day / "scp_increase.json").write_text(json.dumps(other))
    with pytest.raises(pipeline.CombineError, match="different engine"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def _old_pair(measure_id, **changes):
    """A partial from a 6.17.2-era run: policyengine-uk 2.174.1 on build
    eeb6093e. The fields can be set one at a time."""
    partial = _partial(measure_id)
    sha = changes.get("sha", "0a9b77db" + "0" * 56)
    partial["versions"]["policyengine"] = changes.get("pe", "6.17.2")
    partial["versions"]["policyengine-uk"] = changes.get("uk", "2.174.1")
    partial["versions"]["policyengine-core"] = changes.get("core", "3.34.10")
    partial["provenance"] = {
        "runtime_dataset": changes.get("build", "microcosm-eeb6093e"),
        "runtime_dataset_revision": changes.get("build", "microcosm-eeb6093e"),
        "runtime_dataset_sha256": sha,
    }
    return partial


def _write_all(day, make):
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        (day / f"{measure_id}.json").write_text(json.dumps(make(measure_id)))


def test_partials_from_another_engine_and_data_pair_are_refused(day):
    # They agree with each other, so only the DATA_BUILD check stops them.
    _write_all(day, _old_pair)
    with pytest.raises(pipeline.CombineError, match="not on build") as err:
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    message = str(err.value)
    assert "2.174.1" in message and "0a9b77db" in message


@pytest.mark.parametrize(
    "changes",
    [
        {"sha": SHA, "build": BUILD, "pe": "6.20.3"},  # right file, old engine
        {"pe": "6.20.3", "uk": "2.179.2"},  # right engine, old file
        {
            "sha": SHA,
            "build": BUILD,
            "pe": "6.20.3",
            "uk": "2.179.2",
            "core": "3.34.0",
        },
        # right file and engine, loaded outside policyengine.py (the old
        # route for 2.177.7)
        {"sha": SHA, "build": BUILD, "pe": None, "uk": "2.179.2"},
    ],
)
def test_any_one_field_off_the_build_is_refused(day, changes):
    _write_all(day, lambda i: _old_pair(i, **changes))
    with pytest.raises(pipeline.CombineError, match="not on build"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_partials_on_the_pinned_pair_are_accepted(day):
    results, _ = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert results["meta"]["dataset_sha256"] == SHA
    assert results["meta"]["dataset"] == BUILD
    assert results["meta"]["policyengine"] == "6.20.3"
    assert results["meta"]["policyengine_uk"] == "2.179.2"
    assert results["meta"]["policyengine_core"] == "3.34.10"
    assert results["meta"]["engine_label"] == LABEL


def test_household_rows_need_the_build_engine(day, monkeypatch):
    from scottish_budget import engine

    monkeypatch.setattr(engine, "installed_version", lambda name: "2.174.1")
    with pytest.raises(engine.EngineMismatch):
        pipeline.combine(provisional=True, out_dir=day)


def test_injected_household_functions_skip_the_engine_check(day, monkeypatch):
    from scottish_budget import engine

    monkeypatch.setattr(engine, "installed_version", lambda name: "2.174.1")
    pipeline.combine(
        provisional=True,
        out_dir=day,
        calculate=fake_calculate,
        curve=lambda y, r: [],
    )


def test_computable_measure_without_a_partial_is_refused_in_the_final_file(
    day,
):
    """A provisional file lists it as not yet run (a partial G2); the
    final file refuses it, signed off or not."""
    (day / "scp_increase.json").unlink()
    with pytest.raises(pipeline.CombineError, match="no partial"):
        pipeline.combine(out_dir=day, with_households=False)


def _package(measure_ids):
    p = _partial("package")
    p["measures"] = measure_ids
    p["fingerprint"] = pipeline.package_fingerprint(
        [pipeline.measure(i) for i in measure_ids]
    )
    p["poverty"] = [
        {
            "measure_id": "package",
            "year": 2027,
            "group": "children",
            "basis": "ahc",
            "baseline_rate": 0.2,
            "reform_rate": 0.19,
            "change_count": -5000,
            "n_records": 3000,
            "survey_households": "30+",
        }
    ]
    p["council_tax_bands"] = [
        {
            "measure_id": "package",
            "year": 2027,
            "band": "H",
            "avg_change_gbp": 3.0,
            # Enough rows, too few survey households (#22).
            "n_records": 40,
            "survey_households": "<10",
        }
    ]
    p["scotland_vs_rest_of_uk"] = [
        {
            "year": 2027,
            "scenario": "current_law",
            "share_paying_less": 0.55,
            "survey_households": "30+",
        }
    ]
    return p


def test_package_tables_come_from_the_package_run(day):
    package = _package(["starter_basic_thresholds", "scp_increase"])
    package["council_tax_bands"][0]["avg_change_gbp"] = None
    package["council_tax_bands"][0]["survey_households"] = None
    (day / "package.json").write_text(json.dumps(package))
    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert receipt["package_run"] is True
    assert results["poverty"][0]["change_count"] == -5000
    assert results["scotland_vs_rest_of_uk"][0]["share_paying_less"] == 0.55
    assert {c["measure_id"] for c in results["winners_losers"]} == {"package"}


def test_combine_keeps_only_measure_rows_for_gini_growth_and_scatter(day):
    measures = ["starter_basic_thresholds", "scp_increase"]
    package = _package(measures)
    tables = {
        "gini_change": {"basis": "ahc", "value": 0},
        "growth_effect": {"basis": "ahc", "decile": 1, "value": 0},
        "household_scatter": {
            "income_band": 0,
            "change_band": -1,
            "change_band_upper": 1,
            "households": 100,
        },
    }
    expected = {table: [] for table in tables}
    runs = [_partial(measure_id) for measure_id in measures] + [package]
    for run in runs:
        measure_id = run["measure_id"]
        common = {
            "measure_id": measure_id,
            "year": POLICY_YEARS[0],
            "survey_households": run["winners_losers"][0]["survey_households"],
        }
        for table, fields in tables.items():
            row = {**common, **fields}
            run[table] = [row]
            if measure_id != "package":
                expected[table].append(row)
        (day / f"{measure_id}.json").write_text(json.dumps(run))

    results, _ = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    path = pipeline.write(results, day / "results.json")
    written = json.loads(path.read_text())
    for table, rows in expected.items():
        assert written[table] == rows
    for table in ("winners_losers", "poverty"):
        assert written[table]
        assert {row["measure_id"] for row in written[table]} == {"package"}


def test_a_partial_g2_lists_the_measures_not_yet_run(day):
    """Drill 13: the package ran but two measures' own runs had not
    finished, and combine --provisional stopped. It now writes the file,
    with those measures listed as not yet run (Vahid, 1 December)."""
    (day / "scp_increase.json").unlink()
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds", "scp_increase"]))
    )
    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    validate_results(results)
    rows = {m["id"]: m for m in results["measures"]}
    assert rows["scp_increase"]["status"] == "pending"
    assert rows["scp_increase"]["reason"] == "Not run yet."
    assert rows["scp_increase"]["budgetary_impact"] is None
    assert rows["starter_basic_thresholds"]["status"] == "provisional"
    assert rows["starter_basic_thresholds"]["budgetary_impact"]
    assert {c["measure_id"] for c in results["decile_impact"]} == {
        "starter_basic_thresholds"
    }
    # The package covers both, so its tables stay.
    assert {c["measure_id"] for c in results["winners_losers"]} == {"package"}
    assert receipt["not_yet_run"] == ["scp_increase"]
    assert receipt["measures_scored"] == ["starter_basic_thresholds"]
    assert receipt["changes_nobody"] == []


def test_the_receipt_lists_a_run_that_changes_nobody(day):
    flat = _partial("starter_basic_thresholds")
    flat["any_change"] = {"2027": False, "2028": False}
    (day / "starter_basic_thresholds.json").write_text(json.dumps(flat))
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds", "scp_increase"]))
    )
    _, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert receipt["changes_nobody"] == ["starter_basic_thresholds"]


def test_a_partial_g2_before_the_package_has_run(day):
    (day / "scp_increase.json").unlink()
    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert receipt["not_yet_run"] == ["scp_increase"]
    assert results["winners_losers"] == [] and results["poverty"] == []


def test_the_final_file_still_needs_every_run(day):
    (day / "starter_basic_thresholds.json").unlink()
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds"]))
    )
    with pytest.raises(pipeline.CombineError, match="has no partial"):
        pipeline.combine(
            out_dir=day, calculate=fake_calculate, curve=lambda y, r: []
        )


def test_a_package_over_other_measures_is_refused(day):
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds"]))
    )
    with pytest.raises(pipeline.CombineError, match="package run covers"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_a_higher_floor_refuses_a_band_under_it(day, monkeypatch):
    """The floors are 3, but the checks follow whatever the floors file
    says: at a cell floor of 10, a shown band cell under 10 is refused."""
    from scottish_budget import publication
    from scottish_budget.publication import PublicationError

    monkeypatch.setattr(publication, "DISCLOSURE_FLOOR", 10)
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds", "scp_increase"]))
    )
    with pytest.raises(PublicationError, match="below the disclosure floor"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_partials_counted_in_rows_are_refused(day):
    """A partial made before survey households were counted (#22) holds
    cells floored on rows: it must be re-run, not published."""
    from scottish_budget.publication import PublicationError

    path = day / "starter_basic_thresholds.json"
    partial = json.loads(path.read_text())
    for cell in partial["decile_impact"]:
        del cell["survey_households"]
    path.write_text(json.dumps(partial))
    with pytest.raises(PublicationError, match="no survey-household band"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_scotland_wide_figures_carry_a_band_never_a_count(day):
    """Each measure's cost and the package's Scotland-wide tables show a
    band of survey households: no band, an exact count, or something that
    is not a band is refused. A band under 10 clears their floor of 3."""
    from scottish_budget.publication import PublicationError

    path = day / "starter_basic_thresholds.json"
    partial = json.loads(path.read_text())
    cost = partial["budgetary_impact"][0]
    del cost["survey_households"]
    path.write_text(json.dumps(partial))
    with pytest.raises(PublicationError, match="2027 cost: no survey-house"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    cost.update(survey_households="10–29", n_survey_households=12)
    path.write_text(json.dumps(partial))
    with pytest.raises(PublicationError, match="2027 cost: an exact survey"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    del cost["n_survey_households"]
    cost["survey_households"] = "<10"
    path.write_text(json.dumps(partial))
    package = _package(["starter_basic_thresholds", "scp_increase"])
    package["council_tax_bands"] = []
    package["poverty"][0]["survey_households"] = "3"
    (day / "package.json").write_text(json.dumps(package))
    # Not repeated in the error: a malformed band may be an exact count.
    with pytest.raises(
        PublicationError, match="poverty 2027 ahc: survey_households is not"
    ):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    package["poverty"][0]["survey_households"] = "<10"
    (day / "package.json").write_text(json.dumps(package))
    results, _ = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert results["meta"]["headline_floor"] == 3


def _correct(monkeypatch, measure_id):
    """The registry after a correction to ``measure_id`` (G5): every value
    of its first parameter moves."""
    m = pipeline.measure(measure_id)
    path, values = next(iter(m.reform.parameter_changes.items()))
    moved = {k: v + 1 for k, v in values.items()}
    reform = m.reform.model_copy(
        update={
            "parameter_changes": {**m.reform.parameter_changes, path: moved}
        }
    )
    corrected = dataclasses.replace(m, reform=reform)
    measures = tuple(
        corrected if x.id == measure_id else x for x in pipeline.MEASURES
    )
    by_id = {x.id: x for x in measures}
    monkeypatch.setattr(pipeline, "MEASURES", measures)
    monkeypatch.setattr(pipeline, "measure", lambda i: by_id[i])


def test_a_partial_from_before_a_correction_is_refused(day, monkeypatch):
    """Max's review of #10: a measure corrected after its run kept its old
    figure. Now combine refuses until it is re-run."""
    _correct(monkeypatch, "starter_basic_thresholds")
    with pytest.raises(pipeline.CombineError, match="starter_basic_thresh"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    # Re-run (a new partial from the corrected definition): accepted.
    (day / "starter_basic_thresholds.json").write_text(
        json.dumps(_partial("starter_basic_thresholds"))
    )
    pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_partials_under_other_rules_are_refused(day, monkeypatch):
    """A change to the code that counts and floors the figures, or to the
    floors file, leaves every partial made before it out of date."""
    monkeypatch.setattr(pipeline, "pipeline_fingerprint", lambda: "another")
    with pytest.raises(
        pipeline.CombineError, match="starter_basic_thresholds, scp_increase"
    ):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_partials_on_another_forecast_are_refused(day, monkeypatch):
    """Switching the overlay (say, to the SFC forecast) leaves every
    partial made before it out of date."""
    monkeypatch.setattr(pipeline, "forecast_fingerprint", lambda: "another")
    with pytest.raises(
        pipeline.CombineError, match="starter_basic_thresholds, scp_increase"
    ):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_a_partial_without_a_fingerprint_is_refused(day):
    path = day / "scp_increase.json"
    partial = json.loads(path.read_text())
    del partial["fingerprint"]
    path.write_text(json.dumps(partial))
    with pytest.raises(pipeline.CombineError, match="scp_increase"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_a_package_from_before_a_correction_is_refused(day, monkeypatch):
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds", "scp_increase"]))
    )
    _correct(monkeypatch, "scp_increase")
    for name in ("scp_increase",):
        (day / f"{name}.json").write_text(json.dumps(_partial(name)))
    with pytest.raises(pipeline.CombineError, match=": package"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_row_counts_stay_in_the_partials(day):
    """n_records counts Microcosm rows: the partials keep it, the public
    file does not."""
    package = _package(["starter_basic_thresholds", "scp_increase"])
    package["council_tax_bands"][0].update(
        avg_change_gbp=None, survey_households=None
    )
    (day / "package.json").write_text(json.dumps(package))
    results, _ = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    tables = (
        "decile_impact",
        "winners_losers",
        "poverty",
        "council_tax_bands",
        "scotland_vs_rest_of_uk",
    )
    assert all(results[t] for t in tables)
    assert not any("n_records" in row for t in tables for row in results[t])
    partial = json.loads((day / "starter_basic_thresholds.json").read_text())
    assert all("n_records" in c for c in partial["decile_impact"])


def test_combine_reads_the_costings_file_it_is_given(day, tmp_path):
    """After a correction, combine reads the corrected file and the
    receipt records which one (drill 12 read the uncorrected file)."""
    import hashlib

    header = "measure_id,year,official_value_bn,official_source,basis\n"
    first = tmp_path / "costings.csv"
    first.write_text(header + "starter_basic_thresholds,2027,-0.10,SFC,\n")
    corrected = tmp_path / "costings-corrected.csv"
    corrected.write_text(header + "starter_basic_thresholds,2027,-0.12,SFC,\n")
    for path, value in ((first, -0.10), (corrected, -0.12)):
        results, receipt = pipeline.combine(
            provisional=True,
            out_dir=day,
            with_households=False,
            official=path,
        )
        assert [
            r["official_value_bn"] for r in results["official_costings"]
        ] == [value]
        # Relative to the repository, or just the name outside it: the
        # receipt is served with the page, so never a home directory.
        assert receipt["official_costings"] == {
            "path": path.name,
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
        }


def test_the_costings_carry_the_figure_after_behaviour(tmp_path, template):
    """The static figure is the one compared; the figure after behaviour
    rides beside it, None where the file has none or no such column.
    Synthetic figures, not published costings."""
    header = (
        "measure_id,year,official_value_bn,official_post_behavioural_bn,"
        "official_source,basis\n"
    )
    path = tmp_path / "costings.csv"
    path.write_text(
        header
        + "starter_basic_thresholds,2027,-0.10,-0.09,SFC,static\n"
        + "starter_basic_thresholds,2028,-0.11,,SFC,static\n"
    )
    rows = pipeline.official_costings(path)
    assert [
        (r["official_value_bn"], r["official_post_behavioural_bn"])
        for r in rows
    ] == [(-0.10, -0.09), (-0.11, None)]
    old = tmp_path / "old.csv"
    old.write_text(
        "measure_id,year,official_value_bn,official_source,basis\n"
        "starter_basic_thresholds,2027,-0.10,SFC,\n"
    )
    [row] = pipeline.official_costings(old)
    assert row["official_post_behavioural_bn"] is None


def test_a_named_costings_file_must_exist(day, tmp_path):
    """A misspelt --official is an error, never a page with no costings."""
    missing = tmp_path / "costings-corected.csv"
    with pytest.raises(pipeline.CombineError, match="No costings file"):
        pipeline.combine(
            provisional=True,
            out_dir=day,
            with_households=False,
            official=missing,
        )
    with pytest.raises(pipeline.CombineError, match="No costings file"):
        pipeline.choose_costings(missing, tmp_path / "receipt.json")


@pytest.mark.parametrize(
    "value, reason, cause, refused",
    [
        (-0.5, "", "", True),
        (-0.5, "Why.", "", True),
        (-0.5, "", "basis", True),
        (-0.5, "Why.", "basis", False),
        (-0.105, "", "", False),
    ],
)
def test_the_final_file_refuses_an_unexplained_gap(
    day, monkeypatch, value, reason, cause, refused
):
    """G3's rule, on the figures being written (-0.1 here): a gap over 10%
    needs a reason and a cause. A provisional file, which G3 reads, is never
    refused. Synthetic figures, not published costings."""
    monkeypatch.setattr(sign_off, "REQUIRED", False)
    both = ["starter_basic_thresholds", "scp_increase"]
    (day / "package.json").write_text(json.dumps(_package(both)))
    path = day / "costings.csv"
    path.write_text(
        "measure_id,year,official_value_bn,official_source,basis,reason,"
        "cause\n"
        f"starter_basic_thresholds,2027,{value},SFC,static,{reason},{cause}\n"
    )

    def combine(provisional):
        return pipeline.combine(
            provisional=provisional,
            out_dir=day,
            with_households=False,
            official=path,
        )

    combine(provisional=True)
    if refused:
        with pytest.raises(
            pipeline.CombineError, match="starter_basic_thresholds 2027"
        ):
            combine(provisional=False)
    else:
        combine(provisional=False)


def test_the_receipt_records_no_local_directory(day):
    from pathlib import Path

    from scottish_budget import engine

    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    # The template fixture's absent default (outside the repository): its
    # name only. The real default is named relative to the repository.
    assert receipt["official_costings"] == {
        "path": "sfc_costings_2027_28.csv",
        "sha256": None,
    }
    real = (
        pipeline.ROOT / "data_inputs" / "official" / "sfc_costings_2027_28.csv"
    )
    assert engine.repo_path(real) == (
        "data_inputs/official/sfc_costings_2027_28.csv"
    )
    text = json.dumps(receipt)
    assert str(pipeline.ROOT) not in text
    assert str(Path.home()) not in text


HEADER = "measure_id,year,official_value_bn,official_source,basis\n"


@pytest.fixture
def repo(monkeypatch, tmp_path):
    """A stand-in repository root, so costings files can sit inside it."""
    from scottish_budget import engine

    root = tmp_path.resolve()
    monkeypatch.setattr(engine, "ROOT", root)
    monkeypatch.setattr(pipeline, "ROOT", root)
    default = root / "data_inputs" / "official" / "sfc_costings_2027_28.csv"
    monkeypatch.setattr(pipeline, "OFFICIAL_COSTINGS", default)
    default.parent.mkdir(parents=True)
    return root


def test_a_plain_combine_never_undoes_a_correction(day, repo, capsys):
    """Drill 12: after combine --official reads another costings file, a
    plain combine refuses (one line, exit 1) instead of going back to the
    default file. Naming the file again works. Output names paths
    relative to the repository."""
    from scottish_budget import cli

    corrected = repo / "data_inputs" / "official" / "corrected.csv"
    corrected.write_text(HEADER + "starter_basic_thresholds,2027,-0.12,SFC,\n")
    out = repo / "site" / "results.json"
    plain = [
        "combine",
        "--provisional",
        "--no-households",
        "--partial-dir",
        str(day),
        "--out",
        str(out),
    ]
    assert cli.main(plain) == 0
    capsys.readouterr()
    assert cli.main([*plain, "--official", str(corrected)]) == 0
    printed = json.loads(capsys.readouterr().out)
    assert printed["written"] == "site/results.json"
    assert printed["official_costings"]["path"] == (
        "data_inputs/official/corrected.csv"
    )
    assert cli.main(plain) == 1
    err = capsys.readouterr().err
    assert err.startswith("error: ") and "Traceback" not in err
    assert "--official data_inputs/official/corrected.csv" in err
    assert "go back" not in err  # no default file to go back to yet
    receipt = json.loads((out.parent / "receipt.json").read_text())
    assert receipt["official_costings"]["path"] == (
        "data_inputs/official/corrected.csv"
    )
    assert cli.main([*plain, "--official", str(corrected)]) == 0
    pipeline.OFFICIAL_COSTINGS.write_text(HEADER)
    assert cli.main(plain) == 1
    assert "go back to the default file" in capsys.readouterr().err
    # Naming another file than the last one read works, with a note.
    default = str(pipeline.OFFICIAL_COSTINGS)
    assert cli.main([*plain, "--official", default]) == 0
    assert "note: the last combine here read the costings in" in (
        capsys.readouterr().err
    )


def test_costings_outside_the_repository_are_refused(tmp_path):
    outside = tmp_path / "corrected.csv"
    outside.write_text(HEADER)
    with pytest.raises(pipeline.CombineError, match="outside the repository"):
        pipeline.choose_costings(outside, tmp_path / "receipt.json")


def test_cli_defaults_sit_under_the_repository_root():
    """Whatever directory a command starts in (G4 leaves the shell in
    dashboard/), the default outputs are the repository's."""
    from scottish_budget import cli, engine

    for path in (cli.DEFAULT_OUT, cli.DEFAULT_RECONCILIATION):
        assert path.is_absolute() and path.is_relative_to(engine.ROOT)
    assert engine.repo_path(cli.DEFAULT_OUT) == (
        "dashboard/public/data/results.json"
    )


def test_a_receipt_naming_the_default_file_allows_a_plain_combine(tmp_path):
    """Including receipts written before paths were made relative."""
    receipt = tmp_path / "receipt.json"
    for recorded in (
        str(pipeline.OFFICIAL_COSTINGS),
        "data_inputs/official/sfc_costings_2027_28.csv",
    ):
        receipt.write_text(
            json.dumps({"official_costings": {"path": recorded}})
        )
        assert pipeline.choose_costings(None, receipt) is None
    assert pipeline.choose_costings(None, tmp_path / "none.json") is None


def test_the_cli_runs_only_inside_its_own_checkout(
    monkeypatch, tmp_path, capsys
):
    """Run from another checkout, the installed command would quietly use
    this checkout's code, data and outputs: it refuses instead."""
    from scottish_budget import cli

    monkeypatch.chdir(tmp_path)
    assert cli.main(["freeze"]) == 2
    err = capsys.readouterr().err
    assert "outside it" in err and str(tmp_path) not in err


def test_an_unknown_measure_is_one_line(capsys):
    from scottish_budget import cli

    assert cli.main(["generate", "--reforms", "no_such_measure"]) == 2
    assert capsys.readouterr().err == "error: no measure 'no_such_measure'\n"


# --- Council partials (partials/councils/) ---------------------------------


def _council_partial(measure_id):
    from scottish_budget.data_build import LOCAL_AREA
    from scottish_budget.publication import COUNCILS

    return {
        "measure_id": measure_id,
        "fingerprint": _fingerprint(measure_id),
        "council_impact": [
            {
                "measure_id": measure_id,
                "year": y,
                "council_code": code,
                "council_name": name,
                "avg_change_gbp": 12.0,
                "pct_change": 0.03,
                "n_records": 400,
                "survey_households": "30+",
            }
            for y in POLICY_YEARS
            for code, name in COUNCILS
        ],
        "versions": _partial(measure_id)["versions"],
        "provenance": {
            "runtime_dataset": LOCAL_AREA.id,
            "runtime_dataset_revision": LOCAL_AREA.revision,
            "runtime_dataset_sha256": LOCAL_AREA.sha256,
        },
    }


def _write_council(day, partial):
    folder = day / pipeline.COUNCIL_FOLDER
    folder.mkdir(exist_ok=True)
    (folder / f"{partial['measure_id']}.json").write_text(json.dumps(partial))


def test_without_council_runs_the_council_table_is_empty(day):
    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert results["council_impact"] == []
    assert results["meta"]["local_area_dataset"] is None
    assert receipt["council_runs"]["measures"] == []
    assert receipt["council_runs"]["without_council_results"] == [
        "starter_basic_thresholds",
        "scp_increase",
    ]


def test_council_cells_join_the_file(day):
    from scottish_budget.data_build import LOCAL_AREA

    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    results, receipt = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    validate_results(results)
    cells = results["council_impact"]
    assert len(cells) == 2 * 32 * len(POLICY_YEARS)
    assert {c["measure_id"] for c in cells} == {
        "starter_basic_thresholds",
        "scp_increase",
    }
    # Row counts stay in the partials.
    assert all("n_records" not in c for c in cells)
    assert results["meta"]["local_area_dataset"] == LOCAL_AREA.id
    assert results["meta"]["local_area_dataset_sha256"] == LOCAL_AREA.sha256
    assert receipt["council_runs"]["measures"] == [
        "starter_basic_thresholds",
        "scp_increase",
    ]
    assert receipt["council_runs"]["without_council_results"] == []


def test_council_results_need_every_scored_measure(day):
    # The map adds up the selected measures' cells: a measure with none
    # would add up as nothing.
    _write_council(day, _council_partial("scp_increase"))
    with pytest.raises(
        pipeline.CombineError, match="None for: starter_basic_thresholds"
    ):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_combine_puts_back_a_council_set_left_aside(day):
    """A process killed between the two renames of a swap leaves the set aside
    and no folder: combine reads the set, never a file without councils."""
    from scottish_budget.data_build import LOCAL_AREA

    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    (day / pipeline.COUNCIL_FOLDER).rename(day / ".councils.abc.old")
    results, _ = pipeline.combine(
        provisional=True, out_dir=day, with_households=False
    )
    assert results["council_impact"]
    assert results["meta"]["local_area_dataset"] == LOCAL_AREA.id
    assert not (day / ".councils.abc.old").exists()


def test_combine_says_when_a_council_set_cannot_be_put_back(day):
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    (day / pipeline.COUNCIL_FOLDER).rename(day / ".councils.abc.old")
    # A local run made the folder again, with one of the two.
    _write_council(day, _council_partial("scp_increase"))
    with pytest.raises(partials.RecoveryPending, match="set aside in"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    assert (day / ".councils.abc.old").exists()


def test_a_national_only_combine_leaves_the_council_partials_unread(day):
    """``combine --no-councils``: an incomplete set of council partials, which
    combine refuses, holds back nothing else."""
    _write_council(day, _council_partial("scp_increase"))
    results, receipt = pipeline.combine(
        provisional=True,
        out_dir=day,
        with_households=False,
        with_councils=False,
    )
    validate_results(results)
    assert results["council_impact"] == []
    assert results["meta"]["local_area_dataset"] is None
    assert receipt["council_runs"]["measures"] == []
    assert receipt["council_runs"]["without_council_results"] == [
        "starter_basic_thresholds",
        "scp_increase",
    ]


def test_combine_no_councils_from_the_command_line(day, repo, capsys):
    from scottish_budget import cli

    _write_council(day, _council_partial("scp_increase"))
    out = repo / "site" / "results.json"
    command = [
        "combine",
        "--provisional",
        "--no-households",
        "--partial-dir",
        str(day),
        "--out",
        str(out),
    ]
    assert cli.main(command) == 1
    assert "council run for every scored measure" in capsys.readouterr().err
    assert cli.main([*command, "--no-councils"]) == 0
    assert json.loads(out.read_text())["council_impact"] == []


def test_the_final_file_shows_signed_off_measures_by_council_only(day):
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    # A final file needs the package run over the signed-off measures.
    (day / "package.json").write_text(
        json.dumps(_package(["starter_basic_thresholds"]))
    )
    results, _ = pipeline.combine(out_dir=day, with_households=False)
    assert {c["measure_id"] for c in results["council_impact"]} == {
        "starter_basic_thresholds"
    }


def test_a_council_partial_from_before_a_correction_is_refused(
    day, monkeypatch
):
    _write_council(day, _council_partial("scp_increase"))
    _correct(monkeypatch, "scp_increase")
    (day / "scp_increase.json").write_text(
        json.dumps(_partial("scp_increase"))
    )
    with pytest.raises(pipeline.CombineError, match="councils/scp_increase"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_council_partials_under_other_rules_are_refused(day, monkeypatch):
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        partial = _partial(measure_id)
        partial["fingerprint"] = {**partial["fingerprint"], "pipeline": "x"}
        (day / f"{measure_id}.json").write_text(json.dumps(partial))
    monkeypatch.setattr(pipeline, "pipeline_fingerprint", lambda: "x")
    with pytest.raises(pipeline.CombineError, match="council partials"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_a_council_partial_off_the_local_area_pin_is_refused(day):
    other = _council_partial("scp_increase")
    other["provenance"]["runtime_dataset_sha256"] = "0" * 64
    _write_council(day, other)
    with pytest.raises(pipeline.CombineError, match="local-area build"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    other = _council_partial("scp_increase")
    other["versions"]["policyengine-uk"] = "2.177.7"
    _write_council(day, other)
    with pytest.raises(pipeline.CombineError, match="2.177.7"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
    # A run recorded under another revision of the pin is refused too.
    other = _council_partial("scp_increase")
    other["provenance"]["runtime_dataset_revision"] = "0" * 40
    _write_council(day, other)
    with pytest.raises(pipeline.CombineError, match="its revision"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_a_council_partial_for_the_package_is_refused(day):
    # Beside the measures' cells, the package's would give back a withheld
    # one by subtraction (#33 review).
    for measure_id in ("starter_basic_thresholds", "scp_increase"):
        _write_council(day, _council_partial(measure_id))
    package = _council_partial("scp_increase")
    package["measure_id"] = "package"
    _write_council(day, package)
    with pytest.raises(pipeline.CombineError, match="per measure only"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)


def test_council_partials_for_unknown_measures_are_refused(day):
    partial = _council_partial("scp_increase")
    partial["measure_id"] = "no_such_measure"
    _write_council(day, partial)
    with pytest.raises(pipeline.CombineError, match="no_such_measure"):
        pipeline.combine(provisional=True, out_dir=day, with_households=False)
