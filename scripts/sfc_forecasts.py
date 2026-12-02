#!/usr/bin/env python3
"""Fill the Forecast changes sub-tab's file from the Scottish Fiscal
Commission's economy figures workbook.

The Commission publishes its headline economy forecasts with each Scottish
Budget: GDP, CPI inflation, average nominal and real earnings, employment
(growth, per cent) and the unemployment rate (per cent), by financial year,
each in its new forecast and in the one before. The table is in the Economy
chapter's figures workbook ("Chapter 3 – Economy – Figures" in January
2026, sheet "Figure 3.6"). This script reads that sheet, found by its
title, and writes dashboard/public/data/sfc_forecasts.json, which the
dashboard draws as published. Nothing here is modelled and no survey data
is involved: the figures are the Commission's, under the Open Government
Licence v3.0.

On the day the December 2026 forecasts come out, download the new Economy
figures workbook and run:

    uv run python scripts/sfc_forecasts.py WORKBOOK.xlsx --url PAGE

where PAGE is the publication's web page. Its table carries the January
2026 forecast beside the new one, so the file then holds both. While the
file waits for a forecast it refuses a workbook without it. Before the
day the file holds January 2026 alone, made with (--replace to remake it,
as it already waits for December 2026):

    uv run python scripts/sfc_forecasts.py JANUARY.xlsx \\
        --only "January 2026" --pending "December 2026"

A forecast already in the file keeps its address unless --url replaces
the latest one's. Standard library only: an .xlsx file is a zip of XML.
"""

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path
from xml.etree import ElementTree

OUT = (
    Path(__file__).resolve().parent.parent
    / "dashboard"
    / "public"
    / "data"
    / "sfc_forecasts.json"
)

SOURCE = "Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts"
LICENCE = "Open Government Licence v3.0"
TITLE = re.compile(r"headline economy forecasts", re.I)
YEAR = re.compile(r"(\d{4}-\d{2})")
FORECAST = re.compile(r"^[A-Z][a-z]+ \d{4}$")
OUTTURN = re.compile(
    r"The (\d{4}-\d{2}) column represents outturn in the (.+?) rows"
)
# The series the sub-tab knows, by the Commission's row label: its key and
# whether it is a growth rate or a level (the unemployment rate)
KNOWN = {
    "GDP": ("gdp", "growth"),
    "CPI inflation": ("cpi_inflation", "growth"),
    "Average nominal earnings": ("nominal_earnings", "growth"),
    "Average real earnings": ("real_earnings", "growth"),
    "Employment": ("employment", "growth"),
    "Unemployment rate": ("unemployment_rate", "level"),
}

NS = {
    "m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
    "r": (
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    ),
}
PKG_RELS = "http://schemas.openxmlformats.org/package/2006/relationships"


def _text(node):
    """All the text under an XML node (a shared or inline string)."""
    return "".join(t.text or "" for t in node.iter(f"{{{NS['m']}}}t"))


def _column(ref):
    """0-based column of a cell reference ("C7" -> 2)."""
    letters = re.match(r"[A-Z]+", ref).group(0)
    index = 0
    for letter in letters:
        index = index * 26 + ord(letter) - 64
    return index - 1


# Excel's built-in percentage formats (0% and 0.00%)
PERCENT_FORMATS = {9, 10}


def _percent_styles(book, names):
    """The cell styles whose number format is a percentage: such a cell
    stores 2.75% as 0.0275."""
    if "xl/styles.xml" not in names:
        return set()
    root = ElementTree.fromstring(book.read("xl/styles.xml"))
    custom = {
        int(f.get("numFmtId")): f.get("formatCode", "")
        for f in root.iterfind("m:numFmts/m:numFmt", NS)
    }

    def percent(fmt):
        # A % in the format code, not inside quoted or escaped text
        code = re.sub(r'"[^"]*"|\\.', "", custom.get(fmt, ""))
        return fmt in PERCENT_FORMATS or "%" in code

    xfs = root.find("m:cellXfs", NS)
    return {
        i
        for i, xf in enumerate(xfs if xfs is not None else [])
        if percent(int(xf.get("numFmtId", "0")))
    }


def read_sheets(path):
    """{sheet name: rows}, each row a list of cell strings by column. A
    number in a percentage format is given in per cent, as displayed."""
    with zipfile.ZipFile(path) as book:
        names = book.namelist()
        percent = _percent_styles(book, names)
        shared = []
        if "xl/sharedStrings.xml" in names:
            root = ElementTree.fromstring(book.read("xl/sharedStrings.xml"))
            shared = [_text(si) for si in root.findall("m:si", NS)]
        workbook = ElementTree.fromstring(book.read("xl/workbook.xml"))
        rels = ElementTree.fromstring(book.read("xl/_rels/workbook.xml.rels"))
        targets = {
            rel.get("Id"): rel.get("Target")
            for rel in rels.findall(f"{{{PKG_RELS}}}Relationship")
        }
        sheets = {}
        for sheet in workbook.find("m:sheets", NS):
            target = targets[sheet.get(f"{{{NS['r']}}}id")]
            member = target.lstrip("/")
            if not member.startswith("xl/"):
                member = f"xl/{member}"
            root = ElementTree.fromstring(book.read(member))
            rows = []
            for row in root.iter(f"{{{NS['m']}}}row"):
                cells = {}
                for cell in row.findall("m:c", NS):
                    value = cell.find("m:v", NS)
                    if cell.get("t") == "inlineStr":
                        inline = cell.find("m:is", NS)
                        text = _text(inline) if inline is not None else ""
                    elif value is None:
                        text = ""
                    elif cell.get("t") == "s":
                        text = shared[int(value.text)]
                    elif cell.get("t", "n") == "n" and (
                        int(cell.get("s", "0")) in percent
                    ):
                        text = repr(float(value.text) * 100)
                    else:
                        text = value.text or ""
                    cells[_column(cell.get("r"))] = text.strip()
                if cells:
                    width = max(cells) + 1
                    rows.append([cells.get(i, "") for i in range(width)])
            sheets[sheet.get("name")] = rows
        return sheets


# What a cell with no figure says (the accessible-spreadsheet words and
# symbols the government statistics guidance uses)
BLANKS = {"", "blank", "[blank]", "-", "–", "—", "..", ":", "n/a", "na"}
SHORTHAND = re.compile(r"^\[[a-z]\]$")
# A figure with its footnote markers after it ("2.75 [2]", "2.75[note 2]")
FOOTNOTED = re.compile(r"^(-?\d+(?:\.\d+)?)\s*(?:\[[^\]]*\]\s*)+$")


def _number(text, where=None):
    """A cell as a number; None for a blank. With `where` (a forecast row),
    any other text is refused rather than read as no figure."""
    try:
        return round(float(text), 4)
    except ValueError:
        pass
    found = FOOTNOTED.match(text)
    if found:
        return round(float(found.group(1)), 4)
    if text.lower() in BLANKS or SHORTHAND.match(text.lower()):
        return None
    if where is None:
        return None
    raise ValueError(
        f"{where}: {text!r} is neither a figure, a figure with a footnote "
        "marker nor a blank: check the workbook"
    )


def _series_label(label):
    """A row label without a trailing footnote marker or line breaks."""
    return re.sub(r"\s*(\[[^\]]*\]\s*)+$", "", " ".join(label.split()))


def parse_table(rows):
    """The headline economy forecasts table from a sheet's rows.

    Each figure is read from its year's own column, so a column added
    between the years is skipped, not read as the next year. A row starts
    a series only under a label the script knows (KNOWN); forecast rows
    under any other label (a renamed series, or rows under a note), a
    forecast row twice, text in a forecast row and an outturn note it
    cannot read are refused, rather than written as figures for the wrong
    row or year.
    """
    header = next(
        i for i, row in enumerate(rows) if row and row[0] == "Per cent"
    )
    columns = [
        (i, found.group(1))
        for i, cell in enumerate(rows[header])
        if i > 0 and (found := YEAR.search(cell))
    ]
    years = [year for _, year in columns]
    if len(set(years)) < len(years):
        raise ValueError(f"a financial year appears twice in {years}")
    series, forecasts, outturn = [], {}, {}
    current, unknown = None, None
    for row in rows[header + 1 :]:
        label = row[0] if row else ""
        if label.startswith("Source"):
            break
        if not label:
            continue
        cells = [row[i] if i < len(row) else "" for i, _ in columns]
        if FORECAST.match(label):
            if current is None:
                raise ValueError(
                    f"forecast row {label!r} under {unknown!r}, which is "
                    "not a series the script knows: if it is one, add its "
                    "label to KNOWN in scripts/sfc_forecasts.py"
                )
            values = [
                _number(c, f"{current} {label} {year}")
                for c, (_, year) in zip(cells, columns)
            ]
            if current in forecasts.setdefault(label, {}):
                raise ValueError(f"{current}: {label} appears twice")
            forecasts[label][current] = values
            continue
        if any(_number(c) is not None for c in cells):
            # A row with figures that is not a forecast (a difference, say)
            continue
        name = _series_label(label)
        if name in KNOWN:
            key, measure = KNOWN[name]
            if any(s["key"] == key for s in series):
                raise ValueError(f"the series {name!r} appears twice")
            series.append({"key": key, "label": name, "measure": measure})
            current, unknown = key, None
        else:
            # A note, or a series the script does not know: what follows
            # it is no one's until the next known series
            current, unknown = None, label
    if not forecasts:
        raise ValueError("no forecasts under the table's header")
    # The notes a year's header points to ("2025-26 [1]"): one of them that
    # speaks of outturn must say which rows, in the words the script reads
    marked = {
        marker
        for i, _ in columns
        for marker in re.findall(r"\[(\d+)\]", rows[header][i])
    }
    for row in rows:
        for cell in row:
            found = OUTTURN.search(cell)
            if found:
                outturn[found.group(2)] = found.group(1)
                continue
            note = re.match(r"\[(\d+)\]", cell)
            if note and note.group(1) in marked and "outturn" in cell.lower():
                raise ValueError(
                    f"the note {cell!r} speaks of outturn in words the "
                    "script does not read: check which year is outturn"
                )
    for label, year in outturn.items():
        if label not in forecasts or year not in years:
            raise ValueError(
                f"the outturn note names {year} in the {label} rows, "
                "which the table does not have"
            )
    return {
        "years": years,
        "series": series,
        "forecasts": [
            {
                "label": label,
                "outturn_year": outturn.get(label),
                "figures": {
                    s["key"]: by_series.get(s["key"], [None] * len(years))
                    for s in series
                },
            }
            for label, by_series in forecasts.items()
        ],
    }


def find_table(sheets):
    """(sheet name, table title, rows) of the headline economy table."""
    for name, rows in sheets.items():
        title = rows[0][0] if rows and rows[0] else ""
        if TITLE.search(title):
            return name, re.sub(r"^Figure [\d.]+:\s*", "", title), rows
    raise ValueError("no sheet titled 'Headline economy forecasts'")


def build(
    workbook, previous=None, url=None, only=(), pending=None, replace=False
):
    """The file's contents from a workbook, keeping earlier addresses."""
    sheet, title, rows = find_table(read_sheets(workbook))
    table = parse_table(rows)
    kept = {f["label"]: f for f in (previous or {}).get("forecasts", [])}
    found = {f["label"] for f in table["forecasts"]}
    missing = [label for label in kept if label not in found]
    if missing and not only and not replace:
        raise ValueError(
            f"the workbook has no rows for {', '.join(missing)}, already in "
            "the file: pass --replace to write only what it holds"
        )
    # A workbook without the forecast the file waits for: most likely last
    # time's workbook run again by mistake, though it may carry the forecast
    # before last time's too
    waiting = (previous or {}).get("pending")
    if waiting and waiting not in found and not replace:
        raise ValueError(
            f"the file still waits for {waiting}, and the workbook has no "
            "rows for it: is it the new workbook? If its new forecast has "
            "another label, pass --replace to write it anyway"
        )
    forecasts = [
        f for f in table["forecasts"] if not only or f["label"] in only
    ]
    if not forecasts:
        raise ValueError(f"none of {list(only)} in the table")
    for i, forecast in enumerate(forecasts):
        known = kept.get(forecast["label"], {}).get("url")
        latest = i == len(forecasts) - 1
        forecast["url"] = url if latest and url else known
    data = {
        "source": SOURCE,
        "licence": LICENCE,
        "table": title,
        "sheet": sheet,
        "years": table["years"],
        "series": table["series"],
        "forecasts": forecasts,
    }
    if pending:
        data["pending"] = pending
    check(data)
    return data


def check(data):
    """Refuse a file the sub-tab could not draw."""
    width = len(data["years"])
    keys = {s["key"] for s in data["series"]}
    for forecast in data["forecasts"]:
        if set(forecast["figures"]) != keys:
            raise ValueError(f"{forecast['label']}: series do not match")
        for key, values in forecast["figures"].items():
            if len(values) != width or not all(
                v is None or isinstance(v, (int, float)) for v in values
            ):
                raise ValueError(f"{forecast['label']} {key}: bad figures")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("workbook", type=Path)
    parser.add_argument("--out", type=Path, default=OUT)
    parser.add_argument("--url", help="the latest forecast's web page")
    parser.add_argument(
        "--only", action="append", default=[], help="keep this forecast"
    )
    parser.add_argument("--pending", help="the forecast still to come")
    parser.add_argument(
        "--replace",
        action="store_true",
        help="write only the workbook's forecasts, dropping the file's",
    )
    args = parser.parse_args(argv)
    previous = json.loads(args.out.read_text()) if args.out.exists() else None
    data = build(
        args.workbook,
        previous,
        args.url,
        tuple(args.only),
        args.pending,
        args.replace,
    )
    args.out.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
    labels = ", ".join(f["label"] for f in data["forecasts"])
    print(f"{args.out}: {labels} ({len(data['series'])} series)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
