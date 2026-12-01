"""A failed deploy or rollback takes away what it left: its candidate's
tag, or a service the build itself created. Each step's script runs in
bash, with Cloud Build's substitutions, against a stand-in ``gcloud`` that
records what it is asked and answers from a scenario."""

import json
import os
import re
import subprocess
import sys
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[1]
SERVICE = "scottish-budget-api-2027"
BUILD_ID = "0123abcd-4567-89ab-cdef-0123456789ab"
TAG = "b" + BUILD_ID.replace("-", "")[:20]
IMAGE = "europe-west1-docker.pkg.dev/p/r/i@sha256:" + "a" * 64
OLD, NEW = f"{SERVICE}-00001-old", f"{SERVICE}-00002-new"

# Answers by the command asked, from the scenario in STUB_SCENARIO
STUB = """
import json, os, sys
args = sys.argv[1:]
with open(os.environ["STUB_LOG"], "a") as log:
    log.write(" ".join(args) + "\\n")
scenario = json.loads(os.environ["STUB_SCENARIO"])
if any(" ".join(args).startswith(cmd) for cmd in scenario.get("fail", [])):
    sys.exit(1)
if args[:3] == ["run", "services", "list"]:
    print(scenario.get("found", ""))
elif args[:3] == ["run", "services", "describe"]:
    print(json.dumps({
        "metadata": {"labels": scenario.get("service_labels", {})},
        "status": {"traffic": scenario.get("traffic", [])},
    }))
elif args[:3] == ["run", "revisions", "describe"]:
    print(json.dumps(scenario.get("revision", {})))
elif args[:2] == ["builds", "list"]:
    print(scenario.get("others", ""))
"""


def revision(build=BUILD_ID):
    return {
        "metadata": {"labels": {"gcb-build-id": build}},
        "status": {"imageDigest": IMAGE},
    }


def traffic(live):
    """Traffic as the service reports it: ``live`` takes it all, and the
    new revision is under this build's tag."""
    return [
        {"revisionName": live, "percent": 100},
        {"revisionName": NEW, "tag": TAG, "url": f"https://{TAG}.run.app"},
    ]


def run_step(tmp_path, config, step_id, scenario, **substitutions):
    """One step's script, run as Cloud Build would run it; its exit code
    and the gcloud commands it gave."""
    workspace = tmp_path / "workspace"
    workspace.mkdir(parents=True, exist_ok=True)
    stubs = tmp_path / "bin"
    stubs.mkdir(exist_ok=True)
    gcloud = stubs / "gcloud"
    gcloud.write_text(f"#!{sys.executable}\n{STUB}")
    gcloud.chmod(0o755)
    log = tmp_path / "gcloud.log"
    log.write_text("")
    build = yaml.safe_load((ROOT / config).read_text())
    step = next(s for s in build["steps"] if s["id"] == step_id)
    values = {
        "BUILD_ID": BUILD_ID,
        "_SERVICE": SERVICE,
        "_REGION": "europe-west1",
        "_GIT_SHA": "c" * 40,
        "_REVISION": NEW,
        "_ALLOW_CREATE": "false",
        **substitutions,
    }
    script = re.sub(
        r"\$\{([A-Z_]+)\}",
        lambda match: values.get(match.group(1), "1"),
        step["args"][-1],
    )
    script = script.replace("$$", "$").replace("/workspace", str(workspace))
    result = subprocess.run(
        ["bash", "-c", script],
        env={
            **os.environ,
            "PATH": f"{stubs}{os.pathsep}{os.environ['PATH']}",
            "STUB_LOG": str(log),
            "STUB_SCENARIO": json.dumps(scenario),
        },
        capture_output=True,
        text=True,
        timeout=60,
    )
    return result.returncode, log.read_text().splitlines(), workspace


def deploy(tmp_path, scenario, **substitutions):
    (tmp_path / "workspace").mkdir(parents=True, exist_ok=True)
    (tmp_path / "workspace" / "image_ref").write_text(IMAGE)
    return run_step(
        tmp_path,
        "cloudbuild.yaml",
        "deploy-candidate",
        scenario,
        **substitutions,
    )


def failing_checker(workspace):
    """Main's smoke checker, as a stand-in that fails at once."""
    package = workspace / "checker" / "src" / "scottish_budget"
    package.mkdir(parents=True, exist_ok=True)
    (package / "__init__.py").write_text("")
    (package / "deploy_smoke.py").write_text("raise SystemExit(1)\n")


def removed_tag(calls, tag=TAG):
    return any(
        call.startswith("run services update-traffic")
        and f"--remove-tags {tag}" in call
        for call in calls
    )


def deleted(calls):
    return any(call.startswith("run services delete") for call in calls)


def test_a_candidate_deploys_with_its_own_instance_cap(tmp_path):
    code, calls, workspace = deploy(
        tmp_path,
        {"found": SERVICE, "traffic": traffic(OLD), "revision": revision()},
    )
    assert code == 0
    (deployed,) = [c for c in calls if c.startswith("run deploy")]
    assert "--no-traffic" in deployed and "--max-instances" in deployed
    assert not removed_tag(calls) and not deleted(calls)
    assert (workspace / "candidate_revision").read_text().strip() == NEW


def test_a_candidate_that_fails_its_checks_loses_its_tag(tmp_path):
    code, calls, _ = deploy(
        tmp_path,
        {
            "found": SERVICE,
            "traffic": traffic(OLD),
            "revision": revision(build="another-build"),
        },
    )
    assert code != 0
    assert removed_tag(calls) and not deleted(calls)


def test_a_service_this_build_created_is_deleted_if_it_fails(tmp_path):
    # Its own checks
    code, calls, _ = deploy(
        tmp_path,
        {"found": "", "traffic": traffic(NEW), "revision": revision("other")},
        _ALLOW_CREATE="true",
    )
    assert code != 0 and deleted(calls)
    # Or the smoke test, after the checks pass
    code, calls, workspace = deploy(
        tmp_path / "again",
        {"found": "", "traffic": traffic(NEW), "revision": revision()},
        _ALLOW_CREATE="true",
    )
    assert code == 0 and not deleted(calls)
    assert (workspace / "created").exists()
    (workspace / "checker" / "src").mkdir(parents=True)
    (workspace / "expectations.json").write_text("")  # cannot pass
    code, calls, _ = run_step(
        tmp_path / "again", "cloudbuild.yaml", "smoke", {}
    )
    assert code != 0 and deleted(calls)


def test_a_first_deploy_that_fails_while_deploying_is_deleted(tmp_path):
    # Cloud Run made the service, then its first revision failed to start:
    # it carries this build's id, so the build deletes it
    code, calls, workspace = deploy(
        tmp_path,
        {
            "found": "",
            "fail": ["run deploy"],
            "service_labels": {"gcb-build-id": BUILD_ID},
        },
        _ALLOW_CREATE="true",
    )
    assert code != 0 and deleted(calls)
    assert not (workspace / "created").exists()


def test_a_service_this_build_did_not_make_is_never_deleted(tmp_path):
    # Made by another build
    code, calls, _ = deploy(
        tmp_path / "other",
        {
            "found": "",
            "fail": ["run deploy"],
            "service_labels": {"gcb-build-id": "another-build"},
        },
        _ALLOW_CREATE="true",
    )
    assert code != 0 and not deleted(calls)
    # No service at all
    code, calls, _ = deploy(
        tmp_path / "none",
        {"found": "", "fail": ["run deploy", "run services describe"]},
        _ALLOW_CREATE="true",
    )
    assert code != 0 and not deleted(calls)
    # An existing service whose new revision fails, whatever its labels
    code, calls, _ = deploy(
        tmp_path / "update",
        {
            "found": SERVICE,
            "traffic": traffic(OLD),
            "fail": ["run deploy"],
            "service_labels": {"gcb-build-id": BUILD_ID},
        },
    )
    assert code != 0 and not deleted(calls) and removed_tag(calls)


def test_a_missing_service_is_created_only_when_asked(tmp_path):
    code, calls, _ = deploy(tmp_path, {"found": ""})
    assert code != 0
    assert not any(c.startswith("run deploy") for c in calls)
    assert not deleted(calls) and not removed_tag(calls)


def test_a_candidate_that_fails_the_smoke_test_loses_its_tag(tmp_path):
    workspace = tmp_path / "workspace"
    (workspace / "checker" / "src").mkdir(parents=True)
    (workspace / "candidate_tag").write_text(TAG)
    (workspace / "expectations.json").write_text("")
    code, calls, _ = run_step(tmp_path, "cloudbuild.yaml", "smoke", {})
    assert code != 0
    assert removed_tag(calls) and not deleted(calls)


def test_a_candidate_not_promoted_loses_its_tag(tmp_path):
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    (workspace / "candidate_tag").write_text(TAG)
    (workspace / "candidate_revision").write_text(NEW)
    (workspace / "previous_traffic").write_text(json.dumps([[OLD, 100]]))
    # Another deploy running
    code, calls, _ = run_step(
        tmp_path, "cloudbuild.yaml", "promote", {"others": "another-build"}
    )
    assert code != 0 and removed_tag(calls)
    assert not any("--to-revisions" in c for c in calls)
    # Traffic moved by someone else during the build
    code, calls, _ = run_step(
        tmp_path,
        "cloudbuild.yaml",
        "promote",
        {"traffic": [{"revisionName": "elsewhere", "percent": 100}]},
    )
    assert code != 0 and removed_tag(calls)
    # Unchanged: promoted, and the tag goes
    code, calls, _ = run_step(
        tmp_path, "cloudbuild.yaml", "promote", {"traffic": traffic(OLD)}
    )
    assert code == 0
    assert any(f"--to-revisions {NEW}=100" in c for c in calls)
    assert removed_tag(calls)


def test_a_rollback_that_fails_takes_its_tag_away(tmp_path):
    tag = "rb" + BUILD_ID.replace("-", "")[:19]
    workspace = tmp_path / "workspace"
    failing_checker(workspace)
    (workspace / "tag").write_text(tag)
    (workspace / "tagged_url").write_text("https://" + tag + ".run.app")
    (workspace / "commit").write_text("c" * 40)
    (workspace / "expectations.json").write_text("{}")
    code, calls, _ = run_step(
        tmp_path, "cloudbuild-rollback.yaml", "smoke", {}
    )
    assert code != 0 and removed_tag(calls, tag)
    (workspace / "previous_traffic").write_text(json.dumps([[OLD, 100]]))
    code, calls, _ = run_step(
        tmp_path, "cloudbuild-rollback.yaml", "promote", {"others": "a-build"}
    )
    assert code != 0 and removed_tag(calls, tag)
    assert not any("--to-revisions" in c for c in calls)


def test_nothing_is_deployed_before_the_checker_and_expectations():
    for config, first_change in (
        ("cloudbuild.yaml", "deploy-candidate"),
        ("cloudbuild-rollback.yaml", "tag"),
    ):
        build = yaml.safe_load((ROOT / config).read_text())
        ids = [step["id"] for step in build["steps"]]
        assert ids.index("expectations") < ids.index(first_change)
        checker = "trusted-checker" if "trusted-checker" in ids else "on-main"
        assert ids.index(checker) < ids.index(first_change)
        assert not any(step.get("allowFailure") for step in build["steps"])
