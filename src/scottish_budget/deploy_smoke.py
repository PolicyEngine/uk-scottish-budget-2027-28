"""The deploy's smoke test of a household API revision, before it takes
traffic (cloudbuild.yaml), as the Autumn Budget 2026 dashboard's
``deploy_smoke``.

Standard library only, so Cloud Build runs it on plain Python against the
candidate's own tagged URL. What the revision must serve comes from its
image (``--print-expectations``, run inside the image: the commit, the
engine, the mode and each measure's fingerprint, from the registry at that
commit); this module checks the live answers against it. It checks
behaviour, never a figure: the five figures add up, the measures are the
expected ones, refusals name their field.

    python -m scottish_budget.deploy_smoke --print-expectations > expected.json
    python -m scottish_budget.deploy_smoke --base-url URL \\
        --expect-git-sha SHA --expectations expected.json
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.request

# household.FIGURES, repeated so this runs without the package's
# dependencies (tests/test_deploy_smoke.py keeps them equal)
FIGURES = (
    "baseline_net_income",
    "reform_net_income",
    "change",
    "rest_of_uk_net_income",
    "scotland_minus_rest_of_uk",
)
PENNY = 0.011
# A household every measure could touch: a renting couple on Universal
# Credit with a baby and an older child, one earner. Only fields every
# revision takes: a rollback runs main's copy of this file on an older image,
# which refuses a field it does not know.
SMOKE_HOUSEHOLD = {
    "age": 24,
    "employment_income": 18_000,
    "has_partner": True,
    "partner_age": 23,
    "children": [{"age": 0}, {"age": 6}],
    "tenure": "RENT_FROM_COUNCIL",
    "monthly_rent": 550,
    "council_tax_band": "B",
    "council_tax": 1_200,
    "claims_universal_credit": True,
}


class SmokeFailure(AssertionError):
    pass


def check(condition: bool, message: str) -> None:
    if not condition:
        raise SmokeFailure(message)


def request(base_url, path, body=None, timeout=280.0):
    """``(status, parsed JSON)`` of a GET, or a POST of ``body``."""
    data = None if body is None else json.dumps(body).encode()
    req = urllib.request.Request(
        base_url.rstrip("/") + path,
        data=data,
        method="GET" if body is None else "POST",
        headers={"Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            return response.status, json.loads(response.read() or b"null")
    except urllib.error.HTTPError as error:
        try:
            payload = json.loads(error.read() or b"null")
        except ValueError:
            payload = None
        return error.code, payload


def wait_until_healthy(base_url, seconds=300.0, pause=5.0):
    """Ask /api/health until it answers (a new revision may be starting)."""
    deadline = time.monotonic() + seconds
    while True:
        try:
            status, body = request(base_url, "/api/health", timeout=30)
            if status == 200 and body == {"status": "healthy"}:
                return
        except (OSError, ValueError):
            pass
        check(time.monotonic() < deadline, "/api/health never answered")
        time.sleep(pause)


def check_version(found: dict, expected: dict, git_sha: str) -> None:
    check(
        found.get("git_sha") == git_sha,
        f"serves {found.get('git_sha')}, not {git_sha}",
    )
    check(
        found.get("mode") == "published",
        f"mode is {found.get('mode')}, not published",
    )
    for key in ("engine", "forecast", "years", "measures"):
        check(
            found.get(key) == expected.get(key),
            f"/api/version {key} differs from the image's: {found.get(key)!r}",
        )


def check_answer(answer: dict, expected_ids: list, by_measure: bool) -> None:
    figures = answer.get("figures") or {}
    check(list(figures) == list(FIGURES), f"figures are {list(figures)}")
    check(
        all(isinstance(figures[k], (int, float)) for k in FIGURES),
        "a figure is not a number",
    )
    check(
        abs(
            figures["reform_net_income"]
            - figures["baseline_net_income"]
            - figures["change"]
        )
        < PENNY,
        "change is not reform less baseline",
    )
    check(
        abs(
            figures["reform_net_income"]
            - figures["rest_of_uk_net_income"]
            - figures["scotland_minus_rest_of_uk"]
        )
        < PENNY,
        "Scotland minus rest of UK does not add up",
    )
    applied = [m["id"] for m in answer.get("measures", [])]
    check(
        applied == expected_ids, f"applied {applied}, expected {expected_ids}"
    )
    check(answer.get("placeholder") is False, "the answer is a placeholder")
    check(isinstance(answer.get("programmes"), list), "no programmes")
    if by_measure:
        rows = answer.get("by_measure")
        check(isinstance(rows, list), "no by_measure")
        check([r["id"] for r in rows] == expected_ids, "by_measure ids differ")
        total = sum(r["change"] for r in rows) + answer["interaction"]
        check(
            abs(total - figures["change"]) < PENNY * (len(rows) + 1),
            "the measures and the interaction do not add up to the change",
        )


def smoke(base_url: str, git_sha: str, expected: dict) -> None:
    wait_until_healthy(base_url)
    status, found = request(base_url, "/api/version")
    check(status == 200, f"/api/version answered {status}")
    check_version(found, expected, git_sha)
    ids = [m["id"] for m in expected["measures"]]
    # The two years the page asks for: 2026-27 and the Budget year. The same
    # measures are applied in both, in force or not.
    years = [entry["year"] for entry in expected["years"]][:2]
    for year in years:
        body = {"year": year, "household": SMOKE_HOUSEHOLD, "measures": ids}
        status, answer = request(base_url, "/api/household-impact", body)
        check(status == 200, f"{year} answered {status}: {answer}")
        check_answer(answer, ids, by_measure=False)
        status, answer = request(
            base_url,
            "/api/household-impact",
            {**body, "include": ["by_measure"]},
        )
        check(status == 200, f"{year} by_measure answered {status}: {answer}")
        check_answer(answer, ids, by_measure=True)
    status, refused = request(
        base_url,
        "/api/household-impact",
        {"year": year, "household": {"age": 5}},
    )
    check(status == 422, f"an age of 5 answered {status}")
    fields = [".".join(map(str, e.get("loc", []))) for e in refused["detail"]]
    check("body.household.age" in fields, f"the refusal names {fields}")
    status, _ = request(
        base_url,
        "/api/household-impact",
        {**body, "measures": [*ids, "not_a_measure"]},
    )
    check(status == 409, f"another page's measures answered {status}")


def print_expectations() -> None:
    """What this build should serve (run inside the image)."""
    from scottish_budget.api import identity

    print(json.dumps(identity("published"), sort_keys=True))


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--print-expectations", action="store_true")
    parser.add_argument("--base-url")
    parser.add_argument("--expect-git-sha")
    parser.add_argument("--expectations")
    args = parser.parse_args(argv)
    if args.print_expectations:
        print_expectations()
        return 0
    if not (args.base_url and args.expect_git_sha and args.expectations):
        parser.error("--base-url, --expect-git-sha and --expectations")
    with open(args.expectations) as handle:
        expected = json.load(handle)
    try:
        smoke(args.base_url, args.expect_git_sha, expected)
    except SmokeFailure as failure:
        print(f"Smoke test failed: {failure}", file=sys.stderr)
        return 1
    print(f"{args.base_url} passed the smoke test")
    return 0


if __name__ == "__main__":
    sys.exit(main())
