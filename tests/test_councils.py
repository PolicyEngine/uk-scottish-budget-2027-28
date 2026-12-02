"""Council results: the arithmetic, the floor and the public table, on
synthetic arrays (no engine, no data)."""

import copy
import json
import types

import numpy as np
import pytest

from scottish_budget import engine, fingerprint
from scottish_budget.councils import CouncilError, council_cells
from scottish_budget.national import PARTNER
from scottish_budget.pipeline import placeholder_results
from scottish_budget.publication import (
    COUNCIL_NAMES,
    COUNCILS,
    council_problems,
    validate_results,
)
from scottish_budget.years import POLICY_YEARS

CODES = [code for code, _ in COUNCILS]
FLOOR_REASON = "fewer than 3 survey households"


def _frame(per_council=10, change=0.0, sources=None, drop=()):
    """Households in every council, ``per_council`` each, each its own
    survey household unless ``sources`` says otherwise. Councils in
    ``drop`` have none."""
    council = np.array(
        [
            code
            for code in CODES
            if code not in drop
            for _ in range(per_council)
        ]
    )
    n = len(council)
    return {
        "household_id": np.arange(n),
        "household_weight": np.full(n, 100.0),
        "household_net_income": np.full(n, 30_000.0) + change,
        "survey_household": np.arange(n) if sources is None else sources,
        "council": council,
    }


def _years(make):
    return {year: make() for year in POLICY_YEARS}


def _cells(base, reform, year=POLICY_YEARS[0]):
    cells = council_cells("m", base, reform)
    return {c["council_code"]: c for c in cells if c["year"] == year}


def test_every_council_gets_its_average_and_percent_change():
    cells = council_cells(
        "m", _years(_frame), _years(lambda: _frame(change=10.0))
    )
    assert len(cells) == len(COUNCILS) * len(POLICY_YEARS) == 160
    for c in cells:
        assert c["council_name"] == COUNCIL_NAMES[c["council_code"]]
        assert c["avg_change_gbp"] == 10.0
        # £10 on £30,000 of net income.
        assert c["pct_change"] == round(100 * 10 / 30_000, 3)
        # Ten survey households: a band, never the count.
        assert c["survey_households"] == "10–29"
        assert "n_survey_households" not in c


def test_a_council_with_two_movers_is_withheld_with_a_partner():
    """Councils add up to Scotland's change, so the council with two
    movers takes the shown council with the fewest movers with it."""
    base = _years(_frame)
    reform = _years(lambda: _frame(change=10.0))
    first, second = CODES[0], CODES[1]
    for frame in reform.values():
        frame["household_net_income"][2:10] -= 10.0  # first: two move
        frame["household_net_income"][13:20] -= 10.0  # second: three move
    cells = _cells(base, reform)
    assert cells[first]["withheld"] == FLOOR_REASON
    assert cells[first]["avg_change_gbp"] is None
    assert cells[first]["survey_households"] is None
    assert cells[second]["withheld"] == PARTNER
    shown = [c for code, c in cells.items() if code not in (first, second)]
    assert all(c["avg_change_gbp"] == 10.0 for c in shown)


def test_a_survey_household_reused_in_two_withheld_councils_counts_once():
    """Two councils each have two movers. When they are the same two
    survey households, the withheld councils rest on two together, so a
    partner goes too; when they are four, no partner is needed."""
    first, second = CODES[0], CODES[1]

    def frames(shared):
        base = _years(_frame)
        reform = _years(lambda: _frame(change=10.0))
        for year in POLICY_YEARS:
            # Only rows 0-1 and 10-11 move in the first two councils.
            reform[year]["household_net_income"][2:10] -= 10.0
            reform[year]["household_net_income"][12:20] -= 10.0
            if shared:
                for frame in (base[year], reform[year]):
                    frame["survey_household"] = frame[
                        "survey_household"
                    ].copy()
                    frame["survey_household"][[10, 11]] = [0, 1]
        return base, reform

    cells = _cells(*frames(shared=True))
    assert cells[first]["withheld"] == FLOOR_REASON
    assert cells[second]["withheld"] == FLOOR_REASON
    partners = [c for c in cells.values() if c.get("withheld") == PARTNER]
    assert len(partners) == 1
    cells = _cells(*frames(shared=False))
    assert not [c for c in cells.values() if c.get("withheld") == PARTNER]


def test_a_council_with_no_households_is_withheld_never_zero():
    empty = CODES[5]
    base = _years(lambda: _frame(drop=(empty,)))
    reform = _years(lambda: _frame(change=10.0, drop=(empty,)))
    cells = _cells(base, reform)
    assert len(cells) == 32
    assert cells[empty]["withheld"] == FLOOR_REASON
    assert cells[empty]["avg_change_gbp"] is None


def test_changes_of_pennies_are_not_support():
    """Two survey households gain £500 and the rest of the council £0.004:
    the council rests on the two and is withheld."""
    base = _years(_frame)
    reform = _years(lambda: _frame(change=0.004))
    for frame in reform.values():
        frame["household_net_income"][[0, 1]] += 500.0
    cells = _cells(base, reform)
    assert cells[CODES[0]]["withheld"] == FLOOR_REASON


def test_a_measure_moving_nobody_shows_zero_on_every_household():
    cells = _cells(_years(_frame), _years(_frame))
    assert all(c["avg_change_gbp"] == 0.0 for c in cells.values())
    assert all(c["survey_households"] == "10–29" for c in cells.values())


def test_an_unknown_council_or_other_households_are_refused():
    base = _years(_frame)
    reform = _years(lambda: _frame(change=1.0))
    base[POLICY_YEARS[0]]["council"] = np.where(
        base[POLICY_YEARS[0]]["council"] == CODES[0],
        "S12000001",
        base[POLICY_YEARS[0]]["council"],
    )
    with pytest.raises(CouncilError, match="S12000001"):
        council_cells("m", base, reform)
    base = _years(_frame)
    reform[POLICY_YEARS[0]]["household_id"] = reform[POLICY_YEARS[0]][
        "household_id"
    ][::-1]
    with pytest.raises(CouncilError, match="other households"):
        council_cells("m", base, reform)


def test_the_council_list_is_scotlands_32():
    assert len(COUNCILS) == 32 == len(set(CODES))
    assert all(code.startswith("S12") and len(code) == 9 for code in CODES)
    assert len(set(COUNCIL_NAMES.values())) == 32


def _valid(cells):
    results = placeholder_results()
    results["council_impact"] = cells
    validate_results(results)


def test_validation_checks_council_codes_names_and_coverage(template):
    good = placeholder_results()["council_impact"]
    _valid(good)
    wrong = [dict(c) for c in good]
    wrong[0]["council_code"] = "S16000100"
    with pytest.raises(Exception, match="not a council in"):
        _valid(wrong)
    renamed = [dict(c) for c in good]
    renamed[0]["council_name"] = "Edinburgh"
    with pytest.raises(Exception, match="named 'Edinburgh'"):
        _valid(renamed)
    with pytest.raises(Exception, match="not one for each of the 32"):
        _valid(good[1:])
    counted = [dict(c) for c in good]
    counted[0]["n_survey_households"] = 40
    with pytest.raises(Exception, match="exact survey-household count"):
        _valid(counted)


def test_validation_wants_every_year_and_every_measure_with_figures(
    template,
):
    good = placeholder_results()["council_impact"]
    first = good[0]["measure_id"]
    one_year = [
        c
        for c in good
        if (c["measure_id"], c["year"]) != (first, POLICY_YEARS[-1])
    ]
    with pytest.raises(Exception, match=f"council_impact {first}: years"):
        _valid(one_year)
    later = [
        {**c, "year": POLICY_YEARS[-1] + 1}
        for c in good
        if (c["measure_id"], c["year"]) == (first, POLICY_YEARS[0])
    ]
    with pytest.raises(Exception, match=f"council_impact {first}: years"):
        _valid(good + later)
    with pytest.raises(Exception, match=f"no rows for {first}"):
        _valid([c for c in good if c["measure_id"] != first])
    # Rows for a listed measure with no figures (a ledger measure, say).
    bare = next(
        m["id"]
        for m in placeholder_results()["measures"]
        if m["budgetary_impact"] is None
    )
    extra = [
        {**c, "measure_id": bare} for c in good if c["measure_id"] == first
    ]
    with pytest.raises(Exception, match=f"rows for {bare}, which has no"):
        _valid(good + extra)


def test_validation_wants_each_council_row_shown_or_withheld(template):
    good = placeholder_results()["council_impact"]
    shown = next(i for i, c in enumerate(good) if not c.get("withheld"))
    held = next(i for i, c in enumerate(good) if c.get("withheld"))
    bare = [dict(c) for c in good]
    bare[shown].update(avg_change_gbp=None, pct_change=None)
    with pytest.raises(Exception, match="neither shown in full nor withheld"):
        _valid(bare)
    leaky = [dict(c) for c in good]
    leaky[held]["avg_change_gbp"] = 12.0
    with pytest.raises(Exception, match="withheld but shows avg_change_gbp"):
        _valid(leaky)
    results = placeholder_results()
    del results["meta"]["local_area_dataset"]
    with pytest.raises(Exception, match="meta.local_area_dataset missing"):
        validate_results(results)
    results = placeholder_results()
    results["council_impact"][shown]["source_household_id"] = 123
    with pytest.raises(Exception, match="record identifier"):
        validate_results(results)
    # A band that is not one is refused without repeating it.
    results = placeholder_results()
    results["council_impact"][shown]["survey_households"] = "2"
    with pytest.raises(Exception, match="not a survey-household band") as e:
        validate_results(results)
    assert "'2'" not in str(e.value)
    # No council table at all is allowed: the map then shows nothing.
    _valid([])


def test_a_nan_is_never_a_council_figure(tmp_path, template):
    # A household whose net income is NaN moves by no more than £1, but it
    # would turn its council's figures into NaN, shown with a band.
    def nan_income():
        frame = _frame(change=10.0)
        frame["household_net_income"][0] = np.nan
        return frame

    with pytest.raises(CouncilError, match="not a number"):
        council_cells("m", _years(_frame), _years(nan_income))
    from scottish_budget.pipeline import write

    with pytest.raises(ValueError):
        write({"avg_change_gbp": float("nan")}, tmp_path / "results.json")
    results = placeholder_results()
    at = next(
        i
        for i, c in enumerate(results["council_impact"])
        if not c.get("withheld")
    )
    results["council_impact"][at]["avg_change_gbp"] = float("nan")
    with pytest.raises(Exception, match="not a finite number"):
        validate_results(results)


def test_validation_refuses_council_figures_in_other_shapes(template):
    # Forms a review of 1ee3230 found passing (synthetic values).
    good = placeholder_results()
    cells = good["council_impact"]
    held = next(i for i, c in enumerate(cells) if c.get("withheld"))
    shown = next(i for i, c in enumerate(cells) if not c.get("withheld"))

    def refused(change, match):
        results = copy.deepcopy(good)
        change(results)
        with pytest.raises(Exception, match=match):
            validate_results(results)

    by_name = {"measure_id": "package", "year": 2027, "council_name": "Fife"}
    refused(
        lambda r: r.update(council_package=[{**by_name, "pct_change": 0.3}]),
        "a council row outside council_impact",
    )
    refused(
        lambda r: r["council_impact"][held].update(change_gbp=70.0),
        "unexpected field change_gbp",
    )
    refused(
        lambda r: r["council_impact"][held].update(detail={"avg": 70.0}),
        "unexpected field detail",
    )
    refused(
        lambda r: r["council_impact"][shown].update(n_records=1),
        "a Microcosm row count",
    )
    refused(
        lambda r: r["council_impact"][shown].update(survey_household=[1, 2]),
        "record identifier",
    )
    refused(
        lambda r: r["council_impact"].append(
            {**r["council_impact"][shown], "measure_id": "package "}
        ),
        "rows for the package",
    )


def test_a_council_with_no_baseline_income_stops_the_run():
    # Its percentage change has no base: say so, rather than show the
    # average beside a missing percentage.
    def zero_income(change=0.0):
        frame = _frame(change=change)
        mine = frame["council"] == CODES[0]
        frame["household_net_income"][mine] = np.tile([1_000.0, -1_000.0], 5)
        frame["household_net_income"][mine] += change
        return frame

    with pytest.raises(CouncilError, match="exactly zero"):
        council_cells(
            "m", _years(zero_income), _years(lambda: zero_income(20.0))
        )


def test_validation_wants_a_reason_and_no_band_on_a_withheld_row(template):
    good = placeholder_results()["council_impact"]
    held = next(i for i, c in enumerate(good) if c.get("withheld"))
    for reason in ("", False, 0):
        cells = copy.deepcopy(good)
        cells[held]["withheld"] = reason
        with pytest.raises(Exception, match="withheld without a reason"):
            _valid(cells)
    cells = copy.deepcopy(good)
    cells[held]["survey_households"] = "30+"
    with pytest.raises(Exception, match="a band on a withheld row"):
        _valid(cells)
    # Fields of the wrong type are refused, not a crash.
    from scottish_budget.publication import PublicationError

    for field, value, match in (
        ("council_code", ["S12000036"], "not a council in scottishCouncils"),
        ("measure_id", [1], "measure_id or year of the wrong type"),
    ):
        cells = copy.deepcopy(good)
        cells[held][field] = value
        with pytest.raises(PublicationError, match=match):
            _valid(cells)


def test_the_package_is_never_published_by_council():
    # The #33 review's case. In one council a measure moves one survey
    # household by £700 (weight 100 of the council's 1,000), so its cell,
    # £70, is withheld. Another measure moves everyone by £20 and is shown.
    # The package's cell there, £90, less £20 would give the £70 back.
    def lone_gain(frame):
        frame["household_net_income"][0] += 700.0
        return frame

    def everyone(frame):
        frame["household_net_income"] += 20.0
        return frame

    base = _years(_frame)
    lone = council_cells("lone", base, _years(lambda: lone_gain(_frame())))
    shown = council_cells("all", base, _years(lambda: everyone(_frame())))
    package = council_cells(
        "package", base, _years(lambda: everyone(lone_gain(_frame())))
    )

    def cell(cells):
        return next(
            c
            for c in cells
            if c["council_code"] == CODES[0] and c["year"] == POLICY_YEARS[0]
        )

    assert cell(lone)["withheld"] == FLOOR_REASON
    assert (
        cell(package)["avg_change_gbp"] - cell(shown)["avg_change_gbp"] == 70
    )
    measures = [{"id": i, "budgetary_impact": []} for i in ("lone", "all")]
    meta = {"local_area_dataset": "x", "local_area_dataset_sha256": "y"}
    # As combine publishes them: the row count stays in the partials.
    lone, shown, package = (
        [{k: v for k, v in c.items() if k != "n_records"} for c in cells]
        for cells in (lone, shown, package)
    )
    problems = council_problems(
        {
            "council_impact": lone + shown + package,
            "measures": measures,
            "meta": meta,
        }
    )
    assert any("rows for the package" in p for p in problems)
    table = {"council_impact": lone + shown, "measures": measures}
    assert council_problems({**table, "meta": meta}) == []


def test_the_placeholder_has_a_council_table_to_build_against(template):
    results = placeholder_results()
    cells = results["council_impact"]
    sets = {(c["measure_id"], c["year"]) for c in cells}
    assert {m for m, _ in sets} == {
        m["id"] for m in results["measures"] if m["budgetary_impact"]
    }
    assert len(cells) == 32 * len(sets)
    # Withheld as real cells are: under the floor, and a partner for them.
    assert any(c.get("withheld") == FLOOR_REASON for c in cells)
    assert any(c.get("withheld") == PARTNER for c in cells)
    assert all("n_records" not in c for c in cells)


def test_council_code_and_list_are_read_with_the_pipeline(
    monkeypatch, tmp_path
):
    from scottish_budget import publication

    assert "scottish_budget.councils" in fingerprint.PIPELINE_MODULES
    # engine.py writes the Scottish rows and reads councils and survey
    # households; models.py and the forecast build every scenario.
    for module in ("engine", "models", "forecast"):
        assert f"scottish_budget.{module}" in fingerprint.PIPELINE_MODULES
    before = fingerprint.pipeline_fingerprint()
    other = tmp_path / "scottishCouncils.json"
    body = json.loads(publication.COUNCILS_FILE.read_text())
    body["councils"][0]["name"] = "Somewhere else"
    other.write_text(json.dumps(body))
    monkeypatch.setattr(publication, "COUNCILS_FILE", other)
    assert fingerprint.pipeline_fingerprint() != before


def test_council_codes_follow_the_simulation_order(monkeypatch, tmp_path):
    table = (
        np.array([10, 11, 12]),
        np.array(["S12000036", "S12000049", "S12000023"]),
    )
    monkeypatch.setattr(engine, "council_table", lambda path: table)

    def sim_with(ids):
        return types.SimpleNamespace(
            scottish_budget_dataset_file=tmp_path / "rows.h5",
            calculate=lambda name, year: types.SimpleNamespace(
                values=np.array(ids)
            ),
        )

    found = engine.council_codes(sim_with([12, 10]), 2027)
    assert list(found) == ["S12000023", "S12000036"]
    with pytest.raises(engine.DatasetMismatch, match="missing"):
        engine.council_codes(sim_with([10, 14]), 2027)


@pytest.mark.parametrize(
    "argv",
    [
        ["generate", "--councils"],
        ["generate", "--councils", "--package", "final"],
        [
            "generate",
            "--councils",
            "--reforms",
            "scp_increase",
            "--package",
            "final",
        ],
        ["generate", "--councils", "--placeholder"],
        [
            "generate",
            "--councils",
            "--reforms",
            "scp_increase",
            "--dataset",
            "x.h5",
        ],
    ],
)
def test_council_runs_take_one_measure(argv, capsys):
    from scottish_budget import cli

    assert cli.main(argv) == 2
    assert "--councils runs one measure" in capsys.readouterr().err


def test_an_unknown_measure_by_council_is_one_line(capsys):
    from scottish_budget import cli

    assert cli.main(["generate", "--councils", "--reforms", "nope"]) == 2
    assert capsys.readouterr().err == "error: no measure 'nope'\n"


def test_the_council_check_shows_bands_and_reasons_never_counts(template):
    from scottish_budget.council_check import council_check

    results = placeholder_results()
    cells = results["council_impact"]
    first = (cells[0]["measure_id"], cells[0]["year"])
    for i, c in enumerate(cells):
        if (c["measure_id"], c["year"]) == first and c[
            "council_code"
        ] == CODES[1]:
            cells[i] = {
                **c,
                "avg_change_gbp": None,
                "pct_change": None,
                "survey_households": None,
                "withheld": PARTNER,
            }
    text = council_check(results)
    assert all(name in text for name in COUNCIL_NAMES.values())
    assert "withheld (partner)" in text
    assert "withheld (under the floor)" in text
    assert "n_survey_households" not in text and "n_records" not in text
    empty = council_check({"meta": {}, "council_impact": []})
    assert "No council cells" in empty
    # A council missing from the table is counted as missing, not shown.
    gap = [
        c
        for c in cells
        if not (
            (c["measure_id"], c["year"]) == first
            and c["council_code"] == CODES[2]
        )
    ]
    text = council_check({**results, "council_impact": gap})
    row = next(
        line
        for line in text.splitlines()
        if line.startswith(f"| {first[0]} | ")
    )
    shown, under, partners, missing = map(
        int, [x.strip() for x in row.strip(" |").split("|")][2:]
    )
    assert missing == 1
    assert shown + under + partners + missing == 32
    # A malformed band is never copied into the check.
    odd = [dict(c) for c in cells]
    at = next(i for i, c in enumerate(odd) if not c.get("withheld"))
    odd[at]["survey_households"] = "2"
    text = council_check({**results, "council_impact": odd})
    columns = sorted({(c["measure_id"], c["year"]) for c in odd})
    column = columns.index((odd[at]["measure_id"], odd[at]["year"]))
    row = next(
        line
        for line in text.splitlines()
        if line.startswith(f"| {odd[at]['council_name']} | ")
    )
    assert [x.strip() for x in row.strip(" |").split("|")][2:][
        column
    ] == "not a band"
