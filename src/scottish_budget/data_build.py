"""The certified bundle a model run uses: policyengine.py, its engine and
its Microcosm build.

The rule (26 November 2026): run on the Microcosm build that the pinned
policyengine.py release certifies, with the policyengine-uk and
policyengine-core versions that release pins, through
``pe.uk.managed_microsimulation``; never mix a build with another engine
version. ``DATA_BUILD`` names that bundle once. The pins in ``uv.lock``
must match it (tests/test_provenance.py), and at run time ``engine.py``
refuses an installed bundle that differs from it.
"""

import os
from dataclasses import dataclass

# The variables policyengine.py reads the Hugging Face token from for its
# managed download, in its order (never a saved login). Every check here
# reads the same ones, so a check passes only where a run can download.
TOKEN_ENVS = ("HUGGING_FACE_TOKEN", "HF_TOKEN", "HUGGINGFACE_HUB_TOKEN")


def hf_token() -> str | None:
    """The Hugging Face token a run would use, or None."""
    for name in TOKEN_ENVS:
        if os.environ.get(name):
            return os.environ[name]
    return None


HF_REPO = "policyengine/populace-uk-private"
HF_REPO_TYPE = "dataset"
HF_RELEASE = "microcosm-uk-2024-25-national"
HF_FILE = "microcosm_uk_2024_25.h5"


@dataclass(frozen=True)
class DataBuild:
    """One certified bundle: the policyengine.py release, the Microcosm
    build it certifies and the engine the build was made on."""

    id: str
    sha256: str
    revision: str
    """The Hugging Face commit policyengine.py pins the build's files at."""
    policyengine: str
    engine: str
    core: str

    @property
    def short_id(self) -> str:
        return self.id.rsplit("-", 1)[-1]

    @property
    def hf_path(self) -> str:
        return f"releases/{HF_RELEASE}/{self.id}/{HF_FILE}"

    @property
    def manifest_path(self) -> str:
        return f"releases/{HF_RELEASE}/{self.id}/release_manifest.json"

    @property
    def label(self) -> str:
        return (
            f"build {self.short_id}, policyengine-uk {self.engine}, "
            f"certified in policyengine {self.policyengine}"
        )


# Switched 4 December 2026 to the bundle in policyengine 6.22.0, whose national
# build binds Scottish taxpayers' property income (PolicyEngine/microcosm#1868).
# Before: build b891aa69, certified in policyengine 6.20.3, on the same engine.
DATA_BUILD = DataBuild(
    id="uk-frs-calibration-attempt-20261203T195135Z-6608c43f",
    sha256="96b1c955105721d3db75b0796bb441bfe39bfd9fe52cca295fb7e0ec033581a7",
    revision="80834866d45da9965518c4dc5561a0dd523549d3",
    policyengine="6.22.0",
    engine="2.179.2",
    core="3.34.10",
)

LABEL = DATA_BUILD.label


@dataclass(frozen=True)
class LocalAreaFile:
    """The local-area file the same policyengine.py release certifies: one
    council per household row (``la_code_oa``), with weights calibrated to
    each council. Council results come from its Scottish rows."""

    dataset: str
    """The name policyengine.py's manifest gives it."""
    id: str
    sha256: str
    revision: str

    @property
    def short_id(self) -> str:
        return self.id.rsplit("-", 1)[-1]

    @property
    def hf_path(self) -> str:
        return (
            f"releases/microcosm-uk-2024-25-dense/{self.id}/{self.dataset}.h5"
        )


# The file policyengine 6.22.0 names microcosm_uk_2024_25_dense and points
# region_datasets.local_authority at: made on policyengine-uk 2.179.2, the
# national build's engine (fit checked 1 December 2026).
LOCAL_AREA = LocalAreaFile(
    dataset="microcosm_uk_2024_25_dense",
    id="uk-local-candidate-f100-s42-20261123T075147Z-7081d968",
    sha256="cf1c98acd76467cd8421df67820e49c9e8bfc4b4f64eb0af27adf88994d63a15",
    revision="9da099465da06f020d9125f60e49c88180a9e607",
)
