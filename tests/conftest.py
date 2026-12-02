import dataclasses

import pytest
from template_registry import TEMPLATE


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
