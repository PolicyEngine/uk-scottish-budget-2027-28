#!/usr/bin/env python3
"""Smoke-test the Modal route of the Budget-day runs on invented data.

It needs no secret and loads no survey data: it has an app and a Volume of its
own, and the runs' dataset cache is not touched. In turn it checks

1. the image: the repository lies at /app, the pinned engine and bundle are
   installed, and a partial made there would carry this checkout's
   fingerprints (else ``combine`` would refuse it);
2. the Volume: an invented file is cached by its SHA-256 and reused, and a run
   can read it but not write there;
3. one ordered map: results in the order they were sent, with the error of a
   run that is refused on purpose in its place (Modal's log shows it too);
4. the runner: every kind of run side by side, each partial written here byte
   for byte as it came back.

Run it from the repository root, on the commit the runs will use. The first
time after ``uv.lock`` or ``pyproject.toml`` changes it builds the image, which
can take 12 minutes; the runs then start from the built one.

    uv run --extra model --with modal==1.6.2 python scripts/modal_smoke.py
"""

import argparse
import sys
import tempfile
from pathlib import Path

from scottish_budget import fingerprint, modal_runner
from scottish_budget import modal_limits as limits
from scottish_budget.data_build import DATA_BUILD
from scottish_budget.modal_runner import ModalRunError, Run, RunFailed
from scottish_budget.reforms import MEASURES


def check(holds: bool, what: str, came=()) -> None:
    """Say that ``what`` holds, or stop, with the errors among ``came``."""
    if not holds:
        errors = [
            f" ({modal_runner.error_line(returned)})"
            for returned in came
            if isinstance(returned, BaseException)
        ]
        raise ModalRunError(f"the smoke test failed: {what}{''.join(errors)}")
    print(f"ok: {what}", flush=True)


def check_image(app) -> None:
    found = app.smoke_image.remote()
    check(
        found["root"] == limits.REMOTE_ROOT,
        f"image: the repository lies at {limits.REMOTE_ROOT}",
    )
    check(
        found["versions"]
        == {
            "policyengine": DATA_BUILD.policyengine,
            "policyengine-uk": DATA_BUILD.engine,
            "policyengine-core": DATA_BUILD.core,
        },
        "image: the pinned engine and bundle are installed",
    )
    check(
        found["pipeline"] == fingerprint.pipeline_fingerprint()
        and found["forecast"] == fingerprint.forecast_fingerprint()
        and found["measures"]
        == {m.id: fingerprint.measure_fingerprint(m) for m in MEASURES},
        "image: its partials would carry this checkout's fingerprints",
    )


def check_volume(app) -> None:
    app.smoke_prime.remote()
    check(
        app.smoke_prime.remote() == {app.SMOKE_FILE.name: "reused"},
        "Volume: the invented file is cached by its SHA-256 and reused",
    )


def check_map(app) -> None:
    sent = ["first.json", app.SMOKE_REFUSED, "councils/last.json"]
    came = list(
        app.smoke_run.map(sent, order_outputs=True, return_exceptions=True)
    )
    check(
        came[0] == [(sent[0], app.smoke_partial(sent[0]))]
        and came[2] == [(sent[2], app.smoke_partial(sent[2]))],
        "ordered map: each result in its place, its file read from a "
        "read-only Volume",
        came,
    )
    check(
        isinstance(came[1], RunFailed)
        and str(came[1]) == "CombineError: an invented refusal.",
        "ordered map: a refused run's error in its place, the others whole",
    )


def check_runner(app, root: Path) -> None:
    runs = [
        Run(limits.NATIONAL, "smoke", "smoke.json"),
        Run(limits.PACKAGE, "package", "package.json"),
        Run(limits.COUNCILS, "smoke", "councils/smoke.json"),
    ]

    def remote(kind, arguments):
        return app.smoke_run.map(
            arguments, order_outputs=True, return_exceptions=True
        )

    for run, returned in modal_runner.collect(remote, runs):
        what = f"runner: {run.path} written as it came back"
        sent = app.smoke_partial(run.path)
        if returned != [(run.path, sent)]:
            check(False, what, [returned])
        written = modal_runner.write_partial(root / run.path, sent)
        check(written.read_bytes() == sent, what)


def smoke(root: Path) -> None:
    modal = modal_runner.import_modal()
    from scottish_budget import modal_app as app

    with modal.enable_output(), app.smoke_app.run():
        check_image(app)
        check_volume(app)
        check_map(app)
        check_runner(app, root)
        print("The Modal route works on invented data.", flush=True)
        return
    # Modal's app.run() swallows a Ctrl-C.
    raise ModalRunError("the smoke test was stopped")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.parse_args(argv)
    try:
        with tempfile.TemporaryDirectory(prefix="modal-smoke-") as folder:
            smoke(Path(folder))
    except (ModalRunError, RunFailed) as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
