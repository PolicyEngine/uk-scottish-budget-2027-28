"""The public-data guard's rule: a withheld item carries no figure.

Synthetic files, not results.
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import check_public_data  # noqa: E402


def _folder(tmp_path, cells):
    (tmp_path / "outlook.json").write_text(json.dumps({"poverty": cells}))
    return tmp_path


def test_a_withheld_item_with_a_value_is_refused(tmp_path):
    folder = _folder(
        tmp_path,
        [
            {
                "year": 2026,
                "value": 0.31,
                "survey_households": "30+",
                "withheld": "too few",
            }
        ],
    )
    problems = check_public_data.check_folder(folder)
    assert any("withheld, yet it carries a figure" in p for p in problems)


def test_a_withheld_item_without_one_passes(tmp_path):
    folder = _folder(
        tmp_path,
        [
            {
                "year": 2026,
                "value": None,
                "survey_households": None,
                "withheld": "too few",
            }
        ],
    )
    assert (
        check_public_data.withheld_value_problems(folder / "outlook.json")
        == []
    )


def test_a_survey_id_under_any_prefix_is_refused(tmp_path):
    (tmp_path / "x.json").write_text(
        json.dumps({"rows": [{"source_household_id": 1}]})
    )
    (tmp_path / "y.csv").write_text("year,donor_person_id\n2027,1\n")
    problems = check_public_data.check_folder(tmp_path)
    assert any("source_household_id: identifier" in p for p in problems)
    assert any("donor_person_id: identifier" in p for p in problems)


def test_any_reason_present_counts_as_in_the_javascript_twin(tmp_path):
    folder = _folder(
        tmp_path,
        [
            {
                "year": 2026,
                "value": 0.2,
                "survey_households": "30+",
                "withheld": [],
            }
        ],
    )
    problems = check_public_data.withheld_value_problems(
        folder / "outlook.json"
    )
    assert len(problems) == 1
