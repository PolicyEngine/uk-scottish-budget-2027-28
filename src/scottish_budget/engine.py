"""The engine entry point, its provenance and the bundle guard.

Every population simulation is built here, on the forecast overlay
(``scottish_budget.forecast``), through policyengine.py's
``pe.uk.managed_microsimulation``, on the bundle the installed policyengine
release certifies. That bundle must be ``data_build.DATA_BUILD``: the
installed policyengine, policyengine-uk and policyengine-core, the pins and
certified build policyengine.py carries, and the dataset file a simulation
loads must all agree with it. A build is never mixed with another engine
version.

With no dataset path, policyengine.py downloads the certified file into
``./data/`` at the repository root, whatever directory a command starts in,
and checks its SHA-256. The download reads the token from the environment
only (HUGGING_FACE_TOKEN, HF_TOKEN or HUGGINGFACE_HUB_TOKEN; never a saved
login or ``.env``). G0 fetches the file the same way, so it fails wherever a
run could not load the data. A named path must be a copy of that file: its
SHA-256 is checked here before it loads.

Versions and SHA-256s are read at run time, never typed in by hand.
``policyengine`` and ``policyengine_uk`` are imported only when a simulation
is built or the bundle is read, so the tests run without the engine
installed.
"""

import contextlib
import functools
import hashlib
import json
import subprocess
import sys
import tempfile
from importlib import metadata
from pathlib import Path

from scottish_budget.data_build import (
    DATA_BUILD,
    HF_FILE,
    HF_REPO,
    HF_REPO_TYPE,
    LABEL,
    LOCAL_AREA,
    hf_token,
)

PACKAGES = ("policyengine", "policyengine-uk", "policyengine-core")
ROOT = Path(__file__).resolve().parents[2]
# Microcosm holds several household rows per survey household: the rows
# made from one survey household share its id (#22). No engine variable
# carries it, so it is read from the file the simulation loaded.
SURVEY_HOUSEHOLD = "source_household_id"
# The council a local-area row sits in, as its ONS code. The engine's
# local_authority is an enum of names, so the code is read from the file.
COUNCIL = "la_code_oa"
SCOTTISH_COUNCIL_PREFIX = "S12"

# What DATA_BUILD says each installed package must be.
_PINNED_VERSIONS = {
    "policyengine": DATA_BUILD.policyengine,
    "policyengine-uk": DATA_BUILD.engine,
    "policyengine-core": DATA_BUILD.core,
}


# Python stops at 1,000 nested calls by default, and the engine's formulas
# nest close to that: about 720 to 810 calls on a first read of a year's
# incomes. With the baseline's cap mitigation modifier wrapped round a
# formula, the outlook's first read of 2025-26 needs about 1,100 and failed
# with RecursionError (measured on 2 December 2026, policyengine-uk 2.179.2;
# the same read passes when other variables are read first, so the failure
# depends on the order of reads). policyengine-core stops a real cycle
# itself, so this limit only has to cover the depth.
RECURSION_LIMIT = 3000


def deepen_recursion_limit() -> None:
    """Raise Python's recursion limit to ``RECURSION_LIMIT`` (never lower
    it). Called by every function that builds a simulation."""
    if sys.getrecursionlimit() < RECURSION_LIMIT:
        sys.setrecursionlimit(RECURSION_LIMIT)


class DatasetMismatch(RuntimeError):
    """The dataset on disk is not the one recorded at G0."""


class EngineMismatch(RuntimeError):
    """The installed engine or bundle is not the one DATA_BUILD names."""


def repo_path(path) -> str:
    """A local file as recorded in anything published or pasted into a PR:
    relative to the repository root, or just its name when it lies
    outside the repository, so no home directory is ever recorded."""
    path = Path(path).resolve()
    try:
        return path.relative_to(ROOT).as_posix()
    except ValueError:
        return path.name


def _public(text: str) -> str:
    """An error message with local directories left out."""
    return (
        str(text)
        .replace(str(ROOT), "<repository>")
        .replace(str(Path.home()), "~")
    )


def installed_version(name: str) -> str | None:
    try:
        return metadata.version(name)
    except metadata.PackageNotFoundError:
        return None


def installed_versions() -> dict[str, str | None]:
    return {name: installed_version(name) for name in PACKAGES}


def pinned_dataset() -> dict:
    """The bundle every simulation runs on (``data_build.DATA_BUILD``)."""
    return {
        "build": DATA_BUILD.id,
        "sha256": DATA_BUILD.sha256,
        "repo_id": HF_REPO,
        "repo_type": HF_REPO_TYPE,
        "path": DATA_BUILD.hf_path,
        "revision": DATA_BUILD.revision,
        "policyengine": DATA_BUILD.policyengine,
        "policyengine_uk": DATA_BUILD.engine,
        "policyengine_core": DATA_BUILD.core,
        "label": LABEL,
    }


def installed_bundle() -> dict:
    """What the installed policyengine.py certifies for the UK: its version,
    the engine it pins and the build and file it certifies."""
    from policyengine.bundle import get_current_bundle
    from policyengine.provenance.manifest import get_release_manifest

    release = get_release_manifest("uk")
    packages = get_current_bundle().get("packages", {})
    artifact = release.certified_data_artifact
    certification = release.certification
    return {
        "policyengine": release.policyengine_version,
        "bundle_id": release.bundle_id,
        "policyengine_uk": release.model_package.version,
        "policyengine_core": (packages.get("policyengine-core") or {}).get(
            "version"
        ),
        "build": certification.data_build_id if certification else None,
        "build_made_on_policyengine_uk": (
            certification.built_with_model_version if certification else None
        ),
        "dataset": release.default_dataset,
        "dataset_uri": release.default_dataset_uri,
        "sha256": artifact.sha256 if artifact else None,
    }


def build_manifest() -> dict:
    """The build's own release manifest on Hugging Face, at the revision
    policyengine.py pins: the engine it was built on and its file's
    SHA-256 (needs HUGGING_FACE_TOKEN or a saved login)."""
    from huggingface_hub import hf_hub_download

    path = hf_hub_download(
        repo_id=HF_REPO,
        filename=DATA_BUILD.manifest_path,
        repo_type=HF_REPO_TYPE,
        revision=DATA_BUILD.revision,
        token=hf_token(),  # None: huggingface_hub's own lookup
    )
    manifest = json.loads(Path(path).read_text())
    artifact = manifest.get("artifacts", {}).get(Path(HF_FILE).stem, {})
    return {
        "path": DATA_BUILD.manifest_path,
        "revision": DATA_BUILD.revision,
        "policyengine_uk": (
            manifest.get("built_with_model_package") or {}
        ).get("version"),
        "policyengine_core": (
            manifest.get("built_with_core_package") or {}
        ).get("version"),
        "sha256": artifact.get("sha256"),
    }


def _differences(found: dict, wanted: dict, where: str) -> list[str]:
    return [
        f"{where} {name} is {found.get(name)}, DATA_BUILD wants {want}"
        for name, want in wanted.items()
        if found.get(name) != want
    ]


def version_differences(versions: dict) -> list[str]:
    """Installed packages that are not DATA_BUILD's."""
    return _differences(versions, _PINNED_VERSIONS, "installed")


def bundle_differences(bundle: dict) -> list[str]:
    """Pins of the installed policyengine.py that are not DATA_BUILD's."""
    return _differences(
        bundle,
        {
            "policyengine": DATA_BUILD.policyengine,
            "policyengine_uk": DATA_BUILD.engine,
            "policyengine_core": DATA_BUILD.core,
            "build": DATA_BUILD.id,
            "build_made_on_policyengine_uk": DATA_BUILD.engine,
            "sha256": DATA_BUILD.sha256,
        },
        "policyengine.py's bundle:",
    )


def manifest_differences(manifest: dict) -> list[str]:
    """Fields of the build's own manifest that are not DATA_BUILD's."""
    return _differences(
        manifest,
        {
            "policyengine_uk": DATA_BUILD.engine,
            "policyengine_core": DATA_BUILD.core,
            "sha256": DATA_BUILD.sha256,
        },
        "the build's manifest:",
    )


def fetch_certified_file() -> dict:
    """The certified file, fetched exactly as a run fetches it:
    policyengine.py's managed download into ``./data/`` at the repository
    root, with the token from the environment. A cached copy with the
    right SHA-256 is reused without a download. Raises if a run could not
    get the file."""
    from policyengine.provenance.dataset_materialization import (
        materialize_dataset,
    )

    with contextlib.chdir(ROOT):
        path = Path(materialize_dataset("uk").path).resolve()
    return {
        "route": "managed download (policyengine.py)",
        "path": repo_path(path),
        "sha256": sha256_file(path),
    }


def named_file(path) -> dict:
    """A dataset file named with ``--dataset``."""
    return {
        "route": "named file (--dataset)",
        "path": repo_path(path),
        "sha256": sha256_file(path),
    }


def dataset_differences(found: dict, sha256_flag: str | None = None) -> list:
    """The file a run would load, against DATA_BUILD's SHA-256. A
    ``--dataset-sha256`` other than DATA_BUILD's is a mismatch too."""
    if "error" in found:
        return [f"the dataset file could not be read: {found['error']}"]
    wrong = _differences(
        found, {"sha256": DATA_BUILD.sha256}, "the dataset file:"
    )
    if sha256_flag and sha256_flag.lower() != DATA_BUILD.sha256:
        wrong.append(
            f"--dataset-sha256 is {sha256_flag}, DATA_BUILD wants "
            f"{DATA_BUILD.sha256}"
        )
    return wrong


def check_engine() -> str:
    """The installed policyengine-uk; refuse an installed engine or
    policyengine.py bundle other than DATA_BUILD's."""
    wrong = version_differences(installed_versions())
    if not wrong:
        wrong = bundle_differences(installed_bundle())
    if wrong:
        raise EngineMismatch(
            f"{'; '.join(wrong)}. Runs use build {DATA_BUILD.id} with "
            f"policyengine-uk {DATA_BUILD.engine}, as certified in "
            f"policyengine {DATA_BUILD.policyengine}: run `uv sync --locked "
            "--extra model`. Never mix a build with another engine version."
        )
    return DATA_BUILD.engine


def installed_local_area() -> dict:
    """The local-area file the installed policyengine.py certifies, as its
    manifest names it (``LOCAL_AREA.dataset``), or {} if it names none."""
    from policyengine.provenance.manifest import get_release_manifest

    found = get_release_manifest("uk").datasets.get(LOCAL_AREA.dataset)
    if found is None:
        return {}
    return {
        "path": found.path,
        "sha256": found.sha256,
        "revision": found.revision,
    }


def local_area_differences(found: dict) -> list[str]:
    """Fields of the installed local-area pin that are not LOCAL_AREA's."""
    return _differences(
        found,
        {
            "path": LOCAL_AREA.hf_path,
            "sha256": LOCAL_AREA.sha256,
            "revision": LOCAL_AREA.revision,
        },
        f"policyengine.py's {LOCAL_AREA.dataset}:",
    )


def check_local_area() -> None:
    """Refuse an installed engine, or a policyengine.py local-area pin,
    other than DATA_BUILD's and LOCAL_AREA's."""
    check_engine()
    wrong = local_area_differences(installed_local_area())
    if wrong:
        raise EngineMismatch(
            f"{'; '.join(wrong)}. Council runs use local-area build "
            f"{LOCAL_AREA.id}, as certified in policyengine "
            f"{DATA_BUILD.policyengine}: run `uv sync --locked --extra model`."
        )


def pair_record(dataset=None, dataset_sha256=None) -> dict:
    """The G0 pair check: the installed packages, policyengine.py's pins,
    the build's own manifest and the dataset file a run would load, each
    against DATA_BUILD. With no ``dataset``, the file is fetched as runs
    fetch it, so G0 fails wherever a run could not load the data. The
    pair matches only if all four agree."""
    versions = installed_versions()
    bundle = installed_bundle()
    try:
        manifest = build_manifest()
    except Exception as error:  # no token, no network: the check fails
        manifest = {"error": _public(f"{type(error).__name__}: {error}")}
    try:
        dataset_file = (
            named_file(dataset) if dataset else fetch_certified_file()
        )
    except Exception as error:  # a run could not load it either
        dataset_file = {"error": _public(f"{type(error).__name__}: {error}")}
    mismatches = (
        version_differences(versions)
        + bundle_differences(bundle)
        + manifest_differences(manifest)
        + dataset_differences(dataset_file, dataset_sha256)
    )
    return {
        "versions": versions,
        "pinned_dataset": pinned_dataset(),
        "bundle": bundle,
        "build_manifest": manifest,
        "dataset_file": dataset_file,
        "mismatches": mismatches,
        "engine_matches_build": not mismatches,
        "label": LABEL,
    }


def sha256_file(path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def check_dataset(path, expected_sha256: str | None) -> str:
    """SHA-256 of ``path``; refuse if it differs from ``expected_sha256``."""
    actual = sha256_file(path)
    if expected_sha256 and actual != expected_sha256.lower():
        raise DatasetMismatch(
            f"{repo_path(path)} has SHA-256 {actual}, not the "
            f"{expected_sha256} "
            "recorded at G0. Refusing to run on a different dataset."
        )
    return actual


def git_identity(root: Path = ROOT) -> dict:
    """Commit SHA and whether the tree is clean (None outside git)."""

    def run(*args):
        return subprocess.run(
            ["git", "-C", str(root), *args],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()

    try:
        sha = run("rev-parse", "HEAD")
        clean = run("status", "--porcelain", "--untracked-files=no") == ""
    except (OSError, subprocess.CalledProcessError):
        return {"git_sha": None, "clean_tree": None}
    return {"git_sha": sha, "clean_tree": clean}


_CHECKED: dict[tuple, str] = {}


def _checked_sha256(path: Path) -> str:
    """``check_dataset`` against the build, once per file version."""
    stat = path.stat()
    key = (str(path.resolve()), stat.st_size, stat.st_mtime_ns)
    if key not in _CHECKED:
        _CHECKED[key] = check_dataset(path, DATA_BUILD.sha256)
    return _CHECKED[key]


def build_microsimulation(dataset_path=None, scenario=None):
    """A managed Microsimulation on the certified bundle, on the forecast.

    Args:
        dataset_path: A local copy of the certified file, or None for the
            bundle's own (downloaded by policyengine.py into ``./data/``;
            needs HUGGING_FACE_TOKEN). Either way the file must have the
            build's SHA-256.
        scenario: A policyengine_uk Scenario, or None for current law.
    """
    import policyengine as pe

    from scottish_budget.forecast import with_forecast

    check_engine()
    deepen_recursion_limit()
    certified_uri = (
        f"hf://{HF_REPO}/{DATA_BUILD.hf_path}@{DATA_BUILD.revision}"
    )
    if dataset_path is None:
        # policyengine.py keeps the file in ./data/ under the working
        # directory: from the repository root, every command reuses the one
        # checked copy, wherever it was started.
        with contextlib.chdir(ROOT):
            sim = pe.uk.managed_microsimulation(
                scenario=with_forecast(scenario)
            )
        bundle = dict(getattr(sim, "policyengine_bundle", {}) or {})
        sha = bundle.get("runtime_dataset_sha256")
        if sha != DATA_BUILD.sha256:
            raise DatasetMismatch(
                f"policyengine.py loaded a file with SHA-256 {sha}, not "
                f"build {DATA_BUILD.id}'s {DATA_BUILD.sha256}."
            )
        source = bundle.get("runtime_dataset_source")
        uri = bundle.get("runtime_dataset_uri") or certified_uri
        loaded = _managed_file(source)
    else:
        # Resolved, so the string policyengine.py loads is the file hashed
        # here, never a managed dataset name.
        path = Path(dataset_path).resolve()
        sha = _checked_sha256(path)
        sim = pe.uk.managed_microsimulation(
            dataset=str(path),
            allow_unmanaged=True,
            scenario=with_forecast(scenario),
        )
        bundle = dict(getattr(sim, "policyengine_bundle", {}) or {})
        source = repo_path(path)
        uri = certified_uri
        loaded = path
    sim.scottish_budget_dataset_file = loaded
    sim.scottish_budget_provenance = {
        "runtime_dataset": DATA_BUILD.id,
        "runtime_dataset_uri": uri,
        "runtime_dataset_revision": DATA_BUILD.revision,
        "runtime_dataset_source": source,
        "runtime_dataset_sha256": sha,
        "bundle_id": bundle.get("bundle_id"),
        "managed_by": (
            f"policyengine.py {bundle.get('policyengine_version')} "
            "(pe.uk.managed_microsimulation)"
        ),
        "label": LABEL,
    }
    return sim


def simulation_provenance(sim) -> dict:
    """The dataset fields recorded on a simulation built here."""
    return dict(getattr(sim, "scottish_budget_provenance", {}) or {})


def _managed_file(source) -> Path:
    """The local file policyengine.py loaded. It reports the path it was
    given, relative to the repository root, where runs call it."""
    if not source or "://" in str(source):
        raise DatasetMismatch(
            "policyengine.py did not report a local dataset file, so survey "
            "households cannot be counted."
        )
    path = Path(source)
    return path if path.is_absolute() else ROOT / path


@functools.lru_cache(maxsize=2)
def survey_household_table(path: str) -> tuple:
    """``(household_id, source_household_id)`` arrays from the household
    table of the dataset file at ``path``, sorted by ``household_id``."""
    import numpy as np
    import pandas as pd

    # Read-only: the file may be a download policyengine.py made unwritable.
    with pd.HDFStore(path, mode="r") as store:
        table = store["household"]
    if SURVEY_HOUSEHOLD not in table.columns:
        raise DatasetMismatch(
            f"{repo_path(path)} has no {SURVEY_HOUSEHOLD} column, so the "
            "disclosure floor cannot count survey households."
        )
    ids = table["household_id"].to_numpy()
    if len(np.unique(ids)) != len(ids):
        raise DatasetMismatch(
            f"household_id is not unique in {repo_path(path)}."
        )
    order = np.argsort(ids, kind="stable")
    return ids[order], table[SURVEY_HOUSEHOLD].to_numpy()[order]


def survey_household_ids(sim, year, map_to="household"):
    """Each household's survey household (``source_household_id``), in
    the simulation's order of households, or of people with
    ``map_to="person"`` (each takes their household's), from the file it
    loaded. Every year has the same households."""
    import numpy as np

    path = sim.scottish_budget_dataset_file
    ids, sources = survey_household_table(str(path))
    wanted = np.asarray(
        sim.calculate("household_id", year, map_to=map_to).values
    )
    at = np.minimum(np.searchsorted(ids, wanted), max(len(ids) - 1, 0))
    if not len(ids) or not (ids[at] == wanted).all():
        raise DatasetMismatch(
            f"Households in the {year} simulation are missing from the "
            f"household table of {repo_path(path)}."
        )
    return sources[at]


# --- Council results: the Scottish rows of the local-area file -------------


@functools.lru_cache(maxsize=2)
def council_table(path: str) -> tuple:
    """``(household_id, la_code_oa)`` arrays from the household table of the
    dataset file at ``path``, sorted by ``household_id``."""
    import numpy as np
    import pandas as pd

    with pd.HDFStore(path, mode="r") as store:
        table = store.select("household", columns=["household_id", COUNCIL])
    ids = table["household_id"].to_numpy()
    order = np.argsort(ids, kind="stable")
    return ids[order], table[COUNCIL].astype(str).to_numpy()[order]


def council_codes(sim, year):
    """Each household's council (``la_code_oa``, an ONS S12 code), in the
    simulation's order of households, from the file it loaded."""
    import numpy as np

    path = sim.scottish_budget_dataset_file
    ids, codes = council_table(str(path))
    wanted = np.asarray(sim.calculate("household_id", year).values)
    at = np.minimum(np.searchsorted(ids, wanted), max(len(ids) - 1, 0))
    if not len(ids) or not (ids[at] == wanted).all():
        raise DatasetMismatch(
            f"Households in the {year} simulation are missing from the "
            f"household table of {repo_path(path)}."
        )
    return codes[at]


def write_scottish_rows(source, destination) -> int:
    """Write the Scottish rows of the local-area file at ``source`` (every
    household in an S12 council, with its people and benefit units) to
    ``destination``. It goes through policyengine-uk's dataset class, so the
    projection rules the file declares (savings income, ISA income, energy
    prices) travel with the rows; written with pandas alone they would not,
    and savings income would be projected on another rule. The UK totals
    the shares of national totals divide by are columns on every row, so
    they travel too (policyengine_uk.utils.uk_totals). Returns the number of
    households written."""
    from policyengine_uk.data.dataset_schema import UKSingleYearDataset

    full = UKSingleYearDataset(file_path=str(source))
    household = full.household
    scottish = (
        household[COUNCIL]
        .astype(str)
        .str.startswith(SCOTTISH_COUNCIL_PREFIX)
        .to_numpy()
    )
    in_scotland = (household["region"].astype(str) == "SCOTLAND").to_numpy()
    if (scottish != in_scotland).any():
        raise DatasetMismatch(
            f"In {repo_path(source)}, the households in Scottish councils "
            "are not the households in Scotland."
        )
    household = household[scottish]
    person = full.person[
        full.person["person_household_id"].isin(household["household_id"])
    ]
    benunit = full.benunit[
        full.benunit["benunit_id"].isin(person["person_benunit_id"])
    ]
    UKSingleYearDataset(
        person=person.reset_index(drop=True),
        benunit=benunit.reset_index(drop=True),
        household=household.reset_index(drop=True),
        fiscal_year=int(full.time_period),
        energy_price_basis=full.energy_price_basis,
        isa_income_contract=full.isa_income_contract,
        savings_income_projection=full.savings_income_projection,
    ).save(str(destination))
    return int(scottish.sum())


@contextlib.contextmanager
def scottish_rows():
    """The Scottish rows of the certified local-area file, as a temporary
    file, and the provenance a council run records, for the block.

    policyengine.py downloads the file into ``./data/`` at the repository
    root (once, about 910 MB) and checks its SHA-256 against the release's
    pin, which must be LOCAL_AREA's. The rows give each Scottish household
    exactly what the whole file gives it, for a fraction of the memory: a
    household's taxes and benefits are worked out from its own members
    (checked against the whole file on 1 December 2026)."""
    from policyengine.provenance.dataset_materialization import (
        materialize_dataset,
    )

    check_local_area()
    with contextlib.chdir(ROOT):
        source = Path(materialize_dataset("uk", LOCAL_AREA.dataset).path)
    source = source if source.is_absolute() else ROOT / source
    sha = sha256_file(source)
    if sha != LOCAL_AREA.sha256:
        raise DatasetMismatch(
            f"{repo_path(source)} has SHA-256 {sha}, not local-area build "
            f"{LOCAL_AREA.id}'s {LOCAL_AREA.sha256}."
        )
    provenance = {
        "runtime_dataset": LOCAL_AREA.id,
        "runtime_dataset_uri": (
            f"hf://{HF_REPO}/{LOCAL_AREA.hf_path}@{LOCAL_AREA.revision}"
        ),
        "runtime_dataset_revision": LOCAL_AREA.revision,
        "runtime_dataset_source": repo_path(source),
        "runtime_dataset_sha256": sha,
        "rows": "Scottish councils (la_code_oa S12)",
        "label": (
            f"local-area build {LOCAL_AREA.short_id}, policyengine-uk "
            f"{DATA_BUILD.engine}, certified in policyengine "
            f"{DATA_BUILD.policyengine}"
        ),
    }
    with tempfile.TemporaryDirectory(prefix="scottish-councils-") as folder:
        extract = Path(folder) / "scottish_rows.h5"
        write_scottish_rows(source, extract)
        yield extract, provenance


def build_council_microsimulation(extract, provenance, scenario=None):
    """A managed Microsimulation of the Scottish rows (``scottish_rows``),
    on the forecast, under ``scenario`` (None for current law)."""
    import policyengine as pe

    from scottish_budget.forecast import with_forecast

    deepen_recursion_limit()
    sim = pe.uk.managed_microsimulation(
        dataset=str(extract),
        allow_unmanaged=True,
        scenario=with_forecast(scenario),
    )
    bundle = dict(getattr(sim, "policyengine_bundle", {}) or {})
    sim.scottish_budget_dataset_file = Path(extract)
    sim.scottish_budget_provenance = {
        **provenance,
        "bundle_id": bundle.get("bundle_id"),
        "managed_by": (
            f"policyengine.py {bundle.get('policyengine_version')} "
            "(pe.uk.managed_microsimulation)"
        ),
    }
    return sim
