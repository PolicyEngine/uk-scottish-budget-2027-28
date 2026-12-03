import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import check_public_data  # noqa: E402


def test_committed_public_folder_is_clean():
    assert check_public_data.check_folder(ROOT / "dashboard/public/data") == []


def test_guard_catches_ids_a_missing_band_and_area_codes(tmp_path):
    (tmp_path / "a.json").write_text(
        json.dumps(
            {
                "rows": [
                    {"person_id": 1},
                    {"avg_change_gbp": 3.0, "n_records": 40},
                    # A council's code is allowed (scottishCouncils.json);
                    # a Scottish Parliament constituency's is not.
                    {"code": "S16000100"},
                ]
            }
        )
    )
    (tmp_path / "b.txt").write_text("x")
    problems = check_public_data.check_folder(tmp_path)
    text = "\n".join(problems)
    assert "identifier" in text
    assert "no survey-household band" in text
    assert "area codes" in text
    assert "only .json and .csv" in text


# The cases dashboard/scripts/check-public-files.mjs also runs on
# (dashboard/src/utils/checkPublicFiles.test.js), so the guards agree.
CASES = json.loads(
    (ROOT / "tests" / "fixtures" / "public_data_cases.json").read_text()
)["cases"]


@pytest.mark.parametrize("case", CASES, ids=[c["name"] for c in CASES])
def test_guard_on_the_cases_both_guards_share(case, tmp_path):
    content = case["content"]
    (tmp_path / case["file"]).write_text(
        content if isinstance(content, str) else json.dumps(content)
    )
    problems = check_public_data.check_folder(tmp_path, case.get("floors"))
    assert len(problems) == len(case["problems"]), problems
    for piece in case["problems"]:
        assert sum(piece in p for p in problems) == 1, (piece, problems)


# Invented: one row of one population table, one figure, one data limit
POPULATION_RESULTS = {
    "a table's row": {"decile_impact": [{"measure_id": "a", "year": 2027}]},
    "a measure's figure": {
        "measures": [
            {"id": "a", "budgetary_impact": [], "caveats": []},
        ]
    },
    "a data limit": {
        "measures": [
            {"id": "a", "budgetary_impact": None, "caveats": ["A limit."]}
        ]
    },
}


@pytest.mark.parametrize("what", POPULATION_RESULTS)
def test_guard_refuses_population_results_the_published_views_hide(
    what, tmp_path
):
    """Hiding a tab does not hide its data: results.json holds none. The
    JavaScript twin has the same cases (src/utils/hiddenPopulation.test.js)."""
    path = tmp_path / "results.json"
    content = {"meta": {"placeholder": False}, **POPULATION_RESULTS[what]}
    path.write_text(json.dumps(content))
    problems = check_public_data.hidden_population_problems(path, False)
    assert len(problems) == 1
    assert (
        "while the published views hide the population results"
        in (problems[0])
    )
    # Shown: they belong there. The pre-release file's are illustrations, and
    # the rule is on results.json alone
    assert check_public_data.hidden_population_problems(path, True) == []
    content["meta"]["placeholder"] = True
    path.write_text(json.dumps(content))
    assert check_public_data.hidden_population_problems(path, False) == []
    other = tmp_path / "outlook.json"
    other.write_text(json.dumps(content))
    assert check_public_data.hidden_population_problems(other, False) == []


def test_guard_refuses_the_outlook_while_no_published_view_reads_it(tmp_path):
    """A file in the public folder is served whether or not a page loads
    it, and every table of the outlook is of Scotland's population. The
    JavaScript twin has the same cases (src/utils/hiddenPopulation.test.js)."""
    path = tmp_path / "outlook.json"
    # Invented: a real run's file, and one with no table at all
    for content in (
        {
            "meta": {"status": "pre-measures outlook", "placeholder": False},
            "poverty": [{"year": 2026, "value": 0.2}],
        },
        {"meta": {"placeholder": True}},
    ):
        path.write_text(json.dumps(content))
        (problem,) = check_public_data.hidden_outlook_problems(path, False)
        assert "served while no published view reads it" in problem
        assert check_public_data.hidden_outlook_problems(path, True) == []
        hidden = "served while no published view reads it"
        folder = check_public_data.check_folder(tmp_path, outlook_read=False)
        assert sum(hidden in p for p in folder) == 1
        shown = check_public_data.check_folder(tmp_path, outlook_read=True)
        assert not any(hidden in p for p in shown)
    # Only that file
    other = tmp_path / "sfc_forecasts.json"
    other.write_text(json.dumps({"poverty": [{"year": 2026, "value": 0.2}]}))
    assert check_public_data.hidden_outlook_problems(other, False) == []


def test_the_outlooks_readers_are_the_pages(monkeypatch, tmp_path):
    """The views that read outlook.json, here and in the page's setting
    (OUTLOOK_PUBLISHED in publishedViews.mjs), and what each phase of the
    committed setting gives."""
    script = (ROOT / "dashboard/src/lib/publishedViews.mjs").read_text()
    stated = re.search(
        r"export const OUTLOOK_PUBLISHED =(.*?);", script, re.S
    ).group(1)
    calls = re.findall(r'isPublished\("(\w+)"(?:, "(\w+)")?\)', stated)
    assert tuple((view, sub or None) for view, sub in calls) == (
        check_public_data.OUTLOOK_READERS
    )
    setting = json.loads(check_public_data.VIEWS_FILE.read_text())
    for phase, reads in (("phase-1", False), ("everything", True)):
        views = tmp_path / f"{phase}.json"
        views.write_text(json.dumps({**setting, "published": phase}))
        monkeypatch.setattr(check_public_data, "VIEWS_FILE", views)
        assert check_public_data.outlook_published() is reads, phase


def test_the_folder_check_follows_the_published_views(tmp_path):
    (tmp_path / "results.json").write_text(
        json.dumps(
            {
                "meta": {"placeholder": False},
                **POPULATION_RESULTS["a data limit"],
            }
        )
    )
    assert check_public_data.check_folder(tmp_path, published=True) == []
    (problem,) = check_public_data.check_folder(tmp_path, published=False)
    assert "measure a has caveats" in problem


def test_guard_takes_the_published_views_from_the_committed_setting(
    tmp_path, monkeypatch
):
    path = tmp_path / "views.json"
    monkeypatch.setattr(check_public_data, "VIEWS_FILE", path)
    phases = {"some": {"household": []}, "all": {"dashboard": ["finances"]}}
    path.write_text(json.dumps({"published": "some", "phases": phases}))
    assert check_public_data.population_published() is False
    path.write_text(json.dumps({"published": "all", "phases": phases}))
    assert check_public_data.population_published() is True


def test_guard_knows_every_table_of_population_results():
    """Every list in results.json is a population table or one of those made
    without survey data: a new table is sorted before it can be published
    beside hidden views. The two guards have one list."""

    results = json.loads(
        (ROOT / "dashboard/public/data/results.json").read_text()
    )
    without_survey_data = {
        "measures",
        "households",
        "official_costings",
        "income_tax_curve",
        "income_tax_curves",
    }
    tables = {key for key, value in results.items() if isinstance(value, list)}
    assert tables - without_survey_data == set(
        check_public_data.POPULATION_TABLES
    )
    script = (ROOT / "dashboard/scripts/check-public-files.mjs").read_text()
    listed = re.search(
        r"const POPULATION_TABLES = \[(.*?)\];", script, re.S
    ).group(1)
    assert tuple(re.findall(r'"(\w+)"', listed)) == (
        check_public_data.POPULATION_TABLES
    )


def test_guard_catches_a_local_directory(tmp_path):
    """receipt.json is served with the page: a costings path recorded in
    full would publish the integrator's home directory."""
    (tmp_path / "receipt.json").write_text(
        json.dumps(
            {"official_costings": {"path": "/Users/someone/repo/costs.csv"}}
        )
    )
    (tmp_path / "ok.json").write_text(
        json.dumps(
            {
                "official_costings": {
                    "path": "data_inputs/official/sfc_costings_2027_28.csv"
                },
                "source": "https://www.gov.scot/publications/",
            }
        )
    )
    problems = check_public_data.check_folder(tmp_path)
    assert len(problems) == 1 and "local directory" in problems[0]


LOCAL = [
    '"path": "/Users/someone/repo/costs.csv"',
    "/tmp/x.csv",
    "see ~/costs.csv",
    "file:///Users/x/costs.csv",
    '"C:\\\\Users\\\\x\\\\costs.csv"',
    "C:\\Users\\x",
    "(/home/x/y)",
    "path=/root/x",
    "at:/Volumes/Disk/x",
    "'/private/var/x'",
]
NOT_LOCAL = [
    "https://www.gov.scot/publications/",
    "https://example.org/home/page",
    "http://host/tmp/x",
    "data_inputs/official/sfc_costings_2027_28.csv",
    "a/home/b",
    "Note:\\nNext line",
    "ratio 3:1",
]


def test_local_path_pattern():
    for text in LOCAL:
        assert check_public_data.LOCAL_PATH.search(text), text
    for text in NOT_LOCAL:
        assert not check_public_data.LOCAL_PATH.search(text), text
