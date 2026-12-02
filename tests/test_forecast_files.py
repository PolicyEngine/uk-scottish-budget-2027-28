"""The forecast files: the SFC skeleton is the OBR file with the
Commission's series emptied, and the file in use has no empty value."""

import json
import sys
from pathlib import Path

from scottish_budget import forecast

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import make_sfc_skeleton  # noqa: E402


def _empty(record: dict) -> list[str]:
    empty = [key for key in ("source_url",) if not record.get(key)]
    for path, entry in record["parameter_changes"].items():
        empty += [
            f"{path} {period}"
            for period, value in entry["values"].items()
            if value is None
        ]
    return empty


def test_the_sfc_file_matches_the_obr_file_outside_the_commission_series():
    obr = json.loads(make_sfc_skeleton.OBR_FILE.read_text())
    sfc = json.loads(make_sfc_skeleton.SFC_FILE.read_text())
    assert set(sfc["parameter_changes"]) == set(obr["parameter_changes"])
    for path, entry in obr["parameter_changes"].items():
        ours = sfc["parameter_changes"][path]
        if path in make_sfc_skeleton.TO_FILL:
            assert set(ours["values"]) == set(entry["values"]), path
        else:
            assert ours == entry, (
                f"{path} differs from obr_october_2026.json: run "
                "`uv run python scripts/make_sfc_skeleton.py` (or, once the "
                "skeleton is filled, carry the change over by hand)"
            )


def test_the_skeleton_is_written_by_the_script():
    sfc = json.loads(make_sfc_skeleton.SFC_FILE.read_text())
    if _empty(sfc):  # not filled yet: exactly the script's output
        obr = json.loads(make_sfc_skeleton.OBR_FILE.read_text())
        assert sfc == make_sfc_skeleton.skeleton(obr)


def test_the_forecast_in_use_has_no_empty_value():
    assert _empty(forecast.forecast_record()) == [], (
        "fill the forecast file before FORECAST_FILE names it"
    )
