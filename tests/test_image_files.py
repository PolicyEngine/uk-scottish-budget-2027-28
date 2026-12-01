"""The service loads from the files its image holds, and nothing else.

The image copies a few paths (the Dockerfile's COPY lines); a module that
reads any other file of the repository when it is imported, or when the
service answers /api/version, breaks the deployed service while every
other test passes. This copies exactly those paths into an empty folder
and loads the service from there, in a fresh process, with no engine
run."""

import os
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

ROOT = Path(__file__).resolve().parents[1]


def image_paths() -> list[tuple[Path, Path]]:
    """``(source, destination)`` for each path the Dockerfile copies from
    the repository (not from another image), relative to /app."""
    pairs = []
    for line in (ROOT / "Dockerfile").read_text().splitlines():
        if not line.startswith("COPY "):
            continue
        words = shlex.split(line)
        if any(word.startswith("--") for word in words):
            continue
        *sources, destination = words[1:]
        for source in sources:
            path = ROOT / source.rstrip("/")
            target = Path(destination.removeprefix("./"))
            # A directory's contents go into the destination; a file goes
            # into it by name when the destination ends with a slash
            if not path.is_dir() and destination.endswith("/"):
                target = target / path.name
            pairs.append((path, target))
    return pairs


@pytest.fixture
def image(tmp_path):
    for source, target in image_paths():
        destination = tmp_path / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        if source.is_dir():
            shutil.copytree(
                source,
                destination,
                ignore=shutil.ignore_patterns("__pycache__", "*.egg-info"),
            )
        else:
            shutil.copy2(source, destination)
    return tmp_path


def in_image(image: Path, code: str) -> subprocess.CompletedProcess:
    env = {
        **os.environ,
        "PYTHONPATH": str(image / "src"),
        "HOUSEHOLD_WARM": "0",
        "IMAGE_ROOT": str(image),
    }
    return subprocess.run(
        [sys.executable, "-c", code],
        cwd=image,
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )


def test_the_image_copies_the_package_and_what_it_reads():
    copied = {target.as_posix() for _, target in image_paths()}
    assert {"pyproject.toml", "uv.lock", "src"} <= copied
    assert "dashboard/src/lib/disclosureFloors.json" in copied


def test_the_service_loads_and_answers_version_from_the_image_files(image):
    result = in_image(
        image,
        """
import os, sys
import scottish_budget
assert scottish_budget.__file__.startswith(os.environ["IMAGE_ROOT"]), scottish_budget.__file__
from fastapi.testclient import TestClient
import scottish_budget.api as api
with TestClient(api.app) as client:
    found = client.get("/api/version")
    assert found.status_code == 200, found.text
    assert found.json()["mode"] == "published"
from scottish_budget import deploy_smoke
deploy_smoke.main(["--print-expectations"])
""",
    )
    assert result.returncode == 0, result.stderr[-2000:]
