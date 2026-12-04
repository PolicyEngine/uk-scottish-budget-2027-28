"""The household calculator's web service, without the engine: its routes,
answers and refusals, with the runs replaced by a stand-in."""

import pytest

pytest.importorskip("fastapi")

from calculator_helpers import stand_in  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from scottish_budget import api  # noqa: E402
from scottish_budget.calculator import Runner  # noqa: E402
from scottish_budget.household import FIGURES  # noqa: E402
from scottish_budget.years import BUDGET_YEAR  # noqa: E402

URL = "/api/household-impact"


@pytest.fixture
def client(registry, monkeypatch):
    monkeypatch.setenv("GIT_SHA", "a" * 40)
    app = api.create_app(mode="published", runner=Runner(run_one=stand_in))
    with TestClient(app) as test_client:
        yield test_client


def test_an_answer_has_the_figures_measures_and_engine(client):
    response = client.post(URL, json={"household": {"children": [{"age": 1}]}})
    assert response.status_code == 200
    answer = response.json()
    assert tuple(answer["figures"]) == FIGURES
    # The page checks it before it labels the rest-of-UK figures
    assert answer["rest_of_uk_basis"] == "england_rules_own_council_tax"
    assert [m["id"] for m in answer["measures"]] == [
        "starter_basic_thresholds"
    ]
    assert answer["year"] == BUDGET_YEAR
    assert answer["mode"] == "published"
    assert answer["placeholder"] is False
    assert answer["git_sha"] == "a" * 40
    # What makes up net income and the sweep come with the headline; each
    # measure's part is asked for
    assert answer["programmes"] and answer["sweep"]["points"]
    assert answer["by_measure"] is None and answer["interaction"] is None
    assert set(answer["engine"]) == {
        "policyengine",
        "policyengine_uk",
        "policyengine_core",
    }
    assert "calculate;dur=" in response.headers["server-timing"]


def test_the_split_by_measure_is_asked_for(client):
    answer = client.post(URL, json={"include": ["by_measure"]}).json()
    assert [row["id"] for row in answer["by_measure"]] == [
        "starter_basic_thresholds"
    ]
    assert answer["interaction"] == 0


@pytest.mark.parametrize(
    "body, location",
    [
        ({"household": {"age": 5}}, ["body", "household", "age"]),
        (
            {"household": {"children": [{"age": 25}]}},
            ["body", "household", "children", 0, "age"],
        ),
        ({"year": 2032}, ["body", "year"]),
        ({"household": {"pets": 2}}, ["body", "household", "pets"]),
    ],
)
def test_refusals_name_the_field(client, body, location):
    response = client.post(URL, json=body)
    assert response.status_code == 422
    assert location in [error["loc"] for error in response.json()["detail"]]


def test_a_number_that_is_not_finite_is_refused_not_a_server_error(client):
    response = client.post(
        URL,
        content='{"household": {"employment_income": NaN}}',
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422


def test_a_page_built_on_other_measures_is_answered_409(client):
    response = client.post(URL, json={"measures": ["scp_increase"]})
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["applied"] == ["starter_basic_thresholds"]
    assert detail["expected"] == ["scp_increase"]
    ok = client.post(URL, json={"measures": ["starter_basic_thresholds"]})
    assert ok.status_code == 200


def test_a_slow_calculation_is_a_504(registry):
    class Slow(Runner):
        def run_many(self, jobs, timeout=None):
            raise TimeoutError

    app = api.create_app(mode="published", runner=Slow())
    with TestClient(app) as client:
        assert client.post(URL, json={}).status_code == 504


def test_a_failed_calculation_does_not_echo_its_error(registry):
    def broken(job):
        raise RuntimeError("/home/someone/secret path")

    app = api.create_app(mode="published", runner=Runner(run_one=broken))
    with TestClient(app) as client:
        response = client.post(URL, json={})
    assert response.status_code == 500
    assert "secret" not in response.text


def test_version_names_the_commit_mode_and_measures(client):
    found = client.get("/api/version").json()
    assert found["git_sha"] == "a" * 40
    assert found["mode"] == "published"
    assert [y["year"] for y in found["years"]] == [
        2026,
        2027,
        2028,
        2029,
        2030,
        2031,
    ]
    assert [m["id"] for m in found["measures"]] == ["starter_basic_thresholds"]
    assert all(len(m["fingerprint"]) == 64 for m in found["measures"])
    assert len(found["forecast"]) == 64
    # What its rest-of-UK figures are, as each answer names them
    assert found["rest_of_uk_basis"] == "england_rules_own_council_tax"


def test_health(client):
    assert client.get("/api/health").json() == {"status": "healthy"}


def test_any_page_may_ask(client):
    response = client.options(
        URL,
        headers={
            "Origin": "https://policyengine.org",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] in (
        "*",
        "https://policyengine.org",
    )


def test_an_unknown_mode_stops_the_service_starting(monkeypatch):
    monkeypatch.setenv("CALCULATOR_MEASURES", "everything")
    with pytest.raises(ValueError):
        api.create_app(runner=Runner(run_one=stand_in))


def test_an_error_inside_a_calculation_is_a_500_without_its_text(registry):
    def broken(job):
        raise ValueError("engine internals: /home/someone/path")

    app = api.create_app(mode="published", runner=Runner(run_one=broken))
    with TestClient(app) as client:
        response = client.post(URL, json={})
    assert response.status_code == 500
    assert "internals" not in response.text


def test_the_measures_list_is_bounded_and_echoed_once(client):
    too_many = [f"m{i}" for i in range(65)]
    assert client.post(URL, json={"measures": too_many}).status_code == 422
    response = client.post(URL, json={"measures": ["scp_increase"]})
    assert response.status_code == 409
    assert response.text.count("scp_increase") == 1


@pytest.mark.parametrize(
    "household, field",
    [
        ({"has_partner": "yes"}, "has_partner"),
        ({"age": "40"}, "age"),
        ({"employment_income": True}, "employment_income"),
        ({"children": [{"age": 4.5}]}, "children"),
    ],
)
def test_answers_of_the_wrong_type_are_refused(client, household, field):
    response = client.post(URL, json={"household": household})
    assert response.status_code == 422
    locations = [error["loc"] for error in response.json()["detail"]]
    assert any(field in location for location in locations), locations


def test_whole_numbers_are_amounts(client):
    response = client.post(
        URL, json={"household": {"employment_income": 35000, "council_tax": 0}}
    )
    assert response.status_code == 200


def test_a_body_over_the_limit_is_refused_before_it_is_read(client):
    padding = " " * (api.MAX_BODY_BYTES + 1)
    response = client.post(
        URL,
        content="{}" + padding,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 413
    assert len(response.content) < 200

    # Without a Content-Length too, as the body arrives
    def chunks():
        yield b"{"
        yield b" " * (api.MAX_BODY_BYTES + 1)
        yield b"}"

    response = client.post(
        URL, content=chunks(), headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 413


def test_a_body_within_the_limit_is_answered(client):
    padding = " " * (api.MAX_BODY_BYTES - 10)
    response = client.post(
        URL,
        content="{}" + padding,
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 200


def test_a_refusal_does_not_echo_what_was_sent(client):
    name = "z" * 5_000
    response = client.post(URL, json={"household": {name: 1}})
    assert response.status_code == 422
    assert name not in response.text
    (error,) = response.json()["detail"]
    assert error["loc"][:2] == ["body", "household"]
    assert set(error) == {"loc", "msg", "type"}
    response = client.post(
        URL, json={"household": {"age": "forty-two years old"}}
    )
    assert response.status_code == 422
    assert "forty-two" not in response.text


def test_a_request_waiting_for_a_slot_is_answered_at_the_limit(
    registry, monkeypatch
):
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor

    monkeypatch.setenv("HOUSEHOLD_CONCURRENT_REQUESTS", "1")
    monkeypatch.setenv("HOUSEHOLD_CALCULATION_TIMEOUT", "0.5")
    release = threading.Event()

    def held(job):
        release.wait(5)
        return stand_in(job)

    app = api.create_app(mode="published", runner=Runner(run_one=held))
    with TestClient(app) as client, ThreadPoolExecutor(2) as pool:
        first = pool.submit(client.post, URL, json={})
        time.sleep(0.1)
        started = time.monotonic()
        second = client.post(URL, json={"household": {"age": 30}})
        waited = time.monotonic() - started
        release.set()
        assert first.result().status_code in (200, 504)
    assert second.status_code == 504
    # Answered at its limit, not once the first request let go
    assert waited < 1.0


def test_cloud_run_sends_an_instance_only_the_requests_it_runs():
    # Cloud Run's --concurrency is the service's own limit, from one
    # substitution: more would queue a burst in the warm instances instead
    # of starting new ones, fewer would leave slots unused
    import re
    from pathlib import Path

    import yaml

    root = Path(__file__).resolve().parents[1]
    build = yaml.safe_load((root / "cloudbuild.yaml").read_text())
    limit = build["substitutions"]["_CONCURRENCY"]
    assert int(limit) == api.DEFAULT_CONCURRENT_REQUESTS
    deploy = next(s for s in build["steps"] if s["id"] == "deploy-candidate")
    script = deploy["args"][-1]
    assert "--concurrency ${_CONCURRENCY}" in script
    assert f"{api.CONCURRENT_ENV}=${{_CONCURRENCY}}" in script
    # Set once, in the flags every deploy of the service uses
    assert len(re.findall(r"--concurrency\b", script)) == 1
    assert script.count("gcloud run deploy") == script.count("$$common")
