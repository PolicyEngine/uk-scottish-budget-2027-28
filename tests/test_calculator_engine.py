"""The household calculator on the pinned engine (household situations
only, no microdata). Run with ``uv run --extra model pytest -m engine``.

They check behaviour, never a figure: a household's result moves when a
registry measure changes, the calculator and the example households agree,
the taxes and benefits account for the change, and no survey data is read.
Each builds its registry from explicit amounts, so they pass before and
after G1.
"""

import dataclasses

import pytest

pytest.importorskip("policyengine_uk")
pytest.importorskip("fastapi")

pytestmark = pytest.mark.engine

from fastapi.testclient import TestClient  # noqa: E402

from scottish_budget import api, pipeline, reforms  # noqa: E402
from scottish_budget.calculator import (  # noqa: E402
    SCOTTISH_COUNCILS,
    HouseholdImpactRequest,
    Runner,
    household_impact,
)
from scottish_budget.household import presets  # noqa: E402
from scottish_budget.measure_templates import threshold_change  # noqa: E402
from scottish_budget.models import Reform  # noqa: E402
from scottish_budget.reforms import SCP, Measure  # noqa: E402

YEAR = 2027
LONE_PARENT_ON_UC = {
    "age": 30,
    "employment_income": 9_000,
    "children": [{"age": 3}],
    "tenure": "RENT_FROM_COUNCIL",
    "monthly_rent": 450,
    "council_tax_band": "A",
    "claims_universal_credit": True,
}


def scp_measure(weekly: float) -> Measure:
    """A signed-off Scottish Child Payment of ``weekly`` £ a week."""
    return Measure(
        reform=Reform(
            id="scp_test",
            name="Scottish Child Payment raised",
            parameter_changes=threshold_change(
                f"{SCP}.amount", {"2027": weekly, "2028": weekly}
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="high",
        topic="social_security",
        basis_note="",
        placeholder=False,
        publish=True,
    )


def install(monkeypatch, *measures):
    monkeypatch.setattr(reforms, "MEASURES", tuple(measures))
    monkeypatch.setattr(reforms, "_BY_ID", {m.id: m for m in measures})
    monkeypatch.setattr(pipeline, "MEASURES", tuple(measures))


def answer(household, include=()):
    return household_impact(
        HouseholdImpactRequest(
            year=YEAR, household=household, include=list(include)
        ),
        "published",
        Runner(),
    )


def test_the_result_moves_when_a_registry_measure_changes(monkeypatch):
    install(monkeypatch, scp_measure(45.00))
    first = answer(LONE_PARENT_ON_UC)
    assert [m["id"] for m in first["measures"]] == ["scp_test"]
    assert first["figures"]["change"] > 0
    # The integrator raises the amount in the registry: no other edit
    install(monkeypatch, scp_measure(55.00))
    second = answer(LONE_PARENT_ON_UC)
    assert second["figures"]["change"] > first["figures"]["change"]
    # Current law is untouched by the measure
    assert (
        second["figures"]["baseline_net_income"]
        == first["figures"]["baseline_net_income"]
    )


def test_a_household_that_does_not_claim_gets_no_child_payment(monkeypatch):
    install(monkeypatch, scp_measure(45.00))
    claims = answer(LONE_PARENT_ON_UC)
    does_not = answer({**LONE_PARENT_ON_UC, "claims_universal_credit": False})
    assert claims["figures"]["change"] > 0
    assert does_not["figures"]["change"] == 0
    paid = {row["id"] for row in claims["programmes"]}
    assert {"universal_credit", "scottish_child_payment"} <= paid
    assert "scottish_child_payment" not in {
        row["id"] for row in does_not["programmes"]
    }


def test_the_taxes_and_benefits_account_for_the_change(monkeypatch):
    # Net income is market income, plus benefits, less taxes: market
    # income is fixed, so the rows' changes add up to the change
    install(monkeypatch, scp_measure(45.00))
    result = answer({**LONE_PARENT_ON_UC, "employment_income": 21_000})
    rows = result["programmes"]
    kinds = [row["kind"] for row in rows]
    assert kinds == sorted(kinds, key=("tax", "benefit").index)
    moved = sum(
        row["change"] if row["kind"] == "benefit" else -row["change"]
        for row in rows
    )
    assert moved == pytest.approx(
        result["figures"]["change"], abs=0.01 * (len(rows) + 1)
    )


def test_the_calculator_agrees_with_the_example_households(monkeypatch):
    measure = scp_measure(45.00)
    install(monkeypatch, measure)
    preset = presets(YEAR)["couple_two_children_uc"]
    monkeypatch.setattr(
        pipeline, "presets", lambda: {"couple_two_children_uc": preset}
    )
    (row,) = pipeline.household_rows([measure])
    situation = preset["situation"]
    people = situation["people"]
    same_household = {
        "age": people["adult_1"]["age"][str(YEAR)],
        "employment_income": people["adult_1"]["employment_income"][str(YEAR)],
        "has_partner": True,
        "partner_age": people["adult_2"]["age"][str(YEAR)],
        "children": [
            {"age": people[c]["age"][str(YEAR)]}
            for c in ("child_1", "child_2")
        ],
        "tenure": "RENT_PRIVATELY",
        "monthly_rent": situation["households"]["household"]["rent"][str(YEAR)]
        / 12,
        "council_tax_band": situation["households"]["household"][
            "council_tax_band"
        ][str(YEAR)],
    }
    calculated = answer(same_household)["figures"]
    assert calculated == {k: row[k] for k in calculated}


def test_a_young_person_counts_only_in_full_time_education(template):
    at_school = answer({"children": [{"age": 17, "in_education": True}]})
    left = answer({"children": [{"age": 17, "in_education": False}]})
    assert "child_benefit" in {row["id"] for row in at_school["programmes"]}
    assert "child_benefit" not in {row["id"] for row in left["programmes"]}


def test_the_councils_are_the_engines_scottish_councils():
    from policyengine_uk.variables.household.demographic.locations import (
        LocalAuthority,
    )

    for council in SCOTTISH_COUNCILS:
        assert council in LocalAuthority.__members__, council
    assert len(SCOTTISH_COUNCILS) == 32


def test_the_service_reads_no_survey_data(monkeypatch, template):
    def refuse(*args, **kwargs):
        raise AssertionError("the calculator must not read survey data")

    import huggingface_hub
    import policyengine_uk

    from scottish_budget import engine

    for name in ("hf_hub_download", "snapshot_download"):
        monkeypatch.setattr(huggingface_hub, name, refuse, raising=False)
    monkeypatch.setattr(engine, "build_microsimulation", refuse)
    monkeypatch.setattr(engine, "fetch_certified_file", refuse)
    monkeypatch.setattr(policyengine_uk.Microsimulation, "__init__", refuse)
    for token in ("HUGGING_FACE_TOKEN", "HF_TOKEN", "HUGGINGFACE_HUB_TOKEN"):
        monkeypatch.delenv(token, raising=False)
    app = api.create_app(mode="published", runner=Runner())
    with TestClient(app) as client:
        response = client.post(
            "/api/household-impact",
            json={"year": YEAR, "household": LONE_PARENT_ON_UC},
        )
    assert response.status_code == 200, response.text
    assert response.json()["engine"]["policyengine_uk"]


def test_the_registry_measures_run_in_the_calculator():
    # Every measure the registry can run applies in the calculator: its
    # modifier or parameter changes build a household simulation
    runnable = [
        dataclasses.replace(m, placeholder=False, publish=True)
        for m in reforms.MEASURES
        if m.calculator
        and m.route in ("dashboard-param", "dashboard-structural")
        and (m.reform.parameter_changes or m.reform.is_structural())
    ]
    if not runnable:
        pytest.skip("no measure in the registry to run")
    with pytest.MonkeyPatch.context() as patch:
        install(patch, *runnable)
        result = answer(LONE_PARENT_ON_UC, include=["by_measure"])
    assert [row["id"] for row in result["by_measure"]] == [
        m.id for m in runnable
    ]
