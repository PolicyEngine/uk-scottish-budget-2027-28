from pathlib import Path

import pytest
import yaml
from conftest import part_of

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github" / "workflows"


def _load(name):
    return yaml.safe_load((WORKFLOWS / name).read_text())


def _triggers(workflow):
    # PyYAML reads the key "on" as True.
    return workflow.get("on", workflow.get(True))


@pytest.mark.parametrize("name", ["ci.yml", "engine.yml"])
def test_ci_installs_from_the_lock_and_times_out(name):
    text = (WORKFLOWS / name).read_text()
    assert "uv sync --frozen" not in text
    assert "uv sync --locked" in text
    for job in _load(name)["jobs"].values():
        assert job.get("timeout-minutes"), job.get("name")


def test_the_engine_checks_run_on_main_and_on_pull_requests_that_change_them():
    triggers = _triggers(_load("engine.yml"))
    assert set(triggers) == {"pull_request", "push", "workflow_dispatch"}
    assert triggers["push"] == {"branches": ["main"]}
    paths = triggers["pull_request"]["paths"]
    for path in (
        "src/**",
        "tests/**",
        "pyproject.toml",
        "uv.lock",
        "dashboard/src/lib/*.json",
    ):
        assert path in paths
    assert "engine" not in _load("ci.yml")["jobs"]


def test_a_newer_push_never_cancels_the_engine_checks_on_main():
    """Only a pull request's runs share a group; elsewhere each run has its
    own, so no push cancels or replaces it."""
    concurrency = _load("engine.yml")["concurrency"]
    assert concurrency == {
        "group": "engine-${{ github.event.pull_request.number "
        "|| github.run_id }}",
        "cancel-in-progress": True,
    }


def test_the_engine_checks_run_in_parts_that_cover_every_test():
    job = _load("engine.yml")["jobs"]["engine"]
    shards = job["strategy"]["matrix"]["shard"]
    assert shards == list(range(1, len(shards) + 1))
    # The job's own count of parts, so adding one to the list is enough
    assert (
        "--shard ${{ matrix.shard }}/${{ strategy.job-total }}"
        in (job["steps"][-1]["run"])
    )
    for tests in (list(range(61)), list(range(2))):
        parts = [part_of(tests, f"{i}/{len(shards)}") for i in shards]
        assert sorted(sum(parts, [])) == tests


@pytest.mark.parametrize("shard", ["0/4", "5/4", "4", "a/b", ""])
def test_a_part_that_does_not_exist_is_refused(shard):
    with pytest.raises(pytest.UsageError, match="I/N"):
        part_of([1, 2, 3], shard)


def test_the_household_api_deploys_from_main_when_the_calculator_changes():
    workflow = _load("deploy-api.yml")
    triggers = _triggers(workflow)
    assert set(triggers) == {"push", "workflow_dispatch"}
    assert triggers["push"]["branches"] == ["main"]
    paths = triggers["push"]["paths"]
    # The measures, their modifiers, the forecast and the household code
    # all live in the package: a change to any of them redeploys
    for path in (
        "src/scottish_budget/**",
        "pyproject.toml",
        "uv.lock",
        "Dockerfile",
        "cloudbuild.yaml",
    ):
        assert path in paths
    # Every file the image copies from the repository redeploys it, but
    # the readme and licence, which the service never reads
    from test_image_files import _pattern, image_files

    globs = [_pattern(path) for path in paths]
    for source, _ in image_files():
        if source in ("README.md", "LICENSE"):
            continue
        assert any(glob.match(source) for glob in globs), source
    deploy = workflow["jobs"]["deploy"]
    assert "vars.API_DEPLOY_ON_PUSH == 'true'" in deploy["if"]
    for job in workflow["jobs"].values():
        assert job.get("timeout-minutes"), job.get("name")
        assert job["permissions"]["id-token"] == "write"
        # Main-only in settings a branch cannot edit (docs/HOUSEHOLD_API.md)
        assert job["environment"] == "household-api", job.get("name")
    text = (WORKFLOWS / "deploy-api.yml").read_text()
    assert "secrets." not in text  # Workload Identity Federation only
    assert "refs/heads/main" in text


def test_the_household_api_takes_traffic_only_after_its_smoke_test():
    root = WORKFLOWS.parents[1]
    build = yaml.safe_load((root / "cloudbuild.yaml").read_text())
    steps = [step["id"] for step in build["steps"]]
    for before, after in (
        ("verify-source", "build"),
        ("on-main", "build"),
        ("deploy-candidate", "smoke"),
        ("smoke", "promote"),
    ):
        assert steps.index(before) < steps.index(after)
    deploy = next(s for s in build["steps"] if s["id"] == "deploy-candidate")
    script = deploy["args"][-1]
    assert "--no-traffic" in script
    assert "CALCULATOR_MEASURES=published" in script
    rollback = yaml.safe_load((root / "cloudbuild-rollback.yaml").read_text())
    ids = [step["id"] for step in rollback["steps"]]
    assert ids.index("smoke") < ids.index("promote")
    assert build["tags"] == rollback["tags"]  # one lock for both


def test_the_household_api_image_reads_no_secret_and_no_placeholder():
    root = WORKFLOWS.parents[1]
    dockerfile = (root / "Dockerfile").read_text()
    assert "uv sync --locked --extra model --extra api" in dockerfile
    assert "CALCULATOR_MEASURES=published" in dockerfile
    assert "scottish_budget.api:app" in dockerfile
    for text in (dockerfile, (root / "cloudbuild.yaml").read_text()):
        assert "HUGGING_FACE_TOKEN" not in text
        assert "HF_TOKEN" not in text
        assert "secretEnv" not in text
