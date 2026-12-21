"""The Scottish property income rates on the promoted data pair, beside the
published file.

Runs the dashboard's own analysis of the measure
``scottish_property_income_rates`` (``scottish_budget.national.run_measure``,
unchanged) on one dataset file, and writes the tables the dashboard publishes
for a measure, made by the dashboard's own code, into ``results.json`` beside
this script. It adds one table: Scottish taxpayers with property income
("owners") by their total income in the budget year.

Two things differ from the dashboard's run:

- The file. ``engine.build_microsimulation`` accepts only the build the
  dashboard pins (``data_build.DATA_BUILD``); here it accepts the file named
  on the command line, which must have the SHA-256 its release certifies.
- The local-area file is run on its Scottish rows only
  (``engine.write_scottish_rows``, as the dashboard's council runs are): the
  whole file needs more memory than a 32 GB machine has.

The engine is the dashboard's (``engine.check_engine``): policyengine 6.22.0,
policyengine-uk 2.179.2. The two new files were built on policyengine-uk
2.180.0, whose changes from 2.179.2 are to the Universal Credit housing
element, Housing Benefit and Local Housing Allowance eligibility and the
Universal Credit education rule: none touches income tax or property income.

Usage, from the repository root, in the dashboard's environment
(``uv sync --locked --extra model``):

    uv run python -I analysis/property-income-new-data/run.py LABEL [PATH]

LABEL is one of FILES. PATH is a local copy of that file; without it the
file is downloaded from Hugging Face at its pinned revision, with the token
the dashboard reads (``data_build.hf_token``).
"""

import argparse
import datetime as dt
import json
import math
import sys
import tempfile
from pathlib import Path

import numpy as np

import scottish_budget.engine as engine
from scottish_budget import national, pipeline
from scottish_budget.data_build import (
    DATA_BUILD,
    HF_REPO,
    HF_REPO_TYPE,
    hf_token,
)
from scottish_budget.publication import (
    DISCLOSURE_FLOOR,
    HEADLINE_FLOOR,
    apply_floor,
    withhold,
)
from scottish_budget.reforms import measure
from scottish_budget.years import BUDGET_YEAR

MEASURE_ID = "scottish_property_income_rates"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
RESULTS = HERE / "results.json"
PUBLISHED = ROOT / "dashboard" / "public" / "data" / "results.json"

# The two new files' pins are policyengine 6.28.6's
# (src/policyengine/data/compatibility/uk.json), which certifies them as a
# pair on policyengine-uk 3.0.1.
FILES = {
    "published": {
        "build": DATA_BUILD.id,
        "path": DATA_BUILD.hf_path,
        "revision": DATA_BUILD.revision,
        "sha256": DATA_BUILD.sha256,
        "scottish_rows_only": False,
        "about": "The national file of the dashboard's published results.",
    },
    "national": {
        "build": "uk-frs-calibration-attempt-20261219T200441Z-ec078bb0",
        "path": (
            "releases/microcosm-uk-2024-25-national/"
            "uk-frs-calibration-attempt-20261219T200441Z-ec078bb0/"
            "microcosm_uk_2024_25.h5"
        ),
        "revision": "59008639a8e8021b7f2a4cb3e3ba64c018e9b610",
        "sha256": (
            "50541929dab9bcab378b77fb57744457be1b250630111f2abf585a50d831fc1b"
        ),
        "scottish_rows_only": False,
        "about": "The promoted national file.",
    },
    "local": {
        "build": "uk-local-candidate-f100-s42-20261219T095552Z-512d2059",
        "path": (
            "releases/microcosm-uk-2024-25-dense/"
            "uk-local-candidate-f100-s42-20261219T095552Z-512d2059/"
            "microcosm_uk_2024_25_dense.h5"
        ),
        "revision": "9b36d85687d9f2bedb9070e2daaa97c62be32b64",
        "sha256": (
            "35f66f6057099e15933141e237e23445df6562282c28a25ca8e9da3ef4e170f1"
        ),
        "scottish_rows_only": True,
        "about": "The promoted local-area file, on its Scottish rows.",
    },
}

# The tables the dashboard publishes for a measure (pipeline.combine), and
# the measure's own winners and losers, which the dashboard publishes for the
# package only: they do not add up across measures.
VIEWS = (
    "decile_impact",
    "winners_losers",
    "age_impact",
    "gini_change",
    "growth_effect",
    "household_scatter",
)

# Owners by total income (ITA 2007 s.23 Step 1, before allowances), in the
# budget year.
BANDS = (
    ("under £12,570", -math.inf, 12_570.0),
    ("£12,570 to £30,000", 12_570.0, 30_000.0),
    ("£30,000 to £50,000", 30_000.0, 50_000.0),
    ("£50,000 to £100,000", 50_000.0, 100_000.0),
    ("£100,000 and over", 100_000.0, math.inf),
)
OWNER_KEYS = (
    "owners",
    "property_income_m",
    "share_of_property_income",
    "share_above_allowances",
    "owners_paying_more",
    "extra_tax_m",
    "share_of_extra_tax",
    "average_extra_tax_gbp",
)
EXTRA_PERSON_VARIABLES = (
    "pays_scottish_income_tax",
    "property_income",
    "taxable_property_income_after_allowances",
    "total_income",
)


def partners(counts: list, families: tuple, floor: int) -> set:
    """Bands to withhold with those under ``floor``.

    The bands add up to the row for all owners, which is shown, so that row
    minus the shown bands gives back the withheld bands together. For each
    family of sets the figures come from (owners, owners whose tax changes,
    owners who pay more), the withheld bands' survey households must then
    be none or at least ``floor``. While they are not, the shown band with
    the fewest is withheld too, as ``national.remainder_partners`` does for
    a measure's deciles; if no shown band has any, every band is withheld.
    """
    under = {i for i, n in enumerate(counts) if n < floor}
    extra = set()
    while True:
        grown = False
        for sets in families:
            hidden = set().union(*(sets[i] for i in under | extra))
            if not hidden or len(hidden) >= floor:
                continue
            shown = [
                i
                for i in range(len(counts))
                if i not in under | extra and sets[i]
            ]
            if not shown:
                return set(range(len(counts))) - under
            extra.add(min(shown, key=lambda i: (len(sets[i]), i)))
            grown = True
        if not grown:
            return extra


def owner_cells(base: dict, reform: dict, year: int) -> tuple[list, dict]:
    """Owners by band of total income, and all owners, in ``year``.

    An owner is a Scottish taxpayer with property income. The extra
    tax is the change in income tax under the measure; an owner pays more
    where it rises by more than ``national.CHANGE_THRESHOLD_GBP``. Each row
    rests on the fewest distinct survey households among the sets its
    figures come from: the owners, the owners whose tax changes at all, and
    those who pay more (a set that is empty gives figures of 0 or None).
    """
    b, r = base[year], reform[year]
    weight = np.asarray(b["person_weight"], float)
    survey = np.asarray(b["person_survey_household"])
    taxpayer = np.asarray(b["person_in_scotland"], bool) & (
        np.asarray(b["pays_scottish_income_tax"], float) > 0
    )
    prop = np.asarray(b["property_income"], float)
    above = np.asarray(b["taxable_property_income_after_allowances"], float)
    income = np.asarray(b["total_income"], float)
    change = np.asarray(r["income_tax"], float) - np.asarray(
        b["income_tax"], float
    )
    owner = taxpayer & (prop > 0)
    others = taxpayer & ~owner & (np.abs(change) > 0.005)
    moved = owner & (np.abs(change) > 0.005)
    paying = owner & (change > national.CHANGE_THRESHOLD_GBP)
    totals = {
        "property_income": float((weight * prop)[owner].sum()),
        "extra_tax": float((weight * change)[moved].sum()),
    }

    def row(label, lower, upper, inside):
        o, m, p = owner & inside, moved & inside, paying & inside
        sets = [set(survey[s].tolist()) for s in (o, m, p)]
        prop_o = float((weight * prop)[o].sum())
        extra = float((weight * change)[m].sum())
        payers = float(weight[p].sum())
        return {
            "band": label,
            "lower_gbp": None if math.isinf(lower) else lower,
            "upper_gbp": None if math.isinf(upper) else upper,
            "owners": round(float(weight[o].sum()), -2),
            "property_income_m": round(prop_o / 1e6, 1),
            "share_of_property_income": round(
                prop_o / totals["property_income"], 3
            ),
            "share_above_allowances": (
                round(float((weight * above)[o].sum()) / prop_o, 3)
                if prop_o
                else None
            ),
            "owners_paying_more": round(payers, -2),
            "extra_tax_m": round(extra / 1e6, 1),
            "share_of_extra_tax": (
                round(extra / totals["extra_tax"], 3)
                if totals["extra_tax"]
                else None
            ),
            "average_extra_tax_gbp": (
                round(float((weight * change)[p].sum()) / payers)
                if payers
                else None
            ),
            "n_survey_households": min((len(s) for s in sets if s), default=0),
        }, sets

    cells, families = [], ([], [], [])
    for label, lower, upper in BANDS:
        cell, sets = row(
            label, lower, upper, (income >= lower) & (income < upper)
        )
        cells.append(cell)
        for family, s in zip(families, sets):
            family.append(s)
    everyone, _ = row("all owners", -math.inf, math.inf, np.ones_like(owner))
    counts = [c["n_survey_households"] for c in cells]
    for i in partners(counts, families, DISCLOSURE_FLOOR):
        cells[i] = withhold(cells[i], OWNER_KEYS, "partner of a withheld band")
    private = {
        "owner_survey_households": len(set(survey[owner].tolist())),
        "band_survey_households": counts,
        "people_without_property_income_whose_tax_changes": int(others.sum()),
    }
    return (
        apply_floor(cells, DISCLOSURE_FLOOR, OWNER_KEYS),
        apply_floor([everyone], HEADLINE_FLOOR, OWNER_KEYS)[0],
    ), private


def decile_shares(base: dict, reform: dict, cells: list, year: int) -> list:
    """Each decile's share of the fall in Scottish household net income in
    ``year``, with deciles as the dashboard ranks them
    (``national.summarise``). A share rests on the households its decile's
    cell rests on, so it is shown only where the dashboard shows that cell.
    """
    b, r = base[year], reform[year]
    scot = np.asarray(b["in_scotland"], bool)
    w = np.asarray(b["household_weight"], float)[scot]
    change = (
        np.asarray(r["household_net_income"], float)
        - np.asarray(b["household_net_income"], float)
    )[scot]
    decile = national.scottish_deciles(
        np.asarray(b["equiv_household_net_income"], float)[scot],
        w * np.asarray(b["household_count_people"], float)[scot],
    )
    total = float((change * w).sum())
    out = []
    for c in cells:
        if c["year"] != year:
            continue
        shown = c.get("avg_change_gbp") is not None and total
        part = float((change * w)[decile == c["decile"]].sum())
        out.append(
            {
                "year": year,
                "decile": c["decile"],
                "share_of_change": round(part / total, 3) if shown else None,
                "survey_households": c.get("survey_households"),
            }
        )
    return out


def published_tables(m, partial: dict) -> dict:
    """The measure's tables as the dashboard publishes them."""
    tables = {"budgetary_impact": partial["budgetary_impact"]}
    for view in VIEWS:
        tables[view] = pipeline._public(partial.get(view, []))
    tables["poverty"] = pipeline.poverty_table([m], {m.id: partial}, [])
    return tables


def against_published(tables: dict) -> dict:
    """The largest difference from the published file's rows for the
    measure, table by table (winners and losers are not published)."""

    def numbers(rows):
        out = {}
        for r in rows:
            key = tuple(
                (k, v)
                for k, v in sorted(r.items())
                if isinstance(v, str)
                or k
                in (
                    "year",
                    "decile",
                    "income_band",
                    "change_band",
                    "change_band_upper",
                )
            )
            for k, v in r.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    out[key + (("value_of", k),)] = v
        return out

    published = json.loads(PUBLISHED.read_text(encoding="utf-8"))
    row = next(x for x in published["measures"] if x["id"] == MEASURE_ID)
    report = {}
    sources = {"budgetary_impact": row["budgetary_impact"]}
    for view in VIEWS + ("poverty",):
        if view == "winners_losers":
            continue
        sources[view] = [
            x
            for x in published.get(view, [])
            if x.get("measure_id") == MEASURE_ID
        ]
    for view, rows in sources.items():
        ours, theirs = numbers(tables[view]), numbers(rows)
        shared = ours.keys() & theirs.keys()
        report[view] = {
            "values": len(theirs),
            "matched": len(shared),
            "largest_difference": max(
                (abs(ours[k] - theirs[k]) for k in shared), default=None
            ),
        }
    return report


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("label", choices=sorted(FILES))
    parser.add_argument("path", type=Path, nargs="?")
    args = parser.parse_args()
    spec = FILES[args.label]
    if args.path is None:
        from huggingface_hub import hf_hub_download

        args.path = Path(
            hf_hub_download(
                HF_REPO,
                spec["path"],
                repo_type=HF_REPO_TYPE,
                revision=spec["revision"],
                token=hf_token(),
            )
        )
    path = args.path.resolve()
    sha = engine.sha256_file(path)
    if sha != spec["sha256"]:
        raise SystemExit(f"{path} has SHA-256 {sha}, not {spec['sha256']}.")
    with tempfile.TemporaryDirectory(prefix="scottish-rows-") as folder:
        run_path = path
        if spec["scottish_rows_only"]:
            run_path = Path(folder) / "scottish_rows.h5"
            engine.write_scottish_rows(path, run_path)
        run_sha = engine.sha256_file(run_path)

        def checked(p):
            got = engine.sha256_file(Path(p))
            if got != run_sha:
                raise SystemExit(f"{p} has SHA-256 {got}, not {run_sha}.")
            return got

        engine._checked_sha256 = checked
        national.PERSON_VARIABLES = (
            tuple(national.PERSON_VARIABLES) + EXTRA_PERSON_VARIABLES
        )
        kept = {}
        summarise = national.summarise

        def keep(measure_id, base, reform):
            kept["base"], kept["reform"] = base, reform
            return summarise(measure_id, base, reform)

        national.summarise = keep
        m = measure(MEASURE_ID)
        partial = national.run_measure(m, run_path)
    tables = published_tables(m, partial)
    (bands, everyone), private = owner_cells(
        kept["base"], kept["reform"], BUDGET_YEAR
    )
    entry = {
        "dataset": {
            "hf_repo": HF_REPO,
            **{k: spec[k] for k in ("build", "path", "revision", "sha256")},
            "scottish_rows_only": spec["scottish_rows_only"],
            "about": spec["about"],
        },
        "run_on": dt.datetime.now(dt.timezone.utc).strftime(
            "%Y-%m-%dT%H:%M:%SZ"
        ),
        **tables,
        "decile_share_of_change": decile_shares(
            kept["base"],
            kept["reform"],
            tables["decile_impact"],
            BUDGET_YEAR,
        ),
        "owners_by_income": {
            "year": BUDGET_YEAR,
            "bands": bands,
            "all": everyone,
        },
    }
    if args.label == "published":
        entry["check_against_published"] = against_published(tables)
    results = (
        json.loads(RESULTS.read_text(encoding="utf-8"))
        if RESULTS.exists()
        else {}
    )
    results.update(
        {
            "measure_id": MEASURE_ID,
            "engine": engine.installed_versions(),
            "disclosure_floor": DISCLOSURE_FLOOR,
            "headline_floor": HEADLINE_FLOOR,
        }
    )
    results.setdefault("files", {})[args.label] = entry
    RESULTS.write_text(
        json.dumps(results, indent=1, ensure_ascii=False, allow_nan=False)
        + "\n",
        encoding="utf-8",
    )
    # Exact survey-household counts stay on the terminal, never in the file.
    print(f"{args.label}: written; private counts {private}", file=sys.stderr)


if __name__ == "__main__":
    main()
