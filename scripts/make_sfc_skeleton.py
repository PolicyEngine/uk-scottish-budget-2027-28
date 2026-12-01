"""Write the SFC forecast skeleton from the OBR forecast file.

``src/scottish_budget/forecast/sfc_december_2026.json`` is the OBR October
2026 file with the series the Scottish Fiscal Commission forecasts emptied
(``TO_FILL``), ready to fill from its 3 December 2026 forecast when the
dashboard moves to it, in an update after the Budget (the runs keep the OBR
forecast for the Budget). Every other entry is the OBR file's, unchanged,
so run this again whenever ``obr_october_2026.json`` changes (a test fails
until the two agree). Run from the repository root:

    uv run python scripts/make_sfc_skeleton.py

Filling it: first check the Commission's tables for every series the
overlay reads, add any it publishes beyond these two to ``TO_FILL`` and run
this again. Then replace the null values with the Commission's calendar-year
growth rates, fill ``source_url`` and ``files``, and switch ``FORECAST_FILE``
in ``scottish_budget/forecast/__init__.py``.
The pre-measures outlook and the measures are then run again on it
(docs/OUTLOOK.md).
"""

import copy
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FOLDER = ROOT / "src" / "scottish_budget" / "forecast"
OBR_FILE = FOLDER / "obr_october_2026.json"
SFC_FILE = FOLDER / "sfc_december_2026.json"
OBR = "gov.economic_assumptions.yoy_growth.obr."
# Earnings and prices first, as docs/METHOD.md says. Add any other series
# the Commission publishes that the overlay reads (docs/OUTLOOK.md).
TO_FILL = (OBR + "average_earnings", OBR + "consumer_price_index")


def skeleton(obr: dict) -> dict:
    sfc = copy.deepcopy(obr)
    sfc["vintage"] = "SFC December 2026 (skeleton: not filled)"
    sfc["source"] = (
        "Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts, "
        "December 2026, for the entries marked to fill; OBR EFO October 2026 "
        "(obr_october_2026.json) for every other entry, copied unchanged"
    )
    sfc["source_url"] = None
    sfc["replaces"] = (
        "OBR EFO October 2026 (obr_october_2026.json) for the series the "
        "Scottish Fiscal Commission forecasts"
    )
    sfc["notes"] = [
        "Skeleton made from obr_october_2026.json by "
        "scripts/make_sfc_skeleton.py. The entries whose values are null are "
        "filled from the Commission's 3 December 2026 forecast before "
        "FORECAST_FILE in scottish_budget/forecast/__init__.py names this "
        "file; tests/test_forecast_files.py refuses the switch while any "
        "value is null.",
        "Before filling, check which series the Commission publishes "
        "(earnings and prices first, as docs/METHOD.md says) and add any "
        "other series the overlay reads to TO_FILL in "
        "scripts/make_sfc_skeleton.py. An entry it does not cover keeps the "
        "OBR values, and its source says so.",
        "Fill source_url and files (the SHA-256 of each workbook read), as "
        "the OBR file records its own.",
        "Switching the forecast changes every simulation, baseline and "
        "reform alike: the measures and the pre-measures outlook are run "
        "again on it (docs/OUTLOOK.md).",
    ]
    sfc["files"] = {}
    for path in TO_FILL:
        entry = sfc["parameter_changes"][path]
        entry["source"] = (
            "TO FILL: Scottish Fiscal Commission, December 2026 (calendar-"
            "year growth, as the OBR entry it replaces)"
        )
        entry["values"] = {period: None for period in entry["values"]}
    return sfc


def main() -> None:
    obr = json.loads(OBR_FILE.read_text())
    SFC_FILE.write_text(
        json.dumps(skeleton(obr), indent=2, ensure_ascii=False) + "\n"
    )
    print(f"wrote {SFC_FILE.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
