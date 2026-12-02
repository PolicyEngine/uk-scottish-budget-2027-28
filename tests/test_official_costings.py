"""The costings file's optional column, official_post_behavioural_bn.

The figures are synthetic, not the Commission's.
"""

import csv

import pytest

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


def _write(tmp_path, **row):
    path = tmp_path / "official.csv"
    base = {"measure_id": "scp_increase", "year": "2027"}
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerow({**base, **row})
    return path


def test_the_figure_after_behaviour_rides_beside_the_static_one(tmp_path):
    rows = read_official(
        _write(
            tmp_path,
            official_value_bn="-0.25",
            official_post_behavioural_bn="-0.2",
            basis="static",
        )
    )
    assert rows[0]["official_post_behavioural_bn"] == "-0.2"


def test_a_figure_after_behaviour_alone_is_refused(tmp_path):
    path = _write(tmp_path, official_post_behavioural_bn="-0.2")
    with pytest.raises(ReconcileError, match="without official_value_bn"):
        read_official(path)


@pytest.mark.parametrize("text", ["−0.2", "1,200", "nan", "inf"])
def test_a_figure_after_behaviour_must_be_a_plain_number(tmp_path, text):
    path = _write(
        tmp_path, official_value_bn="-0.25", official_post_behavioural_bn=text
    )
    with pytest.raises(ReconcileError, match="is not a number"):
        read_official(path)


@pytest.mark.parametrize("text", ["\u22120.2", "1,200", "nan", "inf"])
def test_the_figure_compared_must_be_a_plain_number(tmp_path, text):
    path = _write(tmp_path, official_value_bn=text)
    with pytest.raises(ReconcileError, match="line 2: official_value_bn"):
        read_official(path)


def test_a_measure_and_year_appear_once(tmp_path):
    path = tmp_path / "official.csv"
    row = {
        "measure_id": "scp_increase",
        "year": "2027",
        "official_value_bn": "-0.1",
    }
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerow(row)
        writer.writerow(row)
    with pytest.raises(
        ReconcileError, match="line 3: scp_increase 2027 appears twice"
    ):
        read_official(path)


def test_a_year_written_two_ways_is_still_one_year(tmp_path):
    path = tmp_path / "official.csv"
    with open(path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        for year in ("2027", "+2027"):
            writer.writerow(
                {
                    "measure_id": "scp_increase",
                    "year": year,
                    "official_value_bn": "-0.1",
                }
            )
    with pytest.raises(ReconcileError, match="appears twice"):
        read_official(path)


def test_a_file_saved_by_excel_with_a_byte_order_mark_reads(tmp_path):
    path = _write(tmp_path, official_value_bn="-0.1")
    path.write_bytes(b"\xef\xbb\xbf" + path.read_bytes())
    assert read_official(path)[0]["measure_id"] == "scp_increase"


def test_a_short_row_is_refused_by_line_not_with_a_traceback(tmp_path):
    path = tmp_path / "official.csv"
    path.write_text(",".join(COLUMNS) + "\nscp_increase\n", encoding="utf-8")
    with pytest.raises(ReconcileError, match="line 2: year None"):
        read_official(path)


def test_a_file_that_is_not_utf8_is_named_not_a_traceback(tmp_path):
    """Excel's plain "CSV" writes a £, a dash or a curly quote in the
    machine's own encoding (review of 2 December 2026)."""
    path = _write(tmp_path, official_value_bn="-0.1")
    text = path.read_text(encoding="utf-8").replace(
        "scp_increase,2027,-0.1,,", "scp_increase,2027,-0.1,,Scotland’s"
    )
    path.write_bytes(text.encode("cp1252"))
    with pytest.raises(ReconcileError, match='save it as "CSV UTF-8"'):
        read_official(path)


def test_a_row_that_stops_before_its_value_has_no_figure_to_compare(tmp_path):
    """A hand-typed row for a year the Commission does not cost: the reader
    takes it, so the comparison must too (the final combine runs it)."""
    from scottish_budget.reconcile import reconcile, unreasoned

    path = tmp_path / "official.csv"
    path.write_text(
        ",".join(COLUMNS) + "\nscp_increase,2027\n", encoding="utf-8"
    )
    results = {
        "measures": [
            {
                "id": "scp_increase",
                "budgetary_impact": [{"year": 2027, "value_bn": -0.014}],
            }
        ]
    }
    (row,) = reconcile(results, read_official(path))
    assert row["flag"] == "no figure to compare"
    assert row["official_value_bn"] is None
    assert (row["basis"], row["reason"], row["cause"]) == ("", "", "")
    assert unreasoned([row]) == []
