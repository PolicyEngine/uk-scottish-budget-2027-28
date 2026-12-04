"""Command line.

``scottish-budget generate --placeholder``: the pre-release file.
``scottish-budget generate --reforms ID``: one measure through the engine
  (heavy: take the lock, one measure per process), written as a partial.
``scottish-budget generate --package provisional|final``: the scored
  measures together, for the figures that do not add across measures.
``scottish-budget generate --councils --reforms ID``: one measure by
  council, on the local-area file (heavy: take the lock). The package is not
  run by council: its council cells would give back a measure's withheld
  ones by subtraction.
``scottish-budget modal-run --measures ID [ID ...] [--councils [ID ...]]
  [--package provisional|final]``: the same runs on Modal, one container
  each, into the same partials (no lock; docs/RUNBOOK.md, Runs on Modal).
``scottish-budget combine [--provisional] [--official CSV]``: partials into
  results.json and receipt.json.
``scottish-budget freeze [--dataset PATH]``: the G0 record (fetches the
  certified file as runs do).
``scottish-budget reconcile --official CSV``: G3 gaps.
``scottish-budget council-check``: the council table's disclosure check,
  council by council, into data_outputs/ (bands and reasons, no counts).
``scottish-budget outlook [--projections FILE]``: the pre-measures outlook
  (heavy without ``--projections``: one simulation, under the lock).
"""

import argparse
import functools
import json
import sys
from pathlib import Path

from scottish_budget.engine import repo_path
from scottish_budget.publication import manifest

# Under the repository root whatever directory a command starts in (G4
# leaves the shell in dashboard/). Output names paths relative to the root.
ROOT = Path(__file__).resolve().parents[2]
DEFAULT_OUT = ROOT / "dashboard" / "public" / "data" / "results.json"
DEFAULT_RECONCILIATION = ROOT / "data_outputs" / "reconciliation.csv"
DEFAULT_COUNCIL_CHECK = ROOT / "data_outputs" / "council_check.md"


def _generate(args) -> int:
    from scottish_budget.pipeline import (
        PARTIAL_DIR,
        placeholder_results,
        run_one,
        write,
    )

    if args.councils:
        return _generate_councils(args)
    if args.dataset_sha256 and not args.dataset:
        print("--dataset-sha256 needs --dataset", file=sys.stderr)
        return 2
    if args.dataset:
        from scottish_budget.data_build import DATA_BUILD
        from scottish_budget.engine import check_dataset

        check_dataset(args.dataset, args.dataset_sha256 or DATA_BUILD.sha256)
    if args.placeholder and (args.reforms or args.package):
        # Else it would overwrite results.json with the pre-release file
        # and exit 0, as if the run had happened
        print(
            "error: --placeholder writes the pre-release file and takes "
            "neither --reforms nor --package: run those without it.",
            file=sys.stderr,
        )
        return 2
    if args.placeholder:
        results = placeholder_results()
        path = write(results, args.out)
        print(json.dumps({"written": repo_path(path), **manifest(results)}))
        return 0
    if args.reforms and not _known_measure(args.reforms):
        return 2
    if args.package and args.reforms:
        print(
            "error: give --reforms ID or --package MODE, not both: the "
            "package runs every measure in its mode.",
            file=sys.stderr,
        )
        return 2
    if args.package:
        from scottish_budget.pipeline import run_package

        path = run_package(
            args.package == "provisional",
            args.dataset,
            args.partial_dir or PARTIAL_DIR,
        )
        print(json.dumps({"partial": repo_path(path)}))
        return 0
    if not args.reforms:
        print(
            "Give --placeholder, or --reforms ID for one measure per "
            "process (docs/RUNBOOK.md).",
            file=sys.stderr,
        )
        return 2
    path = run_one(args.reforms, args.dataset, args.partial_dir or PARTIAL_DIR)
    print(json.dumps({"partial": repo_path(path)}))
    from scottish_budget.pipeline import changes_nobody

    if changes_nobody(json.loads(path.read_text())):
        print(
            f"warning: {args.reforms} changes no Scottish household's net "
            "income by more than £1 in any policy year. Check its values "
            "(G1): a measure equal to current law belongs in the ledger as "
            "a baseline row (in_baseline=True with its origin, route "
            "'ledger', calculator=False, placeholder=False: docs/RUNBOOK.md).",
            file=sys.stderr,
        )
    return 0


def _known_measure(measure_id) -> bool:
    from scottish_budget.reforms import MEASURES

    if measure_id in {m.id for m in MEASURES}:
        return True
    print(f"error: no measure {measure_id!r}", file=sys.stderr)
    return False


def _generate_councils(args) -> int:
    """One measure by council on the local-area file."""
    from scottish_budget.pipeline import PARTIAL_DIR, run_councils

    if (
        args.dataset
        or args.dataset_sha256
        or args.placeholder
        or args.package
        or not args.reforms
    ):
        print(
            "--councils runs one measure on the pinned local-area file: give "
            "--reforms ID, without --dataset or --placeholder. The package is "
            "not run by council.",
            file=sys.stderr,
        )
        return 2
    if not _known_measure(args.reforms):
        return 2
    path = run_councils(args.reforms, args.partial_dir or PARTIAL_DIR)
    print(json.dumps({"partial": repo_path(path)}))
    return 0


def _modal_run(args) -> int:
    """The runs on Modal: plan, check, send, write (``modal_runner``)."""
    from scottish_budget import modal_runner
    from scottish_budget.pipeline import PARTIAL_DIR

    # --councils with no ids: the --measures by council too.
    councils = args.measures if args.councils == [] else args.councils or []
    runs_asked = bool(args.measures or councils or args.package)
    if args.prime == runs_asked or (
        args.councils is not None and not councils
    ):
        print(
            "Give --measures ID [ID ...] (with --councils for the same ones "
            "by council), --councils ID [ID ...] or --package MODE; or "
            "--prime alone, which fills the dataset cache and runs nothing "
            "(docs/RUNBOOK.md).",
            file=sys.stderr,
        )
        return 2
    ids = dict.fromkeys([*args.measures, *councils])
    if not all([_known_measure(measure_id) for measure_id in ids]):
        return 2
    runs = modal_runner.plan(args.measures, councils, args.package)
    out_dir = args.partial_dir or PARTIAL_DIR
    # Lines as they come, also into a file or a pipe.
    say = functools.partial(print, flush=True)
    session = functools.partial(
        modal_runner.modal_session, modal_output=args.modal_output
    )
    if args.dry_run:
        files = modal_runner.PINNED_FILES if args.prime else None
        return modal_runner.dry_run(runs, out_dir, say, files=files)
    if args.prime:
        return modal_runner.prime(say, session)
    return modal_runner.modal_run(runs, out_dir, say, session)


def _combine(args) -> int:
    from scottish_budget.pipeline import (
        PARTIAL_DIR,
        choose_costings,
        combine,
        last_costings,
        write,
    )

    # Before writing: a plain combine after one that read other costings
    # (a G5 correction) refuses rather than undo the correction; a named
    # file other than the last one read is pointed out.
    receipt_path = args.out.with_name("receipt.json")
    official = choose_costings(args.official, receipt_path)
    last = last_costings(receipt_path)
    if official is not None and last and last != repo_path(official):
        print(
            f"note: the last combine here read the costings in {last}; "
            f"this one reads {repo_path(official)}.",
            file=sys.stderr,
        )
    results, receipt = combine(
        provisional=args.provisional,
        out_dir=args.partial_dir or PARTIAL_DIR,
        with_households=not args.no_households,
        official=official,
        # Without the flag, the published views decide
        with_councils=False if args.no_councils else None,
    )
    path = write(results, args.out)
    write(receipt, path.with_name("receipt.json"))
    print(
        json.dumps(
            {
                "written": repo_path(path),
                **manifest(results),
                "official_costings": receipt["official_costings"],
                # A partial G2: measures whose runs have not finished.
                **(
                    {"not_yet_run": receipt["not_yet_run"]}
                    if receipt.get("not_yet_run")
                    else {}
                ),
                # Runs that move nobody's income by more than £1 (G1 check).
                **(
                    {"changes_nobody": receipt["changes_nobody"]}
                    if receipt.get("changes_nobody")
                    else {}
                ),
                # Rows still marked placeholder are left out of the file. A
                # statement line among them needs placeholder=False (G1),
                # a ledger row too: it is then listed, not modelled.
                **(
                    {"placeholders_dropped": receipt["placeholders_dropped"]}
                    if receipt.get("placeholders_dropped")
                    else {}
                ),
            }
        )
    )
    return 0


def _freeze(args) -> int:
    from scottish_budget.engine import git_identity, pair_record

    if args.dataset_sha256 and not args.dataset:
        print("--dataset-sha256 needs --dataset", file=sys.stderr)
        return 2
    # The dataset file is checked against DATA_BUILD's SHA-256 whatever
    # --dataset-sha256 says; with no --dataset, it is fetched as runs do.
    record = {
        **git_identity(),
        **pair_record(args.dataset, args.dataset_sha256),
    }
    print(json.dumps(record, indent=2))
    return 0 if record["engine_matches_build"] else 1


def _council_check(args) -> int:
    from scottish_budget.council_check import council_check

    results = json.loads(Path(args.results).read_text())
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(council_check(results))
    print(json.dumps({"written": repo_path(out)}))
    return 0


def _reconcile(args) -> int:
    from scottish_budget.reconcile import (
        read_official,
        reconcile,
        unreasoned,
        write_rows,
    )

    results = json.loads(Path(args.results).read_text())
    rows = reconcile(results, read_official(args.official))
    write_rows(rows, args.out)
    flagged = unreasoned(rows)
    print(
        json.dumps(
            {
                "written": repo_path(args.out),
                "rows": len(rows),
                "flagged": len(flagged),
            }
        )
    )
    for row in flagged:
        print(
            f"  {row['measure_id']} {row['year']}: {row['flag']}",
            file=sys.stderr,
        )
    return 1 if flagged else 0


def _outlook(args) -> int:
    from scottish_budget import outlook

    if args.projections:
        projections = json.loads(Path(args.projections).read_text())
    else:
        projections = outlook.run_projections(args.dataset)
        saved = outlook.save_projections(projections)
        print(json.dumps({"projections": repo_path(saved)}))
    written = outlook.write_outlook(
        outlook.build_outlook(projections), args.out
    )
    print(json.dumps({"written": repo_path(written)}))
    return 0


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="scottish-budget")
    sub = parser.add_subparsers(dest="command", required=True)

    gen = sub.add_parser("generate", help="Placeholder file, or one measure")
    gen.add_argument("--placeholder", action="store_true")
    gen.add_argument("--reforms", metavar="ID", help="One measure id")
    gen.add_argument(
        "--package",
        choices=("provisional", "final"),
        help="All scored measures together (winners, poverty, bands)",
    )
    gen.add_argument(
        "--councils",
        action="store_true",
        help="One measure by council, on the local-area file (with --reforms)",
    )
    gen.add_argument("--dataset", type=Path, help="Explicit dataset path")
    gen.add_argument("--dataset-sha256", help="Refuse a different file")
    gen.add_argument("--partial-dir", type=Path)
    gen.add_argument("--out", type=Path, default=DEFAULT_OUT)
    gen.set_defaults(func=_generate)

    mod = sub.add_parser(
        "modal-run",
        help="The runs on Modal, one container each, into the same partials",
    )
    mod.add_argument(
        "--measures",
        nargs="+",
        default=[],
        metavar="ID",
        help="National runs of these measures",
    )
    mod.add_argument(
        "--councils",
        nargs="*",
        metavar="ID",
        help="Council runs too: of the --measures, or of the ids given",
    )
    mod.add_argument(
        "--package",
        choices=("provisional", "final"),
        help="The package run, in this mode",
    )
    mod.add_argument(
        "--prime",
        action="store_true",
        help="Fill the dataset cache on Modal and run nothing",
    )
    mod.add_argument(
        "--dry-run",
        action="store_true",
        help="The plan and the checks, without contacting Modal",
    )
    mod.add_argument(
        "--modal-output",
        action="store_true",
        help="Also show Modal's own output (image build, container logs)",
    )
    mod.add_argument("--partial-dir", type=Path)
    mod.set_defaults(func=_modal_run)

    com = sub.add_parser("combine", help="Partials into results.json")
    com.add_argument("--provisional", action="store_true", help="G2 figures")
    com.add_argument("--no-households", action="store_true")
    com.add_argument(
        "--no-councils",
        action="store_true",
        help="Leave the council partials out: a national-only file "
        "(without it, the published views decide)",
    )
    com.add_argument(
        "--official",
        type=Path,
        help=(
            "Official costings file. After a correction, name the corrected "
            "file in every later combine: a plain combine refuses until then"
        ),
    )
    com.add_argument("--partial-dir", type=Path)
    com.add_argument("--out", type=Path, default=DEFAULT_OUT)
    com.set_defaults(func=_combine)

    frz = sub.add_parser("freeze", help="Print the G0 record")
    frz.add_argument("--dataset", type=Path)
    frz.add_argument("--dataset-sha256", help="Must be DATA_BUILD's")
    frz.set_defaults(func=_freeze)

    chk = sub.add_parser(
        "council-check",
        help="The council table's disclosure check, council by council",
    )
    chk.add_argument("--results", type=Path, default=DEFAULT_OUT)
    chk.add_argument("--out", type=Path, default=DEFAULT_COUNCIL_CHECK)
    chk.set_defaults(func=_council_check)

    rec = sub.add_parser("reconcile", help="G3 gaps against official costings")
    rec.add_argument("--official", type=Path, required=True)
    rec.add_argument("--results", type=Path, default=DEFAULT_OUT)
    rec.add_argument("--out", type=Path, default=DEFAULT_RECONCILIATION)
    rec.set_defaults(func=_reconcile)

    out = sub.add_parser(
        "outlook",
        help="The pre-measures outlook: the baseline year by year (heavy)",
    )
    out.add_argument(
        "--projections",
        type=Path,
        help="Saved projections: build the public file only (no engine)",
    )
    out.add_argument("--dataset", type=Path, help="Explicit dataset path")
    out.add_argument(
        "--out",
        type=Path,
        default=ROOT / "dashboard" / "public" / "data" / "outlook.json",
    )
    out.set_defaults(func=_outlook)

    args = parser.parse_args(argv)
    if not Path.cwd().resolve().is_relative_to(ROOT):
        # This command runs the code, data and outputs of the checkout it
        # is installed from (ROOT): run from another checkout, it would
        # quietly use this one's.
        print(
            f"error: this scottish-budget belongs to the {ROOT.name} "
            "checkout and the working directory is outside it. Run `uv run "
            "--extra model scottish-budget ...` inside the checkout you mean.",
            file=sys.stderr,
        )
        return 2
    from scottish_budget.engine import DatasetMismatch, EngineMismatch
    from scottish_budget.modal_runner import ModalRunError
    from scottish_budget.outlook import OutlookError
    from scottish_budget.partials import (
        LaunchRunning,
        PartialKept,
        RecoveryPending,
    )
    from scottish_budget.pipeline import CombineError
    from scottish_budget.publication import PublicationError
    from scottish_budget.reconcile import ReconcileError

    try:
        return args.func(args)
    except (
        CombineError,
        DatasetMismatch,
        EngineMismatch,
        FileNotFoundError,
        LaunchRunning,
        ModalRunError,
        OutlookError,
        PartialKept,
        PublicationError,
        RecoveryPending,
        ReconcileError,
    ) as error:
        # One line, no traceback: output is pasted into PR comments, and a
        # traceback names local directories.
        print(f"error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
