"""Which views the dashboard publishes: one committed setting,
``dashboard/src/lib/publishedViews.json``, read here and by the page.

``published`` names one of its ``phases``. A phase lists the views shown.
While it leaves out Population impact, results.json is a calculator-only
file (``pipeline.combine``): every modelled measure is in the household
calculator and the example households, and nothing in the file is an
estimate for Scotland's population or rests on survey data. Hiding a tab
does not hide its data, so the file follows the setting.
"""

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SETTING_FILE = ROOT / "dashboard" / "src" / "lib" / "publishedViews.json"
# Read when asked for, so a test can set another phase.
SETTING = json.loads(SETTING_FILE.read_text(encoding="utf-8"))
POPULATION_VIEW = "dashboard"


def published_views() -> dict[str, list[str]]:
    """The views the current phase shows, with their sub-tabs."""
    return SETTING["phases"][SETTING["published"]]


def population_published() -> bool:
    """Whether the page shows results for Scotland's population."""
    return POPULATION_VIEW in published_views()


# The section of All households (``all``) with the council map.
COUNCIL_SECTION = "by-area"


def hidden_sections() -> list[str]:
    """Sections a published view leaves out (``hidden_sections``), by their
    anchor; their data is not written to results.json either."""
    return list(SETTING.get("hidden_sections", []))


def councils_published() -> bool:
    """Whether the page shows council results: All households, with its By
    area section. Only then does ``combine`` write the council table; the
    council runs are made either way (hidden from 4 December 2026, María
    Juaristi)."""
    views = published_views()
    return (
        "all" in views.get(POPULATION_VIEW, [])
        and COUNCIL_SECTION not in hidden_sections()
    )
