"""Inputs typed or run by hand on the day: the CLI's flags and the
costings file. The figures are synthetic, not the Commission's.

Max's third review of #36 and the Codex relay on it, taken on #32.
"""

import csv

import pytest

from scottish_budget import cli, pipeline
from scottish_budget.reconcile import ReconcileError, read_official

# The rows name measures of the frozen template registry (conftest.template):
# G1 may delete the live ones.
pytestmark = pytest.mark.usefixtures("template")

COLUMNS = [
    "measure_id",
    "year",
    "official_value_bn",
    "official_post_behavioural_bn",
    "official_source",
    "basis",
    "reason",
    "cause",
]


@pytest.mark.parametrize("extra", [["--reforms", "x"], ["--package", "final"]])
def test_placeholder_with_a_run_is_refused_and_writes_nothing(
    tmp_path, capsys, extra
):
    out = tmp_path / "results.json"
    code = cli.main(["generate", "--placeholder", *extra, "--out", str(out)])
    assert code == 2
    assert not out.exists()
    assert "--placeholder" in capsys.readouterr().err


def _costings(tmp_path, rows, blank_before=None):
    path = tmp_path / "official.csv"
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        for i, row in enumerate(rows):
            if i == blank_before:
                handle.write("\n")
            writer.writerow(row)
    return path


def test_a_blank_line_leaves_the_line_numbers_right(tmp_path):
    rows = [
        {"measure_id": "scp_increase", "year": "2027"},
        {"measure_id": "no_such_measure", "year": "2027"},
    ]
    path = _costings(tmp_path, rows, blank_before=1)
    # Line 1 the header, 2 the first row, 3 blank, 4 the refused row
    with pytest.raises(ReconcileError, match="^line 4: unknown measure"):
        read_official(path)


def test_a_figure_of_spaces_is_no_figure(tmp_path):
    row = {
        "measure_id": "scp_increase",
        "year": "2027",
        "official_value_bn": "   ",
    }
    costings = pipeline.official_costings(_costings(tmp_path, [row]))
    assert costings[0]["official_value_bn"] is None
