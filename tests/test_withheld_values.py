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
