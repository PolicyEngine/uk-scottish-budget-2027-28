"""Names and limits of the Budget-day runs on Modal
(``scottish-budget modal-run``).

Kept apart from ``modal_app``, which imports ``modal``, so the plan
(``--dry-run``) and the tests read them without it. The recipe is the Autumn
Budget 2026 dashboard's (``uk_budget_data.modal_generate``,
``modal_limits``).
"""

# The launcher's modal: not a dependency of the package and not in uv.lock.
# modal_app's calls were checked against this version.
MODAL_VERSION = "1.6.2"
# uv in the image: the version the lockfile was written with (Dockerfile).
UV_VERSION = "0.13.0"

# One ephemeral app per command: nothing is deployed, served or left running.
APP_NAME = "scottish-budget-2027-28-runs"
SMOKE_APP_NAME = f"{APP_NAME}-smoke"

# The three kinds of run, in the order they are planned and reported: a
# measure's national run, the package run and a measure's council run.
NATIONAL = "national"
PACKAGE = "package"
COUNCILS = "councils"

# The workspace's read-only Hugging Face token. Only the container that fills
# the dataset cache gets it; the runs have no secret.
HF_SECRET = "pe-uk-private-hf-read-token"
HF_SECRET_KEY = "HUGGING_FACE_TOKEN"

# The Volume holding the pinned datasets by SHA-256 (dataset_cache): a cache
# of two files and nothing else. The runs mount it read-only, so no partial
# can reach it.
DATASET_VOLUME = "scottish-budget-2027-28-dataset-cache"
SMOKE_VOLUME = f"{DATASET_VOLUME}-smoke"
CACHE_MOUNT = "/dataset-cache"

# The image lays the repository out as the Dockerfile does, so engine.ROOT is
# REMOTE_ROOT there. Only the commit's files under these paths go in
# (modal_runner.image_files).
REMOTE_ROOT = "/app"
IMAGE_FILES = ("pyproject.toml", "uv.lock", "README.md", "LICENSE")
IMAGE_FOLDERS = ("src", "data_inputs", "dashboard/src/lib")
IMAGE_PATHS = (
    *IMAGE_FILES,
    "src",
    "data_inputs",
    ":(glob)dashboard/src/lib/*.json",
)

# A run's container. A measure peaks at 15 to 17 GB here (docs/RUNBOOK.md).
CPU = 2.0
MEMORY_MB = 32 * 1024
TIMEOUT_S = 45 * 60
# No retries: a failed run fails, and is run again on purpose.
RETRIES = 0
# At most 16 containers at once over the three kinds, a ceiling on what a
# command can cost. Council runs have a share of their own, so the national
# figures never wait for them.
MAX_CONTAINERS = 16
CONTAINERS = {NATIONAL: 10, PACKAGE: 1, COUNCILS: 5}

# The one container that fills the dataset cache.
PRIME_CPU = 1.0
PRIME_MEMORY_MB = 8 * 1024
PRIME_TIMEOUT_S = 15 * 60
