"""scripts/sfc_forecasts.py on a small workbook in the Commission's layout.

The figures are synthetic, not the Commission's.
"""

import json
import sys
import zipfile
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import sfc_forecasts  # noqa: E402

MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
RELS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
PKG = "http://schemas.openxmlformats.org/package/2006/relationships"

# The table as the Commission lays it out: a title, a header row of
# financial years (the first with a note marker), a row per series with
# "blank" cells, then a row per forecast, then the source and notes
TABLE = [
    ["Figure 9.9: Headline economy forecasts, growth rates"],
    ["This worksheet contains one table."],
    ["Per cent", "2025-26\n[1]", "2026-27", "2027-28"],
    ["GDP", "blank", "blank", "blank"],
    ["January 2026", 1.5, 1.25, 1.0],
    ["December 2026", 1.0, 1.75, 2.0],
    ["Unemployment rate", "blank", "blank", "blank"],
    ["January 2026", 4.0, 4.25, "blank"],
    ["December 2026", 4.5, 4.5, 4.25],
    ["Source:"],
    ["[1] The 2025-26 column represents outturn in the December 2026 rows."],
]


def _cell(ref, value):
    if isinstance(value, tuple):
        # ("per cent", 0.0275): a number in a percentage format (style 1)
        return f'<c r="{ref}" s="1"><v>{value[1]}</v></c>'
    if isinstance(value, (int, float)):
        return f'<c r="{ref}"><v>{value}</v></c>'
    text = value.replace("&", "&amp;").replace("<", "&lt;")
    return f'<c r="{ref}" t="inlineStr"><is><t>{text}</t></is></c>'


def _sheet(rows):
    body = "".join(
        f'<row r="{i}">'
        + "".join(_cell(f"{chr(65 + j)}{i}", v) for j, v in enumerate(row))
        + "</row>"
        for i, row in enumerate(rows, start=1)
    )
    return (
        f'<worksheet xmlns="{MAIN}"><sheetData>{body}</sheetData></worksheet>'
    )


def workbook(path, rows=TABLE):
    """An .xlsx with a contents sheet and the table on a second sheet."""
    with zipfile.ZipFile(path, "w") as book:
        book.writestr(
            "xl/workbook.xml",
            f'<workbook xmlns="{MAIN}" xmlns:r="{RELS}"><sheets>'
            '<sheet name="Table of Contents" sheetId="1" r:id="rId1"/>'
            '<sheet name="Figure 9.9" sheetId="2" r:id="rId2"/>'
            "</sheets></workbook>",
        )
        book.writestr(
            "xl/_rels/workbook.xml.rels",
            f'<Relationships xmlns="{PKG}">'
            '<Relationship Id="rId1" Target="worksheets/sheet1.xml"/>'
            '<Relationship Id="rId2" Target="worksheets/sheet2.xml"/>'
            "</Relationships>",
        )
        # Style 1 is Excel's built-in 0.00% format
        book.writestr(
            "xl/styles.xml",
            f'<styleSheet xmlns="{MAIN}"><cellXfs count="2">'
            '<xf numFmtId="0"/><xf numFmtId="10"/></cellXfs></styleSheet>',
        )
        book.writestr("xl/worksheets/sheet1.xml", _sheet([["Contents"]]))
        book.writestr("xl/worksheets/sheet2.xml", _sheet(rows))
    return path


def test_reads_the_table_by_its_title(tmp_path):
    data = sfc_forecasts.build(workbook(tmp_path / "book.xlsx"))
    assert data["sheet"] == "Figure 9.9"
    assert data["table"] == "Headline economy forecasts, growth rates"
    assert data["years"] == ["2025-26", "2026-27", "2027-28"]
    assert [(s["key"], s["measure"]) for s in data["series"]] == [
        ("gdp", "growth"),
        ("unemployment_rate", "level"),
    ]
    january, december = data["forecasts"]
    assert january["label"] == "January 2026"
    assert january["figures"]["unemployment_rate"] == [4.0, 4.25, None]
    assert december["figures"]["gdp"] == [1.0, 1.75, 2.0]
    assert december["outturn_year"] == "2025-26"
    assert january["outturn_year"] is None
    assert "pending" not in data


def test_keeps_addresses_and_takes_the_new_one(tmp_path):
    before = {
        "forecasts": [{"label": "January 2026", "url": "https://jan.test/"}]
    }
    data = sfc_forecasts.build(
        workbook(tmp_path / "book.xlsx"), before, url="https://dec.test/"
    )
    assert [f["url"] for f in data["forecasts"]] == [
        "https://jan.test/",
        "https://dec.test/",
    ]


def test_one_forecast_and_the_one_to_come(tmp_path):
    data = sfc_forecasts.build(
        workbook(tmp_path / "book.xlsx"),
        only=("January 2026",),
        pending="December 2026",
    )
    assert [f["label"] for f in data["forecasts"]] == ["January 2026"]
    assert data["pending"] == "December 2026"


def test_refuses_a_workbook_without_the_table(tmp_path):
    book = workbook(tmp_path / "book.xlsx", rows=[["Figure 1.1: Other"]])
    with pytest.raises(ValueError, match="Headline economy forecasts"):
        sfc_forecasts.build(book)


def test_writes_the_file(tmp_path):
    out = tmp_path / "sfc_forecasts.json"
    book = workbook(tmp_path / "book.xlsx")
    assert sfc_forecasts.main([str(book), "--out", str(out)]) == 0
    assert len(json.loads(out.read_text())["forecasts"]) == 2


def test_the_published_file_matches_its_series():
    data = json.loads(sfc_forecasts.OUT.read_text())
    sfc_forecasts.check(data)
    assert data["forecasts"], "the file holds at least one forecast"


def test_refuses_a_workbook_that_drops_a_forecast_in_the_file(tmp_path):
    before = {"forecasts": [{"label": "May 2026", "url": None}]}
    book = workbook(tmp_path / "book.xlsx")
    with pytest.raises(ValueError, match="no rows for May 2026"):
        sfc_forecasts.build(book, before)
    # Unless asked to write only what the workbook holds
    data = sfc_forecasts.build(book, before, replace=True)
    assert [f["label"] for f in data["forecasts"]] == [
        "January 2026",
        "December 2026",
    ]


def test_refuses_last_times_workbook_while_a_forecast_is_pending(tmp_path):
    before = {
        "forecasts": [
            {"label": "January 2026", "url": None},
            {"label": "December 2026", "url": None},
        ],
        "pending": "March 2027",
    }
    book = workbook(tmp_path / "book.xlsx")
    with pytest.raises(ValueError, match="still waits for March 2027"):
        sfc_forecasts.build(book, before, url="https://new.test/")


def test_refuses_a_workbook_without_the_pending_forecast(tmp_path):
    # Last time's workbook also carries the forecast before last time's, so
    # it has a forecast new to a file made with --only
    before = {
        "forecasts": [{"label": "December 2026", "url": None}],
        "pending": "March 2027",
    }
    book = workbook(tmp_path / "book.xlsx")
    with pytest.raises(ValueError, match="still waits for March 2027"):
        sfc_forecasts.build(book, before, url="https://new.test/")
    # The new workbook, with the forecast the file waits for, goes through
    waiting = {
        "forecasts": [{"label": "January 2026", "url": None}],
        "pending": "December 2026",
    }
    data = sfc_forecasts.build(book, waiting, url="https://new.test/")
    assert [f["label"] for f in data["forecasts"]] == [
        "January 2026",
        "December 2026",
    ]
    assert "pending" not in data


def _table(**changes):
    """TABLE with rows replaced, by index, or inserted (a float index)."""
    rows = [list(r) for r in TABLE]
    for at, row in sorted(changes.get("rows", {}).items(), reverse=True):
        if isinstance(at, float):
            rows.insert(int(at), row)
        else:
            rows[at] = row
    return rows


def _gdp(data, label):
    forecast = next(f for f in data["forecasts"] if f["label"] == label)
    return forecast["figures"]["gdp"]


def test_reads_each_figure_from_its_year_column(tmp_path):
    # A note column between the years is skipped, not read as a year
    rows = [list(r) for r in TABLE]
    for row in rows[2:9]:
        if len(row) > 2:
            row.insert(2, "Note" if row[0] == "Per cent" else "x")
    data = sfc_forecasts.build(workbook(tmp_path / "book.xlsx", rows))
    assert data["years"] == ["2025-26", "2026-27", "2027-28"]
    assert _gdp(data, "December 2026") == [1.0, 1.75, 2.0]


def test_refuses_forecast_rows_under_a_note_or_a_renamed_series(tmp_path):
    note = _table(rows={5.0: ["Figures are growth rates"]})
    with pytest.raises(ValueError, match="not a series the script knows"):
        sfc_forecasts.build(workbook(tmp_path / "note.xlsx", note))
    renamed = _table(rows={3: ["Real GDP", "blank", "blank", "blank"]})
    with pytest.raises(ValueError, match="add its label to KNOWN"):
        sfc_forecasts.build(workbook(tmp_path / "renamed.xlsx", renamed))
    # A label with a footnote marker is still the series
    marked = _table(rows={3: ["GDP [2]", "blank", "blank", "blank"]})
    data = sfc_forecasts.build(workbook(tmp_path / "marked.xlsx", marked))
    assert data["series"][0]["label"] == "GDP"


def test_refuses_an_outturn_note_it_cannot_read(tmp_path):
    reworded = _table(
        rows={10: ["[1] Outturn is shown for 2025-26 in December 2026."]}
    )
    with pytest.raises(ValueError, match="speaks of outturn"):
        sfc_forecasts.build(workbook(tmp_path / "book.xlsx", reworded))


def test_reads_per_cent_formats_and_footnoted_figures(tmp_path):
    # 2.75% stored as 0.0275, and a figure with its footnote marker
    rows = _table(
        rows={5: ["December 2026", ("per cent", 0.0275), "1.75 [2]", 2.0]}
    )
    data = sfc_forecasts.build(workbook(tmp_path / "book.xlsx", rows))
    assert _gdp(data, "December 2026") == [2.75, 1.75, 2.0]


def test_refuses_text_in_a_forecast_row(tmp_path):
    rows = _table(rows={5: ["December 2026", 1.0, "see note", 2.0]})
    with pytest.raises(ValueError, match="'see note' is neither a figure"):
        sfc_forecasts.build(workbook(tmp_path / "book.xlsx", rows))
