"""The Budget-day runs on Modal (``scottish-budget modal-run``).

Modal is never contacted and need not be installed: ``fake_modal`` stands in
for it. Every partial is invented: no figure and no survey data.
"""

import contextlib
import hashlib
import importlib
import importlib.util
import json
import os
import pickle
import re
import shutil
import subprocess
import sys
import threading
import time
import tomllib
import traceback
from pathlib import Path

import fake_modal
import pytest

import scottish_budget
from scottish_budget import (
    cli,
    councils,
    dataset_cache,
    engine,
    fingerprint,
    modal_runner,
    national,
    partials,
    pipeline,
)
from scottish_budget import modal_limits as limits
from scottish_budget.data_build import DATA_BUILD, LOCAL_AREA
from scottish_budget.modal_limits import COUNCILS, NATIONAL, PACKAGE
from scottish_budget.modal_runner import ModalRunError, Run, RunFailed
from scottish_budget.publication import COUNCILS as COUNCIL_LIST
from scottish_budget.years import POLICY_YEARS

ROOT = Path(__file__).resolve().parents[1]
VERSIONS = {
    "policyengine": DATA_BUILD.policyengine,
    "policyengine-uk": DATA_BUILD.engine,
    "policyengine-core": DATA_BUILD.core,
}
NATIONAL_DATA = {
    "runtime_dataset": DATA_BUILD.id,
    "runtime_dataset_sha256": DATA_BUILD.sha256,
    "label": DATA_BUILD.label,
}
COUNCIL_DATA = {
    "runtime_dataset": LOCAL_AREA.id,
    "runtime_dataset_revision": LOCAL_AREA.revision,
    "runtime_dataset_sha256": LOCAL_AREA.sha256,
}
# The registry fixture's two computable measures.
SIGNED, UNSIGNED = "starter_basic_thresholds", "scp_increase"


def invented(run: Run, **changes) -> bytes:
    """What ``run``'s container sends back: an invented partial that combine
    would accept, but for ``changes``."""
    partial = {
        "measure_id": run.id,
        "invented": True,
        "versions": VERSIONS,
        "provenance": COUNCIL_DATA if run.kind == COUNCILS else NATIONAL_DATA,
        "fingerprint": run.fingerprint,
    }
    if run.kind == PACKAGE:
        partial["provisional"] = run.argument
        partial |= {"measures": [], "winners_losers": [], "poverty": []}
    elif run.kind == COUNCILS:
        partial["council_impact"] = []
    else:
        partial |= {"budgetary_impact": [], "decile_impact": []}
    return (json.dumps({**partial, **changes}, indent=2) + "\n").encode()


def answers_for(runs) -> dict:
    """Each run's answer, by kind and argument."""
    return {
        (run.kind, run.argument): [(run.path, invented(run))] for run in runs
    }


def session_of(answers: dict, opened: list | None = None):
    """A stand-in for ``modal_session``: an answer is what a container sends
    back, an exception it raised, or a function that gives either."""

    def remote(kind, arguments):
        for argument in arguments:
            answer = answers[kind, argument]
            yield answer() if callable(answer) else answer

    @contextlib.contextmanager
    def session(files, say):
        if opened is not None:
            opened.append(list(files))
        yield remote

    return session


@pytest.fixture
def runs(registry):
    """Both computable measures nationally and by council, and the package."""
    return modal_runner.plan(
        [SIGNED, UNSIGNED], [SIGNED, UNSIGNED], "provisional"
    )


@pytest.fixture
def send(tmp_path):
    """``run_on_modal`` into ``out``, with what it said."""

    def send(runs, answers, session=None):
        said = []
        report = modal_runner.run_on_modal(
            runs, tmp_path / "out", said.append, session or session_of(answers)
        )
        return report, said

    send.out = tmp_path / "out"
    return send


# Kept, empty, in a folder of partials: not partials (``partials``).
LOCK_FILES = {partials.WRITE_LOCK, partials.LAUNCH_LOCK}


def files_under(folder: Path) -> list[str]:
    return sorted(
        p.relative_to(folder).as_posix()
        for p in folder.rglob("*")
        if p.is_file() and p.name not in LOCK_FILES
    )


# --- The plan --------------------------------------------------------------


def test_the_plan_names_each_run_and_its_partial(registry):
    runs = modal_runner.plan(
        [UNSIGNED, SIGNED, UNSIGNED], [SIGNED], "provisional"
    )
    assert [(run.name, run.path, run.argument) for run in runs] == [
        (f"national {UNSIGNED}", f"{UNSIGNED}.json", UNSIGNED),
        (f"national {SIGNED}", f"{SIGNED}.json", SIGNED),
        ("package provisional", "package.json", True),
        (f"councils {SIGNED}", f"councils/{SIGNED}.json", SIGNED),
    ]
    assert not any(run.refusal for run in runs)
    # What combine wants each partial made from.
    by_id = {m.id: m for m in registry}
    assert runs[0].fingerprint == pipeline.partial_fingerprint(by_id[UNSIGNED])
    assert runs[2].fingerprint == pipeline.package_fingerprint(
        [by_id[SIGNED], by_id[UNSIGNED]]
    )


def test_the_final_package_is_the_signed_measures(registry):
    [run] = modal_runner.plan(package="final")
    assert (run.name, run.argument) == ("package final", False)
    assert list(run.fingerprint["measures"]) == [SIGNED]


def test_what_a_local_run_refuses_is_refused_for_that_id_only(registry, send):
    """A placeholder, a trap row and a not-computable measure: reported as
    failed and never sent; the others go."""
    refused = [
        "energy_payment_bands_a_d",
        "upper_thresholds_frozen",
        "council_tax_bands_i_j",
    ]
    runs = modal_runner.plan([*refused, SIGNED], refused[:1])
    opened = []
    sent = [run for run in runs if run.refusal is None]
    assert [run.id for run in sent] == [SIGNED]
    report, said = send(runs, {}, session_of(answers_for(sent), opened))
    assert [run.id for run in report.written] == [SIGNED]
    assert [run.name for run in report.failed] == [
        *(f"national {i}" for i in refused),
        f"councils {refused[0]}",
    ]
    for run, error in report.failed.items():
        assert error.startswith(f"CombineError: {run.id} cannot be run: ")
    # Only the national run went, so only the national file was read.
    assert opened == [["national file"]]


def test_a_package_of_nothing_is_refused_without_a_session(template, send):
    runs = modal_runner.plan(package="final")
    opened = []
    report, _ = send(runs, {}, session_of({}, opened))
    assert report.failed == {
        runs[0]: "CombineError: No measure to run as a package."
    }
    assert opened == []


def test_an_id_that_is_not_a_file_name_is_refused(registry):
    for bad in ("../a", "a/b", "a.b", "", "/a"):
        with pytest.raises(ModalRunError, match="cannot name a file"):
            modal_runner.plan([bad])


def test_a_command_waits_only_for_the_files_its_runs_read(runs):
    files = modal_runner.files_read
    assert files(runs) == ["national file", "local-area file"]
    assert files(r for r in runs if r.kind != COUNCILS) == ["national file"]
    assert files(r for r in runs if r.kind == COUNCILS) == ["local-area file"]
    assert files([]) == []


# --- What is sent and what is written --------------------------------------


def test_every_partial_is_written_byte_for_byte(runs, send):
    answers = answers_for(runs)
    report, said = send(runs, answers)
    assert report.failed == {} and set(report.written) == set(runs)
    for run in runs:
        [(path, data)] = answers[run.kind, run.argument]
        assert (send.out / path).read_bytes() == data
    # Those files and no other, no temporary one either.
    assert files_under(send.out) == sorted(run.path for run in runs)
    assert f"national {SIGNED}: written {SIGNED}.json" in said


def test_results_are_their_runs_in_whatever_order_they_come(runs, send):
    """The first run's container is the last to finish: it holds back no
    other, and each result is still its own run's."""
    answers = answers_for(runs)
    others_written = threading.Event()
    first = runs[0]
    slow = answers[first.kind, first.argument]

    def last():
        assert others_written.wait(timeout=10)
        return slow

    answers[first.kind, first.argument] = last
    written = []

    # The councils are written as a set, once every council run is in.
    alone = [run for run in runs if run.kind != COUNCILS]

    def say(line):
        if ": written " in line:
            written.append(line)
        if len(written) == len(alone) - 1:
            others_written.set()

    report = modal_runner.run_on_modal(
        runs, send.out, say, session_of(answers)
    )
    assert report.failed == {} and len(report.written) == len(runs)
    first_lines = [line for line in written if not line.startswith("councils")]
    assert first_lines[-1].startswith(f"{first.name}: written")
    assert all(line.startswith("councils") for line in written[len(alone) :])
    for run in runs:
        [(path, data)] = answers_for(runs)[run.kind, run.argument]
        assert (send.out / path).read_bytes() == data


def test_the_runs_are_sent_side_by_side(runs, send):
    """No run waits for another: each container answers only once every run
    has been sent."""
    together = threading.Barrier(len(runs), timeout=10)
    answers = {
        key: (lambda answer=answer: (together.wait(), answer)[1])
        for key, answer in answers_for(runs).items()
    }
    report, _ = send(runs, answers)
    assert report.failed == {} and len(report.written) == len(runs)


def test_another_runs_result_is_refused(runs, send):
    """Two runs' results the wrong way round: neither is written."""
    answers = answers_for(runs)
    a, b = (NATIONAL, SIGNED), (NATIONAL, UNSIGNED)
    answers[a], answers[b] = answers[b], answers[a]
    report, _ = send(runs, answers)
    assert {run.id: error for run, error in report.failed.items()} == {
        SIGNED: f"ModalRunError: sent back '{UNSIGNED}.json' in place of "
        f"{SIGNED}.json",
        UNSIGNED: f"ModalRunError: sent back '{SIGNED}.json' in place of "
        f"{UNSIGNED}.json",
    }
    assert files_under(send.out) == sorted(
        run.path for run in runs if run.kind != NATIONAL
    )


@pytest.mark.parametrize(
    "path",
    [
        "../scp_increase.json",
        "councils/../scp_increase.json",
        "./scp_increase.json",
        "/tmp/scp_increase.json",
        "councils/scp_increase.json",
        "scp_increase.json/",
        "scp_increase.json.bak",
        "scp_increase",
        "package.json",
        "results.json",
        "",
        None,
        3,
    ],
)
def test_only_the_runs_own_path_is_accepted(path, registry, send, tmp_path):
    [run] = modal_runner.plan([UNSIGNED])
    report, _ = send([run], {(NATIONAL, UNSIGNED): [(path, invented(run))]})
    assert report.written == {}
    assert "in place of scp_increase.json" in report.failed[run]
    assert files_under(tmp_path) == []


@pytest.mark.parametrize(
    "returned, why",
    [
        (None, "exactly one partial"),
        ([], "exactly one partial"),
        ("scp_increase.json", "exactly one partial"),
        ([("scp_increase.json", b"{}", b"{}")], "exactly one partial"),
        ([("scp_increase.json", "{}")], "without a partial"),
        ([("scp_increase.json", None)], "without a partial"),
        ([("scp_increase.json", b"")], "without a partial"),
        ([("scp_increase.json", b"not json")], "without a partial"),
        ([("scp_increase.json", b"[1]")], "without a partial"),
        ([("scp_increase.json", b"\xff\xfe\xff")], "without a partial"),
        ([("scp_increase.json", b"{}")], "another run's partial"),
    ],
)
def test_what_is_not_a_partial_is_refused(returned, why, registry, send):
    [run] = modal_runner.plan([UNSIGNED])
    report, _ = send([run], {(NATIONAL, UNSIGNED): returned})
    assert why in report.failed[run]
    assert not send.out.exists()


def test_two_files_from_one_run_are_refused(registry, send):
    [run] = modal_runner.plan([UNSIGNED])
    mine = (run.path, invented(run))
    extra = ("package.json", invented(run))
    report, _ = send([run], {(NATIONAL, UNSIGNED): [mine, extra]})
    assert "exactly one partial" in report.failed[run]
    assert not send.out.exists()


@pytest.mark.parametrize(
    "kind, changes, why",
    [
        (NATIONAL, {"measure_id": SIGNED}, "another run's partial"),
        (NATIONAL, {"fingerprint": {"measure": "x"}}, "combine would refuse"),
        (NATIONAL, {"fingerprint": None}, "combine would refuse"),
        (
            NATIONAL,
            {"versions": {**VERSIONS, "policyengine-uk": "2.174.1"}},
            "policyengine-uk 2.174.1 (build wants",
        ),
        (NATIONAL, {"versions": None}, "not on build"),
        (NATIONAL, {"provenance": COUNCIL_DATA}, "not on build"),
        (NATIONAL, {"provenance": {}}, "not on build"),
        (COUNCILS, {"provenance": NATIONAL_DATA}, "local-area build"),
        (COUNCILS, {"versions": {}}, "local-area build"),
        (COUNCILS, {"fingerprint": {}}, "combine would refuse"),
        (COUNCILS, {"measure_id": "package"}, "another run's partial"),
        (PACKAGE, {"provisional": False}, "the other mode"),
        (PACKAGE, {"provisional": None}, "the other mode"),
        (PACKAGE, {"fingerprint": {"measures": {}}}, "combine would refuse"),
        (PACKAGE, {"provenance": COUNCIL_DATA}, "not on build"),
    ],
)
def test_what_combine_would_refuse_is_never_written(
    kind, changes, why, runs, send
):
    """Made from other code, on another engine or dataset, or as another run:
    the partial that is already here stays, and is not replaced by it."""
    run = next(r for r in runs if r.kind == kind and r.id != SIGNED)
    here = send.out / run.path
    here.parent.mkdir(parents=True)
    here.write_bytes(b"as it was")
    answers = answers_for(runs)
    answers[kind, run.argument] = [(run.path, invented(run, **changes))]
    report, _ = send(runs, answers)
    # A council set with a refused result is not written at all.
    set_lost = [r for r in runs if r.kind == COUNCILS and r != run]
    lost = set_lost if kind == COUNCILS else []
    assert set(report.failed) == {run, *lost}
    assert why in report.failed[run]
    assert all("part of a set" in report.failed[r] for r in lost)
    assert here.read_bytes() == b"as it was"
    assert set(report.written) == set(runs) - {run, *lost}


def test_one_failed_run_leaves_the_others_written(runs, send):
    """A container that raised comes back as its exception, in its place."""
    answers = answers_for(runs)
    answers[NATIONAL, SIGNED] = RunFailed("CombineError: an invented refusal")
    answers[COUNCILS, UNSIGNED] = TimeoutError("over its 2700 s")
    report, said = send(runs, answers)
    failed = {run.name: error for run, error in report.failed.items()}
    assert failed == {
        f"national {SIGNED}": "CombineError: an invented refusal",
        f"councils {UNSIGNED}": "TimeoutError: over its # s",
        # The council set is whole or not written at all.
        f"councils {SIGNED}": (
            "ModalRunError: came back whole, but another council run of this "
            "command failed, so no council partial is written (combine "
            "refuses part of a set): run the councils again together"
        ),
    }
    assert files_under(send.out) == sorted(
        [f"{UNSIGNED}.json", "package.json"]
    )
    assert (
        f"national {SIGNED}: FAILED CombineError: an invented refusal" in said
    )


def test_a_run_modal_sends_no_result_for_is_reported(runs, send):
    """No result, two results, or the connection lost on the way: that run's
    failure, and no other's."""

    def remote(kind, arguments):
        [argument] = arguments
        if (kind, argument) == (NATIONAL, SIGNED):
            return []
        if (kind, argument) == (NATIONAL, UNSIGNED):
            return [answers[kind, argument]] * 2
        if (kind, argument) == (COUNCILS, SIGNED):
            raise ConnectionError("reset by peer")
        return [answers[kind, argument]]

    answers = answers_for(runs)
    session = contextlib.contextmanager(lambda files, say: iter([remote]))
    report, _ = send(runs, {}, session)
    assert {run.name: error for run, error in report.failed.items()} == {
        f"national {SIGNED}": (
            "ModalRunError: Modal did not send back one result"
        ),
        f"national {UNSIGNED}": (
            "ModalRunError: Modal did not send back one result"
        ),
        f"councils {SIGNED}": "ConnectionError: reset by peer",
        # The council set is whole or not written at all.
        f"councils {UNSIGNED}": (
            "ModalRunError: came back whole, but another council run of this "
            "command failed, so no council partial is written (combine "
            "refuses part of a set): run the councils again together"
        ),
    }
    assert files_under(send.out) == sorted(["package.json"])


def test_an_app_that_never_starts_fails_every_run(runs, send):
    @contextlib.contextmanager
    def session(files, say):
        raise ModalRunError(modal_runner.SECRET_MISSING)
        yield

    report, _ = send(runs, {}, session)
    assert set(report.failed) == set(runs) and report.written == {}
    for error in report.failed.values():
        assert "pe-uk-private-hf-read-token" in error
    assert not send.out.exists()


def test_stopping_the_command_keeps_what_was_written(runs, send):
    """Modal's app.run() swallows a Ctrl-C, so the block can end early with
    no error: every run still has its place in the report."""
    release = threading.Event()
    answers = answers_for(runs)
    first = runs[0]
    for run in runs[1:]:
        answers[run.kind, run.argument] = lambda: release.wait(10)
    inner = session_of(answers)

    @contextlib.contextmanager
    def session(files, say):
        try:
            with inner(files, say) as remote:
                yield remote
        except KeyboardInterrupt:
            pass

    def say(line):
        if line.startswith(f"{first.name}: written"):
            raise KeyboardInterrupt

    report = modal_runner.run_on_modal(runs, send.out, say, session)
    release.set()
    assert list(report.written) == [first]
    assert files_under(send.out) == [first.path]
    assert list(report.failed) == runs[1:]
    for error in report.failed.values():
        assert error == (
            "ModalRunError: the Modal app stopped before its result came back"
        )


def test_an_app_that_stops_badly_after_the_last_result_costs_nothing(
    runs, send
):
    @contextlib.contextmanager
    def session(files, say):
        with session_of(answers_for(runs))(files, say) as remote:
            yield remote
        raise ConnectionError("lost while stopping")

    report, said = send(runs, {}, session)
    assert report.failed == {} and set(report.written) == set(runs)
    assert "note: Modal: ConnectionError: lost while stopping" in said


def test_a_run_that_changes_nobody_is_flagged_as_generate_flags_it(
    registry, send
):
    runs = modal_runner.plan([SIGNED, UNSIGNED])
    answers = answers_for(runs)
    flat = {str(year): False for year in POLICY_YEARS}
    answers[NATIONAL, SIGNED] = [
        (runs[0].path, invented(runs[0], any_change=flat))
    ]
    _, said = send(runs, answers)
    assert [line for line in said if "changes_nobody" in line] == [
        f"national {SIGNED}: written {SIGNED}.json (changes_nobody: check its "
        "values, G1)"
    ]


# --- Writing ---------------------------------------------------------------


def test_a_partial_appears_whole_or_not_at_all(tmp_path, monkeypatch):
    """The bytes go to a file beside it that combine does not read, which
    then takes its place in one step."""
    target = tmp_path / "councils" / "a.json"
    steps = []
    real = os.replace

    def replace(source, destination):
        steps.append((Path(source), Path(destination)))
        assert Path(source).read_bytes() == b"new"
        assert pipeline.read_partials(Path(source).parent) == {}
        real(source, destination)

    monkeypatch.setattr(os, "replace", replace)
    modal_runner.write_partial(target, b"new")
    [(source, destination)] = steps
    assert destination == target and source.parent == target.parent
    assert files_under(tmp_path) == ["councils/a.json"]
    assert target.read_bytes() == b"new"


def test_a_write_that_fails_leaves_the_old_partial_and_no_other_file(
    runs, send, monkeypatch
):
    here = send.out / f"{UNSIGNED}.json"
    here.parent.mkdir(parents=True)
    here.write_bytes(b"as it was")
    real = os.replace

    def replace(source, destination):
        if Path(destination) == here:
            raise OSError(28, "No space left on device", str(source))
        real(source, destination)

    monkeypatch.setattr(os, "replace", replace)
    report, _ = send(runs, answers_for(runs))
    [(run, error)] = report.failed.items()
    assert run.path == here.name and error.startswith("OSError: ")
    assert here.read_bytes() == b"as it was"
    assert files_under(send.out) == sorted(run.path for run in runs)


# --- Checks before anything is sent ----------------------------------------


@pytest.fixture
def repository(tmp_path):
    """A small git repository with the folders the containers get."""
    root = tmp_path / "repository"
    for name in (
        "pyproject.toml",
        "uv.lock",
        "README.md",
        "LICENSE",
        "Makefile",
        ".gitignore",
        "src/scottish_budget/engine.py",
        "data_inputs/expected.csv",
        "dashboard/src/lib/floors.json",
        "dashboard/src/lib/deeper/other.json",
        "dashboard/src/lib/page.js",
        "dashboard/public/data/results.json",
        "docs/RUNBOOK.md",
    ):
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(f"{name}\n")
    (root / ".gitignore").write_text("*.h5\n__pycache__/\ndata_outputs/\n")

    def git(*args):
        subprocess.run(
            [
                "git",
                "-C",
                str(root),
                *("-c", "user.name=Test"),
                *("-c", "user.email=test@example.org"),
                *("-c", "commit.gpgsign=false"),
                *("-c", "core.hooksPath=/dev/null"),
                *args,
            ],
            check=True,
            capture_output=True,
        )

    git("init", "--quiet")
    git("add", "--all")
    git("commit", "--quiet", "--message", "Invented")
    return root, git


def test_a_clean_tree_is_named_by_its_commit(repository):
    root, _ = repository
    head = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "HEAD"],
        capture_output=True,
        text=True,
        check=True,
    ).stdout.strip()
    assert modal_runner.check_tree(root) == head
    # Ignored files and files elsewhere never reach a container.
    (root / "src" / "microcosm.h5").write_bytes(b"")
    (root / "data_outputs").mkdir()
    (root / "data_outputs" / "a.json").write_text("{}")
    (root / "notes.txt").write_text("a note")
    (root / ".claude").mkdir()
    (root / ".claude" / "settings.json").write_text("{}")
    assert modal_runner.check_tree(root) == head


@pytest.mark.parametrize(
    "dirty",
    [
        "src/scottish_budget/engine.py",  # changed
        "dashboard/public/data/results.json",  # changed, not sent
        "Makefile",  # changed, not sent
        "src/scottish_budget/measures/new.py",  # never added
        "data_inputs/official/costings.csv",  # never added
        "dashboard/src/lib/new.json",  # never added
    ],
)
def test_a_dirty_tree_is_refused(dirty, repository):
    root, git = repository
    path = root / dirty
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("changed\n")
    with pytest.raises(ModalRunError, match="dirty") as caught:
        modal_runner.check_tree(root)
    assert dirty in str(caught.value)
    # Staging is not committing.
    git("add", "--all")
    with pytest.raises(ModalRunError, match="dirty"):
        modal_runner.check_tree(root)
    git("commit", "--quiet", "--message", "Now in the commit")
    modal_runner.check_tree(root)


def test_a_deleted_or_renamed_file_is_dirty(repository):
    root, git = repository
    git("mv", "docs/RUNBOOK.md", "docs/OTHER.md")
    (root / "LICENSE").unlink()
    assert modal_runner.dirty_paths(root) == [
        "LICENSE",
        "docs/OTHER.md",
        "docs/RUNBOOK.md",
    ]


def test_a_folder_without_git_is_refused(tmp_path):
    with pytest.raises(ModalRunError, match="git cannot read"):
        modal_runner.check_tree(tmp_path)


def test_a_dirty_tree_sends_nothing(
    runs, repository, monkeypatch, tmp_path, capsys
):
    root, _ = repository
    (root / "Makefile").write_text("changed\n")
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    opened = []
    with pytest.raises(ModalRunError, match="dirty"):
        modal_runner.modal_run(
            runs, tmp_path / "out", session=session_of({}, opened), root=root
        )
    with pytest.raises(ModalRunError, match="dirty"):
        modal_runner.prime(session=session_of({}, opened), root=root)
    assert opened == [] and not (tmp_path / "out").exists()


def test_the_containers_get_the_tracked_files_and_nothing_else(repository):
    root, _ = repository
    (root / "src" / "microcosm.h5").write_bytes(b"")
    (root / "src" / "scottish_budget" / "__pycache__").mkdir()
    (root / "src/scottish_budget/__pycache__/engine.pyc").write_bytes(b"")
    assert sorted(modal_runner.image_files(root)) == [
        "LICENSE",
        "README.md",
        "dashboard/src/lib/floors.json",
        "data_inputs/expected.csv",
        "pyproject.toml",
        "src/scottish_budget/engine.py",
        "uv.lock",
    ]


def test_without_modal_the_error_says_how_to_start_the_command(monkeypatch):
    monkeypatch.setitem(sys.modules, "modal", None)
    with pytest.raises(ModalRunError) as caught:
        modal_runner.import_modal()
    assert (
        "`uv run --extra model --with modal==1.6.2 python -m scottish_budget.cli "
        "modal-run ...`" in str(caught.value)
    )


def test_modal_is_imported_only_when_a_command_needs_it():
    code = (
        "import sys\n"
        "sys.modules['modal'] = None  # importing it would fail\n"
        "import scottish_budget.cli, scottish_budget.modal_runner\n"
        "from scottish_budget import cli\n"
        "sys.exit(cli.main(['modal-run', '--measures', 'no_such_measure']))\n"
    )
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 2, result.stderr
    assert result.stderr == "error: no measure 'no_such_measure'\n"


def test_modal_is_the_launchers_dependency_only():
    lock = tomllib.loads((ROOT / "uv.lock").read_text())
    assert "modal" not in {package["name"] for package in lock["package"]}
    assert "modal" not in (ROOT / "pyproject.toml").read_text()


@pytest.mark.parametrize(
    "path",
    [
        "Makefile",
        "docs/RUNBOOK.md",
        "scripts/modal_smoke.py",
        "src/scottish_budget/modal_app.py",
        "src/scottish_budget/modal_runner.py",
    ],
)
def test_every_command_names_the_version_the_app_was_checked_against(path):
    named = re.findall(r"modal==([\d.]+\d)", (ROOT / path).read_text())
    assert named and set(named) == {limits.MODAL_VERSION}


# --- Errors, as they are printed and logged --------------------------------


def test_an_unexpected_errors_numbers_are_masked():
    line = modal_runner.error_line
    assert line(KeyError(1234567)) == "KeyError: #"
    assert line(ValueError("shapes (11,111) and 22,2.5e-07 differ")) == (
        "ValueError: shapes (#) and #e-# differ"
    )
    assert line(KeyError("gov.scotland.rates[2].threshold")) == (
        "KeyError: 'gov.scotland.rates[#].threshold'"
    )
    assert line(RuntimeError()) == "RuntimeError"
    assert line(RuntimeError("two\nlines")) == "RuntimeError: two lines"
    assert len(line(RuntimeError("x" * 5000))) < 500
    # A local directory is never in a line that is pasted into a PR.
    here = f"{Path.home()}/secret and {engine.ROOT}/src"
    assert line(RuntimeError(here)) == (
        "RuntimeError: ~/secret and <repository>/src"
    )


def test_the_pipelines_own_errors_stand_as_they_are():
    for error in (
        pipeline.CombineError("a cannot be run: G1 not finished (2027-28)."),
        engine.EngineMismatch("installed policyengine-uk is 2.174.1"),
        engine.DatasetMismatch("has SHA-256 ab12, not the cd34"),
        councils.CouncilError("Councils not in the list: ['S12000033']."),
        dataset_cache.DatasetCacheError("the national file (ae116bc3)"),
        ModalRunError("sent back 'a1.json'"),
    ):
        name = type(error).__name__
        assert modal_runner.error_line(error) == f"{name}: {error}"
    sent = pickle.loads(pickle.dumps(RunFailed("KeyError: #")))
    assert modal_runner.error_line(sent) == "KeyError: #"


# --- The command -----------------------------------------------------------


@pytest.fixture
def command(runs, send, monkeypatch, repository):
    """``modal_run`` on a clean tree, with modal there to import."""
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    root, _ = repository

    def run(answers, sent=runs):
        return modal_runner.modal_run(
            sent, send.out, print, session_of(answers), root
        )

    return run


def test_a_whole_success_exits_0_and_leaves_a_record(command, runs, capsys):
    assert command(answers_for(runs)) == 0
    out, err = capsys.readouterr()
    record = json.loads(out.splitlines()[-1])["modal_runs"]
    assert len(record["commit"]) == 40
    assert sorted(record["written"]) == sorted(
        Path(run.path).name for run in runs
    )
    assert record["failed"] == [] and err == ""


def test_a_failure_exits_1_and_lists_the_ids_errors_and_how_to_rerun(
    command, runs, capsys
):
    answers = answers_for(runs)
    answers[NATIONAL, UNSIGNED] = RunFailed("KeyError: 'gov.no_such_path'")
    answers[COUNCILS, SIGNED] = MemoryError("killed at 34359738368 bytes")
    answers[PACKAGE, True] = RunFailed("CombineError: an invented refusal")
    assert command(answers) == 1
    out, err = capsys.readouterr()
    assert sorted(err.splitlines()[:-1]) == sorted(
        [
            f"error: councils {SIGNED}: MemoryError: killed at # bytes",
            f"error: councils {UNSIGNED}: ModalRunError: came back whole, "
            "but another council run of this command failed, so no council "
            "partial is written (combine refuses part of a set): run the "
            "councils again together",
            f"error: national {UNSIGNED}: KeyError: 'gov.no_such_path'",
            "error: package provisional: CombineError: an invented refusal",
        ]
    )
    assert err.splitlines()[-1].endswith(
        "uv run --extra model --with modal==1.6.2 python -m scottish_budget.cli modal-run "
        f"--measures {UNSIGNED} --councils {SIGNED} {UNSIGNED} "
        "--package provisional"
    )
    record = json.loads(out.splitlines()[-1])["modal_runs"]
    assert sorted(record["failed"]) == sorted(
        [
            f"national {UNSIGNED}",
            f"councils {SIGNED}",
            f"councils {UNSIGNED}",
            "package provisional",
        ]
    )
    # The council set is not written, so neither is UNSIGNED's, which came back.
    assert record["written"] == [f"{SIGNED}.json"]


def test_only_ids_file_names_and_statuses_are_printed(command, runs, capsys):
    """Nothing a partial holds is ever printed: each invented partial carries
    a marker value, and the output has none of them."""
    marker = 918273645
    answers = {
        (run.kind, run.argument): [(run.path, invented(run, value=marker))]
        for run in runs
    }
    answers[NATIONAL, SIGNED] = [
        (f"{SIGNED}.json", invented(runs[0], fingerprint={}, value=marker))
    ]
    assert command(answers) == 1
    out, err = capsys.readouterr()
    assert str(marker) not in out + err
    assert "invented" not in out + err


def test_the_dry_run_plans_and_checks_and_sends_nothing(
    runs, repository, send, monkeypatch, capsys
):
    root, _ = repository
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setattr(
        modal_runner, "modal_session", lambda *a, **k: pytest.fail("contacted")
    )
    fake_modal.EVENTS.clear()
    assert modal_runner.dry_run(runs, send.out, root=root) == 0
    out, err = capsys.readouterr()
    for run in runs:
        assert f"  {run.name}: {Path(run.path).name}" in out
    assert f"package.json (of {SIGNED}, {UNSIGNED})" in out
    assert limits.APP_NAME in out and limits.DATASET_VOLUME in out
    assert "national file, local-area file" in out
    assert (
        "2 CPU, 32 GiB (16 GiB for a council run), 45 minutes at most, no "
        "retries, at most 16 at once (at most 432 GiB of memory)" in out
    )
    assert "check: git tree clean at " in out
    assert "check: modal 1.6.2 importable" in out
    assert out.splitlines()[-1] == "Dry run: nothing was sent."
    assert err == "" and fake_modal.EVENTS == []
    assert not send.out.exists()


def test_the_dry_run_lists_every_problem(
    registry, repository, monkeypatch, tmp_path, capsys
):
    root, _ = repository
    (root / "Makefile").write_text("changed\n")
    monkeypatch.setitem(sys.modules, "modal", None)
    runs = modal_runner.plan(["energy_payment_bands_a_d", SIGNED])
    assert modal_runner.dry_run(runs, tmp_path, root=root) == 1
    out, err = capsys.readouterr()
    assert "  national energy_payment_bands_a_d: REFUSED, " in out
    assert "nothing was sent" in out
    assert [line.split(":")[0] for line in err.splitlines()] == ["error"] * 3
    assert "still a placeholder" in err
    assert "Commit first: Makefile" in err
    assert "uv run --extra model --with modal==1.6.2" in err


def test_priming_fills_the_cache_with_both_files_and_runs_nothing(
    repository, monkeypatch
):
    root, _ = repository
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    opened = []
    assert modal_runner.prime(print, session_of({}, opened), root) == 0
    assert opened == [["national file", "local-area file"]]

    @contextlib.contextmanager
    def session(files, say):
        raise RunFailed("DatasetMaterializationError: rejected credentials")
        yield

    with pytest.raises(ModalRunError, match="not filled.*rejected"):
        modal_runner.prime(print, session, root)


# --- cli.py and the Makefile -----------------------------------------------


@pytest.fixture
def asked(monkeypatch, registry):
    """What ``modal-run`` asks of the runner."""
    calls = []

    def record(name, code=0):
        def call(*args, **options):
            calls.append((name, args, options))
            return code

        monkeypatch.setattr(modal_runner, name, call)

    for name in ("modal_run", "dry_run", "prime"):
        record(name)
    return calls


def _asked(calls):
    [(name, (runs, out_dir, *_), _)] = calls
    return name, [run.name for run in runs], out_dir


def test_modal_run_sends_the_measures_councils_and_package(asked):
    argv = ["modal-run", "--measures", SIGNED, UNSIGNED, "--councils"]
    assert cli.main([*argv, "--package", "final"]) == 0
    assert _asked(asked) == (
        "modal_run",
        [
            f"national {SIGNED}",
            f"national {UNSIGNED}",
            "package final",
            f"councils {SIGNED}",
            f"councils {UNSIGNED}",
        ],
        pipeline.PARTIAL_DIR,
    )


def test_modal_run_can_send_the_councils_or_the_package_alone(asked, tmp_path):
    out = ["--partial-dir", str(tmp_path)]
    assert cli.main(["modal-run", "--councils", UNSIGNED, *out]) == 0
    assert _asked(asked) == ("modal_run", [f"councils {UNSIGNED}"], tmp_path)
    asked.clear()
    assert cli.main(["modal-run", "--package", "provisional"]) == 0
    assert _asked(asked)[1] == ["package provisional"]


def test_modal_run_dry_run_and_prime(asked):
    assert cli.main(["modal-run", "--measures", SIGNED, "--dry-run"]) == 0
    assert _asked(asked)[:2] == ("dry_run", [f"national {SIGNED}"])
    asked.clear()
    assert cli.main(["modal-run", "--prime"]) == 0
    assert [name for name, *_ in asked] == ["prime"]
    asked.clear()
    assert cli.main(["modal-run", "--prime", "--dry-run"]) == 0
    [(name, _, options)] = asked
    assert name == "dry_run"
    assert options["files"] == ("national file", "local-area file")


@pytest.mark.parametrize(
    "argv",
    [
        [],
        ["--dry-run"],
        ["--councils"],
        ["--councils", "--package", "final"],
        ["--prime", "--measures", SIGNED],
        ["--prime", "--package", "final"],
        ["--prime", "--councils"],
    ],
)
def test_modal_run_says_what_to_give(argv, asked, capsys):
    assert cli.main(["modal-run", *argv]) == 2
    assert "Give --measures ID" in capsys.readouterr().err
    assert asked == []


def test_modal_run_refuses_unknown_measures_before_anything(asked, capsys):
    argv = ["modal-run", "--measures", SIGNED, "one", "--councils", "two"]
    assert cli.main(argv) == 2
    assert capsys.readouterr().err.splitlines() == [
        "error: no measure 'one'",
        "error: no measure 'two'",
    ]
    assert asked == []


def test_modal_run_reports_a_refusal_on_one_line(
    registry, monkeypatch, capsys
):
    def refuse(*args, **options):
        raise ModalRunError("The git tree is dirty.")

    monkeypatch.setattr(modal_runner, "modal_run", refuse)
    assert cli.main(["modal-run", "--measures", SIGNED]) == 1
    assert capsys.readouterr().err == "error: The git tree is dirty.\n"


@pytest.mark.skipif(shutil.which("make") is None, reason="needs make")
@pytest.mark.parametrize(
    "variables, arguments",
    [
        (["IDS=a b"], "--measures a b"),
        (["IDS=a b", "COUNCILS=1"], "--measures a b --councils"),
        (["PACKAGE=final"], "--package final"),
        (
            ["IDS=a", "COUNCILS=1", "PACKAGE=provisional", "DRY_RUN=1"],
            "--measures a --councils --package provisional --dry-run",
        ),
    ],
)
def test_make_modal_runs(variables, arguments):
    result = subprocess.run(
        ["make", "--dry-run", "modal-runs", *variables],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    words = result.stdout.split()
    assert " ".join(words) == f"{modal_runner.COMMAND} {arguments}"


# --- The app, defined on the stand-in --------------------------------------


@pytest.fixture
def app(monkeypatch, tmp_path):
    """``modal_app`` imported on the stand-in, its Volume a temporary folder
    and the dataset's place a folder that is not the repository's."""
    cache = tmp_path / "cache"
    cache.mkdir()
    monkeypatch.setattr(limits, "CACHE_MOUNT", str(cache))
    monkeypatch.setitem(sys.modules, "modal", fake_modal)
    monkeypatch.setattr(fake_modal, "LOCAL", True)
    fake_modal.EVENTS.clear()
    real_seed = dataset_cache.seed
    monkeypatch.setattr(
        dataset_cache,
        "seed",
        lambda pinned, cache: real_seed(pinned, cache, tmp_path / "app"),
    )
    sys.modules.pop("scottish_budget.modal_app", None)
    yield importlib.import_module("scottish_budget.modal_app")
    sys.modules.pop("scottish_budget.modal_app", None)
    vars(scottish_budget).pop("modal_app", None)
    cache.chmod(0o755)


@pytest.fixture
def engine_stubs(monkeypatch):
    """The three engine runs, invented: a partial's tables as ``combine``
    reads them, and no simulation."""

    def rows(measure_id):
        return {
            "measure_id": measure_id,
            "budgetary_impact": [
                {
                    "year": year,
                    "label": "invented",
                    "value_bn": -0.1,
                    "survey_households": "30+",
                }
                for year in POLICY_YEARS
            ],
            "decile_impact": [],
            "winners_losers": [],
            "poverty": [],
            "any_change": {str(year): True for year in POLICY_YEARS},
            "provenance": dict(NATIONAL_DATA),
        }

    def cells(measure_id):
        return {
            "measure_id": measure_id,
            "council_impact": [
                {
                    "measure_id": measure_id,
                    "year": year,
                    "council_code": code,
                    "council_name": name,
                    "avg_change_gbp": 1.0,
                    "pct_change": 0.1,
                    "survey_households": "30+",
                }
                for year in POLICY_YEARS
                for code, name in COUNCIL_LIST
            ],
            "provenance": dict(COUNCIL_DATA),
        }

    monkeypatch.setattr(national, "run_measure", lambda m, data: rows(m.id))
    monkeypatch.setattr(
        national,
        "run_package",
        lambda ms, data: {
            **rows("package"),
            "measures": [m.id for m in ms],
        },
    )
    monkeypatch.setattr(councils, "run_council_measure", lambda m: cells(m.id))
    monkeypatch.setattr(pipeline, "installed_versions", lambda: dict(VERSIONS))


@pytest.fixture
def pinned_here(monkeypatch):
    """The cache filled with invented bytes under the pins' names, whatever
    they hash to, so a run finds its dataset."""
    copied = []

    def seed(pinned, cache):
        copied.append(pinned.name)

    monkeypatch.setattr(dataset_cache, "seed", seed)
    monkeypatch.setattr(
        dataset_cache,
        "ensure_cached",
        lambda files, cache: {f.name: "reused" for f in files},
    )
    return copied


def test_the_guards_of_a_run(app):
    """2 CPU, 32 GiB (16 for a council run), 45 minutes, no retries, at most
    16 containers over the three functions, and one run to a container."""
    runs = {
        name: app.app.functions[name].options
        for name in ("run_measure", "run_councils", "run_package")
    }
    assert {name: o["memory"] for name, o in runs.items()} == {
        "run_measure": 32 * 1024,
        "run_councils": 16 * 1024,
        "run_package": 32 * 1024,
    }
    # 10 + 1 containers of 32 GiB, 5 of 16: the ceiling the dry run prints.
    assert limits.PEAK_MEMORY_GIB == 11 * 32 + 5 * 16
    for options in runs.values():
        assert options["cpu"] == 2.0
        assert options["timeout"] == 45 * 60
        assert options["retries"] == 0
        assert options["single_use_containers"] is True
        assert "secrets" not in options
        assert "min_containers" not in options
        [(mount, volume)] = options["volumes"].items()
        assert volume.name == "scottish-budget-2027-28-dataset-cache"
        # The Volume is a dataset cache: a run cannot write to it.
        assert volume.read_only is True
    assert sum(o["max_containers"] for o in runs.values()) == 16
    assert limits.MAX_CONTAINERS == 16
    # Nothing is served, and nothing but the runs and the cache is defined.
    assert set(app.app.functions) == {*runs, "prime_dataset"}
    assert app.app.include_source is False
    # Modal groups an app's cost by its tags.
    assert app.app.tags == {"project": "scottish-budget-2027-28"}
    assert app.smoke_app.tags == app.app.tags


def test_only_the_container_that_fills_the_cache_has_the_token(app):
    options = app.app.functions["prime_dataset"].options
    [secret] = options["secrets"]
    assert secret.name == "pe-uk-private-hf-read-token"
    assert secret.required_keys == ["HUGGING_FACE_TOKEN"]
    # One for each pinned file: a slow one never holds back the other.
    assert options["max_containers"] == 2 and options["retries"] == 0
    assert options["single_use_containers"] is True
    [volume] = options["volumes"].values()
    assert volume.read_only is False
    with_secrets = [
        function.raw.__name__
        for modal_app in (app.app, app.smoke_app)
        for function in modal_app.functions.values()
        if "secrets" in function.options
    ]
    assert with_secrets == ["prime_dataset"]


def test_the_image_is_the_locks_and_the_commits_files(app):
    steps = [name for name, _, _ in app.IMAGE.steps]
    assert steps[:3] == ["debian_slim", "uv_sync", "run_commands"]
    # Only local files after that: the built layers do not change with them.
    assert set(steps[3:]) == {"add_local_file", "add_local_dir"}
    by_name = {
        name: (args, options) for name, args, options in app.IMAGE.steps
    }
    python = (ROOT / ".python-version").read_text().strip()
    assert by_name["debian_slim"][1] == {"python_version": python}
    assert by_name["uv_sync"] == (
        (str(ROOT),),
        {
            "frozen": True,
            "extras": ["model"],
            "extra_options": f"--python={python}",
            "uv_version": "0.13.0",
        },
    )
    assert by_name["run_commands"][0] == (app.FOLDERS, app.ON_PATH)
    dockerfile = (ROOT / "Dockerfile").read_text()
    assert f"astral-sh/uv:{limits.UV_VERSION} " in dockerfile
    assert f"WORKDIR {limits.REMOTE_ROOT}\n" in dockerfile

    # What Modal would mount: each folder less what its ignore leaves out.
    mounted = set()
    for name, args, options in app.IMAGE.steps:
        if name == "add_local_file":
            local, remote = args
            assert Path(local).is_file()
            mounted.add(remote)
        elif name == "add_local_dir":
            local, remote = args
            for path in Path(local).rglob("*"):
                relative = path.relative_to(local)
                if path.is_file() and not options["ignore"](relative):
                    mounted.add(f"{remote}/{relative.as_posix()}")
    tracked = modal_runner.image_files()
    assert mounted == {f"/app/{path}" for path in tracked}
    assert not any("__pycache__" in path for path in mounted)


def test_the_image_says_where_the_package_is_in_two_ways(app, tmp_path):
    """The image's commands, run here by a shell in folders of its own:
    through either one Python finds the package, with engine.ROOT the folder
    the repository lies in."""
    root = tmp_path.resolve()
    layout, home, site = root / "app", root / "root", root / "site"
    for folder in (home, site):
        folder.mkdir()
    for command in (app.FOLDERS, app.ON_PATH):
        command = (
            command.replace("/root/scottish_budget", f"{home}/scottish_budget")
            .replace("/app/", f"{layout}/")
            .replace("sysconfig.get_path('purelib')", f"{str(site)!r}")
            .replace("python -c", f"{sys.executable} -c", 1)
        )
        subprocess.run(["sh", "-c", command], check=True)
    assert (layout / "data").is_dir()
    for path in modal_runner.image_files():
        target = layout / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / path, target)
    on_path = (site / "scottish_budget.pth").read_text()
    assert on_path == f"{layout}/src"
    for path in (home, on_path):
        result = subprocess.run(
            [
                sys.executable,
                "-c",
                "from scottish_budget import engine; print(engine.ROOT)",
            ],
            cwd=tmp_path,
            env={**os.environ, "PYTHONPATH": str(path)},
            capture_output=True,
            text=True,
        )
        assert result.stdout.strip() == str(layout), result.stderr[-2000:]


def test_the_image_holds_what_the_services_image_copies(app):
    """A file the pipeline reads that the Dockerfile learns to copy must be
    in the runs' image too."""
    from test_image_files import image_files as service_files

    missing = {path for path, _ in service_files()} - set(
        modal_runner.image_files()
    )
    assert missing == set()


def test_a_container_finds_the_repository_and_the_same_fingerprints(tmp_path):
    """The image's files alone, laid out as in a container: the package loads
    there, engine.ROOT is their folder, modal_app is imported without git or
    the repository, and a partial would carry this checkout's fingerprints."""
    layout = tmp_path / "app"
    for path in modal_runner.image_files():
        target = layout / path
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / path, target)
    code = """
import json, sys
import fake_modal
fake_modal.LOCAL = False
sys.modules["modal"] = fake_modal
from scottish_budget import engine, fingerprint, modal_app, pipeline
from scottish_budget.reforms import MEASURES
print(json.dumps({
    "root": str(engine.ROOT),
    "image": [name for name, _, _ in modal_app.IMAGE.steps],
    "functions": sorted(modal_app.app.functions),
    "pipeline": fingerprint.pipeline_fingerprint(),
    "forecast": fingerprint.forecast_fingerprint(),
    "measures": {m.id: fingerprint.measure_fingerprint(m) for m in MEASURES},
}))
"""
    env = {
        **os.environ,
        "PYTHONPATH": f"{layout / 'src'}{os.pathsep}{ROOT / 'tests'}",
        "PATH": "",  # no git
    }
    result = subprocess.run(
        [sys.executable, "-c", code],
        cwd=tmp_path,
        env=env,
        capture_output=True,
        text=True,
    )
    assert result.returncode == 0, result.stderr[-2000:]
    from scottish_budget.reforms import MEASURES

    assert json.loads(result.stdout) == {
        "root": str(layout.resolve()),
        # In a container the image is already built: this stands in for it.
        "image": ["debian_slim"],
        "functions": [
            "prime_dataset",
            "run_councils",
            "run_measure",
            "run_package",
        ],
        "pipeline": fingerprint.pipeline_fingerprint(),
        "forecast": fingerprint.forecast_fingerprint(),
        "measures": {
            m.id: fingerprint.measure_fingerprint(m) for m in MEASURES
        },
    }


def test_the_modal_code_is_outside_the_fingerprints():
    """So an edit to it re-runs nothing."""
    for module in ("modal_app", "modal_runner", "modal_limits"):
        assert f"scottish_budget.{module}" not in fingerprint.PIPELINE_MODULES
    assert "scottish_budget.dataset_cache" not in fingerprint.PIPELINE_MODULES


# --- A run in its container ------------------------------------------------


def test_a_containers_partial_is_a_local_runs_byte_for_byte(
    app, registry, engine_stubs, pinned_here, tmp_path
):
    """``combine`` reads what comes back as it reads local runs' partials."""
    local, modal = tmp_path / "local", tmp_path / "modal"
    for measure_id in (SIGNED, UNSIGNED):
        pipeline.run_one(measure_id, None, local)
        pipeline.run_councils(measure_id, local)
    pipeline.run_package(True, None, local)

    runs = modal_runner.plan(
        [SIGNED, UNSIGNED], [SIGNED, UNSIGNED], "provisional"
    )
    said = []
    report = modal_runner.run_on_modal(runs, modal, said.append)
    assert report.failed == {}
    assert files_under(modal) == files_under(local)
    for path in files_under(local):
        assert (modal / path).read_bytes() == (local / path).read_bytes()

    results = [
        pipeline.combine(
            provisional=True, out_dir=folder, with_households=False
        )[0]
        for folder in (local, modal)
    ]
    assert results[0] == results[1]
    # Two measures, each council in every policy year.
    assert len(results[0]["council_impact"]) == 2 * len(POLICY_YEARS) * len(
        COUNCIL_LIST
    )
    # Each run read its own file, and the cache was filled before any ran.
    assert (
        sorted(pinned_here) == ["local-area file"] * 2 + ["national file"] * 3
    )
    events = [e for e in fake_modal.EVENTS if e[0] != "commit"]
    assert events[0] == ("start", limits.APP_NAME)
    assert events[-1] == ("stop", limits.APP_NAME)
    # Each file in a call of its own, so one that fails costs only its runs,
    # and its runs start as soon as it is cached (in any order).
    primed = [e[2] for e in events if e[1] == "prime_dataset"]
    assert sorted(primed) == [(["local-area file"],), (["national file"],)]
    assert said[1] == "Modal app: https://modal.com/id/ap-invented"
    assert set(said[2:6]) == {
        "dataset cache: national file reused",
        "dataset cache: local-area file reused",
        f"sent: national {SIGNED}, national {UNSIGNED}, package provisional",
        f"sent: councils {SIGNED}, councils {UNSIGNED}",
    }


def test_a_container_returns_its_partials_path_and_bytes(
    app, registry, engine_stubs, pinned_here
):
    for function, argument, path in (
        (app.run_measure, SIGNED, f"{SIGNED}.json"),
        (app.run_councils, SIGNED, f"councils/{SIGNED}.json"),
        (app.run_package, False, "package.json"),
    ):
        [(returned, data)] = function.raw(argument)
        assert returned == path and isinstance(data, bytes)
        assert data.endswith(b"}\n") and json.loads(data)
    assert json.loads(data)["provisional"] is False


def test_a_refusal_in_a_container_is_that_runs_failure(
    app, registry, engine_stubs, pinned_here
):
    """The pipeline's refusals, as a container raises them."""
    for function, argument, line in (
        (
            app.run_measure,
            "energy_payment_bands_a_d",
            "CombineError: energy_payment_bands_a_d is still a placeholder: "
            "set its values from the statement and placeholder=False first "
            "(G1).",
        ),
        (
            app.run_councils,
            "council_tax_bands_i_j",
            "CombineError: council_tax_bands_i_j cannot be run: its route is "
            "not-computable.",
        ),
        (app.run_measure, "nope", "KeyError: \"No measure 'nope'\""),
    ):
        with pytest.raises(RunFailed) as caught:
            function.raw(argument)
        assert str(caught.value) == line


def test_a_package_of_nothing_is_the_package_runs_failure(
    app, template, pinned_here
):
    with pytest.raises(RunFailed, match="CombineError: No measure to run"):
        app.run_package.raw(True)


def test_a_containers_error_leaves_nothing_else_in_modals_logs(
    app, registry, engine_stubs, pinned_here, monkeypatch
):
    """Modal logs a raised error with its traceback: not the original error,
    whose message may quote the data, nor anything chained to it."""

    def fail(m, data):
        raise ValueError("invented 918273645 and 12,345.67")

    monkeypatch.setattr(national, "run_measure", fail)
    with pytest.raises(RunFailed) as caught:
        app.run_measure.raw(SIGNED)
    assert str(caught.value) == "ValueError: invented # and #"
    logged = "".join(traceback.format_exception(caught.value))
    assert "918273645" not in logged and "12,345" not in logged
    sent = pickle.loads(pickle.dumps(caught.value))
    assert str(sent) == str(caught.value) and sent.__cause__ is None


def test_a_dataset_that_is_not_cached_stops_the_run_before_the_engine(
    app, registry, monkeypatch
):
    monkeypatch.setattr(
        national, "run_measure", lambda *a: pytest.fail("ran without data")
    )
    with pytest.raises(RunFailed, match="DatasetCacheError: the national"):
        app.run_measure.raw(SIGNED)


def test_filling_the_cache_commits_only_what_it_downloaded(
    app, monkeypatch, tmp_path
):
    asked = []

    def ensure(files, cache):
        asked.append(([f.name for f in files], cache))
        return {f.name: how for f in files}

    monkeypatch.setattr(dataset_cache, "ensure_cached", ensure)
    for how, commits in (("reused", 0), ("downloaded", 1)):
        fake_modal.EVENTS.clear()
        assert app.prime_dataset.raw(["national file"]) == {
            "national file": how
        }
        assert (
            fake_modal.EVENTS.count(("commit", limits.DATASET_VOLUME))
            == commits
        )
    assert asked[0] == (["national file"], Path(limits.CACHE_MOUNT))


# --- The session -----------------------------------------------------------


def test_the_session_maps_in_order_and_returns_exceptions(
    app, registry, engine_stubs, pinned_here
):
    """The stand-in's map refuses any other form of the call."""
    with modal_runner.modal_session(["national file"], print) as remote:
        ids = [UNSIGNED, "energy_payment_bands_a_d", SIGNED]
        came = list(remote(NATIONAL, ids))
        [council] = remote(COUNCILS, [SIGNED])
        [package] = remote(PACKAGE, [True])
    assert came[0][0][0] == f"{UNSIGNED}.json"
    assert isinstance(came[1], RunFailed)
    assert came[2][0][0] == f"{SIGNED}.json"
    assert council[0][0] == f"councils/{SIGNED}.json"
    assert package[0][0] == "package.json"


def test_modals_own_output_is_shown_only_when_asked(app, pinned_here):
    for shown in (False, True):
        fake_modal.EVENTS.clear()
        with modal_runner.modal_session([], print, modal_output=shown):
            pass
        assert (("output",) in fake_modal.EVENTS) is shown


def test_a_missing_secret_is_named(app, monkeypatch, runs, tmp_path):
    @contextlib.contextmanager
    def no_secret():
        raise fake_modal.NotFoundError("Secret not found")
        yield

    monkeypatch.setattr(app.app, "run", no_secret)
    with pytest.raises(ModalRunError, match="pe-uk-private-hf-read-token"):
        with modal_runner.modal_session([], print):
            pass
    report = modal_runner.run_on_modal(runs, tmp_path / "out", lambda line: 0)
    assert set(report.failed) == set(runs)


def test_a_cache_that_cannot_be_filled_starts_no_run(
    app, runs, monkeypatch, tmp_path
):
    def rejected(files, cache):
        raise dataset_cache.DatasetCacheError("the national file is missing")

    monkeypatch.setattr(dataset_cache, "ensure_cached", rejected)
    report = modal_runner.run_on_modal(runs, tmp_path / "out", lambda line: 0)
    assert set(report.failed.values()) == {
        "DatasetCacheError: the national file is missing"
    }
    called = {e[1] for e in fake_modal.EVENTS if e[0] == "remote"}
    assert called == {"prime_dataset"}
    assert fake_modal.EVENTS[-1] == ("stop", limits.APP_NAME)


def test_an_interrupt_while_the_cache_is_filled_fails_every_run(
    app, runs, monkeypatch, tmp_path
):
    def interrupt(files, cache):
        raise KeyboardInterrupt

    monkeypatch.setattr(dataset_cache, "ensure_cached", interrupt)
    report = modal_runner.run_on_modal(runs, tmp_path / "out", lambda line: 0)
    assert set(report.failed) == set(runs)
    assert set(report.failed.values()) == {"KeyboardInterrupt"}
    assert fake_modal.EVENTS[-1] == ("stop", limits.APP_NAME)


# --- The dataset cache -----------------------------------------------------

BYTES = b"Invented bytes, not a dataset.\n" * 100_000
INVENTED = dataset_cache.PinnedFile(
    name="invented file",
    sha256=hashlib.sha256(BYTES).hexdigest(),
    path="data/releases/invented/file.h5",
    dataset="invented",
)


@pytest.fixture
def downloads(tmp_path):
    """A stand-in for policyengine.py's download: it gives ``body``, after
    raising each error in ``errors``."""

    class Downloads:
        body = BYTES
        errors: list = []
        made = 0

        def __call__(self, pinned):
            self.made += 1
            if self.errors:
                raise self.errors.pop(0)
            path = tmp_path / "downloaded"
            path.write_bytes(self.body)
            return path

    return Downloads()


def test_the_pinned_files_are_the_two_the_release_certifies():
    files = dataset_cache.PINNED
    assert list(files) == ["national file", "local-area file"]
    assert files["national file"].sha256 == DATA_BUILD.sha256
    assert files["national file"].path == f"data/{DATA_BUILD.hf_path}"
    assert files["national file"].dataset is None
    assert files["local-area file"].sha256 == LOCAL_AREA.sha256
    assert files["local-area file"].path == f"data/{LOCAL_AREA.hf_path}"
    assert files["local-area file"].dataset == LOCAL_AREA.dataset


def test_a_missing_file_is_downloaded_once_and_kept_by_its_sha256(
    tmp_path, downloads
):
    cache = tmp_path / "cache"
    for how in ("downloaded", "reused"):
        done = dataset_cache.ensure_cached([INVENTED], cache, downloads)
        assert done == {"invented file": how}
    assert downloads.made == 1
    assert files_under(cache) == [f"sha256/{INVENTED.sha256}"]
    assert dataset_cache.cache_path(cache, INVENTED.sha256).read_bytes() == (
        BYTES
    )


def test_a_cached_file_with_other_bytes_is_fetched_again(tmp_path, downloads):
    path = dataset_cache.cache_path(tmp_path, INVENTED.sha256)
    path.parent.mkdir(parents=True)
    path.write_bytes(b"truncated")
    done = dataset_cache.ensure_cached([INVENTED], tmp_path, downloads)
    assert done == {"invented file": "downloaded"}
    assert path.read_bytes() == BYTES


def test_a_download_with_other_bytes_is_never_kept(tmp_path, downloads):
    downloads.body = b"another release"
    with pytest.raises(dataset_cache.DatasetCacheError, match="not the pinn"):
        dataset_cache.ensure_cached([INVENTED], tmp_path / "c", downloads)
    assert files_under(tmp_path / "c") == []


def test_a_failure_of_the_network_is_tried_again_with_longer_waits(downloads):
    downloads.errors = [ConnectionError("reset"), TimeoutError("slow")]
    waits = []
    path = dataset_cache.fetch(INVENTED, downloads, waits.append)
    assert path.read_bytes() == BYTES
    assert waits == [2.0, 4.0] and downloads.made == 3


def test_the_retries_end(downloads):
    downloads.errors = [OSError("503")] * dataset_cache.ATTEMPTS
    waits = []
    with pytest.raises(
        dataset_cache.DatasetCacheError, match="OSError on every attempt"
    ):
        dataset_cache.fetch(INVENTED, downloads, waits.append)
    assert waits == [2.0, 4.0, 8.0, 16.0, 30.0]
    assert downloads.made == dataset_cache.ATTEMPTS


def test_a_rejected_token_is_not_tried_again(downloads):
    """policyengine.py raises a rejected token, a missing file or other bytes
    as a ValueError (DatasetMaterializationError)."""
    downloads.errors = [ValueError("Hugging Face rejected the credentials")]
    with pytest.raises(ValueError, match="rejected"):
        dataset_cache.fetch(
            INVENTED, downloads, lambda s: pytest.fail("slept")
        )
    assert downloads.made == 1


def test_a_run_copies_its_file_to_where_policyengine_looks(
    tmp_path, downloads
):
    cache, root = tmp_path / "cache", tmp_path / "app"
    dataset_cache.ensure_cached([INVENTED], cache, downloads)
    path = dataset_cache.seed(INVENTED, cache, root)
    assert path == root / INVENTED.path and path.read_bytes() == BYTES
    assert files_under(root) == [INVENTED.path]


def test_a_run_never_reads_a_file_that_is_not_the_pin(tmp_path):
    with pytest.raises(dataset_cache.DatasetCacheError, match="fill it first"):
        dataset_cache.seed(INVENTED, tmp_path, tmp_path / "app")
    path = dataset_cache.cache_path(tmp_path, INVENTED.sha256)
    path.parent.mkdir(parents=True)
    path.write_bytes(b"other bytes")
    with pytest.raises(dataset_cache.DatasetCacheError, match="not the pinn"):
        dataset_cache.seed(INVENTED, tmp_path, tmp_path / "app")
    assert files_under(tmp_path / "app") == []


def test_a_name_that_is_not_a_sha256_never_names_a_cache_path(tmp_path):
    for bad in ("../x", "ABC", "a" * 63, "A" * 64, ""):
        with pytest.raises(dataset_cache.DatasetCacheError):
            dataset_cache.cache_path(tmp_path, bad)


@pytest.mark.engine
def test_the_files_go_where_the_installed_release_looks():
    """Read offline from the installed policyengine.py bundle."""
    from policyengine.provenance import dataset_materialization as dm

    for pinned in dataset_cache.PINNED.values():
        spec = dm._resolve_bundle_dataset("uk", pinned.dataset)
        assert Path(pinned.path) == spec.destination
        assert pinned.sha256 == spec.sha256
        assert spec.metadata_sha256 is None  # nothing else to cache


# --- The smoke test --------------------------------------------------------


@pytest.fixture
def smoke(app, monkeypatch):
    """``scripts/modal_smoke.py`` on the stand-in, where the installed engine
    is the pinned one."""
    spec = importlib.util.spec_from_file_location(
        "modal_smoke", ROOT / "scripts" / "modal_smoke.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(engine, "check_local_area", lambda: None)
    monkeypatch.setattr(engine, "installed_versions", lambda: dict(VERSIONS))
    monkeypatch.setattr(engine, "ROOT", Path(limits.REMOTE_ROOT))
    return module


@pytest.mark.skipif(os.geteuid() == 0, reason="root can write anywhere")
def test_the_smoke_test_passes_on_the_stand_in(smoke, app, capsys):
    assert smoke.main([]) == 0
    out, err = capsys.readouterr()
    assert err == "" and "FAILED" not in out
    assert out.splitlines()[-1] == "The Modal route works on invented data."
    # The image, the Volume, the ordered map and the runner.
    assert out.count("ok: ") == 3 + 1 + 2 + 3
    # Its own app and Volume, no secret, and never the runs' functions.
    assert fake_modal.EVENTS[1] == ("start", limits.SMOKE_APP_NAME)
    called = {e[1] for e in fake_modal.EVENTS if e[0] == "remote"}
    assert called == {"smoke_image", "smoke_prime", "smoke_run"}
    commits = {e[1] for e in fake_modal.EVENTS if e[0] == "commit"}
    assert commits == {limits.SMOKE_VOLUME}
    for function in app.smoke_app.functions.values():
        assert "secrets" not in function.options
        for volume in function.options.get("volumes", {}).values():
            assert volume.name == limits.SMOKE_VOLUME


@pytest.mark.skipif(os.geteuid() == 0, reason="root can write anywhere")
def test_the_smoke_test_fails_where_a_partial_would_be_stale(
    smoke, monkeypatch, capsys
):
    """Where the image held other code, combine would refuse every partial:
    here the container's reading, which comes first, is another."""
    readings = iter(["the image's", "this checkout's"])
    monkeypatch.setattr(
        fingerprint, "forecast_fingerprint", lambda: next(readings)
    )
    assert smoke.main([]) == 1
    assert "this checkout's fingerprints" in capsys.readouterr().err


def test_the_smoke_test_fails_where_a_run_could_write_to_the_volume(
    smoke, app, capsys
):
    """The stand-in's Volume left writable."""
    for function in app.smoke_app.functions.values():
        for volume in function.options.get("volumes", {}).values():
            volume.read_only = False
    assert smoke.main([]) == 1
    err = capsys.readouterr().err
    assert "a run could write to the Volume" in err


def test_the_smoke_test_without_modal_says_how_to_start_it(
    smoke, monkeypatch, capsys
):
    monkeypatch.setitem(sys.modules, "modal", None)
    assert smoke.main([]) == 1
    assert (
        "uv run --extra model --with modal==1.6.2" in capsys.readouterr().err
    )


# --- Several runs, one folder ----------------------------------------------


def test_a_failed_council_run_leaves_the_council_folder_as_it_was(runs, send):
    here = send.out / "councils" / f"{SIGNED}.json"
    here.parent.mkdir(parents=True)
    here.write_bytes(b"as it was")
    answers = answers_for(runs)
    answers[COUNCILS, UNSIGNED] = TimeoutError("late")
    report, _ = send(runs, answers)
    assert here.read_bytes() == b"as it was"
    assert [path.name for path in here.parent.iterdir()] == [f"{SIGNED}.json"]
    assert {run.kind for run in report.failed} == {COUNCILS}


def test_a_council_run_refused_here_does_not_cost_the_others(registry, send):
    """A measure that is not computable is not in combine's set of councils."""
    runs = modal_runner.plan(councils=["energy_payment_bands_a_d", SIGNED])
    sent = [run for run in runs if run.refusal is None]
    report, _ = send(runs, {}, session_of(answers_for(sent)))
    assert [run.id for run in report.written] == [SIGNED]
    assert [run.id for run in report.failed] == ["energy_payment_bands_a_d"]


def _written_meanwhile(path: Path):
    """What another run wrote to ``path`` after a command started."""

    def say(line):
        if line.startswith("sent:"):
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"newer")
            later = time.time() + 60
            os.utime(path, (later, later))

    return say


def test_a_partial_another_run_wrote_meanwhile_is_kept(runs, send):
    """A delayed command, or a local run beside it, never undoes a newer
    result."""
    national = runs[0]
    here = send.out / national.path
    report = modal_runner.run_on_modal(
        runs,
        send.out,
        _written_meanwhile(here),
        session_of(answers_for(runs)),
    )
    assert here.read_bytes() == b"newer"
    assert "written by another run since" in report.failed[national]
    assert set(report.written) == set(runs) - {national}


def test_a_newer_council_partial_keeps_the_whole_set_out(runs, send):
    council = next(run for run in runs if run.kind == COUNCILS)
    here = send.out / council.path
    report = modal_runner.run_on_modal(
        runs,
        send.out,
        _written_meanwhile(here),
        session_of(answers_for(runs)),
    )
    councils_sent = {run for run in runs if run.kind == COUNCILS}
    assert here.read_bytes() == b"newer"
    assert set(report.failed) == councils_sent
    assert all("written by another run" in e for e in report.failed.values())
    assert [path.name for path in here.parent.iterdir()] == [here.name]
    assert set(report.written) == set(runs) - councils_sent


@pytest.mark.parametrize("bad", ["missing", None, [None], ["x"]])
@pytest.mark.parametrize(
    "kind, key",
    [
        (NATIONAL, "budgetary_impact"),
        (NATIONAL, "decile_impact"),
        (PACKAGE, "measures"),
        (PACKAGE, "winners_losers"),
        (PACKAGE, "poverty"),
        (COUNCILS, "council_impact"),
    ],
)
def test_a_partial_without_a_table_combine_reads_is_refused(
    kind, key, bad, runs, send
):
    """Missing, not a list, or a list of other things than ``combine`` reads:
    it would stop on any of them (a package's ``measures`` are ids)."""
    run = next(r for r in runs if r.kind == kind and r.id != SIGNED)
    partial = json.loads(invented(run))
    if bad == "missing":
        del partial[key]
    elif bad == ["x"] and key == "measures":
        return  # the one list of strings combine reads
    else:
        partial[key] = bad
    answers = answers_for(runs)
    answers[kind, run.argument] = [
        (run.path, (json.dumps(partial, indent=2) + "\n").encode())
    ]
    report, _ = send(runs, answers)
    assert f"without {key}" in report.failed[run]
    assert not (send.out / run.path).exists()


def test_one_command_writes_partials_to_a_folder_at_a_time(tmp_path):
    with partials.launch_lock(tmp_path):
        with pytest.raises(partials.LaunchRunning, match="another modal-run"):
            with partials.launch_lock(tmp_path):
                pass
    # Nothing to clean up after a command that ended.
    with partials.launch_lock(tmp_path):
        pass


def test_a_command_that_was_killed_leaves_no_lock(tmp_path):
    """The system releases it: no process id to check, no stale lock."""
    code = (
        "import os, sys; from scottish_budget.partials import launch_lock; "
        "launch_lock(sys.argv[1]).__enter__(); os._exit(0)"
    )
    subprocess.run([sys.executable, "-c", code, str(tmp_path)], check=True)
    with partials.launch_lock(tmp_path):
        pass


def test_the_command_refuses_to_start_while_another_writes(
    command, runs, send
):
    with partials.launch_lock(send.out):
        with pytest.raises(partials.LaunchRunning, match="another modal-run"):
            command(answers_for(runs))
    assert files_under(send.out) == []


def test_a_command_says_which_council_partials_are_missing(registry, send):
    """A councils command for part of the measures leaves the rest to run,
    which combine asks for too."""
    runs = modal_runner.plan(councils=[SIGNED])
    report, said = send(runs, answers_for(runs))
    assert report.failed == {}
    assert (
        f"councils: no partial yet for {UNSIGNED}; combine needs one for "
        "every scored measure, or `combine --no-councils`"
    ) in said


def test_a_local_run_that_finishes_late_keeps_the_newer_partial(
    registry, engine_stubs, monkeypatch, tmp_path
):
    """A newer result (a Modal run's, say) that came in while a local run was
    still going is kept, as the Modal runner keeps one."""
    out = tmp_path / "partials"
    out.mkdir()
    stub = national.run_measure

    def slow(m, data):
        (out / f"{SIGNED}.json").write_bytes(b"newer")
        return stub(m, data)

    monkeypatch.setattr(national, "run_measure", slow)
    with pytest.raises(partials.PartialKept, match="written by another run"):
        pipeline.run_one(SIGNED, None, out)
    assert (out / f"{SIGNED}.json").read_bytes() == b"newer"


def test_a_file_that_cannot_be_cached_costs_only_its_runs(
    app, registry, engine_stubs, pinned_here, monkeypatch, tmp_path
):
    """The national runs do not wait for the local-area file."""

    def only_the_national_file(files, cache):
        [pinned] = files
        if pinned.name == "local-area file":
            raise dataset_cache.DatasetCacheError("gone")
        return {pinned.name: "reused"}

    monkeypatch.setattr(dataset_cache, "ensure_cached", only_the_national_file)
    runs = modal_runner.plan([SIGNED], [SIGNED], "provisional")
    said = []
    report = modal_runner.run_on_modal(runs, tmp_path / "out", said.append)
    assert {run.name: e for run, e in report.failed.items()} == {
        f"councils {SIGNED}": "DatasetCacheError: gone"
    }
    assert {run.name for run in report.written} == {
        f"national {SIGNED}",
        "package provisional",
    }
    assert (
        "dataset cache: local-area file FAILED DatasetCacheError: gone" in said
    )


def test_priming_reports_the_files_it_could_not_cache(repository, monkeypatch):
    root, _ = repository
    monkeypatch.setitem(sys.modules, "modal", fake_modal)

    @contextlib.contextmanager
    def session(files, say):
        def remote(kind, arguments):
            return iter(())

        def prime(name):
            if name == "local-area file":
                raise RunFailed("DatasetCacheError: gone")

        remote.prime = prime
        yield remote

    with pytest.raises(ModalRunError, match="local-area file: .*gone"):
        modal_runner.prime(print, session, root)


def test_unfinished_copies_are_removed_once_they_are_old(tmp_path):
    """Left by a container that was stopped mid-copy: never used, since a file
    appears only whole."""
    folder = tmp_path / "sha256"
    folder.mkdir()
    old, young, whole = (
        folder / ".a.x.part",
        folder / ".b.y.part",
        folder / ("c" * 64),
    )
    for path, age in ((old, 7200), (young, 60), (whole, 9999)):
        path.write_bytes(b"invented")
        os.utime(path, (1000, 1000))
        os.utime(path, (time.time() - age, time.time() - age))
    assert dataset_cache.clear_leftovers(tmp_path) == [old.name]
    assert sorted(path.name for path in folder.iterdir()) == sorted(
        [young.name, whole.name]
    )
    assert dataset_cache.clear_leftovers(tmp_path / "nowhere") == []
