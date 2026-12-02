"""Council results: the average change in household net income in each of
Scotland's 32 councils, per measure, in every policy year.

They come from the Scottish rows of the local-area file the pinned
policyengine.py release certifies (``engine.scottish_rows``, build
``data_build.LOCAL_AREA``). Each row sits in one council (``la_code_oa``) with
a weight calibrated to that council's population, households, tenure,
council tax bands, HMRC income and Universal Credit households. A council's
figures reweight the Scottish sample: about 1,500 survey households, each
reused in several councils. Its fit, checked on 1 December 2026, is in
docs/METHOD.md (Geography; issue #8).

Each council run builds two small simulations (baseline, then reform), one
at a time, under the heavy-run lock: one measure per process
(``scottish-budget generate --councils --reforms ID``). The arithmetic
(``council_cells``) is pure numpy and is tested on synthetic arrays.

The package is not run by council. Beside the measures' cells, its cell in
a council less the other measures' would give back a measure's withheld
cell, so the map adds up the measures' own cells instead, and withholds the
sum when a part is withheld (``pipeline.council_tables``).

Disclosure: council results are below region level, so every cell gets the
explicit check, as a decile cell does. A cell rests on the distinct survey
households whose net income changes by more than £1, or where none does,
on those whose income changes at all (``national.survey_households``). It
is withheld below the cell floor (``publication.DISCLOSURE_FLOOR``, 3) and
shows its survey households only as a band. The councils add up to
Scotland's change, so while the withheld councils' movers together are
fewer than the floor, the shown council with the fewest movers is withheld
with them (``national.remainder_partners``; a council's movers are those
its value rests on, ``national.cell_movers``). A survey household reused
in several councils counts once in each council, and once in the withheld
councils' movers taken together.
"""

import gc

import numpy as np

from scottish_budget.engine import (
    build_council_microsimulation,
    council_codes,
    scottish_rows,
    simulation_provenance,
    survey_household_ids,
)
from scottish_budget.national import (
    PARTNER,
    cell_movers,
    remainder_partners,
    survey_households,
)
from scottish_budget.publication import (
    COUNCILS,
    DISCLOSURE_FLOOR,
    VALUE_KEYS,
    apply_floor,
    withhold,
)
from scottish_budget.years import POLICY_YEARS


class CouncilError(ValueError):
    pass


def _read(sim, years) -> dict:
    """The arrays a council table needs, per year: one entry per household
    in the Scottish rows."""
    out = {}
    for year in years:
        out[year] = {
            "household_id": np.asarray(
                sim.calculate("household_id", year).values
            ),
            "household_weight": np.asarray(
                sim.calculate("household_weight", year).values
            ),
            "household_net_income": np.asarray(
                sim.calculate("household_net_income", year).values
            ),
            "survey_household": survey_household_ids(sim, year),
            "council": council_codes(sim, year),
        }
    return out


def council_cells(measure_id: str, base: dict, reform: dict) -> list[dict]:
    """Average change in household net income (£ a year and per cent of
    baseline net income) in each council, per policy year, floored.

    ``base`` and ``reform`` map each year to arrays over the same
    households (``_read``). Every council in ``publication.COUNCILS`` gets a
    cell: one with no households is withheld, never shown as 0."""
    known = {code for code, _ in COUNCILS}
    cells = []
    for year in POLICY_YEARS:
        b, r = base[year], reform[year]
        if "household_id" in b and not np.array_equal(
            b["household_id"], r["household_id"]
        ):
            raise CouncilError(
                f"The baseline and reform hold other households in {year}."
            )
        council = np.asarray(b["council"]).astype(str)
        unknown = sorted(set(council) - known)
        if unknown:
            raise CouncilError(
                f"Councils not in scottishCouncils.json: {unknown}."
            )
        w = np.asarray(b["household_weight"], dtype=float)
        net = np.asarray(b["household_net_income"], dtype=float)
        change = np.asarray(r["household_net_income"], dtype=float) - net
        # A NaN is no mover (its change is not over £1), but it would turn
        # its council's figures into NaN and show them.
        if not (np.isfinite(w).all() and np.isfinite(change).all()):
            raise CouncilError(
                f"A weight or net income that is not a number in {year}: "
                "the council figures would not be numbers."
            )
        source = np.asarray(b["survey_household"])
        year_cells, movers = [], []
        for code, name in COUNCILS:
            mask = council == code
            wm = w[mask]
            total = float(wm.sum())
            gain = float((change[mask] * wm).sum())
            base_total = float((net[mask] * wm).sum())
            if total and not base_total:
                # No base for a percentage: stop here, plainly, rather than
                # show the average beside a missing percentage.
                raise CouncilError(
                    f"The households in {code} have a baseline net income of "
                    f"exactly zero in {year}, so no percentage change."
                )
            year_cells.append(
                {
                    "measure_id": measure_id,
                    "year": year,
                    "council_code": code,
                    "council_name": name,
                    "avg_change_gbp": round(gain / total, 2)
                    if total
                    else None,
                    "pct_change": (
                        round(100 * gain / base_total, 3)
                        if base_total
                        else None
                    ),
                    "n_records": int(mask.sum()),
                    "n_survey_households": survey_households(
                        source[mask], wm, change[mask]
                    ),
                }
            )
            movers.append(cell_movers(source[mask], wm, change[mask]))
        counts = [c["n_survey_households"] for c in year_cells]
        for i in remainder_partners(counts, movers, DISCLOSURE_FLOOR):
            year_cells[i] = withhold(year_cells[i], VALUE_KEYS, PARTNER)
        cells += year_cells
    return apply_floor(cells, DISCLOSURE_FLOOR)


def _run(measure_id, baseline_scenario, reform_scenario) -> dict:
    """Both simulations on the Scottish rows, one at a time."""
    with scottish_rows() as (extract, rows_provenance):
        sim = build_council_microsimulation(
            extract, rows_provenance, baseline_scenario
        )
        provenance = simulation_provenance(sim)
        base = _read(sim, POLICY_YEARS)
        del sim
        gc.collect()
        sim = build_council_microsimulation(
            extract, rows_provenance, reform_scenario
        )
        changed = _read(sim, POLICY_YEARS)
        del sim
        gc.collect()
    return {
        "measure_id": measure_id,
        "council_impact": council_cells(measure_id, base, changed),
        "provenance": provenance,
    }


def run_council_measure(measure) -> dict:
    """One measure against its baseline (custom if the measure has one), by
    council."""
    reform = measure.reform
    baseline_scenario = (
        reform.to_baseline_scenario() if reform.has_custom_baseline() else None
    )
    reform_scenario = reform.to_scenario()
    if baseline_scenario is not None:
        reform_scenario = baseline_scenario + reform_scenario
    out = _run(measure.id, baseline_scenario, reform_scenario)
    out["custom_baseline"] = baseline_scenario is not None
    return out
