"""Generate results.json: placeholder figures now, model figures on the day.

``placeholder_results()`` builds the file the dashboard reads before the
Budget, from the registry, with illustrative numbers that are flagged as
placeholders at every level.

On the day, each measure is run in its own process
(``scottish-budget generate --reforms ID``, which calls ``run_one``) and
writes a partial file; ``combine()`` merges the partials with the registry
rows, the meta block and the example households into results.json, and
writes a receipt beside it.

- ``combine(provisional=True)`` (G2): every computed measure with
  ``placeholder=False`` gets its figures, with status ``provisional``.
- ``combine()`` (G4): only measures signed off (``publish=True``) get
  figures, with status ``published``; computed but unsigned measures are
  listed as ``provisional`` with no figures.
"""

import datetime as dt
import hashlib
import json
from pathlib import Path

from scottish_budget import __version__
from scottish_budget.data_build import DATA_BUILD, LABEL
from scottish_budget.data_limits import blocking_limits, data_limit
from scottish_budget.engine import (
    check_engine,
    git_identity,
    installed_versions,
    pinned_dataset,
    repo_path,
)
from scottish_budget.fingerprint import (
    forecast_fingerprint,
    measure_fingerprint,
    pipeline_fingerprint,
)
from scottish_budget.forecast import forecast_record
from scottish_budget.household import presets
from scottish_budget.publication import (
    BAND_30_PLUS,
    DISCLOSURE_FLOOR,
    HEADLINE_FLOOR,
    apply_floor,
    manifest,
    results_text,
    validate_results,
)
from scottish_budget.reforms import (
    MEASURES,
    Measure,
    measure,
    not_computable_reason,
)
from scottish_budget.years import BASIS, POLICY_YEARS, fiscal_year_label

ROOT = Path(__file__).resolve().parents[2]
PARTIAL_DIR = ROOT / "data_outputs" / "partials"

# The pinned bundle (``data_build.DATA_BUILD``), for the placeholder file
# only. A model run records what is installed (``installed_versions``) and
# what the simulation loaded (the partials' provenance).
# tests/test_provenance.py checks these against uv.lock.
LOCKED_ENGINE = {
    "policyengine": DATA_BUILD.policyengine,
    "policyengine_uk": DATA_BUILD.engine,
    "dataset": DATA_BUILD.id,
    "engine_label": LABEL,
}

ROUTE_LABELS = {
    "dashboard-param": "Modelled",
    "dashboard-structural": "Modelled",
    "ledger": "Recorded, not modelled",
    "not-computable": "Not computable",
    "needs-pe-uk-first": "Needs a model change first",
}


class CombineError(RuntimeError):
    pass


def _seed(*parts) -> int:
    digest = hashlib.sha256("/".join(map(str, parts)).encode()).hexdigest()
    return int(digest[:8], 16)


def _placeholder_amount(m: Measure, year: int) -> float:
    """An illustrative £bn figure of the measure's own sign, 0.01 to 0.30."""
    size = (_seed(m.id, year) % 30 + 1) / 100
    return round(m.placeholder_sign * size, 2)


def _status(m: Measure) -> tuple[str, str | None]:
    blocking = blocking_limits(m.data_limits)
    if m.route == "not-computable" or blocking:
        reasons = [limit.reason for limit in blocking] or [m.basis_note]
        return "not-computable", " ".join(reasons)
    if m.route == "ledger":
        return "ledger", None
    if m.route == "needs-pe-uk-first":
        return "pending", "The model cannot represent this measure yet."
    if m.placeholder:
        return "placeholder", None
    if not_computable_reason(m) is not None:
        # Out of placeholder but nothing to run (G1 not finished, or only a
        # baseline change): no partial is expected and no figure is shown,
        # never a £0 cost.
        if m.reform.has_custom_baseline():
            return "pending", "Not run: the measure changes only its baseline."
        return "pending", "Not run yet: no parameter values or modifier."
    return "provisional", None


def _measure_row(m: Measure) -> dict:
    status, reason = _status(m)
    figures = None
    if status == "placeholder":
        figures = [
            {
                "year": y,
                "label": fiscal_year_label(y),
                "value_bn": _placeholder_amount(m, y),
                # Illustrative, as the figure is.
                "survey_households": BAND_30_PLUS,
            }
            for y in POLICY_YEARS
        ]
    note = m.basis_note if m.basis_note and m.basis_note != reason else None
    return {
        "id": m.id,
        "name": m.reform.name,
        "description": m.reform.description,
        "route": m.route,
        "route_label": ROUTE_LABELS[m.route],
        "cause": m.cause,
        "topic": m.topic,
        "likelihood": m.likelihood,
        "in_baseline": m.in_baseline,
        "calculator": m.calculator,
        "issues": list(m.issues),
        "status": status,
        "reason": reason,
        "basis_note": note,
        # The data limits that leave the measure computable: the Method tab
        # states them (a blocking limit's reason is the measure's reason).
        "caveats": [
            data_limit(i).reason
            for i in m.data_limits
            if not data_limit(i).blocks
        ],
        "first_year": m.first_year,
        "placeholder": m.placeholder,
        "publish": m.publish,
        "budgetary_impact": figures,
    }


def _placeholder_cells(rows: list[dict]) -> list[dict]:
    cells = []
    for row in rows:
        if row["status"] != "placeholder":
            continue
        sign = measure(row["id"]).placeholder_sign or 1
        for year in POLICY_YEARS:
            for decile in range(1, 11):
                seed = _seed(row["id"], year, decile)
                # A household's gain is the government's cost.
                gain = -sign * (seed % 200 + 1) / 4
                # Illustrative: some top-decile cells rest on too few survey
                # households, to show a withheld cell.
                thin = decile == 10 and seed % 5 == 0
                cells.append(
                    {
                        "measure_id": row["id"],
                        "year": year,
                        "decile": decile,
                        "avg_change_gbp": round(gain, 2),
                        "pct_change": round(gain / 400, 3),
                        "n_survey_households": 2 if thin else 150,
                    }
                )
    return apply_floor(cells)


def _placeholder_households() -> list[dict]:
    """Preset labels only: every value is null until the model runs."""
    return [
        {
            "id": key,
            "label": preset["label"],
            "year": preset["year"],
            "baseline_net_income": None,
            "reform_net_income": None,
            "change": None,
            "rest_of_uk_net_income": None,
            "scotland_minus_rest_of_uk": None,
        }
        for key, preset in presets().items()
    ]


def _years_meta() -> list[dict]:
    return [{"year": y, "label": fiscal_year_label(y)} for y in POLICY_YEARS]


def _forecast_meta() -> dict:
    record = forecast_record()
    return {"vintage": record["vintage"], "source_url": record["source_url"]}


def placeholder_results() -> dict:
    rows = [_measure_row(m) for m in MEASURES]
    results = {
        "meta": {
            "status": "pre-release template",
            "placeholder": True,
            "notice": (
                "Pre-release template: placeholder figures. Not a costing "
                "of the Scottish Budget 2027-28."
            ),
            "generated_by": f"scottish_budget {__version__}",
            **LOCKED_ENGINE,
            "dataset_sha256": None,
            "forecast": _forecast_meta(),
            "basis": BASIS,
            "years": _years_meta(),
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
        },
        "measures": rows,
        "decile_impact": _placeholder_cells(rows),
        "winners_losers": [],
        "poverty": [],
        "council_tax_bands": [],
        "scotland_vs_rest_of_uk": [],
        "official_costings": [],
        "households": _placeholder_households(),
        "income_tax_curve": [],
    }
    validate_results(results)
    return results


# --- The day: one measure per process, then combine ------------------------


def run_one(measure_id: str, dataset_path=None, out_dir=PARTIAL_DIR) -> Path:
    """Run one measure through the engine and write its partial file."""
    from scottish_budget.national import run_measure

    m = measure(measure_id)
    if m.placeholder:
        raise CombineError(
            f"{measure_id} is still a placeholder: set its values from the "
            "statement and placeholder=False first (G1)."
        )
    reason = not_computable_reason(m)
    if reason is not None:
        raise CombineError(f"{measure_id} cannot be run: {reason}.")
    # Read before the run, so it is what the run was made from.
    fingerprint = partial_fingerprint(m)
    partial = run_measure(m, dataset_path)
    partial["versions"] = installed_versions()
    partial["fingerprint"] = fingerprint
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{measure_id}.json"
    path.write_text(json.dumps(partial, indent=2) + "\n")
    return path


def changes_nobody(partial: dict) -> bool:
    """True when the run moves no Scottish household's net income by more
    than £1 in any policy year. That is most often values left at current
    law at G1 (such a measure belongs in the ledger as a trap row), so it is
    flagged by ``generate`` and in the receipt; it is not refused, since a
    real measure that small still has figures."""
    return "any_change" in partial and not any(partial["any_change"].values())


PACKAGE_ID = "package"
OFFICIAL_COSTINGS = (
    ROOT / "data_inputs" / "official" / "sfc_costings_2027_28.csv"
)


def package_measures(provisional: bool) -> list[Measure]:
    """The measures the package run covers: every computable measure for
    G2, the signed-off ones for the final file."""
    from scottish_budget.reforms import computable

    return [m for m in computable() if provisional or m.publish]


def run_package(
    provisional: bool, dataset_path=None, out_dir=PARTIAL_DIR
) -> Path:
    """All the package's measures together (heavy: one process)."""
    from scottish_budget.national import run_package as engine_package

    measures = package_measures(provisional)
    if not measures:
        raise CombineError("No measure to run as a package.")
    fingerprint = package_fingerprint(measures)
    partial = engine_package(measures, dataset_path)
    partial["versions"] = installed_versions()
    partial["provisional"] = provisional
    partial["fingerprint"] = fingerprint
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"{PACKAGE_ID}.json"
    path.write_text(json.dumps(partial, indent=2) + "\n")
    return path


def last_costings(receipt) -> str | None:
    """The costings file the last combine into a folder read, as its
    receipt.json records it (relative to the repository), or None."""
    receipt = Path(receipt)
    if not receipt.is_file():
        return None
    last = (
        json.loads(receipt.read_text()).get("official_costings") or {}
    ).get("path")
    if last and Path(last).is_absolute():  # receipts written before 27 Nov
        last = repo_path(last)
    return last


def choose_costings(official, receipt) -> Path | None:
    """The costings file a ``combine`` reads (None: the default file).

    A named file must exist. With none named, combine reads the default
    file (absent until G3), unless the last combine into the same folder
    read another one, such as corrected costings after G5: then it
    refuses, so a later plain ``combine`` never undoes a correction.
    ``receipt`` is the receipt.json beside the output. A named file must
    be inside the repository, so the published comparison rests on a file
    the repository can hold."""
    if official is not None:
        given = str(official)
        official = Path(official).resolve()
        if not official.is_file():
            raise CombineError(f"No costings file at {given}.")
        if not official.is_relative_to(ROOT):
            raise CombineError(
                f"{official.name} is outside the repository: copy it into "
                "data_inputs/official/ and name that copy."
            )
        return official
    last = last_costings(receipt)
    default = repo_path(OFFICIAL_COSTINGS)
    if last and last != default:
        back = (
            f", or --official {default} to go back to the default file"
            if OFFICIAL_COSTINGS.is_file()
            else ""
        )
        raise CombineError(
            f"The last combine into {repo_path(receipt.parent)} read the "
            f"costings in {last}, not {default}. Name the file this combine "
            f"should read: --official {last} to keep those costings{back}."
        )
    return None


def official_costings(path=OFFICIAL_COSTINGS) -> list[dict]:
    """The official costings, once filled in on the day (G3)."""
    if not Path(path).exists():
        return []
    from scottish_budget.reconcile import read_official

    return [
        {
            "measure_id": row["measure_id"],
            "year": int(row["year"]),
            "official_value_bn": float(row["official_value_bn"])
            if row.get("official_value_bn")
            else None,
            "source": row.get("official_source", ""),
            "basis": row.get("basis", ""),
        }
        for row in read_official(path)
    ]


def partial_fingerprint(m) -> dict:
    """What a run of ``m`` is made from: its definition, the forecast, and
    the code that computes and floors its figures."""
    return {
        "measure": measure_fingerprint(m),
        "forecast": forecast_fingerprint(),
        "pipeline": pipeline_fingerprint(),
    }


def package_fingerprint(measures) -> dict:
    """What a package run of ``measures`` is made from."""
    return {
        "measures": {m.id: measure_fingerprint(m) for m in measures},
        "forecast": forecast_fingerprint(),
        "pipeline": pipeline_fingerprint(),
    }


def stale_partials(
    partials: dict, package, scored, packaged=None
) -> list[str]:
    """The partials made from another definition of their measure, on
    another forecast, or by other code than the registry, the overlay and
    the pipeline hold now: a figure from before a correction (G5), a
    forecast change or a change to how figures are floored. A partial with
    no fingerprint, or an older kind of one, is stale too. ``packaged``
    are the package run's measures (``scored`` unless some have not run
    yet)."""
    packaged = scored if packaged is None else packaged
    stale = [
        m.id
        for m in scored
        if partials[m.id].get("fingerprint") != partial_fingerprint(m)
    ]
    if package is not None and (
        package.get("fingerprint") != package_fingerprint(packaged)
    ):
        stale.append(PACKAGE_ID)
    return stale


def _public(rows: list[dict]) -> list[dict]:
    """Rows as published. The row count (``n_records``: Microcosm rows,
    several to a survey household) stays in the partials."""
    return [{k: v for k, v in r.items() if k != "n_records"} for r in rows]


def read_partials(out_dir=PARTIAL_DIR) -> dict[str, dict]:
    partials = {}
    for path in sorted(Path(out_dir).glob("*.json")):
        partial = json.loads(path.read_text())
        partials[partial["measure_id"]] = partial
    return partials


def _engine_meta(partials: dict[str, dict]) -> dict:
    """One engine and data pair for every partial, or refuse."""
    pairs = {
        (
            json.dumps(p.get("versions"), sort_keys=True),
            (p.get("provenance") or {}).get("runtime_dataset_sha256"),
            (p.get("provenance") or {}).get("runtime_dataset"),
        )
        for p in partials.values()
    }
    if len(pairs) != 1:
        raise CombineError(
            "The partials were built on different engine or data pairs; "
            "re-run them on the pair recorded at G0."
        )
    versions_json, sha, name = pairs.pop()
    versions = json.loads(versions_json) or {}
    # Agreeing with each other is not enough: partials are git-ignored and
    # survive branch switches, so old runs on another engine and data pair
    # would otherwise be published. Refuse anything but DATA_BUILD's bundle.
    expected = {
        "dataset SHA-256": (sha, DATA_BUILD.sha256),
        "policyengine": (
            versions.get("policyengine"),
            DATA_BUILD.policyengine,
        ),
        "policyengine-uk": (
            versions.get("policyengine-uk"),
            DATA_BUILD.engine,
        ),
        "policyengine-core": (
            versions.get("policyengine-core"),
            DATA_BUILD.core,
        ),
    }
    wrong = [
        f"{what} {got} (build wants {want})"
        for what, (got, want) in expected.items()
        if got != want
    ]
    if wrong:
        raise CombineError(
            f"The partials are not on build {DATA_BUILD.id} with "
            f"policyengine-uk {DATA_BUILD.engine} (policyengine "
            f"{DATA_BUILD.policyengine}): {'; '.join(wrong)}. "
            "Delete them and re-run each measure on the pinned bundle."
        )
    provenance = next(iter(partials.values())).get("provenance") or {}
    return {
        "policyengine": versions.get("policyengine"),
        "policyengine_uk": versions.get("policyengine-uk"),
        "policyengine_core": versions.get("policyengine-core"),
        "dataset": name,
        "dataset_sha256": sha,
        "engine_label": provenance.get("label"),
    }


def household_rows(measures, calculate=None) -> list[dict]:
    """Each preset and its rest-of-UK twin, current law and with the
    measures (``household.calculate``; injectable for tests)."""
    from scottish_budget.household import calculate as engine_calculate
    from scottish_budget.household import rest_of_uk_twin, situation_for

    calculate = calculate or engine_calculate
    reforms = [m.reform for m in measures if m.calculator]
    rows = []
    for key, preset in presets().items():
        year = preset["year"]
        # A preset marked "claims": False does not claim UC or SCP; one with
        # "not_claiming": ["scp"] claims UC but not SCP.
        situation = situation_for(preset)
        twin = rest_of_uk_twin(situation, year)
        base = calculate(situation, year)["household_net_income"]
        new = calculate(situation, year, reforms)["household_net_income"]
        twin_new = calculate(twin, year, reforms)["household_net_income"]
        rows.append(
            {
                "id": key,
                "label": preset["label"],
                "year": year,
                "baseline_net_income": round(base, 2),
                "reform_net_income": round(new, 2),
                "change": round(new - base, 2),
                "rest_of_uk_net_income": round(twin_new, 2),
                "scotland_minus_rest_of_uk": round(new - twin_new, 2),
            }
        )
    return rows


def income_tax_curve_rows(measures, curve=None) -> list[dict]:
    """Income tax by gross earnings for the Budget year (injectable)."""
    from scottish_budget.household import income_tax_curve
    from scottish_budget.years import BUDGET_YEAR

    curve = curve or income_tax_curve
    return curve(BUDGET_YEAR, [m.reform for m in measures])


def combine(
    provisional: bool = False,
    out_dir=PARTIAL_DIR,
    calculate=None,
    with_households: bool = True,
    curve=None,
    official=None,
) -> tuple[dict, dict]:
    """results.json and its receipt from the partials and the registry.

    ``official`` is the official costings file (default
    ``OFFICIAL_COSTINGS``, absent until G3). After a correction, pass the
    corrected file; a named file must exist. The receipt records the path
    (relative to the repository) and SHA-256 of the file read, so G5 can
    show which costings the published comparison rests on."""
    if official is None:
        official = OFFICIAL_COSTINGS
    else:
        official = Path(official)
        if not official.is_file():
            raise CombineError(f"No costings file at {official}.")
    partials = read_partials(out_dir)
    if not partials:
        raise CombineError(
            f"No partial files in {repo_path(out_dir)}: run "
            "`scottish-budget generate --reforms ID` for each measure first."
        )
    package = partials.pop(PACKAGE_ID, None)
    unknown = sorted(set(partials) - {m.id for m in MEASURES})
    if unknown:
        raise CombineError(
            f"Partials for measures not in the registry: {unknown}"
        )
    dropped = [m.id for m in MEASURES if m.placeholder]
    kept = [m for m in MEASURES if not m.placeholder]
    rows, cells, winners, poverty, scored = [], [], [], [], []
    not_yet_run = []
    for m in kept:
        row = _measure_row(m)
        partial = partials.get(m.id)
        if row["status"] == "provisional":
            if partial is None and provisional:
                # A partial G2: this measure's run has not finished. It is
                # listed as not yet run, with no figure, and combine runs
                # again once it has.
                row["status"] = "pending"
                row["reason"] = "Not run yet."
                not_yet_run.append(m)
                rows.append(row)
                continue
            if partial is None:
                raise CombineError(
                    f"{m.id} is computable but has no partial: run it first."
                )
            signed = m.publish
            if signed and not provisional:
                row["status"] = "published"
            if signed or provisional:
                row["budgetary_impact"] = partial["budgetary_impact"]
                cells += _public(partial["decile_impact"])
                scored.append(m)
            else:
                row["reason"] = "Awaiting sign-off after reconciliation."
        rows.append(row)
    if package is None and scored and not provisional:
        raise CombineError(
            "The final file needs the package run (winners and losers, "
            "child poverty, council tax bands, Scotland against the rest "
            "of the UK): run `make package MODE=final`, then combine."
        )
    # The package run covers every measure the file would score, including
    # those whose own run has not finished at a partial G2.
    packaged = scored + not_yet_run
    bands, versus = [], []
    if package is not None:
        if sorted(package.get("measures", [])) != sorted(
            m.id for m in packaged
        ):
            raise CombineError(
                "The package run covers other measures than this file: "
                "re-run the package in this file's mode (`make package "
                "MODE=final` for the final file, `MODE=provisional` for G2)."
            )
        # Winners and losers, poverty and the rest do not add up across
        # measures, so they come from the package run only.
        winners = _public(package["winners_losers"])
        poverty = _public(package["poverty"])
        bands = _public(package.get("council_tax_bands", []))
        versus = _public(package.get("scotland_vs_rest_of_uk", []))
    stale = stale_partials(partials, package, scored, packaged)
    if stale:
        raise CombineError(
            "These partials were made from another definition of the "
            "measure or on another forecast than the registry and the "
            f"overlay hold now: {', '.join(stale)}. Re-run each one (the "
            "package with `make package MODE=provisional` for G2, "
            "`MODE=final` for the final file), then combine."
        )
    engine = _engine_meta(
        {**partials, **({PACKAGE_ID: package} if package else {})}
    )
    if with_households and (calculate is None or curve is None):
        # The household rows and the curve run on the engine installed in
        # this process, so it must be the build's too.
        check_engine()
    status = "provisional" if provisional else "published"
    results = {
        "meta": {
            "status": status,
            "placeholder": False,
            "notice": (
                "Provisional figures, not signed off."
                if provisional
                else "PolicyEngine estimates of the Scottish Budget 2027-28."
            ),
            "generated_by": f"scottish_budget {__version__}",
            **engine,
            "forecast": _forecast_meta(),
            "basis": BASIS,
            "years": _years_meta(),
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
        },
        "measures": rows,
        "decile_impact": cells,
        "winners_losers": winners,
        "poverty": poverty,
        "council_tax_bands": bands,
        "scotland_vs_rest_of_uk": versus,
        "official_costings": official_costings(official),
        "households": (
            household_rows(scored, calculate) if with_households else []
        ),
        "income_tax_curve": (
            income_tax_curve_rows(scored, curve) if with_households else []
        ),
    }
    validate_results(results)
    receipt = {
        "package_run": package is not None,
        **git_identity(),
        "generated_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "versions": installed_versions(),
        "pinned_dataset": pinned_dataset(),
        "dataset": engine["dataset"],
        "dataset_sha256": engine["dataset_sha256"],
        "measures_scored": [m.id for m in scored],
        "not_yet_run": [m.id for m in not_yet_run],
        "changes_nobody": [
            m.id for m in scored if changes_nobody(partials[m.id])
        ],
        "placeholders_dropped": dropped,
        "official_costings": {
            "path": repo_path(official),
            "sha256": (
                hashlib.sha256(official.read_bytes()).hexdigest()
                if official.exists()
                else None
            ),
        },
        "results_sha256": manifest(results)["sha256"],
    }
    return results, receipt


def write(results: dict, path: Path) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(results_text(results), encoding="utf-8")
    return path
