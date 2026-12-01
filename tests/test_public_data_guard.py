import json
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
