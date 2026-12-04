import dataclasses

import pytest
from template_registry import TEMPLATE


def pytest_addoption(parser):
    parser.addoption(
        "--shard",
        metavar="I/N",
        help="run part I of N of the selected tests (the engine checks run "
        "in parts side by side: .github/workflows/engine.yml)",
    )


def part_of(items, shard):
    """Part I of N of ``items``, for ``shard`` "I/N": every Nth from the
    Ith, so a file's slow tests spread over the parts, and each item is in
    exactly one."""
    try:
        part, parts = (int(number) for number in shard.split("/"))
    except ValueError:
        part = parts = 0
    if not 1 <= part <= parts:
        raise pytest.UsageError(f"--shard is I/N, from 1/N to N/N: {shard!r}")
    return items[part - 1 :: parts]


@pytest.hookimpl(trylast=True)  # after -m has deselected
def pytest_collection_modifyitems(config, items):
    shard = config.getoption("--shard")
    if shard:
        kept = part_of(items, shard)
        dropped = [item for item in items if item not in kept]
        config.hook.pytest_deselected(items=dropped)
        items[:] = kept


@pytest.fixture(autouse=True)
def example_details_kept_apart(monkeypatch, tmp_path):
    """No test reads or writes the example households' kept details in
    ``data_outputs/`` (``household_examples.CACHE_PATH``): each gets an
    empty folder of its own."""
    from scottish_budget import household_examples

    monkeypatch.setattr(
        household_examples,
        "CACHE_PATH",
        tmp_path / "household_examples.json",
    )


def set_phase(monkeypatch, phase, hidden_sections=()):
    """Publish the views of ``phase``, with only ``hidden_sections`` left
    out, whatever the committed setting
    (dashboard/src/lib/publishedViews.json) names."""
    from scottish_budget import published_views

    monkeypatch.setattr(
        published_views,
        "SETTING",
        {
            **published_views.SETTING,
            "published": phase,
            "hidden_sections": list(hidden_sections),
        },
    )


@pytest.fixture(autouse=True)
def every_view_published(monkeypatch):
    """Every test runs with every view and section published, so the
    population and council results' machinery keeps its tests whichever
    phase is committed."""
    set_phase(monkeypatch, "everything")


@pytest.fixture
def phase_one(monkeypatch, every_view_published):
    """The first phase's views: no population results."""
    set_phase(monkeypatch, "phase-1")


@pytest.fixture
def template(monkeypatch, tmp_path):
    """The frozen template registry in place of ``reforms.MEASURES``, in
    every module that reads it, so a test passes before and after G1.
    From G3 the real costings file exists and names live measures, so the
    default costings file is an absent one."""
    from scottish_budget import pipeline, reconcile, reforms

    absent = tmp_path / "no-costings" / "sfc_costings_2027_28.csv"
    monkeypatch.setattr(pipeline, "OFFICIAL_COSTINGS", absent)
    by_id = {m.id: m for m in TEMPLATE}
    monkeypatch.setattr(reforms, "MEASURES", TEMPLATE)
    monkeypatch.setattr(reforms, "_BY_ID", by_id)
    monkeypatch.setattr(pipeline, "MEASURES", TEMPLATE)
    monkeypatch.setattr(reconcile, "MEASURES", TEMPLATE)
    return TEMPLATE


@pytest.fixture
def registry(monkeypatch, template):
    """The frozen template as the day leaves it, with the sign-off switch
    on: the starter and basic thresholds signed off, the SCP rise computed
    but not signed, the energy payment still a placeholder; the trap row
    and the not-computable line as they were. ``registry_unsigned`` is the
    same day with the switch off, as main has it."""
    from scottish_budget import pipeline, reforms, sign_off

    monkeypatch.setattr(sign_off, "REQUIRED", True)

    states = {
        "starter_basic_thresholds": dict(placeholder=False, publish=True),
        "scp_increase": dict(placeholder=False, publish=False),
        "upper_thresholds_frozen": dict(placeholder=False, publish=False),
        "council_tax_bands_i_j": dict(placeholder=False, publish=False),
    }
    measures = tuple(
        dataclasses.replace(m, **states[m.id]) if m.id in states else m
        for m in template
    )
    monkeypatch.setattr(reforms, "MEASURES", measures)
    monkeypatch.setattr(reforms, "_BY_ID", {m.id: m for m in measures})
    monkeypatch.setattr(pipeline, "MEASURES", measures)
    return measures


@pytest.fixture
def registry_unsigned(monkeypatch, registry):
    """The same day with the sign-off switch off (main's setting): no
    measure needs ``publish=True``."""
    from scottish_budget import sign_off

    monkeypatch.setattr(sign_off, "REQUIRED", False)
    return registry
