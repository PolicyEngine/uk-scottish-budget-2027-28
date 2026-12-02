"""How partials reach a folder that local runs and modal-run share
(``scottish_budget.partials``)."""

import os
import threading
import time
from pathlib import Path

import pytest

from scottish_budget import partials

NOW = 1_000_000.0
LATER = NOW + 60.0
EARLIER = NOW - 60.0


def _set_mtime(path: Path, when: float) -> None:
    os.utime(path, (when, when))


def files(folder: Path) -> list[str]:
    return sorted(
        p.name
        for p in folder.iterdir()
        if p.name not in {partials.WRITE_LOCK, partials.LAUNCH_LOCK}
    )


# --- One partial ------------------------------------------------------------


def test_a_partial_is_written_whole_or_not_at_all(tmp_path, monkeypatch):
    path = tmp_path / "a.json"
    path.write_bytes(b"as it was")

    def full(source, destination):
        raise OSError(28, "No space left on device")

    monkeypatch.setattr(os, "replace", full)
    with pytest.raises(OSError):
        partials.save_partial(path, b"new", tmp_path, time.time() + 60)
    assert path.read_bytes() == b"as it was"
    assert files(tmp_path) == ["a.json"]


def test_a_partial_another_run_wrote_since_is_kept(tmp_path):
    path = tmp_path / "a.json"
    path.write_bytes(b"newer")
    _set_mtime(path, LATER)
    with pytest.raises(partials.PartialKept, match="a.json was written"):
        partials.save_partial(path, b"late", tmp_path, NOW)
    assert path.read_bytes() == b"newer"
    _set_mtime(path, EARLIER)
    partials.save_partial(path, b"next", tmp_path, NOW)
    assert path.read_bytes() == b"next"


def test_the_check_and_the_write_are_one_step(tmp_path, monkeypatch):
    """Nothing writes the folder between a run's check that its partial is the
    newest and its write: a second write waits."""
    path = tmp_path / "package.json"
    steps = []
    real = partials.write_atomic
    checked = threading.Event()

    def slow_write(target, data):
        checked.set()
        time.sleep(0.2)  # the second write is trying to start meanwhile
        steps.append(data)
        return real(target, data)

    monkeypatch.setattr(partials, "write_atomic", slow_write)

    def second():
        checked.wait(5)
        partials.save_partial(path, b"second", tmp_path, time.time() + 60)

    thread = threading.Thread(target=second)
    thread.start()
    partials.save_partial(path, b"first", tmp_path, time.time())
    thread.join(5)
    assert steps == [b"first", b"second"]
    assert path.read_bytes() == b"second"


# --- The locks ---------------------------------------------------------------


def test_a_reader_waits_for_a_writer_and_readers_share(tmp_path):
    order = []
    with partials.partials_lock(tmp_path):
        reader = threading.Thread(target=lambda: order.append(_read(tmp_path)))
        reader.start()
        reader.join(0.2)
        assert order == []  # it waits
    reader.join(5)
    assert order == ["read"]
    with partials.partials_lock(tmp_path, shared=True):
        with partials.partials_lock(tmp_path, shared=True):
            pass


def _read(folder: Path) -> str:
    with partials.partials_lock(folder, shared=True):
        return "read"


def test_a_reader_makes_no_folder(tmp_path):
    with partials.partials_lock(tmp_path / "nowhere", shared=True):
        pass
    assert not (tmp_path / "nowhere").exists()


# --- A set of partials --------------------------------------------------------


@pytest.fixture
def councils(tmp_path):
    folder = tmp_path / "councils"
    folder.mkdir()
    (folder / "old.json").write_bytes(b"old")
    return folder


def test_a_set_is_promoted_beside_the_others(tmp_path, councils):
    entries = [(councils / "a.json", b"a"), (councils / "b.json", b"b")]
    partials.promote_set(councils, entries, tmp_path, NOW)
    assert {
        name: (councils / name).read_bytes() for name in files(councils)
    } == {"a.json": b"a", "b.json": b"b", "old.json": b"old"}
    # Only the folder itself is left: no set in progress, none aside.
    assert [p.name for p in tmp_path.iterdir() if p.is_dir()] == ["councils"]


def test_a_first_set_needs_no_folder(tmp_path):
    folder = tmp_path / "councils"
    partials.promote_set(folder, [(folder / "a.json", b"a")], tmp_path, NOW)
    assert (folder / "a.json").read_bytes() == b"a"


def test_a_failure_in_the_swap_leaves_the_set_as_it_was(
    tmp_path, councils, monkeypatch
):
    """The second of the two renames fails: the old set is put back, and the
    unfinished new one is gone."""
    real = os.rename
    calls = []

    def rename(source, destination):
        calls.append(Path(destination).name)
        if Path(destination) == councils and len(calls) == 2:
            raise OSError(5, "Input/output error")
        return real(source, destination)

    monkeypatch.setattr(os, "rename", rename)
    with pytest.raises(OSError):
        partials.promote_set(
            councils, [(councils / "a.json", b"a")], tmp_path, NOW
        )
    monkeypatch.undo()
    assert files(councils) == ["old.json"]
    assert [p.name for p in tmp_path.iterdir() if p.is_dir()] == ["councils"]


def test_a_killed_swap_is_put_back_by_the_next_set(tmp_path, councils):
    """Killed between the two renames: the old set is aside, the folder is
    missing, and an unfinished new set may be beside it."""
    os.rename(councils, tmp_path / ".councils.abc.old")
    (tmp_path / ".councils.abc.new").mkdir()
    folder = tmp_path / "councils"
    partials.promote_set(folder, [(folder / "a.json", b"a")], tmp_path, NOW)
    assert files(folder) == ["a.json", "old.json"]
    assert [p.name for p in tmp_path.iterdir() if p.is_dir()] == ["councils"]


def test_a_local_write_puts_back_a_set_left_aside(tmp_path, councils):
    """A local council run after an interrupted swap: the parked set comes
    back before the new partial is written, so nothing is lost."""
    os.rename(councils, tmp_path / ".councils.abc.old")
    partials.save_partial(
        councils / "a.json", b"a", tmp_path, time.time() + 60, recover=councils
    )
    assert files(councils) == ["a.json", "old.json"]
    assert (councils / "old.json").read_bytes() == b"old"
    assert [p.name for p in tmp_path.iterdir() if p.is_dir()] == ["councils"]


def test_a_folder_made_again_beside_a_set_left_aside_is_not_guessed(
    tmp_path, councils
):
    """The set aside has files the folder does not: neither is put back or
    dropped, and whoever runs is told."""
    os.rename(councils, tmp_path / ".councils.abc.old")
    councils.mkdir()
    (councils / "a.json").write_bytes(b"a")
    for recover in (
        lambda: partials.save_partial(
            councils / "b.json",
            b"b",
            tmp_path,
            time.time() + 60,
            recover=councils,
        ),
        lambda: partials.promote_set(
            councils, [(councils / "b.json", b"b")], tmp_path, NOW
        ),
    ):
        with pytest.raises(partials.RecoveryPending, match="set aside in"):
            recover()
    assert files(councils) == ["a.json"]
    assert files(tmp_path / ".councils.abc.old") == ["old.json"]


def test_a_finished_swap_is_tidied(tmp_path, councils):
    """Killed after the second rename: the folder grew from the set aside, so
    it is dropped."""
    (tmp_path / ".councils.abc.old").mkdir()
    (tmp_path / ".councils.abc.old" / "old.json").write_bytes(b"old")
    partials.promote_set(
        councils, [(councils / "a.json", b"a")], tmp_path, NOW
    )
    assert files(councils) == ["a.json", "old.json"]
    assert [p.name for p in tmp_path.iterdir() if p.is_dir()] == ["councils"]


def test_a_set_with_one_newer_partial_leaves_all_of_them(tmp_path, councils):
    newer = councils / "a.json"
    newer.write_bytes(b"newer")
    _set_mtime(newer, LATER)
    with pytest.raises(partials.PartialKept):
        partials.promote_set(
            councils,
            [(newer, b"late"), (councils / "b.json", b"b")],
            tmp_path,
            NOW,
        )
    assert files(councils) == ["a.json", "old.json"]
    assert newer.read_bytes() == b"newer"
