"""The Budget-day runs on Modal, from the integrator's checkout
(``scottish-budget modal-run``; docs/RUNBOOK.md, Runs on Modal).

Each measure's national run, its council run and the package run goes to a
container of its own (``modal_app``), all side by side. The partial each one
writes comes back as a return value and is written here byte for byte, at the
path a local run writes it, so ``combine`` is unchanged. Nothing heavy runs on
this machine, so it takes no lock.

The containers hold the commit's files and nothing else (``image_files``), so
the tree must be the commit (``dirty_paths``). What comes back is written only
if it is what ``combine`` would accept (``check_returned``): the run's own
file, made from this checkout's measure, forecast and code, on the pinned
engine and dataset. One run failing costs the others nothing.

Only ids, file names and statuses are printed, never a figure or a count. A
run's unexpected error is reported with every number in its message masked
(``error_line``), since an engine or pandas message can quote the data.

``modal`` is imported only when a command needs it. It is not a dependency of
the package: ``uv run --with modal==1.6.2 python -m scottish_budget.cli
modal-run ...``.
"""

import contextlib
import json
import os
import queue
import re
import subprocess
import sys
import threading
import uuid
from collections.abc import Callable, Iterable, Iterator, Sequence
from dataclasses import dataclass, field
from pathlib import Path

from scottish_budget import dataset_cache, pipeline
from scottish_budget import modal_limits as limits
from scottish_budget.engine import ROOT, _public, repo_path
from scottish_budget.modal_limits import COUNCILS, NATIONAL, PACKAGE
from scottish_budget.reforms import not_computable_reason

# The form that works: the scottish-budget script runs the project's own
# Python, which has no modal.
COMMAND = (
    f"uv run --with modal=={limits.MODAL_VERSION} python -m "
    "scottish_budget.cli modal-run"
)
SECRET_MISSING = (
    f"Modal found no secret '{limits.HF_SECRET}' (key {limits.HF_SECRET_KEY}, "
    "the read-only token for policyengine/populace-uk-private) in this "
    "workspace. Use a Modal token for the policyengine workspace, or run "
    "locally under the lock (`make measures`)."
)
# Both pinned dataset files, and the one each kind of run reads.
PINNED_FILES = tuple(dataset_cache.PINNED)
FILE_READ = {
    NATIONAL: dataset_cache.NATIONAL_FILE.name,
    PACKAGE: dataset_cache.NATIONAL_FILE.name,
    COUNCILS: dataset_cache.LOCAL_AREA_FILE.name,
}
# A measure's id is a file name here: letters, digits, - and _ only.
SAFE_ID = re.compile(r"[A-Za-z0-9_-]+")
# Errors whose messages this repository or policyengine.py's download writes:
# they name measures, files, versions and pins, never a figure.
PLAIN_ERRORS = frozenset(
    {
        "CombineError",
        "CouncilError",
        "DatasetCacheError",
        "DatasetMaterializationError",
        "DatasetMismatch",
        "EngineMismatch",
        "ModalRunError",
    }
)
LONGEST_MESSAGE = 400


class ModalRunError(RuntimeError):
    """The runs cannot go to Modal, or what came back is not a run's file."""


class RunFailed(RuntimeError):
    """A run failed in its container. Its one argument is ``error_line``'s
    text, so nothing else of the error reaches Modal's logs or this one's."""


def error_line(error: BaseException) -> str:
    """An error's type and message on one line, fit for a log.

    The messages of ``PLAIN_ERRORS`` stand as they are. Any other error's
    message has its numbers masked: it may quote the data (an id, a shape, a
    value). To read it whole, run the measure here."""
    if isinstance(error, RunFailed):
        return str(error)
    name = type(error).__name__
    message = " ".join(_public(str(error)).split())
    if name not in PLAIN_ERRORS:
        message = re.sub(r"\d+(?:[.,]\d+)*", "#", message)
    if len(message) > LONGEST_MESSAGE:
        message = message[:LONGEST_MESSAGE] + "..."
    return f"{name}: {message}" if message else name


# --- The plan --------------------------------------------------------------


@dataclass(frozen=True)
class Run:
    """One run, and the one partial it must send back."""

    kind: str
    id: str
    argument: str | bool
    """What its container is given: the measure's id, or whether the package
    is the provisional one."""
    fingerprint: dict | None = field(default=None, compare=False)
    """What ``combine`` wants the partial to have been made from, read when
    the run is planned (so editing the next measure meanwhile is safe)."""
    refusal: str | None = None
    """Why it cannot be run, as a local run says it: it is not sent."""

    @property
    def name(self) -> str:
        if self.kind == PACKAGE:
            return f"{PACKAGE} {'provisional' if self.argument else 'final'}"
        return f"{self.kind} {self.id}"

    @property
    def path(self) -> str:
        """Its partial, under the partials folder."""
        folder = f"{pipeline.COUNCIL_FOLDER}/" if self.kind == COUNCILS else ""
        return f"{folder}{self.id}.json"


def _measure_run(kind: str, measure_id: str) -> Run:
    if not SAFE_ID.fullmatch(measure_id):
        raise ModalRunError(f"{measure_id!r} cannot name a file.")
    m = pipeline.measure(measure_id)
    # The one rule for what runs, as for a local run (pipeline.run_one).
    reason = not_computable_reason(m)
    if reason is not None:
        refusal = f"{measure_id} cannot be run: {reason}."
        return Run(kind, measure_id, measure_id, refusal=refusal)
    fingerprint = pipeline.partial_fingerprint(m)
    return Run(kind, measure_id, measure_id, fingerprint)


def _package_run(provisional: bool) -> Run:
    measures = pipeline.package_measures(provisional)
    if not measures:
        refusal = "No measure to run as a package."
        return Run(PACKAGE, pipeline.PACKAGE_ID, provisional, refusal=refusal)
    fingerprint = pipeline.package_fingerprint(measures)
    return Run(PACKAGE, pipeline.PACKAGE_ID, provisional, fingerprint)


def plan(
    measures: Iterable[str] = (),
    councils: Iterable[str] = (),
    package: str | None = None,
) -> list[Run]:
    """The runs of a command: each measure's national run, the package run
    (``package``: "provisional" or "final") and each measure's council run."""
    runs = [_measure_run(NATIONAL, i) for i in dict.fromkeys(measures)]
    if package is not None:
        runs.append(_package_run(package == "provisional"))
    return runs + [_measure_run(COUNCILS, i) for i in dict.fromkeys(councils)]


def files_read(runs: Iterable[Run]) -> list[str]:
    """The dataset files the runs read, so a command that runs nothing by
    council never waits for the local-area file."""
    needed = {FILE_READ[run.kind] for run in runs}
    return [name for name in PINNED_FILES if name in needed]


# --- Checks before anything is sent ----------------------------------------


def _git(root: Path, *args: str) -> str:
    try:
        return subprocess.run(
            ["git", "-C", str(root), *args],
            capture_output=True,
            text=True,
            check=True,
        ).stdout
    except (OSError, subprocess.CalledProcessError) as error:
        raise ModalRunError(
            "git cannot read this checkout, so the code the containers would "
            "run cannot be named."
        ) from error


def _paths(output: str) -> list[str]:
    return [path for path in output.split("\0") if path]


def image_files(root: Path = ROOT) -> list[str]:
    """The files the containers get, relative to the repository root: those
    git tracks under ``modal_limits.IMAGE_PATHS``, and nothing else (no
    ignored file, so never a dataset or a partial)."""
    return _paths(_git(root, "ls-files", "-z", "--", *limits.IMAGE_PATHS))


def dirty_paths(root: Path = ROOT) -> list[str]:
    """Where the tree is not the commit: tracked files that differ from it,
    and files git does not know where the containers' files come from (a new
    measure module that was never added, say)."""
    changed = _git(
        root, "diff", "--name-only", "--no-renames", "-z", "HEAD", "--"
    )
    new = _git(
        root,
        "ls-files",
        "--others",
        "--exclude-standard",
        "-z",
        "--",
        *limits.IMAGE_PATHS,
    )
    return sorted({*_paths(changed), *_paths(new)})


def check_tree(root: Path = ROOT) -> str:
    """The commit the runs are made from; refuse a tree that is not it."""
    dirty = dirty_paths(root)
    if dirty:
        listed = ", ".join(dirty[:5]) + (", ..." if len(dirty) > 5 else "")
        raise ModalRunError(
            "The git tree is dirty, so the containers would not run the "
            f"commit. Commit first: {listed}"
        )
    return _git(root, "rev-parse", "HEAD").strip()


def import_modal():
    """``modal``, or how to get it."""
    try:
        import modal
    except ImportError as error:
        raise ModalRunError(
            "modal is not installed here (it is not a dependency of this "
            f"package). Start the command as `{COMMAND} ...`."
        ) from error
    return modal


# --- Modal -----------------------------------------------------------------

# ``remote(kind, arguments)``: what each argument's container sends back (its
# files, or the exception it raised), in the order of the arguments.
Remote = Callable[[str, Sequence], Iterable]


@contextlib.contextmanager
def modal_session(
    files: Sequence[str] = (),
    say: Callable[[str], None] = print,
    modal_output: bool = False,
) -> Iterator[Remote]:
    """One ephemeral app for a command: the dataset cache filled first with
    ``files``, then ``remote`` (above). The app, and every container in it,
    stops when the block ends. ``modal_output`` also shows Modal's own output
    (the image build, the containers' logs).

    Modal's ``app.run()`` swallows a Ctrl-C, so a block can end without an
    error before every result has come: the caller counts them."""
    modal = import_modal()
    from scottish_budget import modal_app

    functions = {
        NATIONAL: modal_app.run_measure,
        PACKAGE: modal_app.run_package,
        COUNCILS: modal_app.run_councils,
    }
    shown = modal.enable_output() if modal_output else contextlib.nullcontext()
    started = False
    say(
        "Modal: starting the app (an image that is not built yet takes some "
        "minutes; --modal-output shows it)"
    )
    try:
        with shown, modal_app.app.run():
            say(f"Modal app: {modal_app.app.get_dashboard_url()}")
            cached = modal_app.prime_dataset.remote(list(files))
            for name, how in cached.items():
                say(f"dataset cache: {name} {how}")

            def remote(kind: str, arguments: Sequence) -> Iterable:
                return functions[kind].map(
                    arguments, order_outputs=True, return_exceptions=True
                )

            started = True
            yield remote
    except modal.exception.NotFoundError as error:
        raise ModalRunError(f"{SECRET_MISSING} ({error})") from error
    if not started:
        raise ModalRunError("the Modal app stopped before any run started")


def collect(
    remote: Remote, runs: Sequence[Run]
) -> Iterator[tuple[Run, object]]:
    """``(run, what came back)`` for every run, as they come: its container's
    files, the exception its container raised, or the error that kept its
    result from coming (the connection to Modal failed).

    Each run is an ordered map of its own, and they are all read side by side.
    One map over many runs would hand its results over in order, so a
    container that hangs would hold back every later partial, and stopping
    the command would lose them. Here it holds back none, and a result can
    only be its own run's."""
    results: queue.SimpleQueue = queue.SimpleQueue()

    def read(run: Run) -> None:
        try:
            came = list(remote(run.kind, [run.argument]))
            if len(came) != 1:
                raise ModalRunError("Modal did not send back one result")
            returned = came[0]
        except BaseException as error:  # this run's, whatever it is
            returned = error
        results.put((run, returned))

    readers = [
        threading.Thread(target=read, args=(run,), daemon=True) for run in runs
    ]
    for reader in readers:
        reader.start()
    for _ in readers:
        yield results.get()


# --- What came back --------------------------------------------------------


def _partial(data) -> dict | None:
    """The partial in ``data``, or None."""
    try:
        found = json.loads(data) if isinstance(data, bytes) else None
    except ValueError:
        return None
    return found if isinstance(found, dict) else None


def check_returned(run: Run, returned) -> bytes:
    """The bytes to write for ``run``, if what came back is its partial and
    ``combine`` would accept it. The path written is the run's own, never the
    one sent back; that one must equal it."""
    if isinstance(returned, BaseException):
        raise RunFailed(error_line(returned))
    try:
        [(path, data)] = returned
    except (TypeError, ValueError):
        raise ModalRunError("did not send back exactly one partial") from None
    if path != run.path:
        raise ModalRunError(f"sent back {path!r} in place of {run.path}")
    partial = _partial(data)
    if partial is None:
        raise ModalRunError(f"sent back {run.path} without a partial in it")
    if partial.get("measure_id") != run.id:
        raise ModalRunError(f"sent back another run's partial as {run.path}")
    if run.kind == PACKAGE and partial.get("provisional") != run.argument:
        raise ModalRunError("sent back the package run of the other mode")
    if partial.get("fingerprint") != run.fingerprint:
        raise ModalRunError(
            "was made from another definition, forecast or code than this "
            "checkout's, so combine would refuse it"
        )
    # The engine and data pair, by the rules combine holds partials to.
    if run.kind == COUNCILS:
        pipeline._council_pair({run.id: partial})
    else:
        pipeline._engine_meta({run.id: partial})
    return data


def write_partial(path: Path, data: bytes) -> Path:
    """``data`` at ``path``, whole or not at all: a temporary file beside it,
    then ``os.replace``, so ``combine`` never reads half a file and a write
    that fails leaves the file that was there."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{path.name}.{uuid.uuid4().hex}.part")
    try:
        part.write_bytes(data)
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)
    return path


@dataclass
class Report:
    """What became of each run."""

    written: dict[Run, Path] = field(default_factory=dict)
    failed: dict[Run, str] = field(default_factory=dict)
    """Each failed run's error: its type and message."""


def _written_line(run: Run, path: Path, data: bytes) -> str:
    line = f"{run.name}: written {repo_path(path)}"
    if run.kind == NATIONAL and pipeline.changes_nobody(json.loads(data)):
        # As generate warns of it.
        line += (
            "; it changes no Scottish household's net income by more than "
            "£1: check its values (G1)"
        )
    return line


def run_on_modal(
    runs: Sequence[Run],
    out_dir: Path = pipeline.PARTIAL_DIR,
    say: Callable[[str], None] = print,
    session: Callable = modal_session,
) -> Report:
    """Send the runs to Modal and write each partial as it comes back.

    Every run is in the report: a run refused here, a container that failed,
    a result that is not the run's partial and an app that stops early are
    each reported for the runs they cost, and what was written stays."""
    report = Report()

    def fail(run: Run, error: BaseException) -> None:
        report.failed[run] = error_line(error)
        say(f"{run.name}: FAILED {report.failed[run]}")

    for run in runs:
        if run.refusal is not None:
            fail(run, pipeline.CombineError(run.refusal))
    waiting = [run for run in runs if run.refusal is None]
    stopped: BaseException = ModalRunError(
        "the Modal app stopped before its result came back"
    )
    try:
        if waiting:
            with session(files_read(waiting), say) as remote:
                say("sent: " + ", ".join(run.name for run in waiting))
                for run, returned in collect(remote, list(waiting)):
                    waiting.remove(run)
                    try:
                        data = check_returned(run, returned)
                        path = write_partial(Path(out_dir) / run.path, data)
                    except Exception as error:
                        fail(run, error)
                    else:
                        report.written[run] = path
                        say(_written_line(run, path, data))
    except (Exception, KeyboardInterrupt) as error:
        stopped = error
        if not waiting:
            # Every result is in: the app did not stop cleanly, no more.
            say(f"note: Modal: {error_line(error)}")
    # After the block too: Modal's app.run() swallows a Ctrl-C.
    for run in waiting:
        fail(run, stopped)
    return report


# --- The command -----------------------------------------------------------


def rerun_arguments(runs: Iterable[Run]) -> str:
    """The arguments that run ``runs`` again."""
    runs = list(runs)
    words = []
    for flag, kind in (("--measures", NATIONAL), ("--councils", COUNCILS)):
        ids = [run.id for run in runs if run.kind == kind]
        words += [flag, *ids] if ids else []
    for run in runs:
        if run.kind == PACKAGE:
            words += ["--package", "provisional" if run.argument else "final"]
    return " ".join(words)


def plan_lines(
    runs: Sequence[Run], out_dir: Path, files: Sequence[str]
) -> list[str]:
    """What a command would run, for ``--dry-run``."""
    lines = [
        f"one ephemeral Modal app, {limits.APP_NAME}: it stops when the "
        "command ends",
        f"first, the dataset cache (Volume {limits.DATASET_VOLUME}, by "
        f"SHA-256): {', '.join(files) or 'nothing to read'}",
        f"then each run in its own container: {limits.CPU:g} CPU, "
        f"{limits.MEMORY_MB // 1024} GiB, {limits.TIMEOUT_S // 60} minutes at "
        f"most, no retries, at most {limits.MAX_CONTAINERS} at once",
    ]
    for run in runs:
        if run.refusal is not None:
            lines.append(f"  {run.name}: REFUSED, {run.refusal}")
            continue
        line = f"  {run.name}: {repo_path(Path(out_dir) / run.path)}"
        if run.kind == PACKAGE:
            line += f" (of {', '.join(run.fingerprint['measures'])})"
        lines.append(line)
    return lines


def dry_run(
    runs: Sequence[Run],
    out_dir: Path = pipeline.PARTIAL_DIR,
    say: Callable[[str], None] = print,
    root: Path = ROOT,
    files: Sequence[str] | None = None,
) -> int:
    """The plan and the checks, without contacting Modal: 0 when everything
    could be sent. ``files`` are the dataset files ``prime`` would cache."""
    if files is None:
        files = files_read(run for run in runs if run.refusal is None)
    for line in plan_lines(runs, out_dir, files):
        say(line)
    problems = [f"{run.name}: {run.refusal}" for run in runs if run.refusal]
    for what, check in (
        ("git tree", lambda: f"clean at {check_tree(root)}"),
        ("modal", lambda: f"{import_modal().__version__} importable"),
    ):
        try:
            say(f"check: {what} {check()}")
        except ModalRunError as error:
            problems.append(str(error))
    say("Dry run: nothing was sent.")
    for problem in problems:
        print(f"error: {problem}", file=sys.stderr)
    return 1 if problems else 0


def prime(
    say: Callable[[str], None] = print,
    session: Callable = modal_session,
    root: Path = ROOT,
) -> int:
    """Fill the dataset cache with both pinned files and run nothing."""
    check_tree(root)
    import_modal()
    try:
        with session(list(PINNED_FILES), say):
            pass
    except Exception as error:
        raise ModalRunError(
            f"The dataset cache was not filled: {error_line(error)}"
        ) from error
    return 0


def modal_run(
    runs: Sequence[Run],
    out_dir: Path = pipeline.PARTIAL_DIR,
    say: Callable[[str], None] = print,
    session: Callable = modal_session,
    root: Path = ROOT,
) -> int:
    """Check, send, write and report: 0 when every partial was written,
    otherwise 1, with the failed runs and their errors listed."""
    commit = check_tree(root)
    import_modal()
    report = run_on_modal(runs, out_dir, say, session)
    # For the PR record: which runs went to Modal, and from which commit.
    say(
        json.dumps(
            {
                "modal_runs": {
                    "commit": commit,
                    "written": [repo_path(p) for p in report.written.values()],
                    "failed": [run.name for run in report.failed],
                }
            }
        )
    )
    for run, error in report.failed.items():
        print(f"error: {run.name}: {error}", file=sys.stderr)
    if report.failed:
        print(
            "The other partials are written. To run the failed ones again, "
            "once the cause is fixed and committed: "
            f"{COMMAND} {rerun_arguments(report.failed)}",
            file=sys.stderr,
        )
    return 1 if report.failed else 0
