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


def read_sheets(path):
    """{sheet name: rows}, each row a list of cell strings by column."""
    with zipfile.ZipFile(path) as book:
        names = book.namelist()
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
                    else:
                        text = value.text or ""
                    cells[_column(cell.get("r"))] = text.strip()
                if cells:
                    width = max(cells) + 1
                    rows.append([cells.get(i, "") for i in range(width)])
            sheets[sheet.get("name")] = rows
        return sheets


def _number(text):
    """A cell as a number, or None for "blank", an empty cell or text."""
    try:
        return round(float(text), 4)
    except ValueError:
        return None


def parse_table(rows):
    """The headline economy forecasts table from a sheet's rows."""
    header = next(
        i for i, row in enumerate(rows) if row and row[0] == "Per cent"
    )
    years = []
    for cell in rows[header][1:]:
        found = YEAR.search(cell)
        if found:
            years.append(found.group(1))
    series, forecasts, outturn = [], {}, {}
    current = None
    for row in rows[header + 1 :]:
        label = row[0] if row else ""
        if label.startswith("Source"):
            break
        if not label:
            continue
        values = [_number(c) for c in (row[1 : len(years) + 1])]
        values += [None] * (len(years) - len(values))
        if FORECAST.match(label) and current:
            forecasts.setdefault(label, {})[current] = values
        elif all(v is None for v in values):
            key, measure = KNOWN.get(
                label,
                (
                    re.sub(r"[^a-z0-9]+", "_", label.lower()).strip("_"),
                    "level" if "rate" in label.lower() else "growth",
                ),
            )
            series.append({"key": key, "label": label, "measure": measure})
            current = key
    for row in rows:
        for cell in row:
            found = OUTTURN.search(cell)
            if found:
                outturn[found.group(2)] = found.group(1)
    if not series or not forecasts:
        raise ValueError("no series or forecasts under the table's header")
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
