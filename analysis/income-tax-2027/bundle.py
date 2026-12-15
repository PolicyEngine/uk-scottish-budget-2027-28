"""Which certified bundle a run of this analysis uses.

By default it is the dashboard's own (``scottish_budget.data_build.
DATA_BUILD``, the pin in ``pyproject.toml`` and ``uv.lock``), and nothing
here changes anything. To run on a later policyengine release without
moving the dashboard's pin, ``run.py`` takes ``--bundle``, ``--build`` and
``--sha256``, read by hand from that release's
``src/policyengine/data/bundle/manifest.json``, and runs in an environment
that has that release installed (see the README). ``use_bundle`` then
checks the installed policyengine against the three and points the
dashboard's engine guard at that bundle for this process only, so every
check ``build_microsimulation`` makes (installed versions, policyengine's
own pins, the SHA-256 of the file loaded) is made against the bundle asked
for. A build is never mixed with another engine version.
"""

from scottish_budget import data_build, engine


class BundleMismatch(RuntimeError):
    """The bundle asked for is not the one installed."""


def cache_key(build) -> str:
    """The cache folder for a bundle: person arrays from one bundle are
    never read as another's."""
    return f"{build.policyengine}-{build.sha256[:8]}"


def use_bundle(version=None, build=None, sha256=None):
    """The ``DataBuild`` this process runs on.

    With no ``version``, or the dashboard's, it is ``DATA_BUILD``; a
    ``build`` or ``sha256`` given must still be its own. With another
    ``version``, both are required, and must be what the installed
    policyengine certifies.
    """
    pinned = data_build.DATA_BUILD
    if version in (None, pinned.policyengine):
        wrong = [
            f"{name} is {given}, policyengine {pinned.policyengine} has {own}"
            for name, given, own in (
                ("--build", build, pinned.id),
                ("--sha256", sha256, pinned.sha256),
            )
            if given and given.lower() != own
        ]
        if wrong:
            raise BundleMismatch("; ".join(wrong))
        return pinned
    if not (build and sha256):
        raise BundleMismatch(
            "--bundle other than the dashboard's needs --build and --sha256 "
            "from that release's bundle manifest"
        )
    from policyengine.provenance.manifest import get_release_manifest

    found = engine.installed_bundle()
    wanted = {
        "policyengine": version,
        "build": build,
        "sha256": sha256.lower(),
    }
    wrong = [
        f"{name}: asked for {want}, installed policyengine has "
        f"{found.get(name)}"
        for name, want in wanted.items()
        if found.get(name) != want
    ]
    if found.get("build_made_on_policyengine_uk") != found.get(
        "policyengine_uk"
    ):
        wrong.append(
            f"build made on policyengine-uk "
            f"{found.get('build_made_on_policyengine_uk')}, bundle pins "
            f"{found.get('policyengine_uk')}"
        )
    if wrong:
        raise BundleMismatch(
            "; ".join(wrong)
            + ". Run in an environment with that release: uv run "
            f"--no-project --with 'policyengine[uk]=={version}' ..."
        )
    chosen = data_build.DataBuild(
        id=build,
        sha256=sha256.lower(),
        revision=get_release_manifest(
            "uk"
        ).data_package.release_manifest_revision,
        policyengine=version,
        engine=found["policyengine_uk"],
        core=found["policyengine_core"],
    )
    # The engine guard reads these names when it was imported: point each
    # at the bundle asked for, for this process only.
    data_build.DATA_BUILD = engine.DATA_BUILD = chosen
    data_build.LABEL = engine.LABEL = chosen.label
    engine._PINNED_VERSIONS = {
        "policyengine": chosen.policyengine,
        "policyengine-uk": chosen.engine,
        "policyengine-core": chosen.core,
    }
    return chosen


def provenance(build) -> dict:
    """What ``results.json`` records about the bundle."""
    return {
        "policyengine_version": build.policyengine,
        "model_version": build.engine,
        "certified_data_build_id": build.id,
        "certified_data_artifact_sha256": build.sha256,
    }
