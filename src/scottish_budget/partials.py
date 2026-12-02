"""Writing partials to a folder that local runs and ``modal-run`` share.

A partial is written whole or not at all, and one that another run wrote
since a run started is kept, never replaced by that run's result: a delayed
``modal-run`` must not undo a newer result, and a local run must not undo a
newer one from Modal. Every writer takes the same lock on the folder, so the
check and the write are one step for all of them, and every reader
(``pipeline.combine``) takes it shared, so it never sees a half-made set.

The lock is an ``flock``, which the operating system releases when its
process ends, however it ends: there is no stale lock to clean up. The lock
files stay in the folder, empty.
"""

import contextlib
import fcntl
import os
import shutil
import uuid
from collections.abc import Iterator, Sequence
from pathlib import Path

# Taken by every writer of a folder's partials (local runs and modal-run).
WRITE_LOCK = ".write.lock"
# Held for a whole modal-run, so two of them never run at once in a folder.
LAUNCH_LOCK = ".modal-run.lock"


class PartialKept(RuntimeError):
    """A partial that another run wrote since this one started was kept, so
    this run's result was not written."""


class LaunchRunning(RuntimeError):
    """Another modal-run is writing partials to the folder."""


class RecoveryPending(RuntimeError):
    """A set of partials that an interrupted swap left aside cannot be put
    back by itself: the folder holds other files. Someone must choose."""


@contextlib.contextmanager
def partials_lock(out_dir, shared: bool = False) -> Iterator[None]:
    """The folder's write lock: exclusive for a writer, shared for a reader
    (nothing to lock where the folder does not exist yet)."""
    folder = Path(out_dir)
    if shared and not folder.is_dir():
        yield
        return
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / WRITE_LOCK).open("a") as handle:
        fcntl.flock(handle, fcntl.LOCK_SH if shared else fcntl.LOCK_EX)
        yield


@contextlib.contextmanager
def launch_lock(out_dir) -> Iterator[None]:
    """At most one modal-run at a time in a folder, for its whole length: a
    second is refused at once."""
    folder = Path(out_dir)
    folder.mkdir(parents=True, exist_ok=True)
    with (folder / LAUNCH_LOCK).open("a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise LaunchRunning(
                f"another modal-run is writing partials to {folder.name}: "
                "wait for it to finish, or stop it"
            ) from None
        yield


def check_not_newer(path: Path, started_at: float) -> None:
    """Refuse to replace a partial that another run wrote after
    ``started_at`` (taken under ``partials_lock``, so nothing writes between
    the check and the write)."""
    if path.exists() and path.stat().st_mtime > started_at:
        raise PartialKept(
            f"{path.name} was written by another run since this one started, "
            "so it is kept and this run's result is not written. Run this one "
            "again."
        )


def write_atomic(path: Path, data: bytes) -> Path:
    """``data`` at ``path``, whole or not at all: a temporary file beside it
    that readers never take for a partial, then ``os.replace``."""
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{path.name}.{uuid.uuid4().hex}.part")
    try:
        part.write_bytes(data)
        os.replace(part, path)
    finally:
        part.unlink(missing_ok=True)
    return path


def save_partial(
    path: Path,
    data: bytes,
    out_dir,
    started_at: float,
    recover: Path | None = None,
) -> Path:
    """``write_atomic`` under the folder's lock, after the check that nobody
    wrote the partial since ``started_at``. ``recover`` names a set folder the
    partial belongs to: one left aside by an interrupted swap is put back
    first, so nothing is written over it."""
    with partials_lock(out_dir):
        if recover is not None:
            recover_set(recover)
        check_not_newer(path, started_at)
        return write_atomic(path, data)


def promote_set(
    folder: Path,
    entries: Sequence[tuple[Path, bytes]],
    out_dir,
    started_at: float,
) -> None:
    """Every partial of ``entries`` in ``folder``, with the others already in
    it, or none: the new folder is built beside the old one and swapped in by
    two renames, under the folder's lock. A failure before or during the swap
    leaves the folder as it was; if the process is killed between the renames,
    the next call puts the old folder back (``_recover``)."""
    folder = Path(folder)
    with partials_lock(out_dir):
        recover_set(folder)
        for path, _ in entries:
            check_not_newer(path, started_at)
        tag = uuid.uuid4().hex
        new = folder.with_name(f".{folder.name}.{tag}.new")
        old = folder.with_name(f".{folder.name}.{tag}.old")
        try:
            if folder.is_dir():
                shutil.copytree(folder, new)
            else:
                new.mkdir(parents=True)
            for path, data in entries:
                (new / path.name).write_bytes(data)
            if folder.is_dir():
                os.rename(folder, old)
            os.rename(new, folder)
        except BaseException:
            if old.is_dir() and not folder.exists():
                os.rename(old, folder)
            raise
        finally:
            shutil.rmtree(new, ignore_errors=True)
        shutil.rmtree(old, ignore_errors=True)


def parked(folder: Path) -> list[Path]:
    """The sets an interrupted swap left aside beside ``folder``."""
    return sorted(folder.parent.glob(f".{folder.name}.*.old"))


def recover_set(folder: Path) -> None:
    """Put back a set that a killed process left aside between the two renames
    (the folder is then missing), and drop the unfinished new sets it left.
    Taken under ``partials_lock``, before any read or write of the folder.

    When the swap had finished, the set aside is what the folder grew from and
    is dropped. When the folder holds files the set aside does not, nothing is
    put back or dropped (``RecoveryPending``): a set is never lost by
    guessing."""
    folder = Path(folder)
    for leftover in folder.parent.glob(f".{folder.name}.*.new"):
        shutil.rmtree(leftover, ignore_errors=True)
    aside = parked(folder)
    if not aside:
        return
    if not folder.exists() and len(aside) == 1:
        os.rename(aside[0], folder)
        return
    here = {p.name for p in folder.iterdir()} if folder.is_dir() else set()
    for old in aside:
        if not {p.name for p in old.iterdir()} <= here:
            raise RecoveryPending(
                f"Partials from an interrupted swap are set aside in "
                f"{', '.join(p.name for p in aside)} beside {folder.name}, "
                "and the folder has other files: put the right set back as "
                f"{folder.name} (or remove the one set aside) and run again."
            )
    # Every set aside is inside the folder: the swap had finished.
    for old in aside:
        shutil.rmtree(old, ignore_errors=True)
