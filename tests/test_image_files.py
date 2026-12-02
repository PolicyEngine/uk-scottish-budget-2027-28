"""The service loads and answers from the files its image holds, and
nothing else.

The image copies a few paths (the Dockerfile's COPY lines) from the
uploaded source, which is the commit's tracked files (.gcloudignore),
less what .dockerignore leaves out. A module that reads any other file of
the repository when it is imported, or when the service answers, breaks
the deployed service while every other test passes. This copies exactly
those files into an empty folder and runs the service from there, in a
fresh process, with a stand-in for the engine's runs."""

import os
import re
import shlex
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

pytest.importorskip("fastapi")

ROOT = Path(__file__).resolve().parents[1]


def image_paths() -> list[tuple[str, str]]:
    """``(source, destination)`` as the Dockerfile writes each copy from
    the repository (not from another image), relative to /app: a file, a
    folder, or a wildcard."""
    pairs = []
    for line in (ROOT / "Dockerfile").read_text().splitlines():
        if not line.startswith("COPY "):
            continue
        words = shlex.split(line)
        if any(word.startswith("--") for word in words):
            continue
        *sources, destination = words[1:]
        for source in sources:
            pairs.append((source.rstrip("/"), destination))
    return pairs


def _pattern(text: str) -> re.Pattern:
    """A .dockerignore pattern as Docker reads it: from the context's
    root, ``*`` within one path part, ``**`` across parts."""
    text = text.strip("/")
    out, i = "", 0
    while i < len(text):
        if text.startswith("**/", i):
            out, i = out + "(?:.*/)?", i + 3
        elif text.startswith("**", i):
            out, i = out + ".*", i + 2
        elif text[i] == "*":
            out, i = out + "[^/]*", i + 1
        elif text[i] == "?":
            out, i = out + "[^/]", i + 1
        else:
            out, i = out + re.escape(text[i]), i + 1
    return re.compile(out + r"\Z")


def dockerignore_rules() -> list[tuple[bool, re.Pattern]]:
    rules = []
    for line in (ROOT / ".dockerignore").read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        keep = line.startswith("!")
        rules.append((keep, _pattern(line.removeprefix("!"))))
    return rules


def ignored(path: str, rules) -> bool:
    """Whether .dockerignore leaves ``path`` out: the last pattern that
    matches it or a folder above it decides."""
    parts = path.split("/")
    above = ["/".join(parts[:n]) for n in range(1, len(parts) + 1)]
    out = False
    for keep, pattern in rules:
        if any(pattern.match(candidate) for candidate in above):
            out = not keep
    return out


def image_files() -> list[tuple[str, Path]]:
    """``(source, destination)`` for each file the image holds from the
    repository: tracked, copied by the Dockerfile, and not left out by
    .dockerignore. A folder's files keep their place under the
    destination; a file, or each file a wildcard matches, goes into the
    destination by name when it ends with a slash."""
    tracked = subprocess.run(
        ["git", "ls-files", "-z"],
        cwd=ROOT,
        capture_output=True,
        check=True,
        text=True,
    ).stdout.split("\0")
    rules = dockerignore_rules()
    files = []
    for source, destination in image_paths():
        target = Path(destination.removeprefix("./"))
        folder = (ROOT / source).is_dir()
        wildcard = (
            _pattern(source) if any(c in source for c in "*?[") else None
        )
        for path in tracked:
            if not path or ignored(path, rules):
                continue
            if folder and path.startswith(source + "/"):
                files.append((path, target / path[len(source) + 1 :]))
            elif path == source or (wildcard and wildcard.match(path)):
                name = Path(path).name
                into = destination.endswith("/") or wildcard is not None
                files.append((path, target / name if into else target))
    return files


@pytest.fixture
def image(tmp_path):
    for source, target in image_files():
        destination = tmp_path / target
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / source, destination)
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
    copied = {target.as_posix() for _, target in image_files()}
    assert {"pyproject.toml", "uv.lock"} <= copied
    assert "src/scottish_budget/api.py" in copied
    assert "src/scottish_budget/years.json" in copied
    # Left out by dashboard/ in .dockerignore, and let back in: the shared
    # JSON the pipeline reads when it is imported (publication.py)
    assert "dashboard/src/lib/disclosureFloors.json" in copied
    assert "dashboard/src/lib/scottishCouncils.json" in copied
    assert not any(
        path.startswith("dashboard/src/components") for path in copied
    )


def test_dockerignore_is_read_as_docker_reads_it():
    rules = [
        (False, _pattern("dashboard/")),
        (True, _pattern("dashboard/src/lib/disclosureFloors.json")),
        (False, _pattern("**/__pycache__/")),
        (False, _pattern("*.pyc")),
    ]
    assert ignored("dashboard/app/page.jsx", rules)
    assert not ignored("dashboard/src/lib/disclosureFloors.json", rules)
    assert ignored(
        "src/scottish_budget/__pycache__/api.cpython-313.pyc", rules
    )
    assert ignored("top.pyc", rules)
    assert not ignored("src/scottish_budget/top.pyc", rules)  # root only
    assert not ignored("src/scottish_budget/years.json", rules)


def test_the_service_loads_and_answers_from_the_image_files(image):
    result = in_image(
        image,
        """
import os, sys
import scottish_budget
assert scottish_budget.__file__.startswith(os.environ["IMAGE_ROOT"]), scottish_budget.__file__
from fastapi.testclient import TestClient
import scottish_budget.api as api
from scottish_budget.calculator import Runner

with TestClient(api.app) as client:
    found = client.get("/api/version")
    assert found.status_code == 200, found.text
    assert found.json()["mode"] == "published"


from scottish_budget.household_examples import one_at_a_time


def stand_in(job):
    # The engine's run, replaced: the rest of a request is the service's
    together = one_at_a_time(lambda *a, **k: {"household_net_income": 20000.0})
    (out,) = together([{**job, "council_tax_bill": None}], job["year"])
    return {**out, "council_tax_bill": None}


app = api.create_app(runner=Runner(run_one=stand_in))
with TestClient(app) as client:
    answered = client.post("/api/household-impact", json={})
    assert answered.status_code == 200, answered.text
    assert answered.json()["year_label"]
from scottish_budget import deploy_smoke
deploy_smoke.main(["--print-expectations"])
""",
    )
    assert result.returncode == 0, result.stderr[-2000:]
