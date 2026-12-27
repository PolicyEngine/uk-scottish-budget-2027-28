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
# For billing: Modal groups an app's cost by its tags.
APP_TAGS = {"project": "scottish-budget-2027-28"}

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

# A run's container. Locally, with five policy years, a measure and the
# package peak at 20 to 21 GB, and a council run at 4.1 to 4.7 GB (2 December
# 2026, docs/RUNBOOK.md), so each kind asks for well above its peak.
CPU = 2.0
MEMORY_MB = {
    NATIONAL: 32 * 1024,
    PACKAGE: 32 * 1024,
    COUNCILS: 16 * 1024,
}
# On 2 December 2026, with five policy years, a measure took 23 to 31 minutes
# in its container, the package 37 and a council run 3 to 5. Modal can also
# restart a run it preempts, so the limit is well above them.
TIMEOUT_S = 90 * 60
# No retries: a failed run fails, and is run again on purpose.
RETRIES = 0
# At most 16 containers at once over the three kinds, a ceiling on what a
# command can cost. Council runs have a share of their own, so the national
# figures never wait for them.
MAX_CONTAINERS = 16
CONTAINERS = {NATIONAL: 10, PACKAGE: 1, COUNCILS: 5}
# The most memory a command asks for at once: 10 + 1 of 32 GiB and 5 of 16.
PEAK_MEMORY_GIB = sum(
    CONTAINERS[kind] * MEMORY_MB[kind] // 1024 for kind in MEMORY_MB
)

# The container that fills the dataset cache with one file: one for each
# pinned file, so a slow one never holds back the other.
PRIME_CONTAINERS = 2
PRIME_CPU = 1.0
PRIME_MEMORY_MB = 8 * 1024
PRIME_TIMEOUT_S = 15 * 60
