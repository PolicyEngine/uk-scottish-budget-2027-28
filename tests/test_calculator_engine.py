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

from calculator_helpers import same_household  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from scottish_budget import api, pipeline, reforms  # noqa: E402
from scottish_budget.calculator import (  # noqa: E402
    SCOTTISH_COUNCILS,
    HouseholdAnswers,
    HouseholdImpactRequest,
    Runner,
    council_tax_estimate,
    household_impact,
)
from scottish_budget.household import (  # noqa: E402
    FIGURES,
    GROUP_SIGNS,
    PROGRAMME_GROUPS,
    presets,
)
from scottish_budget.measure_templates import threshold_change  # noqa: E402
from scottish_budget.measures.council_tax_freeze import (  # noqa: E402
    council_tax_growth_change,
)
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


def test_a_young_person_in_the_home_leaves_universal_credit_to_claim(
    monkeypatch,
):
    # A lone parent with a 17-year-old at school, and with a 15-year-old:
    # both claim Universal Credit (the young person is not the claimant)
    install(monkeypatch)
    for age in (15, 17):
        result = answer({**LONE_PARENT_ON_UC, "children": [{"age": age}]})
        paid = {row["id"]: row for row in result["programmes"]}
        assert paid["universal_credit"]["baseline"] > 0, age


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


def test_the_rows_add_up_to_net_income_on_each_side(monkeypatch):
    # Income and benefits, less taxes and pension contributions: to the
    # penny, on each side and for each measure's own part
    install(monkeypatch, scp_measure(45.00), council_tax_measure(0.0))
    result = answer(
        {**LONE_PARENT_ON_UC, "employment_income": 21_000},
        include=["by_measure"],
    )
    rows = result["programmes"]
    groups = [row["group"] for row in rows]
    assert groups == sorted(groups, key=PROGRAMME_GROUPS.index)
    for side in ("baseline", "reform"):
        total = sum(GROUP_SIGNS[row["group"]] * row[side] for row in rows)
        assert round(total, 2) == result["figures"][f"{side}_net_income"]
    by_id = {row["id"]: row for row in rows}
    assert by_id["employment_income"]["baseline"] == 21_000
    # Income Tax and Universal Credit come with their parts
    parts = {child["id"] for child in by_id["universal_credit"]["children"]}
    assert parts == {
        "uc_standard_allowance",
        "uc_child_element",
        "uc_housing_costs_element",
    }
    (earnings,) = by_id["income_tax"]["children"]
    assert earnings["id"] == "earned_income_tax"
    for part in result["by_measure"]:
        moved = sum(
            GROUP_SIGNS[row["group"]] * row["change"]
            for row in part["programmes"]
        )
        assert round(moved, 2) == part["change"], part["id"]
    moved = {
        part["id"]: {row["id"] for row in part["programmes"]}
        for part in result["by_measure"]
    }
    assert "scottish_child_payment" in moved["scp_test"]
    assert "council_tax" in moved["council_tax_test"]


def test_the_sweep_passes_through_the_households_own_result(monkeypatch):
    install(monkeypatch, scp_measure(45.00))
    household = {**LONE_PARENT_ON_UC, "employment_income": 20_000}
    result = answer(household)
    sweep, figures = result["sweep"], result["figures"]
    own = sweep["own_point"]
    assert own["employment_income"] == 20_000
    for side in ("baseline", "reform"):
        assert own[side] == figures[f"{side}_net_income"]
    at = {p["employment_income"]: p for p in sweep["points"]}
    assert at[20_000]["baseline"] == own["baseline"]
    assert at[20_000]["reform"] == own["reform"]
    # A point is the household with those earnings, entered on its own
    other = answer({**household, "employment_income": 60_000})
    for side in ("baseline", "reform"):
        assert at[60_000][side] == other["figures"][f"{side}_net_income"]
        # Each point's parts add up to it, and each step's to its rate
        for point, parts in zip(
            sweep["points"], sweep["net_income_parts"][side], strict=True
        ):
            assert round(sum(parts.values()), 2) == point[side]
        for rate, parts in zip(
            sweep["marginal_rates"],
            sweep["marginal_rate_parts"][side],
            strict=True,
        ):
            assert round(sum(parts.values()), 4) == rate[side]
    # On Universal Credit the taper takes 55p of each pound after tax
    parts = sweep["marginal_rate_parts"]["own_point"]["baseline"]
    assert parts["universal_credit"] > 0.3
    assert own["baseline_marginal_rate"] == round(sum(parts.values()), 4)


@pytest.mark.parametrize(
    "example",
    [
        "pensioner_band_f",
        "single_45k",
        "lone_parent_under_one",
        "landlord_45k",
    ],
)
def test_the_calculator_agrees_with_the_example_households(
    monkeypatch, example
):
    # The same answers give the example's result, to the penny. No bill and
    # no council: the calculator estimates council tax from Scotland's
    # average Band D, as the examples pay it. (The part-time carer is the
    # exception: the form cannot fix its Carer Support Payment.)
    measure = scp_measure(45.00)
    install(monkeypatch, measure)
    preset = presets(YEAR)[example]
    monkeypatch.setattr(pipeline, "presets", lambda: {example: preset})
    rows = {row["year"]: row for row in pipeline.household_rows([measure])}
    row = rows[YEAR]
    calculated = answer(same_household(preset), include=["by_measure"])
    assert calculated["figures"] == {key: row[key] for key in FIGURES}
    for part in ("programmes", "by_measure", "interaction", "sweep"):
        assert calculated[part] == row[part], part


# A single earner whose income is too high for Council Tax Reduction
EARNER = {
    "age": 45,
    "employment_income": 48_000,
    "tenure": "OWNED_WITH_MORTGAGE",
    "council_tax_band": "D",
    "claims_universal_credit": True,
}


def council_tax_measure(cash_growth: float) -> Measure:
    """Bills grow by ``cash_growth`` in cash in 2027-28 (0 is a freeze), as
    the registry's helper writes it (measures/council_tax_freeze.py)."""
    return Measure(
        reform=Reform(
            id="council_tax_test",
            name="Council tax growth held",
            parameter_changes=council_tax_growth_change(
                "scotland", YEAR, cash_growth
            ),
        ),
        route="dashboard-structural",
        cause="data_calibration",
        likelihood="high",
        topic="council_tax",
        basis_note="",
        placeholder=False,
        publish=True,
    )


def council_tax_row(result) -> dict:
    return next(
        row for row in result["programmes"] if row["id"] == "council_tax"
    )


def test_a_freeze_keeps_this_years_bill_and_current_law_raises_it(monkeypatch):
    install(monkeypatch, council_tax_measure(0.0))
    result = answer({**EARNER, "council_tax": 1_500})
    row = council_tax_row(result)
    assert row["reform"] == pytest.approx(1_500, abs=0.01)
    assert row["baseline"] > 1_500
    # The household keeps what it no longer pays
    assert result["figures"]["change"] == pytest.approx(
        row["baseline"] - row["reform"], abs=0.02
    )


def test_a_cap_grows_this_years_bill_by_the_capped_rate(monkeypatch):
    install(monkeypatch, council_tax_measure(0.025))
    row = council_tax_row(answer({**EARNER, "council_tax": 1_500}))
    assert row["reform"] == pytest.approx(1_500 * 1.025, abs=0.01)


def test_council_tax_reduction_takes_part_of_a_freeze(monkeypatch):
    install(monkeypatch, council_tax_measure(0.0))
    full = answer({**EARNER, "council_tax": 1_500})
    reduced = answer({**LONE_PARENT_ON_UC, "council_tax": 1_500})
    assert "council_tax_benefit" in {
        row["id"] for row in reduced["programmes"]
    } or any(
        "reduction" in row["label"].lower() for row in reduced["programmes"]
    )
    assert reduced["figures"]["change"] < full["figures"]["change"]


def test_an_unknown_bill_is_the_councils_band_d_times_the_bands_ratio(
    template,
):
    from policyengine_uk.system import system

    amounts = system.parameters("2026-01-01").gov.local_authorities
    band_d = float(amounts.council_tax.band_d.amounts._children["FIFE"])
    bill_d, basis = council_tax_estimate("FIFE", "D", adults=2)
    bill_h, _ = council_tax_estimate("FIFE", "H", adults=2)
    single, _ = council_tax_estimate("FIFE", "D", adults=1)
    assert basis == "council"
    assert bill_d == pytest.approx(band_d, abs=0.01)
    assert bill_h / bill_d == pytest.approx(882 / 360, rel=1e-4)
    assert single == pytest.approx(0.75 * band_d, abs=0.01)
    assert council_tax_estimate(None, "D", adults=2)[1] == "scotland"
    # The earner lives alone: the single person discount comes off
    result = answer({**EARNER, "local_authority": "FIFE"})
    assert result["council_tax"] == {
        "year_label": "2026-27",
        "bill": pytest.approx(0.75 * band_d, abs=0.01),
        "basis": "council",
        "single_person_discount": 0.25,
        "exempt": False,
    }
    assert council_tax_row(result)["baseline"] > 0.75 * band_d
    # A home of under-18s is exempt: from any council, nothing
    assert council_tax_estimate("FIFE", "H", adults=0) == (0.0, "council")


def test_the_single_person_discount_is_the_engines():
    from policyengine_uk.system import system

    from scottish_budget.household import SINGLE_PERSON_DISCOUNT

    discounts = system.parameters(
        "2026-01-01"
    ).gov.local_authorities.council_tax.discounts
    assert float(discounts.appropriate_percentage.scotland) == pytest.approx(
        SINGLE_PERSON_DISCOUNT
    )


def test_the_band_ratios_are_the_engines():
    from policyengine_uk.system import system

    from scottish_budget.household import SCOTTISH_BAND_RATIOS

    ratios = system.parameters(
        "2026-01-01"
    ).gov.local_authorities.council_tax.band_ratios.scotland
    for band, ratio in SCOTTISH_BAND_RATIOS.items():
        assert float(getattr(ratios, band)) == pytest.approx(
            ratio, rel=1e-6
        ), band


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


def test_every_council_has_one_of_the_engines_scottish_rental_areas():
    import gzip
    from importlib.resources import files

    from policyengine_uk.variables.household.demographic.locations import (
        BRMAName,
    )

    from scottish_budget.calculator import COUNCIL_BRMA

    # Scotland's BRMAs, as the engine's own census table places them
    table = files("policyengine_uk") / (
        "parameters/gov/dwp/LHA/brma_private_rented_households.csv.gz"
    )
    with gzip.open(table, "rt") as rows:
        next(rows)
        scottish = {
            row.split(",")[1]
            for row in rows
            if row.split(",")[0] == "SCOTLAND"
        }
    assert len(scottish) == 18
    for council in SCOTTISH_COUNCILS:
        assert COUNCIL_BRMA[council] in BRMAName.__members__, council
    # All 18 used, none outside Scotland
    assert set(COUNCIL_BRMA.values()) == scottish


def _housing_element(household):
    rows = {row["id"]: row for row in answer(household)["programmes"]}
    parts = {
        part["id"]: part["baseline"]
        for part in rows["universal_credit"]["children"]
    }
    return parts["uc_housing_costs_element"]


def test_a_private_renter_gets_their_own_councils_housing_allowance():
    # Rent above every Scottish rate, so each council's own LHA caps it
    renter = {
        "age": 24,
        "employment_income": 10_000,
        "children": [{"age": 0}],
        "tenure": "RENT_PRIVATELY",
        "monthly_rent": 1_200,
        "council_tax_band": "A",
    }
    glasgow, dundee, edinburgh = (
        _housing_element(dict(renter, local_authority=council))
        for council in ("GLASGOW_CITY", "DUNDEE_CITY", "CITY_OF_EDINBURGH")
    )
    unnamed = _housing_element(renter)
    assert dundee < glasgow < edinburgh < renter["monthly_rent"] * 12
    # Without a council, policyengine-uk's default for Scotland: Lothian
    assert unnamed == edinburgh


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
    # Every simulation is built from a situation, never a dataset
    built = policyengine_uk.Simulation.__init__

    def from_a_situation(self, *args, **kwargs):
        assert not args and kwargs.get("dataset") is None, kwargs.keys()
        assert kwargs.get("situation") is not None
        return built(self, **kwargs)

    monkeypatch.setattr(
        policyengine_uk.Simulation, "__init__", from_a_situation
    )
    # And nothing goes out on the network
    import socket

    monkeypatch.setattr(socket.socket, "connect", refuse)
    monkeypatch.setattr(socket, "create_connection", refuse)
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


@pytest.mark.parametrize(
    "answers, paid",
    [
        # Bands A to D: £100 by the band alone, whatever the income
        ({"council_tax_band": "D"}, 100),
        ({**LONE_PARENT_ON_UC, "council_tax_band": "A"}, 100),
        # Bands E to H on Council Tax Reduction
        ({**LONE_PARENT_ON_UC, "council_tax_band": "E"}, 100),
        (
            {
                "age": 72,
                "employment_income": 0,
                "state_pension": 12_000,
                "tenure": "OWNED_OUTRIGHT",
                "council_tax_band": "H",
            },
            100,
        ),
        # Bands E to H that pay their bill in full: nothing
        ({"employment_income": 90_000, "council_tax_band": "E"}, 0),
        # María's review of #65: a single Band E homeowner in Stirling on
        # £17,500, whom the model gives no reduction (it leaves out the
        # one for lower incomes in Bands E to H), awarded the reduction:
        # paid, with the amount from the bill or with none given
        (
            {
                "employment_income": 17_500,
                "local_authority": "STIRLING",
                "council_tax_band": "E",
                "council_tax": 1727.31,
                "council_tax_reduction_awarded": True,
                "council_tax_reduction_award": 700.0,
            },
            100,
        ),
        (
            {
                "employment_income": 17_500,
                "local_authority": "STIRLING",
                "council_tax_band": "E",
                "council_tax": 1727.31,
                "council_tax_reduction_awarded": True,
            },
            100,
        ),
        # Entitled to the reduction, and not claiming it: nothing either
        (
            {
                **LONE_PARENT_ON_UC,
                "council_tax_band": "E",
                "claims_council_tax_reduction": False,
            },
            0,
        ),
        # Bands A to D do not go by the reduction
        (
            {
                **LONE_PARENT_ON_UC,
                "council_tax_band": "D",
                "claims_council_tax_reduction": False,
            },
            100,
        ),
    ],
)
def test_the_service_pays_the_energy_payment(answers, paid):
    """The same through the service, with the committed registry: £100 in
    2026-27 in Bands A to D, and in Bands E to H on Council Tax Reduction,
    in a row of its own. No year after has it."""
    measure = "council_tax_energy_credit"
    app = api.create_app(mode="published", runner=Runner())
    with TestClient(app) as client:
        results = {}
        for year in (2026, 2027):
            response = client.post(
                "/api/household-impact",
                json={
                    "year": year,
                    "household": answers,
                    "include": ["by_measure"],
                },
            )
            assert response.status_code == 200, response.text
            results[year] = response.json()

    result = results[2026]
    rows = {row["id"]: row for row in result["programmes"]}
    row = rows.get("household_energy_payment")
    if paid:
        assert (row["baseline"], row["reform"]) == (0, paid)
        assert row["label"] == "Household Energy Payment"
    else:
        assert row is None
    assert "energy_bills_rebate" not in rows
    assert result["figures"]["change"] == paid
    changes = {m["id"]: m["change"] for m in result["by_measure"]}
    assert changes[measure] == paid
    reduction = rows.get("council_tax_benefit", {"baseline": 0})["baseline"]
    if answers.get("claims_council_tax_reduction") is False:
        assert reduction == 0
    if answers["council_tax_band"] in "EFGH":
        assert (reduction > 0) == (paid > 0)

    result = results[2027]
    assert not any(
        row["id"] == "household_energy_payment" for row in result["programmes"]
    )
    changes = {m["id"]: m["change"] for m in result["by_measure"]}
    assert changes[measure] == 0


def test_an_award_is_the_households_reduction_in_its_net_income():
    """An award given replaces what the answers entitle the household to, so
    its net income holds it on both sides; awarded with no amount, net
    income leaves the reduction out (a penny) and the £100 is still paid."""
    answers = {
        "employment_income": 17_500,
        "local_authority": "STIRLING",
        "council_tax_band": "E",
        "council_tax": 1727.31,
    }
    runner = Runner()

    def figures(**more):
        return household_impact(
            HouseholdImpactRequest(
                year=2026, household=HouseholdAnswers(**answers, **more)
            ),
            runner=runner,
        )["figures"]

    without = figures(claims_council_tax_reduction=False)
    given = figures(
        council_tax_reduction_awarded=True, council_tax_reduction_award=700.0
    )
    blank = figures(council_tax_reduction_awarded=True)
    for side, payment in (
        ("baseline_net_income", 0),
        ("reform_net_income", 100),
    ):
        assert given[side] - without[side] == pytest.approx(
            700.0 + payment, abs=0.01
        )
        assert blank[side] - without[side] == pytest.approx(payment, abs=0.02)
