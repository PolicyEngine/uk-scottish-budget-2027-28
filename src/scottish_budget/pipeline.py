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
- ``combine()`` (G4): every computed measure gets figures, with status
  ``published``. With the sign-off switch on (``sign_off.REQUIRED``, off)
  only measures with ``publish=True`` do, and the others are listed as
  ``provisional`` with no figures.

Council results run apart, one measure at a time, on the local-area file
(``scottish-budget generate --councils --reforms ID``), into
``partials/councils/``. ``combine`` adds every scored measure's council cells
to ``council_impact``. With no council partial it writes no council table, so
the national figures never wait for the council runs; once there is one,
every scored measure needs its own. The package is not published by council
(``council_tables``).

While the published views leave out Population impact (``published_views``),
``combine`` writes a calculator-only file: nothing is scored, no population
run is read or needed, every modelled measure is ``held`` (in the household
calculator and the example households) and every table that rests on survey
data is empty.
"""

import datetime as dt
import hashlib
import json
import time
from pathlib import Path

from scottish_budget import __version__, published_views, ruk
from scottish_budget.data_build import DATA_BUILD, LABEL, LOCAL_AREA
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
from scottish_budget.partials import (
    parked,
    partials_lock,
    recover_set,
    save_partial,
)
from scottish_budget.publication import (
    BAND_30_PLUS,
    COUNCILS,
    DISCLOSURE_FLOOR,
    HEADLINE_FLOOR,
    HEADLINE_KEYS,
    VALUE_KEYS,
    PublicationError,
    apply_floor,
    manifest,
    results_text,
    validate_results,
    withhold,
)
from scottish_budget.reforms import (
    MEASURES,
    Measure,
    measure,
    not_computable_reason,
    signed_off,
)
from scottish_budget.years import (
    BASIS,
    BUDGET_YEAR,
    POLICY_YEARS,
    fiscal_year_label,
)

ROOT = Path(__file__).resolve().parents[2]
PARTIAL_DIR = ROOT / "data_outputs" / "partials"
# Council partials go in this folder under the partials folder.
COUNCIL_FOLDER = "councils"

# The pinned bundle (``data_build.DATA_BUILD``), for the placeholder file
# only. A model run records what is installed (``installed_versions``) and
# what the simulation loaded (the partials' provenance).
# tests/test_provenance.py checks these against uv.lock.
LOCKED_ENGINE = {
    "policyengine": DATA_BUILD.policyengine,
    "policyengine_uk": DATA_BUILD.engine,
    "dataset": DATA_BUILD.id,
    "engine_label": LABEL,
    "local_area_dataset": LOCAL_AREA.id,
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


def _before_first_year(m: Measure, year: int) -> bool:
    """A year before the measure applies: its figures there are zero, as a
    run gives them (its values equal current law's)."""
    return m.first_year is not None and year < m.first_year


def _placeholder_amount(m: Measure, year: int) -> float:
    """An illustrative £bn figure of the measure's own sign, 0.01 to 0.30;
    zero before its first year."""
    if _before_first_year(m, year):
        return 0.0
    size = (_seed(m.id, year) % 30 + 1) / 100
    return round(m.placeholder_sign * size, 2)


def _when(m: Measure) -> str:
    """When a measure applies: "in 2026-27", "from 2027-28", or the first
    and last of its years."""
    first = m.first_year if m.first_year is not None else BUDGET_YEAR
    if m.last_year is None:
        return f"from {fiscal_year_label(first)}"
    if m.last_year == first:
        return f"in {fiscal_year_label(first)}"
    return f"{fiscal_year_label(first)} to {fiscal_year_label(m.last_year)}"


def _in_calculator(m: Measure) -> str:
    """What a calculator-only file says of a modelled measure."""
    return f"For the example households and your own, {_when(m)}."


def _status(
    m: Measure, calculator_only: bool = False
) -> tuple[str, str | None]:
    blocking = blocking_limits(m.data_limits)
    if m.route == "not-computable" or blocking:
        # Calculator-only files explain the model without survey limits.
        if calculator_only:
            return "not-computable", m.basis_note
        reasons = [limit.reason for limit in blocking] or [m.basis_note]
        return "not-computable", " ".join(reasons)
    if m.route == "ledger":
        return "ledger", None
    if m.route == "needs-pe-uk-first":
        return "pending", "The model cannot represent this measure yet."
    if m.placeholder:
        return "placeholder", None
    if m.held:
        return "ledger", m.held
    if not_computable_reason(m) is not None:
        # Out of placeholder but nothing to run (G1 not finished, or only a
        # baseline change): no partial is expected and no figure is shown,
        # never a £0 cost.
        if (
            m.reform.baseline_parameter_changes
            or m.reform.baseline_simulation_modifier is not None
        ):
            return "pending", "Not run: the measure changes only its baseline."
        return "pending", "Not run yet: no parameter values or modifier."
    if calculator_only:
        return "held", _in_calculator(m)
    if m.population_held:
        # Modelled and in the household calculator; its population results
        # are left out of the file until the data behind them are reviewed.
        return "held", m.population_held
    return "provisional", None


def _measure_row(m: Measure, calculator_only: bool = False) -> dict:
    status, reason = _status(m, calculator_only)
    # A held measure is a ledger row, whatever route it would run on.
    route = "ledger" if status == "ledger" else m.route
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
    notes = [m.basis_note, "" if calculator_only else m.population_note]
    note = " ".join(n for n in notes if n)
    if note == reason:
        note = ""
    return {
        "id": m.id,
        "name": m.reform.name,
        "description": m.reform.description,
        "route": route,
        "route_label": ROUTE_LABELS[route],
        "cause": m.cause,
        "topic": m.topic,
        "likelihood": m.likelihood,
        "in_baseline": m.in_baseline,
        # Where a baseline row was decided: a key of reforms.ORIGINS and
        # its public label; null for the statement's own measures.
        "origin": m.origin,
        "origin_label": m.origin_label,
        "calculator": m.calculator,
        "issues": list(m.issues),
        "status": status,
        "reason": reason,
        "basis_note": note or None,
        # The data limits that leave the measure computable: the Method tab
        # states them (a blocking limit's reason is the measure's reason).
        # They are about the survey data, which a calculator-only file has
        # no figure from.
        "caveats": [
            data_limit(i).reason
            for i in m.data_limits
            if not data_limit(i).blocks and not calculator_only
        ],
        "first_year": m.first_year,
        "last_year": m.last_year,
        "placeholder": m.placeholder,
        "publish": m.publish,
        "budgetary_impact": figures,
        # Filled by ``combine`` (it reads current law from the engine); a
        # file made without the engine carries null.
        "what_changes": None,
    }


def what_changes_rows(measures, parameters=None) -> dict:
    """Each measure's "What changes" entry (``policy_table.what_changes``):
    the values under current law and with the measure, per policy year.

    ``parameters`` is the parameter tree on the forecast with current
    policy; without one, the engine's (``forecast_parameters``)."""
    from scottish_budget.policy_table import what_changes

    if parameters is None:
        from scottish_budget.forecast import forecast_parameters

        parameters = forecast_parameters()
    return {m.id: what_changes(m, parameters, POLICY_YEARS) for m in measures}


def _placeholder_cells(rows: list[dict]) -> list[dict]:
    cells = []
    for row in rows:
        if row["status"] != "placeholder":
            continue
        m = measure(row["id"])
        sign = m.placeholder_sign or 1
        for year in POLICY_YEARS:
            for decile in range(1, 11):
                seed = _seed(row["id"], year, decile)
                # A household's gain is the government's cost.
                gain = -sign * (seed % 200 + 1) / 4
                if _before_first_year(m, year):
                    gain = 0.0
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


def _placeholder_council_cells(rows: list[dict]) -> list[dict]:
    """Illustrative council cells for every placeholder measure, so the map
    can be built before the day, withheld as real ones are: some under the
    floor, and a partner for them (``national.remainder_partners``)."""
    from scottish_budget.national import PARTNER, remainder_partners

    cells = []
    for row in rows:
        if row["status"] != "placeholder":
            continue
        m = measure(row["id"])
        sign = m.placeholder_sign or 1
        for year in POLICY_YEARS:
            year_cells, movers = [], []
            for code, name in COUNCILS:
                seed = _seed(row["id"], year, code)
                # A household's gain is the government's cost.
                gain = -sign * (seed % 200 + 1) / 4
                if _before_first_year(m, year):
                    gain = 0.0
                # Illustrative: some councils rest on too few survey
                # households, the same two in each, so together they are
                # still too few and a partner is withheld with them.
                thin = seed % 13 == 0
                n = 2 if thin else 10 + seed % 140
                movers.append(
                    {"a", "b"} if thin else {(code, i) for i in range(n)}
                )
                year_cells.append(
                    {
                        "measure_id": row["id"],
                        "year": year,
                        "council_code": code,
                        "council_name": name,
                        "avg_change_gbp": round(gain, 2),
                        "pct_change": round(gain / 400, 3),
                        "n_survey_households": n,
                    }
                )
            counts = [c["n_survey_households"] for c in year_cells]
            for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
                year_cells[i] = withhold(year_cells[i], VALUE_KEYS, PARTNER)
            cells += year_cells
    return apply_floor(cells)


def _placeholder_households() -> list[dict]:
    """Who each example household is: every result is null until the model
    runs."""
    from scottish_budget.household_examples import EXAMPLE_YEARS, pending_rows

    return [
        row for year in EXAMPLE_YEARS for row in pending_rows(presets(), year)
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
            "local_area_dataset_sha256": None,
            "forecast": _forecast_meta(),
            "basis": BASIS,
            "years": _years_meta(),
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
            "scatter_bins": _scatter_bins(),
        },
        "measures": rows,
        "decile_impact": _placeholder_cells(rows),
        "winners_losers": [],
        "poverty": [],
        "council_tax_bands": [],
        "scotland_vs_rest_of_uk": [],
        "council_impact": _placeholder_council_cells(rows),
        "official_costings": [],
        "households": _placeholder_households(),
        "income_tax_curve": [],
        "income_tax_curves": [],
        # Filled by the measure and package runs: the page says so until
        # then (an empty table reads "shown once the measures are run").
        "age_impact": [],
        "gini_change": [],
        "growth_effect": [],
        "household_scatter": [],
        "income_distribution": [],
        **ruk.tables(None),
    }
    validate_results(results)
    return results


# --- The day: one measure per process, then combine ------------------------


def run_one(measure_id: str, dataset_path=None, out_dir=PARTIAL_DIR) -> Path:
    """Run one measure through the engine and write its partial file."""
    from scottish_budget.national import run_measure

    m = measure(measure_id)
    if m.in_baseline:
        raise CombineError(
            f"{measure_id} was decided before the statement: it is in every "
            "run's baseline, so it is recorded, never run or costed."
        )
    if m.placeholder:
        raise CombineError(
            f"{measure_id} is still a placeholder: set its values from the "
            "statement and placeholder=False first (G1)."
        )
    reason = not_computable_reason(m)
    if reason is not None:
        raise CombineError(f"{measure_id} cannot be run: {reason}.")
    started_at = time.time()
    # Read before the run, so it is what the run was made from.
    fingerprint = partial_fingerprint(m)
    partial = run_measure(m, dataset_path)
    partial["versions"] = installed_versions()
    partial["fingerprint"] = fingerprint
    return _save(
        Path(out_dir) / f"{measure_id}.json", partial, out_dir, started_at
    )


def _save(path: Path, partial: dict, out_dir, started_at: float) -> Path:
    """``partial`` at ``path``, whole, unless another run wrote it since this
    one started (``partials``)."""
    # allow_nan=False: a NaN figure stops here, never reaches a file.
    text = json.dumps(partial, indent=2, allow_nan=False) + "\n"
    folder = Path(out_dir) / COUNCIL_FOLDER
    return save_partial(
        path,
        text.encode("utf-8"),
        out_dir,
        started_at,
        recover=folder if path.parent == folder else None,
    )


def recover_councils(out_dir=PARTIAL_DIR) -> None:
    """Put back a council set that an interrupted swap left aside, before the
    council partials are read or written."""
    folder = Path(out_dir) / COUNCIL_FOLDER
    if parked(folder):
        with partials_lock(out_dir):
            recover_set(folder)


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
    G2, the signed-off ones for the final file (all of them while the
    sign-off switch is off)."""
    from scottish_budget.reforms import computable

    return [
        m
        for m in computable()
        if not m.population_held and (provisional or signed_off(m))
    ]


def run_package(
    provisional: bool, dataset_path=None, out_dir=PARTIAL_DIR
) -> Path:
    """All the package's measures together (heavy: one process)."""
    from scottish_budget.national import run_package as engine_package

    measures = package_measures(provisional)
    if not measures:
        raise CombineError("No measure to run as a package.")
    started_at = time.time()
    fingerprint = package_fingerprint(measures)
    partial = engine_package(measures, dataset_path)
    partial["versions"] = installed_versions()
    partial["provisional"] = provisional
    partial["fingerprint"] = fingerprint
    return _save(
        Path(out_dir) / f"{PACKAGE_ID}.json", partial, out_dir, started_at
    )


def _write_council_partial(
    partial: dict, out_dir, started_at: float | None = None
) -> Path:
    path = Path(out_dir) / COUNCIL_FOLDER / f"{partial['measure_id']}.json"
    return _save(
        path,
        partial,
        out_dir,
        time.time() if started_at is None else started_at,
    )


def run_councils(measure_id: str, out_dir=PARTIAL_DIR) -> Path:
    """One measure by council, on the local-area file (one process)."""
    from scottish_budget.councils import run_council_measure

    m = measure(measure_id)
    if m.in_baseline:
        raise CombineError(
            f"{measure_id} was decided before the statement: it is in every "
            "run's baseline, so it is recorded, never run or costed."
        )
    if m.placeholder:
        raise CombineError(
            f"{measure_id} is still a placeholder: set its values from the "
            "statement and placeholder=False first (G1)."
        )
    # The one rule for what runs, as for a national run (run_one).
    reason = not_computable_reason(m)
    if reason is not None:
        raise CombineError(f"{measure_id} cannot be run: {reason}.")
    started_at = time.time()
    fingerprint = partial_fingerprint(m)
    partial = run_council_measure(m)
    partial["versions"] = installed_versions()
    partial["fingerprint"] = fingerprint
    return _write_council_partial(partial, out_dir, started_at)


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


def _bn(row: dict, key: str) -> float | None:
    """A £bn cell of the costings file, or None when blank or absent."""
    value = (row.get(key) or "").strip()
    return float(value) if value else None


def official_costings(path=OFFICIAL_COSTINGS) -> list[dict]:
    """The official costings, once filled in on the day (G3).

    ``official_value_bn`` is the figure the page compares ours with: the
    Commission's static costing where it publishes one (each tax measure),
    else its single figure (social security). The figure after behaviour,
    the one in its headline tables, is ``official_post_behavioural_bn``:
    shown beside the comparison, never differenced; None where the file
    has none.
    """
    if not Path(path).exists():
        return []
    from scottish_budget.reconcile import read_official

    return [
        {
            "measure_id": row["measure_id"],
            "year": int(row["year"]),
            "official_value_bn": _bn(row, "official_value_bn"),
            "official_post_behavioural_bn": _bn(
                row, "official_post_behavioural_bn"
            ),
            "source": row.get("official_source", ""),
            "basis": row.get("basis", ""),
        }
        for row in read_official(path)
    ]


def check_reconciled(results: dict, official) -> None:
    """Refuse a final file with a gap over 10% against the official costings
    that they give no reason and cause for (G3). It compares the figures
    being written, so no report can be out of date. Without a costings file,
    or a row for a measure, there is nothing to compare."""
    if not Path(official).exists():
        return
    from scottish_budget.reconcile import (
        read_official,
        reconcile,
        unreasoned,
    )

    gaps = unreasoned(reconcile(results, read_official(official)))
    if gaps:
        listed = ", ".join(f"{g['measure_id']} {g['year']}" for g in gaps)
        raise CombineError(
            f"Gaps over 10% without a reason and a cause (G3): {listed}. Give "
            f"each one both in {repo_path(official)}, or hold the measure out "
            "(`held`), then combine."
        )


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


CALCULATOR_NOTICE = (
    "PolicyEngine household results for the Scottish Budget 2027-28."
)


def _pinned_meta() -> dict:
    """The engine of a calculator-only file: the pinned bundle's, which the
    example households run on (``check_engine`` refuses another). No survey
    data is read, so the dataset is the bundle's, named and not loaded."""
    return {
        "policyengine": DATA_BUILD.policyengine,
        "policyengine_uk": DATA_BUILD.engine,
        "policyengine_core": DATA_BUILD.core,
        "dataset": DATA_BUILD.id,
        "dataset_sha256": DATA_BUILD.sha256,
        "engine_label": LABEL,
    }


def _council_pair(partials: dict[str, dict]) -> str:
    """The local-area file's SHA-256 if every council partial ran on
    DATA_BUILD's engine and LOCAL_AREA's file; otherwise refuse."""
    wrong = []
    for measure_id, p in sorted(partials.items()):
        versions = p.get("versions") or {}
        provenance = p.get("provenance") or {}
        expected = {
            "local-area file": (
                provenance.get("runtime_dataset"),
                LOCAL_AREA.id,
            ),
            "its SHA-256": (
                provenance.get("runtime_dataset_sha256"),
                LOCAL_AREA.sha256,
            ),
            "its revision": (
                provenance.get("runtime_dataset_revision"),
                LOCAL_AREA.revision,
            ),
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
        wrong += [
            f"{measure_id}: {what} {got} (wants {want})"
            for what, (got, want) in expected.items()
            if got != want
        ]
    if wrong:
        raise CombineError(
            f"Council partials not on local-area build {LOCAL_AREA.id} with "
            f"policyengine-uk {DATA_BUILD.engine}: {'; '.join(wrong)}. Delete "
            "them and re-run each one (`make councils`)."
        )
    return LOCAL_AREA.sha256


def _no_council_record(scored) -> dict:
    """What a file without council results says of its council runs: none of
    the scored measures has one."""
    return {
        "measures": [],
        # All the scored measures or none: combine refuses anything between.
        "without_council_results": [m.id for m in scored],
        "local_area_dataset": None,
        "local_area_dataset_sha256": None,
    }


def council_tables(scored, out_dir=PARTIAL_DIR) -> tuple[list[dict], dict]:
    """The scored measures' council cells, from the council partials in
    ``out_dir/councils/``, and a record of the runs.

    With no council partial there is no council table, so the national
    figures never wait for the council runs. Once there is one, every
    scored measure needs its own: the map adds up the selected measures'
    cells, and a measure with none would add up as nothing. The package is
    refused: beside the measures' cells, its cell in a council less the
    other measures' would give back a measure's withheld cell, or one never
    floored. A partial made from another definition, forecast or code, or a
    run off the local-area pin, is refused, as for the national partials."""
    recover_councils(out_dir)
    with partials_lock(out_dir, shared=True):
        partials = read_partials(Path(out_dir) / COUNCIL_FOLDER)
    if PACKAGE_ID in partials:
        raise CombineError(
            "A council partial for the package (partials/councils/): council "
            "results are per measure only, since beside the measures' cells "
            "the package's would give back a withheld one by subtraction. "
            "Delete it."
        )
    unknown = sorted(set(partials) - {m.id for m in MEASURES})
    if unknown:
        raise CombineError(
            f"Council partials for measures not in the registry: {unknown}"
        )
    record = _no_council_record(scored)
    if not partials:
        return [], record
    used = {m.id: partials[m.id] for m in scored if m.id in partials}
    stale = [
        f"councils/{m.id}"
        for m in scored
        if m.id in used
        and used[m.id].get("fingerprint") != partial_fingerprint(m)
    ]
    if stale:
        raise CombineError(
            "These council partials were made from another definition of the "
            "measure, on another forecast or by other code than the registry, "
            f"the overlay and the pipeline hold now: {', '.join(stale)}. "
            "Re-run each one, then combine."
        )
    sha = _council_pair(used) if used else None
    missing = [m.id for m in scored if m.id not in used]
    if missing:
        raise CombineError(
            "Council results need a council run for every scored measure, so "
            "the map never adds up a selection with a part missing. None for: "
            f"{', '.join(missing)}. Run them (`make councils "
            f'IDS="{" ".join(missing)}"`), or delete partials/councils/ to '
            "publish without council results."
        )
    if not used:
        return [], record
    cells = [c for p in used.values() for c in _public(p["council_impact"])]
    record = {
        "measures": list(used),
        "without_council_results": [],
        "local_area_dataset": LOCAL_AREA.id,
        "local_area_dataset_sha256": sha,
    }
    return cells, record


GROUP_PARTNER = (
    "withheld with another group's figure, so the figure for all people "
    "cannot give one back"
)
# HBAI's three groups add up to all people.
POVERTY_PARTS = ("children", "working_age", "pensioners")


def poverty_table(scored, partials, package_rows) -> list[dict]:
    """The package's poverty rows, then each scored measure's own ("which
    policies move poverty").

    A row is one run (the package, or a measure alone), year, basis and
    group: all people in Scotland, or one of HBAI's three groups, which add
    up to them. ``change_count`` stays with the package. A row is withheld
    by its own floor in its run (``national.summarise``). Within a run the
    three groups add up to all people, so where one group's row is withheld
    and the run's row for all people is shown, the other two groups' rows
    are withheld with it. Where the row for all people is itself withheld,
    there is no figure to subtract from, so nothing more is. Partials from
    before the groups (child rows only) have no row for all people.

    The rows of different runs are not set against each other: each stands
    on its own floor (María Juaristi's ruling, 2 December 2026)."""
    rows = [dict(row) for row in package_rows]
    for m in scored:
        for row in _public(partials[m.id].get("poverty", [])):
            row = dict(row)
            row["change_count"] = None
            rows.append(row)
    runs = {}
    for i, row in enumerate(rows):
        run = (row["measure_id"], row["year"], row["basis"])
        runs.setdefault(run, {})[row.get("group")] = i
    for groups in runs.values():
        total = groups.get("all")
        parts = [groups[g] for g in POVERTY_PARTS if g in groups]
        if total is None or "withheld" in rows[total]:
            continue
        if any("withheld" in rows[i] for i in parts):
            for i in parts:
                if "withheld" not in rows[i]:
                    rows[i] = withhold(rows[i], HEADLINE_KEYS, GROUP_PARTNER)
    return rows


def household_rows(measures, calculate=None) -> list[dict]:
    """Each example household's row (``household_examples.example_rows``):
    current law and the measures, its rest-of-UK twin, and what its card
    and its result show, from one simulation a policy side, kept between
    runs in ``data_outputs/household_examples.json``. ``calculate`` is a
    stand-in for ``household.calculate``, for tests."""
    from scottish_budget.household_examples import EXAMPLE_YEARS, example_rows

    # Given the measures, not their reforms: it keeps those the calculator
    # shows itself (the household calculator's service applies the same:
    # calculator.calculator_measures), and names each one. One row an
    # example in each year the reader can choose, the Budget year's first.
    return [
        row
        for year in EXAMPLE_YEARS
        for row in example_rows(presets(), measures, calculate, year=year)
    ]


def _scatter_bins() -> dict:
    """The household scatter's bands, as the run cuts them."""
    from scottish_budget.national import SCATTER_BINS

    return dict(SCATTER_BINS)


def income_tax_curve_tables(measures, curve=None) -> tuple[list, list]:
    """Income tax and net income by income: every household type's curve,
    with its rows for every policy year, each marked with its year
    (``income_tax_curves``), and the single adult's rows in the Budget year
    (``income_tax_curve``). ``curve`` is a stand-in for
    ``household.income_tax_curves``, for tests."""
    from scottish_budget.household import income_tax_curves, single_earner_rows
    from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS

    reforms = [m.reform for m in measures]
    curves = {}
    for year in POLICY_YEARS:
        for kind in (curve or income_tax_curves)(year, reforms):
            rows = [{"year": year, **row} for row in kind["rows"]]
            if kind["id"] in curves:
                curves[kind["id"]]["rows"] += rows
            else:
                curves[kind["id"]] = {**kind, "rows": rows}
    merged = list(curves.values())
    return single_earner_rows(merged, BUDGET_YEAR), merged


def combine(
    provisional: bool = False,
    out_dir=PARTIAL_DIR,
    calculate=None,
    with_households: bool = True,
    curve=None,
    official=None,
    parameters=None,
    with_councils: bool | None = None,
    calculator_only: bool | None = None,
) -> tuple[dict, dict]:
    """results.json and its receipt from the partials and the registry.

    ``calculator_only`` writes a file with no population results, and so
    none of the partials, the package or the council runs: every modelled
    measure is in the household calculator only. Left out, it follows the
    published views (``published_views.population_published``).

    ``parameters`` is the parameter tree the "What changes" entries read
    current law from. Without one they come from the engine, in the same
    cases as the household rows; a run with neither leaves them null.

    ``with_councils=False`` (``combine --no-councils``) leaves the council
    partials unread: a national-only file, for when council runs are missing
    and the rest must go out. Left out, it follows the published views
    (``published_views.councils_published``): while the page hides its By
    area section, the file has no council table, as hiding a section does
    not hide its data.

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
    if calculator_only is None:
        calculator_only = not published_views.population_published()
    if with_councils is None:
        with_councils = published_views.councils_published()
    partials = {}
    if not calculator_only:
        with partials_lock(out_dir, shared=True):
            partials = read_partials(out_dir)
    if not partials and not calculator_only:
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
    ages, ginis, growth, scatter = [], [], [], []
    not_yet_run, held = [], []
    for m in kept:
        row = _measure_row(m, calculator_only)
        partial = partials.get(m.id)
        if row["status"] == "held":
            # No population figures; its household results still show.
            if calculator_only and not m.calculator:
                raise CombineError(
                    f"{m.id} is modelled but not in the calculator, so a "
                    "file without population results has nothing for it: "
                    "set calculator=True, or hold it out (`held`)."
                )
            held.append(m)
            rows.append(row)
            continue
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
            signed = signed_off(m)
            if signed and not provisional:
                row["status"] = "published"
            if signed or provisional:
                row["budgetary_impact"] = partial["budgetary_impact"]
                cells += _public(partial["decile_impact"])
                # By age adds across measures, as the deciles do. The Gini,
                # growth by decile and the scatter do not: the page shows
                # one measure's, or the package's.
                ages += _public(partial.get("age_impact", []))
                ginis += _public(partial.get("gini_change", []))
                growth += _public(partial.get("growth_effect", []))
                scatter += _public(partial.get("household_scatter", []))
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
    bands, versus, distribution = [], [], []
    # Scotland against the rest of the UK, from the package run's store
    # (scottish_budget.ruk): made here, so a change to them needs no run.
    comparison = ruk.tables(None)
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
        # The package's poverty rows and each measure's own, beside them
        poverty = poverty_table(scored, partials, _public(package["poverty"]))
        bands = _public(package.get("council_tax_bands", []))
        versus = _public(package.get("scotland_vs_rest_of_uk", []))
        distribution = _public(package.get("income_distribution", []))
        comparison = ruk.tables(package.get("store"))
        ginis += _public(package.get("gini_change", []))
        growth += _public(package.get("growth_effect", []))
        scatter += _public(package.get("household_scatter", []))
    stale = stale_partials(partials, package, scored, packaged)
    if stale:
        raise CombineError(
            "These partials were made from another definition of the "
            "measure, on another forecast, or by other code, floors or "
            "policy years than the registry, the overlay and the pipeline "
            f"hold now: {', '.join(stale)}. Re-run each one (the "
            "package with `make package MODE=provisional` for G2, "
            "`MODE=final` for the final file), then combine."
        )
    engine = (
        _pinned_meta()
        if calculator_only
        else _engine_meta(
            {**partials, **({PACKAGE_ID: package} if package else {})}
        )
    )
    councils, council_record = (
        council_tables(scored, out_dir)
        if with_councils and not calculator_only
        else ([], _no_council_record(scored))
    )
    on_engine = with_households and (calculate is None or curve is None)
    if on_engine:
        # The household rows and the curve run on the engine installed in
        # this process, so it must be the build's too.
        check_engine()
    if on_engine or parameters is not None:
        changes = what_changes_rows(kept, parameters)
        for row in rows:
            row["what_changes"] = changes.get(row["id"])
    # What the household examples and the income tax curves apply: the
    # scored measures and those held from the population results, in the
    # registry's order.
    applied = [m for m in kept if m in scored or m in held]
    # The curves are on Population impact, which a calculator-only file is
    # published without.
    curve_rows, curves = (
        income_tax_curve_tables(applied, curve)
        if with_households and not calculator_only
        else ([], [])
    )
    status = "provisional" if provisional else "published"
    results = {
        "meta": {
            "status": status,
            "placeholder": False,
            "notice": (
                "Provisional figures."
                if provisional
                else CALCULATOR_NOTICE
                if calculator_only
                else "PolicyEngine estimates of the Scottish Budget 2027-28."
            ),
            "generated_by": f"scottish_budget {__version__}",
            **engine,
            "local_area_dataset": council_record["local_area_dataset"],
            "local_area_dataset_sha256": council_record[
                "local_area_dataset_sha256"
            ],
            "forecast": _forecast_meta(),
            "basis": BASIS,
            "years": _years_meta(),
            "budget_year": BUDGET_YEAR,
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
            "scatter_bins": _scatter_bins(),
        },
        "measures": rows,
        "decile_impact": cells,
        "winners_losers": winners,
        "poverty": poverty,
        "council_tax_bands": bands,
        "scotland_vs_rest_of_uk": versus,
        "council_impact": councils,
        "official_costings": official_costings(official),
        "households": (
            household_rows(applied, calculate) if with_households else []
        ),
        "income_tax_curve": curve_rows,
        "income_tax_curves": curves,
        "age_impact": ages,
        "gini_change": ginis,
        "growth_effect": growth,
        "household_scatter": scatter,
        "income_distribution": distribution,
        **comparison,
    }
    validate_results(results)
    problems = ruk.floor_problems(results)
    if problems:
        raise PublicationError("; ".join(problems))
    if not provisional:
        check_reconciled(results, official)
    receipt = {
        "package_run": package is not None,
        **git_identity(),
        "generated_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
        "versions": installed_versions(),
        "pinned_dataset": pinned_dataset(),
        "dataset": engine["dataset"],
        "dataset_sha256": engine["dataset_sha256"],
        # The forecast and baseline every partial above was checked
        # against, so a reader can tell whether another file, such as the
        # outlook, is on the same one.
        "forecast_fingerprint": forecast_fingerprint(),
        "measures_scored": [m.id for m in scored],
        # Modelled, in the calculator, but with no population results here.
        "calculator_only": calculator_only,
        "measures_held": [m.id for m in held],
        "not_yet_run": [m.id for m in not_yet_run],
        "changes_nobody": [
            m.id for m in scored if changes_nobody(partials[m.id])
        ],
        "placeholders_dropped": dropped,
        "council_runs": council_record,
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
