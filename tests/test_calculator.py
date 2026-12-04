"""The household calculator without the engine: which measures it applies,
how answers become a household, what it refuses, and how the answer is put
together from the runs (``calculator.run`` replaced by a stand-in)."""

import dataclasses
import math

import pytest
from calculator_helpers import (
    EACH_MEASURE,
    SCHEDULE,
    TOGETHER,
    calculate_stand_in,
    stand_in,
)
from pydantic import ValidationError

from scottish_budget import calculator, pipeline, reforms
from scottish_budget.calculator import (
    HouseholdAnswers,
    HouseholdImpactRequest,
    MeasuresMismatch,
    Runner,
    calculator_measures,
    council_tax_spec,
    household_impact,
    household_situation,
    programme_changes,
)
from scottish_budget.household import (
    CTR_CLAIM_INPUT,
    FIGURES,
    GROUP_SIGNS,
    SCP_CLAIM_INPUT,
    UC_CLAIM_INPUT,
    estimated_council_tax,
    scotland_average_council_tax,
)
from scottish_budget.household_examples import example_rows
from scottish_budget.sweep import NET_INCOME_PARTS, SWEEP_POINTS
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS


def ids(measures):
    return [m.id for m in measures]


# --- Which measures -----------------------------------------------------


def test_published_mode_applies_only_signed_off_calculator_measures(registry):
    assert ids(calculator_measures("published")) == [
        "starter_basic_thresholds"
    ]


def test_provisional_mode_adds_computed_measures_not_yet_signed(registry):
    assert ids(calculator_measures("provisional")) == [
        "starter_basic_thresholds",
        "scp_increase",
    ]


def test_placeholder_mode_adds_placeholders_but_never_ledger_or_uncomputable(
    registry,
):
    applied = ids(calculator_measures("placeholder"))
    assert applied == [
        "starter_basic_thresholds",
        "scp_increase",
        "energy_payment_bands_a_d",
    ]
    assert "upper_thresholds_frozen" not in applied  # ledger, calculator=False
    assert "council_tax_bands_i_j" not in applied  # not computable


def test_the_measures_are_those_the_example_households_apply(registry):
    # pipeline.household_rows applies the measures combine scores (the
    # package run's, each with a computable status) that the registry
    # shows in the calculator
    for provisional, mode in ((False, "published"), (True, "provisional")):
        examples = [
            m
            for m in pipeline.package_measures(provisional)
            if m.calculator and pipeline._status(m)[0] == "provisional"
        ]
        assert calculator_measures(mode) == examples


def test_a_measure_hidden_from_the_calculator_is_not_applied(
    registry, monkeypatch
):
    hidden = tuple(
        dataclasses.replace(m, calculator=False)
        if m.id == "starter_basic_thresholds"
        else m
        for m in registry
    )
    monkeypatch.setattr(reforms, "MEASURES", hidden)
    assert calculator_measures("published") == []


def test_before_the_day_the_published_calculator_applies_nothing(template):
    assert calculator_measures("published") == []
    assert calculator_measures("provisional") == []


def test_unknown_modes_are_refused(monkeypatch):
    with pytest.raises(ValueError):
        calculator_measures("draft")
    monkeypatch.setenv(calculator.MODE_ENV, "everything")
    with pytest.raises(ValueError):
        calculator.measures_mode()
    monkeypatch.delenv(calculator.MODE_ENV)
    assert calculator.measures_mode() == "published"


# --- The household ------------------------------------------------------


def test_a_household_is_built_in_scotland_from_the_answers():
    answers = HouseholdAnswers(
        age=24,
        employment_income=18_000,
        local_authority="GLASGOW_CITY",
        has_partner=True,
        partner_age=23,
        partner_employment_income=4_000,
        children=[{"age": 0}, {"age": 17, "in_education": False}],
        tenure="RENT_FROM_COUNCIL",
        monthly_rent=550,
        council_tax_band="B",
    )
    situation = household_situation(answers, BUDGET_YEAR)
    y = str(BUDGET_YEAR)
    people = situation["people"]
    assert list(people) == ["head", "partner", "child_1", "child_2"]
    assert people["head"]["age"] == {y: 24}
    assert people["head"]["employment_income"] == {y: 18_000}
    assert people["partner"]["employment_income"] == {y: 4_000}
    assert people["child_1"] == {"age": {y: 0}}
    assert people["child_2"]["current_education"] == {y: "NOT_IN_EDUCATION"}
    assert people["child_2"]["is_claimant_or_partner"] == {y: False}
    household = situation["households"]["household"]
    assert household["region"] == {y: "SCOTLAND"}
    assert household["local_authority"] == {y: "GLASGOW_CITY"}
    assert household["council_tax_band"] == {y: "B"}
    assert household["tenure_type"] == {y: "RENT_FROM_COUNCIL"}
    assert household["rent"] == {y: 550 * 12}
    members = set(people)
    assert set(household["members"]) == members
    assert set(situation["benunits"]["benunit"]["members"]) == members


def test_rent_counts_only_for_renters_and_care_only_for_carers():
    owner = household_situation(
        HouseholdAnswers(tenure="OWNED_OUTRIGHT", monthly_rent=900),
        BUDGET_YEAR,
    )
    assert "rent" not in owner["households"]["household"]
    y = str(BUDGET_YEAR)
    assert owner["people"]["head"]["care_hours"] == {y: 0}
    carer = household_situation(
        HouseholdAnswers(is_carer=True, care_hours_per_week=40), BUDGET_YEAR
    )
    assert carer["people"]["head"]["care_hours"] == {y: 40}


def test_a_young_person_counts_as_in_education_unless_answered_no():
    y = str(BUDGET_YEAR)
    situation = household_situation(
        HouseholdAnswers(
            children=[{"age": 16}, {"age": 19, "in_education": True}]
        ),
        BUDGET_YEAR,
    )
    assert situation["people"]["child_1"]["current_education"] == {
        y: "POST_SECONDARY"
    }
    assert situation["people"]["child_2"]["current_education"] == {
        y: "POST_SECONDARY"
    }


def test_the_head_and_partner_are_the_claimant_and_partner():
    # Set for them, so a 16- to 19-year-old's False does not leave the
    # benefit unit with no claimant (the engine takes False for anyone
    # left unset once one person has a value)
    answers = HouseholdAnswers(
        has_partner=True, children=[{"age": 17}, {"age": 4}]
    )
    people = household_situation(answers, BUDGET_YEAR)["people"]
    y = str(BUDGET_YEAR)
    assert people["head"]["is_claimant_or_partner"] == {y: True}
    assert people["partner"]["is_claimant_or_partner"] == {y: True}
    assert people["child_1"]["is_claimant_or_partner"] == {y: False}
    assert "is_claimant_or_partner" not in people["child_2"]


def test_not_claiming_universal_credit_sets_take_up_off():
    y = str(BUDGET_YEAR)
    answers = HouseholdAnswers(children=[{"age": 3}])
    claims = household_situation(answers, BUDGET_YEAR)
    assert UC_CLAIM_INPUT not in claims["benunits"]["benunit"]
    no = household_situation(
        answers.model_copy(update={"claims_universal_credit": False}),
        BUDGET_YEAR,
    )
    assert no["benunits"]["benunit"][UC_CLAIM_INPUT] == {y: False}
    assert no["people"]["child_1"][SCP_CLAIM_INPUT] == {y: False}


def test_not_claiming_council_tax_reduction_sets_its_take_up_off():
    y = str(BUDGET_YEAR)
    answers = HouseholdAnswers()
    assert answers.claims_council_tax_reduction is True
    claims = household_situation(answers, BUDGET_YEAR)
    assert CTR_CLAIM_INPUT not in claims["benunits"]["benunit"]
    no = household_situation(
        answers.model_copy(update={"claims_council_tax_reduction": False}),
        BUDGET_YEAR,
    )
    unit = no["benunits"]["benunit"]
    assert unit[CTR_CLAIM_INPUT] == {y: False}
    # Universal Credit is asked apart
    assert UC_CLAIM_INPUT not in unit


@pytest.mark.parametrize(
    "household, field",
    [
        ({"age": 5}, "age"),
        ({"employment_income": -1}, "employment_income"),
        ({"employment_income": math.inf}, "employment_income"),
        ({"children": [{"age": 20}]}, "children"),
        ({"children": [{"age": 1}] * 11}, "children"),
        ({"local_authority": "MAIDSTONE"}, "local_authority"),
        ({"council_tax_band": "I"}, "council_tax_band"),
        ({"tenure": "RENT"}, "tenure"),
        ({"student_loan_plan": "PLAN_3"}, "student_loan_plan"),
        ({"care_hours_per_week": 200}, "care_hours_per_week"),
        ({"region": "LONDON"}, "region"),
        ({"council_tax": -1}, "council_tax"),
        ({"council_tax": 1_000_000}, "council_tax"),
        (
            {"claims_council_tax_reduction": "yes"},
            "claims_council_tax_reduction",
        ),
    ],
)
def test_answers_out_of_range_are_refused_naming_the_field(household, field):
    with pytest.raises(ValidationError) as refused:
        HouseholdImpactRequest(household=household)
    locations = [error["loc"] for error in refused.value.errors()]
    assert any(field in location for location in locations), locations


def test_only_the_policy_years_are_asked_about():
    # 2026-27 too: the £100 Household Energy Payment is paid in it
    assert min(POLICY_YEARS) < BUDGET_YEAR
    for year in POLICY_YEARS:
        assert HouseholdImpactRequest(year=year).year == year
    assert HouseholdImpactRequest().year == BUDGET_YEAR
    for year in (min(POLICY_YEARS) - 1, max(POLICY_YEARS) + 1):
        with pytest.raises(ValidationError):
            HouseholdImpactRequest(year=year)
    with pytest.raises(ValidationError):
        HouseholdImpactRequest(include=["sweep"])


# --- The answer, from stand-in runs -------------------------------------


def test_the_answer_has_the_examples_five_figures_and_adds_up(registry):
    answer = household_impact(
        HouseholdImpactRequest(), "provisional", Runner(run_one=stand_in)
    )
    figures = answer["figures"]
    assert tuple(figures) == FIGURES
    assert figures["change"] == round(
        figures["reform_net_income"] - figures["baseline_net_income"], 2
    )
    assert figures["scotland_minus_rest_of_uk"] == round(
        figures["reform_net_income"] - figures["rest_of_uk_net_income"], 2
    )
    assert [m["id"] for m in answer["measures"]] == [
        "starter_basic_thresholds",
        "scp_increase",
    ]
    assert answer["placeholder"] is False
    assert answer["by_measure"] is None and answer["interaction"] is None
    assert answer["year"] == BUDGET_YEAR and answer["year_label"] == "2027-28"


def test_the_headline_answer_has_the_programmes_and_the_sweep(registry):
    answer = household_impact(
        HouseholdImpactRequest(), "provisional", Runner(run_one=stand_in)
    )
    figures = answer["figures"]
    sides = {"baseline": "baseline_net_income", "reform": "reform_net_income"}
    for side, figure in sides.items():
        # Income and benefits, less taxes and pension contributions
        total = sum(
            GROUP_SIGNS[row["group"]] * row[side]
            for row in answer["programmes"]
        )
        assert round(total, 2) == figures[figure]
        assert answer["sweep"]["own_point"][side] == figures[figure]
    sweep = answer["sweep"]
    assert sweep["variable"] == "employment_income"
    assert sweep["person"] == "first_adult"
    assert sweep["own_point"]["employment_income"] == 35_000
    assert len(sweep["points"]) == SWEEP_POINTS
    assert sweep["net_income_parts"]["parts"] == list(NET_INCOME_PARTS)


def test_the_twin_is_in_the_run_with_the_measures(registry):
    answer = household_impact(
        HouseholdImpactRequest(), "provisional", Runner(run_one=stand_in)
    )
    figures = answer["figures"]
    assert figures["scotland_minus_rest_of_uk"] == -SCHEDULE
    assert figures["change"] == 2 * EACH_MEASURE + TOGETHER


def test_the_calculator_and_the_examples_agree(registry):
    # The same household through the service and as an example, from the
    # same stand-in runs: the five figures and every part of the result
    request = HouseholdImpactRequest(
        household={"children": [{"age": 2}], "council_tax": 1_500},
        include=["by_measure"],
    )
    preset = {
        "label": "The household",
        "short": "It",
        "description": "Who they are",
        "icon": "users",
        "year": request.year,
        "situation": household_situation(request.household, request.year),
        "council_tax": 1_500,
    }
    (row,) = example_rows(
        {"it": preset},
        calculator_measures("provisional"),
        calculate=calculate_stand_in,
    )
    answer = household_impact(request, "provisional", Runner(run_one=stand_in))
    assert answer["figures"] == {key: row[key] for key in FIGURES}
    for part in (
        "measures",
        "programmes",
        "by_measure",
        "interaction",
        "sweep",
    ):
        assert answer[part] == row[part], part


def test_programmes_leave_out_what_the_household_has_none_of(registry):
    answer = household_impact(
        HouseholdImpactRequest(), "provisional", Runner(run_one=stand_in)
    )
    rows = {row["id"]: row for row in answer["programmes"]}
    assert list(rows) == ["employment_income", "income_tax", "child_benefit"]
    tax = rows["income_tax"]
    assert set(tax) == {
        "id",
        "label",
        "group",
        "kind",
        "baseline",
        "reform",
        "change",
        "children",
    }
    assert tax["group"] == tax["kind"] == "tax"
    assert tax["change"] == round(tax["reform"] - tax["baseline"], 2) < 0
    # A part the household has none of is left out too
    (earnings,) = tax["children"]
    assert earnings["id"] == "earned_income_tax"
    assert set(earnings) == {"id", "label", "baseline", "reform", "change"}
    assert rows["child_benefit"]["change"] == 0


def run_of(net, **values):
    """A run's answer with one row for each of ``values``, its group first:
    ``tax_income_tax=10.0``."""
    return {
        "household_net_income": net,
        "programmes": [
            {
                "id": name.partition("_")[2],
                "label": name,
                "group": name.partition("_")[0],
                "kind": name.partition("_")[0],
                "value": value,
                "children": [],
            }
            for name, value in values.items()
        ],
    }


def total(rows, side):
    return round(sum(GROUP_SIGNS[row["group"]] * row[side] for row in rows), 2)


def test_the_rows_add_up_to_net_income_to_the_penny():
    # Each rounds down by four tenths of a penny: on their own they would
    # come to a penny less than net income
    before = run_of(30.012, income_a=10.004, income_b=10.004, benefit_c=10.004)
    after = run_of(40.014, income_a=10.004, income_b=10.004, benefit_c=20.006)
    rows = programme_changes(before, after)
    assert total(rows, "baseline") == 30.01
    assert total(rows, "reform") == 40.01
    # What the measures do not move is the same on both sides, and the
    # changes add up to the change in net income
    assert [row["change"] for row in rows] == [0, 0, 10.0]
    # A tax a penny out moves the other way
    taxed = run_of(
        89.984, income_a=100.0, tax_b=5.008, tax_c=5.008, pension_d=0.0
    )
    rows = programme_changes(taxed, taxed)
    assert [row["id"] for row in rows] == ["a", "b", "c"]
    assert total(rows, "baseline") == 89.98
    assert sum(row["change"] for row in rows) == 0


def test_a_row_only_one_side_counts_is_nothing_on_the_other():
    before = run_of(100.0, income_a=110.0, tax_b=10.0)
    after = run_of(105.0, income_a=110.0, tax_c=5.0)
    rows = {row["id"]: row for row in programme_changes(before, after)}
    assert rows["b"]["reform"] == 0 and rows["b"]["change"] == -10
    assert rows["c"]["baseline"] == 0 and rows["c"]["change"] == 5


def test_each_measure_and_the_interaction_add_up_to_the_change(registry):
    answer = household_impact(
        HouseholdImpactRequest(include=["by_measure"]),
        "provisional",
        Runner(run_one=stand_in),
    )
    rows = answer["by_measure"]
    assert [row["id"] for row in rows] == [
        "starter_basic_thresholds",
        "scp_increase",
    ]
    total = sum(row["change"] for row in rows) + answer["interaction"]
    assert total == pytest.approx(answer["figures"]["change"], abs=0.01)
    assert answer["interaction"] == TOGETHER
    # The rows each measure moves, by the measure's own change
    for row in rows:
        assert row["programmes"] == [
            {
                "id": "income_tax",
                "label": "Income Tax",
                "group": "tax",
                "change": -EACH_MEASURE,
            }
        ]


def test_one_measure_is_its_own_effect_without_another_run(registry):
    seen = []

    def counting(job):
        seen.append(job["measures"])
        return stand_in(job)

    answer = household_impact(
        HouseholdImpactRequest(include=["by_measure"]),
        "published",
        Runner(run_one=counting),
    )
    (row,) = answer["by_measure"]
    assert row["id"] == "starter_basic_thresholds"
    assert row["name"] == registry[0].reform.name
    assert row["change"] == answer["figures"]["change"]
    assert [moved["id"] for moved in row["programmes"]] == ["income_tax"]
    assert answer["interaction"] == 0
    assert seen == [[], ["starter_basic_thresholds"]]


def test_with_no_measures_the_answer_is_current_law_from_one_run(template):
    seen = []

    def counting(job):
        seen.append(job)
        return stand_in(job)

    answer = household_impact(
        HouseholdImpactRequest(include=["by_measure"]),
        "published",
        Runner(run_one=counting),
    )
    assert answer["measures"] == []
    figures = answer["figures"]
    assert figures["change"] == 0
    assert figures["reform_net_income"] == figures["baseline_net_income"]
    assert figures["scotland_minus_rest_of_uk"] == -SCHEDULE
    assert answer["by_measure"] == [] and answer["interaction"] == 0
    assert all(point["change"] == 0 for point in answer["sweep"]["points"])
    (job,) = seen
    assert job["twin"] and job["sweep"]


def test_placeholder_answers_say_so(registry):
    answer = household_impact(
        HouseholdImpactRequest(), "placeholder", Runner(run_one=stand_in)
    )
    assert answer["placeholder"] is True
    assert any(m["placeholder"] for m in answer["measures"])


def test_a_page_expecting_other_measures_is_refused(registry):
    runner = Runner(run_one=stand_in)
    request = HouseholdImpactRequest(measures=["starter_basic_thresholds"])
    assert household_impact(request, "published", runner)["measures"]
    for expected in ([], ["starter_basic_thresholds", "scp_increase"]):
        with pytest.raises(MeasuresMismatch) as refused:
            household_impact(
                HouseholdImpactRequest(measures=expected), "published", runner
            )
        assert refused.value.applied == ["starter_basic_thresholds"]
        assert refused.value.expected == sorted(expected)


def test_the_answer_is_one_run_a_side_and_one_a_measure(registry):
    jobs = []

    def recording(job):
        jobs.append(job)
        return stand_in(job)

    runner = Runner(run_one=recording)
    household_impact(HouseholdImpactRequest(), "provisional", runner)
    # Current law, and the measures with the rest-of-UK twin: each with the
    # household across earnings
    before, after = jobs
    assert before["measures"] == [] and before["sweep"]
    assert not before["twin"]
    assert after["measures"] == ["starter_basic_thresholds", "scp_increase"]
    assert after["sweep"] and after["twin"]
    assert before["situation"] == after["situation"]
    # The split asks for the two again (kept) and for each measure alone
    household_impact(
        HouseholdImpactRequest(include=["by_measure"]), "provisional", runner
    )
    alone = jobs[2:]
    assert [job["measures"] for job in alone] == [
        ["starter_basic_thresholds"],
        ["scp_increase"],
    ]
    assert not any(job.get("sweep") or job.get("twin") for job in alone)


def test_every_run_starts_from_the_bill_entered(registry):
    jobs = []

    def recording(job):
        jobs.append(job)
        return stand_in(job)

    answer = household_impact(
        HouseholdImpactRequest(
            household={"council_tax": 1_500}, include=["by_measure"]
        ),
        "provisional",
        Runner(run_one=recording),
    )
    assert all(job["council_tax"] == {"bill": 1_500} for job in jobs)
    assert len(jobs) == 4  # the two sides and one per measure
    assert answer["council_tax"] == {
        "year_label": "2026-27",
        "bill": 1_500,
        "basis": "entered",
        "single_person_discount": 0.0,
        "exempt": False,
    }


def test_an_unknown_bill_is_estimated_from_the_council_and_band(registry):
    jobs = []

    def recording(job):
        jobs.append(job)
        return stand_in(job)

    runner = Runner(run_one=recording)
    with_council = household_impact(
        HouseholdImpactRequest(
            household={"local_authority": "FIFE", "council_tax_band": "C"}
        ),
        "provisional",
        runner,
    )
    assert jobs[0]["council_tax"] == {
        "estimate": {"local_authority": "FIFE", "band": "C", "adults": 1}
    }
    # One adult: the estimate takes off the single person discount
    assert with_council["council_tax"]["single_person_discount"] == 0.25
    assert with_council["council_tax"]["basis"] == "council"
    without = household_impact(HouseholdImpactRequest(), "provisional", runner)
    assert without["council_tax"]["basis"] == "scotland"
    # A bill of 0 (an exempt household) is a bill, not an unknown
    nothing = household_impact(
        HouseholdImpactRequest(household={"council_tax": 0}),
        "provisional",
        runner,
    )
    assert nothing["council_tax"]["basis"] == "entered"
    assert nothing["council_tax"]["bill"] == 0


def test_council_tax_residents_are_the_adults_not_disregarded():
    from scottish_budget.calculator import resident_adults

    def adults(**household):
        return resident_adults(HouseholdAnswers(**household))

    assert adults() == 1
    assert adults(has_partner=True) == 2
    assert adults(has_partner=True, partner_age=17) == 1
    assert adults(age=17) == 0
    # A young adult at school or college is disregarded; one who has left
    # counts
    assert adults(children=[{"age": 18, "in_education": True}]) == 1
    assert adults(children=[{"age": 19, "in_education": False}]) == 2


@pytest.mark.parametrize(
    "household, exempt",
    [
        # Everyone under 18: exempt (Exempt Dwellings (Scotland) Order
        # 1997, Sch. 1 para 18)
        ({"age": 16}, True),
        ({"age": 17, "has_partner": True, "partner_age": 16}, True),
        ({"age": 17, "children": [{"age": 1}]}, True),
        # Under 18 or a student: exempt too (para 10)
        ({"age": 17, "children": [{"age": 18, "in_education": True}]}, True),
        # Someone who counts: a bill
        ({"age": 17, "children": [{"age": 18, "in_education": False}]}, False),
        ({"age": 18}, False),
    ],
)
def test_a_home_where_nobody_counts_is_exempt(registry, household, exempt):
    from scottish_budget.calculator import resolve_council_tax

    request = HouseholdImpactRequest(household=household)
    spec = council_tax_spec(request.household)
    assert (resolve_council_tax(spec) == 0) is exempt
    answer = household_impact(request, "provisional", Runner(run_one=stand_in))
    assert answer["council_tax"]["exempt"] is exempt
    # An entered bill is as charged, exempt or not
    entered = household_impact(
        request.model_copy(
            update={
                "household": request.household.model_copy(
                    update={"council_tax": 900.0}
                )
            }
        ),
        "provisional",
        Runner(run_one=stand_in),
    )
    assert entered["council_tax"]["exempt"] is False


def test_an_exempt_home_estimates_nothing_from_any_band_d():
    for band in "ABCDEFGH":
        assert estimated_council_tax(1_000.0, band, 0) == 0.0
        assert scotland_average_council_tax(band, 0) == 0.0
        assert estimated_council_tax(1_000.0, band, 2) > 0


def test_an_entered_bill_is_as_charged_with_no_discount_taken(registry):
    answer = household_impact(
        HouseholdImpactRequest(household={"council_tax": 1_200}),
        "provisional",
        Runner(run_one=stand_in),
    )
    assert answer["council_tax"]["single_person_discount"] == 0.0
    couple = household_impact(
        HouseholdImpactRequest(household={"has_partner": True}),
        "provisional",
        Runner(run_one=stand_in),
    )
    assert couple["council_tax"]["single_person_discount"] == 0.0


# --- The runner ---------------------------------------------------------


def test_the_runner_keeps_answers_and_runs_a_job_once():
    calls = []

    def counting(job):
        calls.append(job["n"])
        return {"household_net_income": float(job["n"])}

    runner = Runner(run_one=counting, kept=2)
    first = runner.run_many([{"n": 1}, {"n": 2}, {"n": 1}])
    assert [a["household_net_income"] for a in first] == [1.0, 2.0, 1.0]
    assert calls == [1, 2]
    runner.run_many([{"n": 2}])
    assert calls == [1, 2]
    runner.run_many([{"n": 3}])  # keeps two: 1 is dropped
    runner.run_many([{"n": 1}])
    assert calls == [1, 2, 3, 1]


def test_a_failed_run_is_not_kept():
    calls = []

    def flaky(job):
        calls.append(job)
        if len(calls) == 1:
            raise RuntimeError("engine stopped")
        return {"household_net_income": 1.0}

    runner = Runner(run_one=flaky)
    with pytest.raises(RuntimeError):
        runner.run_many([{"n": 1}])
    assert runner.run_many([{"n": 1}]) == [{"household_net_income": 1.0}]
    assert len(calls) == 2


def test_the_page_offers_the_councils_the_service_takes():
    import json
    from pathlib import Path

    page = Path(__file__).resolve().parents[1] / (
        "dashboard/src/components/household/scottishCouncils.json"
    )
    offered = [council["id"] for council in json.loads(page.read_text())]
    assert sorted(offered) == sorted(calculator.SCOTTISH_COUNCILS)


def test_a_council_sets_its_rental_area_and_no_council_leaves_the_engines():
    assert sorted(calculator.COUNCIL_BRMA) == sorted(
        calculator.SCOTTISH_COUNCILS
    )
    renter = {"tenure": "RENT_PRIVATELY", "monthly_rent": 900}
    year = str(BUDGET_YEAR)
    for council, brma in calculator.COUNCIL_BRMA.items():
        answers = HouseholdAnswers(**renter, local_authority=council)
        household = household_situation(answers, BUDGET_YEAR)["households"]
        assert household["household"]["brma"] == {year: brma}, council
    unnamed = household_situation(HouseholdAnswers(**renter), BUDGET_YEAR)
    assert "brma" not in unnamed["households"]["household"]


def test_the_time_limit_covers_all_of_a_requests_runs():
    import time
    from concurrent.futures import ThreadPoolExecutor

    class Threads(Runner):
        """Two workers as threads, so the runs can be a local stand-in."""

        def _executor(self):
            if self._pool is None:
                self._pool = ThreadPoolExecutor(max_workers=2)
            return self._pool

    def slow(job):
        time.sleep(0.3)
        return {"household_net_income": float(job["n"])}

    runner = Threads(workers=2, run_one=slow)
    started = time.monotonic()
    with pytest.raises(TimeoutError):
        runner.run_many([{"n": n} for n in range(6)], timeout=0.5)
    # Six runs on two workers take 0.9 s; the limit is for them all
    assert time.monotonic() - started < 0.8
    runner.stop()


class TwoThreads(Runner):
    """Two workers as threads, so the runs can be a local stand-in."""

    def _executor(self):
        if self._pool is None:
            from concurrent.futures import ThreadPoolExecutor

            self._pool = ThreadPoolExecutor(max_workers=self.workers)
        return self._pool


def sleeper(seconds, ran):
    import time

    def slow(job):
        ran.append(job["n"])
        time.sleep(seconds)
        return {"household_net_income": float(job["n"])}

    return slow


def test_a_request_past_its_limit_leaves_no_run_behind():
    import time

    ran = []
    runner = TwoThreads(workers=2, run_one=sleeper(0.3, ran))
    with pytest.raises(TimeoutError):
        runner.run_many([{"n": n} for n in range(6)], timeout=0.1)
    time.sleep(0.5)  # the two runs that had started finish
    # The four that had not started were cancelled
    assert sorted(ran) == [0, 1]
    # Nothing is left tracked, and the finished runs' answers are kept
    assert runner._running == {} and runner._waiting == {}
    assert runner.run_many([{"n": 0}, {"n": 1}]) == [
        {"household_net_income": 0.0},
        {"household_net_income": 1.0},
    ]
    assert sorted(ran) == [0, 1]
    runner.stop()


def test_a_run_another_request_waits_for_is_not_cancelled():
    import threading
    import time

    ran = []
    runner = TwoThreads(workers=1, run_one=sleeper(0.2, ran))
    gave_up = threading.Event()

    def impatient():
        try:
            runner.run_many([{"n": 0}, {"n": 1}], timeout=0.1)
        except TimeoutError:
            gave_up.set()

    first = threading.Thread(target=impatient)
    first.start()
    time.sleep(0.03)
    # Waits for run 1, queued behind run 0 by the first request
    assert runner.run_many([{"n": 1}]) == [{"household_net_income": 1.0}]
    first.join()
    assert gave_up.is_set()
    assert ran == [0, 1]
    assert runner._running == {} and runner._waiting == {}
    runner.stop()


def test_with_one_worker_the_limit_is_checked_before_each_run():
    ran = []
    runner = Runner(run_one=sleeper(0.2, ran))
    with pytest.raises(TimeoutError):
        runner.run_many([{"n": n} for n in range(6)], timeout=0.05)
    # The first run had started and finished; no other began
    assert ran == [0]
    assert runner._running == {} and runner._waiting == {}
    assert runner.run_many([{"n": 0}]) == [{"household_net_income": 0.0}]
    assert ran == [0]


def test_measure_ids_and_parts_are_bounded():
    with pytest.raises(ValidationError):
        HouseholdImpactRequest(measures=["x" * 65])
    with pytest.raises(ValidationError):
        HouseholdImpactRequest(include=["by_measure", "by_measure"])
    longest = max(len(m.id) for m in reforms.MEASURES)
    assert longest <= calculator.MAX_MEASURE_ID


def test_the_form_describes_every_example_but_the_carer():
    # Every input an example sets, the calculator sets alike from the
    # example's answers; the part-time carer fixes its Carer Support
    # Payment, which the form does not ask for
    from calculator_helpers import same_household

    from scottish_budget.household import presets

    for key, preset in presets().items():
        if key == "carer_part_time":
            with pytest.raises(ValueError):
                same_household(preset)
            continue
        answers = HouseholdAnswers(**same_household(preset))
        built = household_situation(answers, preset["year"])
        example = preset["situation"]
        given = example["households"]["household"]
        ours = built["households"]["household"]
        for name, value in given.items():
            if name != "members":
                assert ours[name] == value, (key, name)
        people = sorted(
            example["people"].values(),
            key=lambda p: -p["age"][str(BUDGET_YEAR)],
        )
        mine = sorted(
            built["people"].values(), key=lambda p: -p["age"][str(BUDGET_YEAR)]
        )
        for theirs, person in zip(people, mine, strict=True):
            for name, value in theirs.items():
                assert person[name] == value, (key, name)
            # What the example leaves to the engine, the calculator sets to
            # the engine's default (no income, no student loan, no care) or,
            # for the adults, to what the engine infers: they are the claimant
            # and partner (the engine tests check the figures agree)
            for name, value in person.items():
                if name == "is_claimant_or_partner" and name not in theirs:
                    assert value[str(BUDGET_YEAR)] is True, (key, name)
                elif name not in theirs:
                    assert value[str(BUDGET_YEAR)] in (0, "NONE"), (key, name)
        for name, value in ours.items():
            if name not in given and name != "members":
                # Renting privately, with no rent and no spending: the
                # engine's defaults for an example that says nothing
                assert value[str(BUDGET_YEAR)] in (0, "RENT_PRIVATELY"), (
                    key,
                    name,
                )


def test_an_award_comes_with_a_claim_and_is_above_zero():
    assert (
        HouseholdAnswers(
            council_tax_reduction_award=900.0
        ).council_tax_reduction_award
        == 900.0
    )
    with pytest.raises(ValidationError):
        HouseholdAnswers(
            council_tax_reduction_award=900.0,
            claims_council_tax_reduction=False,
        )
    with pytest.raises(ValidationError):
        HouseholdAnswers(council_tax_reduction_award=0.0)


def test_an_award_is_the_benefit_units_reduction_in_the_situation():
    situation = household_situation(
        HouseholdAnswers(council_tax_reduction_award=900.0), 2026
    )
    assert situation["benunits"]["benunit"]["council_tax_benefit"] == {
        "2026": 900.0
    }
    without = household_situation(HouseholdAnswers(), 2026)
    assert "council_tax_benefit" not in without["benunits"]["benunit"]


def test_the_page_starts_an_award_from_scotlands_average_in_each_year():
    import json

    from scottish_budget.years import POLICY_YEARS

    doc = json.loads(calculator.AVERAGE_AWARD_FILE.read_text())
    assert doc["weekly_march_2026"] == calculator.CTR_AVERAGE_WEEKLY_MARCH_2026
    assert doc["source"]["href"] == calculator.CTR_AVERAGE_SOURCE
    assert sorted(doc["by_year"]) == [str(y) for y in POLICY_YEARS]
    values = [doc["by_year"][str(y)] for y in POLICY_YEARS]
    # Grown as bills grow, from March 2026's for 52 weeks
    assert values == sorted(values)
    assert values[0] >= round(calculator.CTR_AVERAGE_WEEKLY_MARCH_2026 * 52)
