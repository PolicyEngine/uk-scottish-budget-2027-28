"""The deploy's smoke test, run against the service (stand-in runs)
through FastAPI's test client instead of the network."""

import json

import pytest

pytest.importorskip("fastapi")

from calculator_helpers import stand_in  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from scottish_budget import api, deploy_smoke, household  # noqa: E402
from scottish_budget.calculator import Runner  # noqa: E402

SHA = "b" * 40


# The fields the service took before Council Tax Reduction was asked about
# (3 December 2026)
EARLIER_FIELDS = {
    "age",
    "employment_income",
    "local_authority",
    "has_partner",
    "partner_age",
    "partner_employment_income",
    "children",
    "tenure",
    "monthly_rent",
    "council_tax_band",
    "claims_universal_credit",
    "is_carer",
    "care_hours_per_week",
    "savings_interest_income",
    "dividend_income",
    "property_income",
    "self_employment_income",
    "state_pension",
    "private_pension_income",
    "student_loan_plan",
    "energy_spending",
    "fuel_spending",
    "council_tax",
}


def test_the_smoke_household_is_one_an_older_image_takes():
    """A rollback runs main's copy of the smoke test on an older image,
    which refuses a field it does not know."""
    assert set(deploy_smoke.SMOKE_HOUSEHOLD) <= EARLIER_FIELDS


@pytest.fixture
def served(registry, monkeypatch):
    """The smoke test's requests answered by the service in process."""
    monkeypatch.setenv("GIT_SHA", SHA)
    app = api.create_app(mode="published", runner=Runner(run_one=stand_in))
    with TestClient(app) as client:

        def request(base_url, path, body=None, timeout=280.0):
            response = (
                client.get(path)
                if body is None
                else client.post(path, json=body)
            )
            return response.status_code, response.json()

        monkeypatch.setattr(deploy_smoke, "request", request)
        yield client


def expected():
    return json.loads(json.dumps(api.identity("published")))


def test_the_smoke_test_keeps_the_figures_in_step_with_the_package():
    assert deploy_smoke.FIGURES == household.FIGURES


def test_a_good_revision_passes(served):
    deploy_smoke.smoke("http://candidate", SHA, expected())


def test_the_smoke_test_asks_for_2026_27_and_the_budget_year(
    served, monkeypatch
):
    asked = []
    answer = deploy_smoke.request

    def recorded(base_url, path, body=None, timeout=280.0):
        if body and "measures" in body:
            asked.append(body["year"])
        return answer(base_url, path, body, timeout)

    monkeypatch.setattr(deploy_smoke, "request", recorded)
    deploy_smoke.smoke("http://candidate", SHA, expected())
    assert set(asked) == {2026, 2027}


def test_another_commit_fails(served):
    with pytest.raises(deploy_smoke.SmokeFailure):
        deploy_smoke.smoke("http://candidate", "c" * 40, expected())


def test_other_measures_than_the_image_fail(served):
    wanted = expected()
    wanted["measures"] = [*wanted["measures"], {"id": "scp_increase"}]
    with pytest.raises(deploy_smoke.SmokeFailure):
        deploy_smoke.smoke("http://candidate", SHA, wanted)


def test_figures_that_do_not_add_up_fail():
    answer = {
        "figures": {
            "baseline_net_income": 100.0,
            "reform_net_income": 110.0,
            "change": 12.0,
            "rest_of_uk_net_income": 100.0,
            "scotland_minus_rest_of_uk": 10.0,
        },
        "measures": [],
        "placeholder": False,
        "programmes": [],
    }
    with pytest.raises(deploy_smoke.SmokeFailure):
        deploy_smoke.check_answer(answer, [], by_measure=False)
    answer["figures"]["change"] = 10.0
    deploy_smoke.check_answer(answer, [], by_measure=False)
    answer["placeholder"] = True
    with pytest.raises(deploy_smoke.SmokeFailure):
        deploy_smoke.check_answer(answer, [], by_measure=False)


def test_a_service_in_another_mode_fails(served):
    found = expected()
    found["git_sha"] = SHA
    deploy_smoke.check_version(found, expected(), SHA)
    with pytest.raises(deploy_smoke.SmokeFailure):
        deploy_smoke.check_version(
            {**found, "mode": "placeholder"}, expected(), SHA
        )


def test_print_expectations_is_the_published_identity(served, capsys):
    deploy_smoke.main(["--print-expectations"])
    printed = json.loads(capsys.readouterr().out)
    assert printed == expected()
    assert printed["mode"] == "published"
