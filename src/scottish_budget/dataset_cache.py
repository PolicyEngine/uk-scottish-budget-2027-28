"""The two pinned dataset files, cached by SHA-256 for the runs on Modal.

``modal_app`` keeps them on a Modal Volume, each under its own SHA-256
(``<cache>/sha256/<digest>``). One container fills the cache before the runs
start (``ensure_cached``): it keeps a cached file whose bytes hash to the pin,
and otherwise fetches the file as a local run does (policyengine.py's managed
download, ``managed_download``) and keeps it only if its bytes hash to the pin.
Each run then copies the one file it reads to where policyengine.py looks for
it (``seed``: ``./data/<release path>`` under ``engine.ROOT``), and the copy is
used only if its bytes hash to the pin.

The file is copied, not read through the Volume's mount: a run reads a local
file that nothing else can change, and policyengine.py still hashes it before
each load, finds the certified bytes and downloads nothing. So nothing a
partial records differs from a local run's.

The cache holds these two files and nothing else: never a partial. Plain
Python, no ``modal``, so the tests run it on a temporary directory.
"""

import contextlib
import hashlib
import os
import time
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from pathlib import Path

from scottish_budget.data_build import DATA_BUILD, LOCAL_AREA
from scottish_budget.engine import ROOT, sha256_file

BLOCK = 1 << 20
# An unfinished copy left by a container that was stopped is removed once it
# is this old; a copy still being written is younger.
LEFTOVER_AGE_S = 3600.0
# Attempts per file, and the first wait: each wait doubles, up to the cap
# (2 + 4 + 8 + 16 + 30 s over six attempts).
ATTEMPTS = 6
FIRST_WAIT_S = 2.0
LONGEST_WAIT_S = 30.0


class DatasetCacheError(RuntimeError):
    """A pinned file is not available with the SHA-256 it is pinned at."""


@dataclass(frozen=True)
class PinnedFile:
    """One dataset file the runs read."""

    name: str
    """What it is called in plans and logs."""
    sha256: str
    path: str
    """Where policyengine.py looks for it, under the repository root."""
    dataset: str | None
    """Its name in policyengine.py's manifest; None for the default."""


NATIONAL_FILE = PinnedFile(
    name="national file",
    sha256=DATA_BUILD.sha256,
    path=f"data/{DATA_BUILD.hf_path}",
    dataset=None,
)
LOCAL_AREA_FILE = PinnedFile(
    name="local-area file",
    sha256=LOCAL_AREA.sha256,
    path=f"data/{LOCAL_AREA.hf_path}",
    dataset=LOCAL_AREA.dataset,
)
PINNED = {f.name: f for f in (NATIONAL_FILE, LOCAL_AREA_FILE)}


def cache_path(cache: Path, sha256: str) -> Path:
    if len(sha256) != 64 or set(sha256) - set("0123456789abcdef"):
        raise DatasetCacheError(f"not a SHA-256: {sha256!r}")
    return Path(cache) / "sha256" / sha256


def managed_download(pinned: PinnedFile) -> Path:
    """The file as a local run fetches it: policyengine.py's managed download
    into ``./data/`` under the repository root, with the token from the
    environment. policyengine.py refuses bytes that do not hash to its pin."""
    from policyengine.provenance.dataset_materialization import (
        materialize_dataset,
    )

    with contextlib.chdir(ROOT):
        return Path(materialize_dataset("uk", pinned.dataset).path).resolve()


def fetch(
    pinned: PinnedFile,
    download: Callable[[PinnedFile], Path] = managed_download,
    sleep: Callable[[float], None] = time.sleep,
) -> Path:
    """``download``, tried again after a failure of the network or of Hugging
    Face (an ``OSError``, as every ``requests`` error is), with doubling
    waits. A rejected token, a missing file or other bytes are not tried
    again: policyengine.py raises those as another kind of error."""
    wait = FIRST_WAIT_S
    for attempt in range(1, ATTEMPTS + 1):
        try:
            return download(pinned)
        except OSError as error:
            if attempt == ATTEMPTS:
                raise DatasetCacheError(
                    f"the {pinned.name} could not be downloaded: "
                    f"{type(error).__name__} on every attempt"
                ) from error
            sleep(wait)
            wait = min(2 * wait, LONGEST_WAIT_S)
    raise AssertionError("unreachable")


def copy_checked(
    source: Path, target: Path, pinned: PinnedFile, where: str
) -> Path:
    """``source`` copied to ``target``, which appears only once every byte
    written hashes to the pin."""
    target.parent.mkdir(parents=True, exist_ok=True)
    part = target.with_name(f".{target.name}.{uuid.uuid4().hex}.part")
    digest = hashlib.sha256()
    try:
        with source.open("rb") as read, part.open("wb") as write:
            while block := read.read(BLOCK):
                digest.update(block)
                write.write(block)
        if digest.hexdigest() != pinned.sha256:
            raise DatasetCacheError(
                f"the {pinned.name} {where} has SHA-256 "
                f"{digest.hexdigest()}, not the pinned {pinned.sha256}"
            )
        os.replace(part, target)
    finally:
        part.unlink(missing_ok=True)
    return target


def clear_leftovers(
    cache: Path, now: Callable[[], float] = time.time
) -> list[str]:
    """Remove unfinished copies (``copy_checked``'s ``.part`` files) that a
    container stopped mid-copy left in the cache: only the priming container
    writes there, and an unfinished copy is never used, since a file appears
    only whole. Returns their names."""
    removed = []
    folder = Path(cache) / "sha256"
    for part in sorted(folder.glob(".*.part")) if folder.is_dir() else ():
        if now() - part.stat().st_mtime > LEFTOVER_AGE_S:
            part.unlink(missing_ok=True)
            removed.append(part.name)
    return removed


def ensure_cached(
    files: Iterable[PinnedFile],
    cache: Path,
    fetch: Callable[[PinnedFile], Path] = fetch,
) -> dict[str, str]:
    """Each file in the cache under its SHA-256: ``{name: "reused" or
    "downloaded"}``. A cached file whose bytes no longer hash to its name is
    fetched again; other bytes are never kept."""
    done = {}
    for pinned in files:
        path = cache_path(cache, pinned.sha256)
        if path.is_file() and sha256_file(path) == pinned.sha256:
            done[pinned.name] = "reused"
            continue
        copy_checked(fetch(pinned), path, pinned, "that was downloaded")
        done[pinned.name] = "downloaded"
    return done


def seed(pinned: PinnedFile, cache: Path, root: Path = ROOT) -> Path:
    """The cached file copied to where policyengine.py looks for it, under
    ``root``. Raises when it is not cached or its bytes are wrong: a run
    never downloads a dataset."""
    source = cache_path(cache, pinned.sha256)
    if not source.is_file():
        raise DatasetCacheError(
            f"the {pinned.name} is not in the dataset cache: fill it first "
            "(modal-run --prime)"
        )
    return copy_checked(
        source, Path(root) / pinned.path, pinned, "in the dataset cache"
    )
