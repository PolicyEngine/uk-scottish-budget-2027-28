"""The Modal app of the Budget-day runs: one container for each run.

``scottish-budget modal-run`` (``modal_runner``) starts the app, maps the
three functions below over its runs and stops it. The app is ephemeral:
nothing is deployed or served, and nothing is left running.

- ``run_measure(id)``: a measure's national run (``pipeline.run_one``);
- ``run_councils(id)``: its council run (``pipeline.run_councils``);
- ``run_package(provisional)``: the package run (``pipeline.run_package``).

Each calls the pipeline on a temporary partials folder and returns what it
wrote there: ``(path under the folder, bytes)`` for each partial. Nothing else
leaves the container: no file is kept, and this code prints nothing. A run
that fails, the pipeline's own refusals included, raises for its own id, with
the error's type and message on one line (``modal_runner.error_line``).

A container does one run and stops, so each run has a process of its own, as
local runs have. The dataset comes from a cache on a Volume
(``dataset_cache``), which ``prime_dataset`` fills before the runs start: the
runs mount it read-only and copy the file they read to ``./data/`` under
``engine.ROOT``, its SHA-256 checked, where policyengine.py finds it. Only
``prime_dataset`` is given the Hugging Face token.

Modal imports this module twice: where the command runs, with the repository
checked out, to define the image; and again in every container, from the
image's files. So the image is defined only where the repository is
(``modal.is_local()``).

Needs ``modal``, which is not a dependency of the package: start the command
with ``uv run --extra model --with modal==1.6.2``.
"""

import contextlib
import hashlib
import json
import tempfile
from collections.abc import Callable, Iterator
from pathlib import Path, PurePosixPath

import modal

from scottish_budget import dataset_cache, pipeline
from scottish_budget import modal_limits as limits
from scottish_budget.engine import ROOT
from scottish_budget.modal_runner import RunFailed, error_line, image_files

# Where Python finds the package, which uv_sync leaves out: a link in /root,
# which Modal puts on Python's path, and a .pth file in the lock's environment,
# as an editable install has it. Either is enough, and both lead to /app/src,
# so engine.ROOT (a resolved path) is /app. Under Modal's own copy of a package
# (in /root) it would be /.
FOLDERS = (
    f"mkdir -p {limits.REMOTE_ROOT}/data && "
    f"ln -s {limits.REMOTE_ROOT}/src/scottish_budget /root/scottish_budget"
)
ON_PATH = (
    'python -c "import pathlib, sysconfig; '
    "pathlib.Path(sysconfig.get_path('purelib'), 'scottish_budget.pth')"
    f".write_text('{limits.REMOTE_ROOT}/src')\""
)


def _only(folder: str, files: frozenset[str]) -> Callable[[Path], bool]:
    """Modal's ``ignore`` for ``folder``: everything but ``files``."""
    return lambda path: f"{folder}/{path.as_posix()}" not in files


def build_image() -> modal.Image:
    """The image, defined from the repository where the command runs. In a
    container it is already built, and this stands in for it.

    It installs what ``uv.lock`` pins with the model extra, and holds the
    commit's files laid out as the Dockerfile lays them out, so
    ``engine.ROOT`` is ``/app`` and a run's fingerprints are read from the
    same bytes as here."""
    if not modal.is_local():
        return modal.Image.debian_slim()
    python = (ROOT / ".python-version").read_text().strip()
    image = (
        modal.Image.debian_slim(python_version=python)
        .uv_sync(
            str(ROOT),
            frozen=True,
            extras=["model"],
            # The lock allows later Pythons; the runs use this one.
            extra_options=f"--python={python}",
            uv_version=limits.UV_VERSION,
        )
        .run_commands(FOLDERS, ON_PATH)
    )
    files = frozenset(image_files(ROOT))
    for name in limits.IMAGE_FILES:
        image = image.add_local_file(
            str(ROOT / name), f"{limits.REMOTE_ROOT}/{name}"
        )
    for folder in limits.IMAGE_FOLDERS:
        image = image.add_local_dir(
            str(ROOT / folder),
            f"{limits.REMOTE_ROOT}/{folder}",
            ignore=_only(folder, files),
        )
    return image


IMAGE = build_image()
# include_source=False: the package is in the image already, at /app/src.
app = modal.App(
    limits.APP_NAME, image=IMAGE, include_source=False, tags=limits.APP_TAGS
)
cache = modal.Volume.from_name(limits.DATASET_VOLUME, create_if_missing=True)


def run_options(kind: str) -> dict:
    """A run's container, by kind (``modal_limits``)."""
    return {
        "cpu": limits.CPU,
        "memory": limits.MEMORY_MB[kind],
        "timeout": limits.TIMEOUT_S,
        "retries": limits.RETRIES,
        "single_use_containers": True,
        "volumes": {
            limits.CACHE_MOUNT: cache.with_mount_options(read_only=True)
        },
        "max_containers": limits.CONTAINERS[kind],
    }


Partials = list[tuple[str, bytes]]


@contextlib.contextmanager
def _errors_on_one_line() -> Iterator[None]:
    """Any error as its type and message on one line. ``from None``, so the
    traceback in Modal's logs holds nothing more of the error itself."""
    try:
        yield
    except Exception as error:
        raise RunFailed(error_line(error)) from None


def _partials(
    dataset: dataset_cache.PinnedFile, run: Callable[[Path], object]
) -> Partials:
    """``run`` on a temporary partials folder, with ``dataset`` in place, and
    every partial it wrote there."""
    with _errors_on_one_line():
        dataset_cache.seed(dataset, Path(limits.CACHE_MOUNT))
        with tempfile.TemporaryDirectory(prefix="partials-") as folder:
            out_dir = Path(folder)
            run(out_dir)
            return [
                (path.relative_to(out_dir).as_posix(), path.read_bytes())
                for path in sorted(out_dir.rglob("*.json"))
            ]


@app.function(
    cpu=limits.PRIME_CPU,
    memory=limits.PRIME_MEMORY_MB,
    timeout=limits.PRIME_TIMEOUT_S,
    retries=limits.RETRIES,
    max_containers=limits.PRIME_CONTAINERS,
    single_use_containers=True,
    volumes={limits.CACHE_MOUNT: cache},
    secrets=[
        modal.Secret.from_name(
            limits.HF_SECRET, required_keys=[limits.HF_SECRET_KEY]
        )
    ],
)
def prime_dataset(names: list[str]) -> dict[str, str]:
    """The named pinned files in the cache: each one reused if its bytes hash
    to the pin, and downloaded otherwise (``dataset_cache``)."""
    with _errors_on_one_line():
        cleared = dataset_cache.clear_leftovers(Path(limits.CACHE_MOUNT))
        done = dataset_cache.ensure_cached(
            [dataset_cache.PINNED[name] for name in names],
            Path(limits.CACHE_MOUNT),
        )
        if cleared or "downloaded" in done.values():
            cache.commit()
        return done


@app.function(**run_options(limits.NATIONAL))
def run_measure(measure_id: str) -> Partials:
    """One measure's national run, as ``generate --reforms ID`` makes it."""
    return _partials(
        dataset_cache.NATIONAL_FILE,
        lambda out_dir: pipeline.run_one(measure_id, None, out_dir),
    )


@app.function(**run_options(limits.COUNCILS))
def run_councils(measure_id: str) -> Partials:
    """One measure's council run, as ``generate --councils`` makes it."""
    return _partials(
        dataset_cache.LOCAL_AREA_FILE,
        lambda out_dir: pipeline.run_councils(measure_id, out_dir),
    )


@app.function(**run_options(limits.PACKAGE))
def run_package(provisional: bool) -> Partials:
    """The package run, as ``generate --package`` makes it."""
    return _partials(
        dataset_cache.NATIONAL_FILE,
        lambda out_dir: pipeline.run_package(provisional, None, out_dir),
    )


# --- The smoke test (scripts/modal_smoke.py): invented data, no secret -----
#
# An app and a Volume of its own, so it needs no secret and leaves nothing in
# the dataset cache.

smoke_app = modal.App(
    limits.SMOKE_APP_NAME,
    image=IMAGE,
    include_source=False,
    tags=limits.APP_TAGS,
)
smoke_cache = modal.Volume.from_name(
    limits.SMOKE_VOLUME, create_if_missing=True
)
SMOKE = {
    "cpu": limits.PRIME_CPU,
    "memory": limits.PRIME_MEMORY_MB,
    "timeout": limits.PRIME_TIMEOUT_S,
    "retries": limits.RETRIES,
    "max_containers": 4,
    "single_use_containers": True,
}
SMOKE_BYTES = b"Invented bytes: no survey data.\n" * 65536
SMOKE_FILE = dataset_cache.PinnedFile(
    name="invented file",
    sha256=hashlib.sha256(SMOKE_BYTES).hexdigest(),
    path="data/smoke/invented.h5",
    dataset=None,
)
# The invented run the smoke test expects to fail, as the pipeline refuses.
SMOKE_REFUSED = "refused.json"


def smoke_partial(path: str) -> bytes:
    """The invented partial at ``path``, as the pipeline writes one."""
    invented = {"measure_id": PurePosixPath(path).stem, "invented": True}
    return (json.dumps(invented, indent=2) + "\n").encode()


@smoke_app.function(**SMOKE)
def smoke_image() -> dict:
    """What a container holds: where the repository lies, and what its
    partials would be made from. Checks the installed engine, its bundle and
    the local-area pin, as a run does before it loads any data."""
    from scottish_budget import engine, fingerprint
    from scottish_budget.reforms import MEASURES

    with _errors_on_one_line():
        engine.check_local_area()
        return {
            "root": str(engine.ROOT),
            "versions": engine.installed_versions(),
            "pipeline": fingerprint.pipeline_fingerprint(),
            "forecast": fingerprint.forecast_fingerprint(),
            "measures": {
                m.id: fingerprint.measure_fingerprint(m) for m in MEASURES
            },
        }


@smoke_app.function(**SMOKE, volumes={limits.CACHE_MOUNT: smoke_cache})
def smoke_prime() -> dict[str, str]:
    """The invented file in the smoke test's own cache, as ``prime_dataset``
    fills the real one."""

    def invent(pinned: dataset_cache.PinnedFile) -> Path:
        path = Path(tempfile.mkdtemp()) / "invented.h5"
        path.write_bytes(SMOKE_BYTES)
        return path

    with _errors_on_one_line():
        done = dataset_cache.ensure_cached(
            [SMOKE_FILE], Path(limits.CACHE_MOUNT), fetch=invent
        )
        if "downloaded" in done.values():
            smoke_cache.commit()
        return done


@smoke_app.function(
    **SMOKE,
    volumes={
        limits.CACHE_MOUNT: smoke_cache.with_mount_options(read_only=True)
    },
)
def smoke_run(path: str) -> Partials:
    """An invented partial at ``path``, sent back as a run's is, after the
    invented file is copied from the cache as a run's dataset is. A run that
    could write to the Volume is refused."""

    def run(out_dir: Path) -> None:
        try:
            (Path(limits.CACHE_MOUNT) / "written-by-a-run").touch()
        except OSError:
            pass
        else:
            raise dataset_cache.DatasetCacheError(
                "a run could write to the Volume"
            )
        if path == SMOKE_REFUSED:
            raise pipeline.CombineError("an invented refusal.")
        target = out_dir / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(smoke_partial(path))

    return _partials(SMOKE_FILE, run)
