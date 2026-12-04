"""The example households' results without the engine: their shape, how
each measure's part and the interaction add up, the sweep, the policy
years, and the kept runs (a hit runs nothing; anything a side rests on
changing is a miss, for that side alone). ``household.calculate`` is
replaced by a stand-in whose figures are arithmetic, never model output."""

import dataclasses
import json

import pytest

from scottish_budget import fingerprint, household_examples
from scottish_budget.household import (
    EXAMPLE_ICONS,
    FIGURES,
    FULL_NEW_STATE_PENSION_2027,
    SCOTTISH_TAX_INPUT,
    SCP_CLAIM_INPUT,
    UC_CLAIM_INPUT,
    first_adult,
    in_years,
    presets,
)
from scottish_budget.household_examples import (
    DETAIL_FIELDS,
    EXAMPLE_YEARS,
    FIXED_FIELDS,
    example_rows,
    pending_detail,
    pending_rows,
)
from scottish_budget.measure_templates import threshold_change
from scottish_budget.models import Reform
from scottish_budget.reforms import SCP, Measure
from scottish_budget.sweep import SWEEP_POINTS, sweep_grid
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS

# The examples are for the Budget year; the registry holds however many
# policy years years.json lists
YEAR = BUDGET_YEAR
Y = str(YEAR)
# What the stand-in gives: net income rises 70p for each £1 of the first
# person's pay and £100 for each measure, and £7 more when two or more
# measures are in force together; each later year is worth £10 more
TAKE_HOME = 0.7
EACH_MEASURE = 100.0
TOGETHER = 7.0
EACH_YEAR = 10.0


def a_measure(measure_id: str, weekly: float = 40.0, **fields) -> Measure:
    return Measure(
        reform=Reform(
            id=measure_id,
            name=f"Measure {measure_id}",
            parameter_changes=threshold_change(
                f"{SCP}.amount", {str(y): weekly for y in POLICY_YEARS}
            ),
        ),
        route="dashboard-param",
        cause="parameter",
        likelihood="high",
        topic="social_security",
        basis_note="",
        placeholder=False,
        publish=True,
        **fields,
    )


class StandIn:
    """A stand-in for ``household.calculate`` that records its runs."""

    def __init__(self):
        self.runs = []

    def __call__(
        self, situation, year, reforms=(), council_tax_bill=None, **wanted
    ):
        ids = [reform.id for reform in reforms]
        pay = next(iter(situation["people"].values())).get(
            "employment_income", {}
        )
        pay = pay.get(str(year), 0)
        self.runs.append(
            {
                "situation": situation,
                "year": year,
                "measures": ids,
                "pay": pay,
                "bill": council_tax_bill,
            }
        )
        net = 10_000.0 + TAKE_HOME * pay + EACH_MEASURE * len(ids)
        net += EACH_YEAR * (year - YEAR)
        if len(ids) > 1:
            net += TOGETHER
        out = {"household_net_income": net, "income_tax": 0.0}
        if wanted.get("programmes"):
            tax = 0.3 * pay - EACH_MEASURE * len(ids)
            rows = {
                "employment_income": ("income", pay),
                "income_tax": ("tax", tax),
                "tv_licence": ("tax", 0.0),
                "child_benefit": ("benefit", net - pay + tax),
            }
            out["programmes"] = [
                {
                    "id": name,
                    "label": name,
                    "group": group,
                    "kind": group,
                    "value": value,
                    "children": [],
                }
                for name, (group, value) in rows.items()
            ]
        return out

    def sides(self):
        """The runs a side each (the measures in force)."""
        seen = []
        for run in self.runs:
            if run["measures"] not in seen:
                seen.append(run["measures"])
        return seen


@pytest.fixture
def preset():
    return presets(YEAR)["single_25k"]


@pytest.fixture
def couple():
    """A couple with two children, hand-built: no example has one."""
    members = ["adult_1", "adult_2", "child_1", "child_2"]
    return {
        "label": "Couple with two children",
        "short": "Couple",
        "description": "Aged 34 and 32, children aged 4 and 7",
        "icon": "users",
        "year": YEAR,
        "situation": {
            "people": {
                "adult_1": {"age": {Y: 34}, "employment_income": {Y: 18_000}},
                "adult_2": {"age": {Y: 32}},
                "child_1": {"age": {Y: 4}},
                "child_2": {"age": {Y: 7}},
            },
            "benunits": {"benunit": {"members": members}},
            "households": {
                "household": {
                    "members": members,
                    "region": {Y: "SCOTLAND"},
                    "council_tax_band": {Y: "B"},
                    "rent": {Y: 7_800},
                }
            },
        },
        "claims": True,
        "council_tax": 1_286.01,
    }


def row_of(preset, measures, calculate=None, **extra):
    (row,) = example_rows(
        {"one": preset}, measures, calculate=calculate or StandIn(), **extra
    )
    return row


# --- The shape ----------------------------------------------------------


def test_a_row_holds_the_contracts_fields(preset):
    one, two = a_measure("one"), a_measure("two")
    row = row_of(preset, [one, two])
    assert tuple(row) == (
        "id",
        "label",
        *FIXED_FIELDS,
        "year",
        *FIGURES,
        *DETAIL_FIELDS,
    )
    assert row["id"] == "one" and row["year"] == YEAR
    assert row["measures"] == [
        {"id": "one", "name": "Measure one", "placeholder": False},
        {"id": "two", "name": "Measure two", "placeholder": False},
    ]
    # A tax or benefit the household has none of on either side is left out
    assert [p["id"] for p in row["programmes"]] == [
        "employment_income",
        "income_tax",
        "child_benefit",
    ]
    assert [set(part) for part in row["by_measure"]] == [
        {"id", "name", "change", "programmes"}
    ] * 2
    assert isinstance(row["interaction"], float)
    assert set(row["sweep"]) == {
        "variable",
        "person",
        "points",
        "marginal_rates",
        "own_point",
        "net_income_parts",
        "marginal_rate_parts",
    }
    # Everything in it can be written to results.json as it is
    assert json.loads(json.dumps(row, allow_nan=False)) == row


def test_the_card_says_who_the_household_is(preset, couple):
    row = row_of(preset, [])
    assert row["short"] == "Single, £25k"
    assert row["description"] == "Aged 35, working, home in council tax band C"
    assert row["icon"] == "briefcase"
    assert row["people"] == {"adults": 1, "child_ages": []}
    assert row["earnings"] == 25_000.0
    of_four = row_of(couple, [])
    assert of_four["people"] == {"adults": 2, "child_ages": [4, 7]}
    assert of_four["earnings"] == 18_000.0
    # A home in Bands E to H with Council Tax Reduction, and the card says so
    pensioner = row_of(presets(YEAR)["pensioner_band_f"], [])
    assert pensioner["icon"] == "armchair" and pensioner["earnings"] == 0
    assert "Band F" in pensioner["short"]
    for text in (pensioner["label"], pensioner["description"]):
        assert "Council Tax Reduction" in text and "and F" in text
    assert pensioner["council_tax"]["band"] == "F"
    # The first adult's pay, not the landlord's rental profit
    landlord = row_of(presets(YEAR)["landlord_45k"], [])
    assert landlord["icon"] == "key" and landlord["earnings"] == 45_000.0


def test_every_examples_card_text_is_short_and_names_no_measure():
    from scottish_budget.reforms import MEASURES

    for key, preset in presets(YEAR).items():
        assert 0 < len(preset["short"]) <= 22, key
        assert 0 < len(preset["description"]) <= 70, key
        assert "\n" not in preset["description"], key
        assert preset["icon"] in EXAMPLE_ICONS, key
        for m in MEASURES:
            assert m.reform.name.lower() not in preset["description"].lower()
    shorts = [preset["short"] for preset in presets(YEAR).values()]
    assert len(set(shorts)) == len(shorts)


def test_the_council_tax_is_the_examples_bill_as_the_service_gives_one(
    preset, couple
):
    row = row_of(preset, [a_measure("one")])
    assert row["council_tax"] == {
        "year_label": "2026-27",
        "bill": preset["council_tax"],
        "basis": "scotland",
        # One adult lives there
        "single_person_discount": 0.25,
        "exempt": False,
        "band": "C",
    }
    of_two = row_of(couple, [])["council_tax"]
    assert of_two["single_person_discount"] == 0.0 and of_two["band"] == "B"
    # A preset with no bill has no council tax to describe
    no_bill = {k: v for k, v in preset.items() if k != "council_tax"}
    assert row_of(no_bill, [])["council_tax"] is None


def test_a_row_before_the_run_says_who_it_is_and_nothing_else(preset):
    assert pending_detail() == dict.fromkeys(DETAIL_FIELDS)
    (row,) = pending_rows({"one": preset})
    run = row_of(preset, [])
    assert tuple(row) == tuple(run)
    for field in ("id", "label", "year", *FIXED_FIELDS):
        assert row[field] == run[field], field
    for field in (*FIGURES, *DETAIL_FIELDS):
        assert row[field] is None, field


# --- Each measure's part -------------------------------------------------


def test_each_measure_and_the_interaction_add_up_to_the_change(preset):
    calculate = StandIn()
    row = row_of(preset, [a_measure("one"), a_measure("two")], calculate)
    assert [
        (part["id"], part["name"], part["change"])
        for part in row["by_measure"]
    ] == [
        ("one", "Measure one", EACH_MEASURE),
        ("two", "Measure two", EACH_MEASURE),
    ]
    # The change (£207) less the measures' own parts (£100 each)
    assert row["change"] == 2 * EACH_MEASURE + TOGETHER
    assert row["interaction"] == TOGETHER
    # Each part comes with the rows it moves
    for part in row["by_measure"]:
        assert part["programmes"] == [
            {
                "id": "income_tax",
                "label": "income_tax",
                "group": "tax",
                "change": -EACH_MEASURE,
            }
        ]
    # A side each: current law, the measures together, each by itself
    assert calculate.sides() == [[], ["one", "two"], ["one"], ["two"]]


def test_one_measure_is_its_own_effect_without_another_run(preset):
    calculate = StandIn()
    row = row_of(preset, [a_measure("one")], calculate)
    (part,) = row["by_measure"]
    assert part["id"] == "one" and part["change"] == EACH_MEASURE
    assert [moved["id"] for moved in part["programmes"]] == ["income_tax"]
    assert row["interaction"] == 0
    assert calculate.sides() == [[], ["one"]]


def test_without_a_measure_nothing_changes_and_current_law_runs_once(preset):
    calculate = StandIn()
    hidden = a_measure("hidden", calculator=False)
    row = row_of(preset, [hidden], calculate)
    # A measure the calculator does not show is not applied
    assert row["measures"] == [] and row["by_measure"] == []
    assert row["change"] == 0 and row["interaction"] == 0
    assert all(p["change"] == 0 for p in row["programmes"])
    assert all(point["change"] == 0 for point in row["sweep"]["points"])
    assert all(y["by_measure"] == {} for y in row["by_year"])
    assert calculate.sides() == [[]]
    # One side: itself, its twin, the sweep (its own earnings, £200 more
    # and the points) and the policy years
    assert len(calculate.runs) == 2 + 2 + SWEEP_POINTS + len(POLICY_YEARS)


# --- Across earnings -----------------------------------------------------


def test_the_sweep_runs_from_nothing_to_150000_or_twice_the_earnings(preset):
    row = row_of(preset, [a_measure("one"), a_measure("two")])
    points = row["sweep"]["points"]
    assert [p["employment_income"] for p in points] == [
        2_500.0 * i for i in range(61)
    ]
    for p in points:
        assert p["baseline"] == 10_000 + TAKE_HOME * p["employment_income"]
        assert p["change"] == 2 * EACH_MEASURE + TOGETHER
    high = presets(YEAR)["single_100k"]
    assert row_of(high, [])["sweep"]["points"][-1]["employment_income"] == (
        200_000
    )


def test_the_sweep_varies_the_first_adults_pay_and_nothing_else(couple):
    preset = couple
    calculate = StandIn()
    row_of(preset, [a_measure("one")], calculate)
    assert first_adult(preset["situation"], YEAR) == "adult_1"
    given = in_years(preset, POLICY_YEARS)
    swept = {run["pay"] for run in calculate.runs if run["year"] == YEAR}
    assert swept == {*sweep_grid(18_000), 18_000, 18_200}
    for run in calculate.runs:
        people = run["situation"]["people"]
        twin = any(SCOTTISH_TAX_INPUT in p for p in people.values())
        for name, person in people.items():
            others = {
                k: v
                for k, v in person.items()
                if k not in (SCOTTISH_TAX_INPUT, "employment_income")
            }
            expected = dict(given["people"][name])
            pay = expected.pop("employment_income", None)
            assert others == expected
            if name != "adult_1":
                assert person.get("employment_income") == pay
        assert twin == (SCOTTISH_TAX_INPUT in people["adult_1"])
        households = run["situation"]["households"]
        if twin:
            # The twin is under England's rules: its country, and no more
            households = {
                key: {k: v for k, v in house.items() if k != "country"}
                for key, house in households.items()
            }
            assert {
                v
                for house in run["situation"]["households"].values()
                for v in house["country"].values()
            } == {"ENGLAND"}
        assert households == given["households"]
        # Every run starts from the example's own 2026-27 bill
        assert run["bill"] == preset["council_tax"]
    # The example itself is left as it was
    assert preset["situation"]["people"]["adult_1"]["employment_income"] == {
        Y: 18_000
    }


def test_an_example_that_does_not_claim_keeps_that_in_every_run():
    preset = {**presets(YEAR)["lone_parent_under_one"], "claims": False}
    calculate = StandIn()
    row_of(preset, [a_measure("one")], calculate)
    never = {str(y): False for y in POLICY_YEARS}
    for run in calculate.runs:
        unit = run["situation"]["benunits"]["benunit"]
        assert unit[UC_CLAIM_INPUT] == never
        assert run["situation"]["people"]["baby"][SCP_CLAIM_INPUT] == never


# --- The policy years ----------------------------------------------------


def test_the_same_household_in_each_policy_year(preset):
    one, two = a_measure("one"), a_measure("two")
    row = row_of(preset, [one, two])
    years = row["by_year"]
    assert [y["year"] for y in years] == list(POLICY_YEARS)
    for y in years:
        assert y["baseline"] == 27_500.0 + EACH_YEAR * (y["year"] - YEAR)
        assert y["change"] == round(y["reform"] - y["baseline"], 2)
        assert y["change"] == 2 * EACH_MEASURE + TOGETHER
        assert y["by_measure"] == {"one": EACH_MEASURE, "two": EACH_MEASURE}
    # The row's own year is one of them
    own = next(y for y in years if y["year"] == row["year"])
    assert own["baseline"] == row["baseline_net_income"]
    assert own["reform"] == row["reform_net_income"]
    # One measure: its own change is the change
    (first, *_) = row_of(preset, [one])["by_year"]
    assert first["by_measure"] == {"one": first["change"]}


def test_an_examples_result_in_another_year_is_the_same_households(preset):
    """The reader can ask for any policy year: the same household, its
    whole result worked out in that year."""
    assert EXAMPLE_YEARS[0] == BUDGET_YEAR
    assert sorted(EXAMPLE_YEARS) == list(POLICY_YEARS)
    one, two = a_measure("one"), a_measure("two")
    rows = {
        year: row_of(preset, [one, two], year=year) for year in EXAMPLE_YEARS
    }
    for year, row in rows.items():
        assert row["year"] == year
        # Who it is, its bill and its years do not depend on the year asked
        for field in ("id", "label", *FIXED_FIELDS, "council_tax", "by_year"):
            assert row[field] == rows[BUDGET_YEAR][field], field
        own = next(y for y in row["by_year"] if y["year"] == year)
        assert row["baseline_net_income"] == own["baseline"]
        assert row["change"] == own["change"]
        assert row["sweep"]["own_point"]["baseline"] == own["baseline"]
        # One list of measures in every year, in force or not
        assert [m["id"] for m in row["measures"]] == ["one", "two"]
    pending = pending_rows({"one": preset}, EXAMPLE_YEARS[-1])
    assert [row["year"] for row in pending] == [EXAMPLE_YEARS[-1]]


def test_the_pensioners_state_pension_is_each_years_own():
    situation = in_years(
        presets(YEAR)["pensioner_band_f"], POLICY_YEARS, lambda y: 12_000.0 + y
    )
    pension = situation["people"]["pensioner"]["state_pension"]
    assert pension[Y] == FULL_NEW_STATE_PENSION_2027
    for year in POLICY_YEARS:
        if year != YEAR:
            assert pension[str(year)] == 12_000.0 + year


def test_amounts_are_the_same_every_year_but_the_full_state_pension():
    # A hand-built pensioner, with no private pension
    members = {"members": ["pensioner"]}
    pensioner = {
        "year": YEAR,
        "situation": {
            "people": {
                "pensioner": {
                    "age": {Y: 70},
                    "state_pension": {Y: FULL_NEW_STATE_PENSION_2027},
                }
            },
            "benunits": {"benunit": members},
            "households": {
                "household": {**members, "council_tax_band": {Y: "D"}}
            },
        },
    }
    later = {y: 13_000.0 + y for y in POLICY_YEARS}
    situation = in_years(pensioner, POLICY_YEARS, later.__getitem__)
    person = situation["people"]["pensioner"]
    assert person["age"] == {str(y): 70 for y in POLICY_YEARS}
    assert person["state_pension"] == {
        str(y): FULL_NEW_STATE_PENSION_2027 if y == YEAR else later[y]
        for y in POLICY_YEARS
    }
    household = situation["households"]["household"]
    assert household["members"] == ["pensioner"]
    assert household["council_tax_band"] == {str(y): "D" for y in POLICY_YEARS}
    # Another amount is a cash amount, the same every year
    landlord = in_years(presets(YEAR)["landlord_45k"], POLICY_YEARS, None)
    assert landlord["people"]["adult"]["property_income"] == {
        str(y): 5_000 for y in POLICY_YEARS
    }
    larger = in_years(presets(YEAR)["landlord_60k"], POLICY_YEARS, None)
    assert larger["people"]["adult"]["property_income"] == {
        str(y): 30_000 for y in POLICY_YEARS
    }


# --- The kept runs --------------------------------------------------------


@pytest.fixture
def cache(tmp_path):
    return tmp_path / "kept" / "household_examples.json"


def test_the_same_example_again_is_returned_with_no_run(preset, cache):
    measures = [a_measure("one"), a_measure("two")]
    calculate = StandIn()
    first = row_of(preset, measures, calculate, cache_path=cache)
    runs = len(calculate.runs)
    assert runs > 0 and cache.is_file()
    again = row_of(preset, measures, calculate, cache_path=cache)
    assert len(calculate.runs) == runs
    # The same row, key for key in the same order: results.json is written
    # the same whether the runs were computed or kept
    assert json.dumps(again) == json.dumps(first)
    # Equal measures built again are the same measures
    rebuilt = [a_measure("one"), a_measure("two")]
    row_of(preset, rebuilt, calculate, cache_path=cache)
    assert len(calculate.runs) == runs


def test_a_changed_measure_runs_its_own_sides_again(preset, cache):
    calculate = StandIn()

    def sides(*measures):
        before = len(calculate.runs)
        row_of(preset, list(measures), calculate, cache_path=cache)
        new = StandIn()
        new.runs = calculate.runs[before:]
        return new.sides()

    one, two, other = a_measure("one"), a_measure("two"), a_measure("other")
    assert sides(one, two) == [[], ["one", "two"], ["one"], ["two"]]
    assert sides(one, two) == []
    # Another value: the package and the measure, not the other measure
    # nor current law
    assert sides(a_measure("one", weekly=45.0), two) == [
        ["one", "two"],
        ["one"],
    ]
    # Another order is another package of the same measures
    assert sides(two, one) == [["two", "one"]]
    # One more measure
    assert sides(one, two, other) == [["one", "two", "other"], ["other"]]
    # One fewer: alone, it is the package too
    assert sides(one) == [["one"]]
    # Each is kept beside the others: going back runs nothing
    assert sides(one, two) == [] and sides(one) == []


def test_a_renamed_measure_shows_its_name_without_a_run(preset, cache):
    calculate = StandIn()
    one, two = a_measure("one"), a_measure("two")
    row_of(preset, [one, two], calculate, cache_path=cache)
    runs = len(calculate.runs)
    renamed = dataclasses.replace(
        one,
        reform=one.reform.model_copy(update={"name": "Renamed"}),
        placeholder=True,
    )
    row = row_of(preset, [renamed, two], calculate, cache_path=cache)
    assert len(calculate.runs) == runs
    assert row["measures"][0] == {
        "id": "one",
        "name": "Renamed",
        "placeholder": True,
    }
    assert row["by_measure"][0]["name"] == "Renamed"


def test_a_changed_forecast_is_computed_again(preset, cache, monkeypatch):
    calculate = StandIn()
    measures = [a_measure("one")]
    row_of(preset, measures, calculate, cache_path=cache)
    runs = len(calculate.runs)
    stored = fingerprint.forecast_parameter_changes()
    path = next(iter(stored))
    period = next(iter(stored[path]))
    changed = {**stored, path: {**stored[path], period: 0.123456}}
    with monkeypatch.context() as patch:
        patch.setattr(
            fingerprint, "forecast_parameter_changes", lambda: changed
        )
        row_of(preset, measures, calculate, cache_path=cache)
        assert len(calculate.runs) == 2 * runs
    # Back on the forecast it was kept under, it is a hit again
    row_of(preset, measures, calculate, cache_path=cache)
    assert len(calculate.runs) == 2 * runs


def test_another_engine_other_code_or_another_household_is_computed_again(
    preset, cache, monkeypatch
):
    calculate = StandIn()
    measures = [a_measure("one")]

    def ran(example=preset):
        before = len(calculate.runs)
        row_of(example, measures, calculate, cache_path=cache)
        return len(calculate.runs) > before

    assert ran() is True
    assert ran() is False
    with monkeypatch.context() as patch:
        patch.setattr(
            household_examples,
            "installed_versions",
            lambda: {"policyengine-uk": "0.0.0"},
        )
        assert ran() is True
    with monkeypatch.context() as patch:
        patch.setattr(household_examples, "code_fingerprint", lambda: "other")
        assert ran() is True
    assert ran({**preset, "claims": False}) is True
    assert ran({**preset, "council_tax": preset["council_tax"] + 1}) is True
    assert ran(presets(YEAR + 1)["single_25k"]) is True
    # What its card says rests on no run
    assert ran({**preset, "description": "Another line"}) is False
    assert ran() is False


def test_the_code_digest_reads_the_modules_that_run_a_side(monkeypatch):
    before = household_examples.code_fingerprint()
    assert before == household_examples.code_fingerprint()
    assert "scottish_budget.household" in household_examples.CODE_MODULES
    assert "scottish_budget.sweep" in household_examples.CODE_MODULES
    monkeypatch.setattr(
        household_examples,
        "CODE_MODULES",
        household_examples.CODE_MODULES[:-1],
    )
    assert household_examples.code_fingerprint() != before


def test_a_stand_ins_runs_are_never_kept_as_the_engines(
    preset, tmp_path, monkeypatch
):
    real = tmp_path / "real" / "household_examples.json"
    monkeypatch.setattr(household_examples, "CACHE_PATH", real)
    measures = [a_measure("one")]
    # No path given: a stand-in's runs are not kept at all
    row_of(preset, measures, StandIn())
    assert not real.exists()
    # Given the engine's own file, they are kept under other digests
    calls = []

    def recorded(households, year, in_force, calculator="engine"):
        calls.append((households, year, in_force, calculator))
        return digest(households, year, in_force, calculator)

    digest = household_examples.side_digest
    monkeypatch.setattr(household_examples, "side_digest", recorded)
    row_of(preset, measures, StandIn(), cache_path=real)
    assert {call[3] for call in calls} == {"stand-in"}
    kept = set(json.loads(real.read_text()))
    for households, year, in_force, _ in calls:
        assert digest(households, year, in_force, "stand-in") in kept
        assert digest(households, year, in_force, "engine") not in kept


def test_a_file_that_cannot_be_read_is_computed_again_and_replaced(
    preset, cache
):
    cache.parent.mkdir(parents=True)
    cache.write_text("{ not json", encoding="utf-8")
    calculate = StandIn()
    measures = [a_measure("one")]
    row = row_of(preset, measures, calculate, cache_path=cache)
    kept = json.loads(cache.read_text())
    assert [entry["measures"] for entry in kept.values()] == [[], ["one"]]
    # An entry without a run for each household is not returned
    for entry in kept.values():
        entry["runs"] = []
    cache.write_text(json.dumps(kept), encoding="utf-8")
    runs = len(calculate.runs)
    again = row_of(preset, measures, calculate, cache_path=cache)
    assert len(calculate.runs) == 2 * runs and again == row


def test_the_file_is_written_whole_or_not_at_all(preset, cache, monkeypatch):
    calculate = StandIn()
    row_of(preset, [a_measure("one")], calculate, cache_path=cache)
    whole = cache.read_text()
    # Only the file itself is left beside it
    assert [p.name for p in cache.parent.iterdir()] == [cache.name]

    def fails(*args, **kwargs):
        raise OSError("disk full")

    monkeypatch.setattr(household_examples.os, "replace", fails)
    with pytest.raises(OSError):
        row_of(preset, [a_measure("two")], calculate, cache_path=cache)
    assert cache.read_text() == whole
    assert [p.name for p in cache.parent.iterdir()] == [cache.name]


def test_every_example_runs_together_one_side_at_a_time(cache):
    # The whole set: every example in each side, in order
    calculate = StandIn()
    everyone = presets(YEAR)
    rows = example_rows(
        everyone, [a_measure("one")], calculate, cache_path=cache
    )
    assert [row["id"] for row in rows] == list(everyone)
    assert calculate.sides() == [[], ["one"]]
    for entry in json.loads(cache.read_text()).values():
        assert len(entry["runs"]) == len(everyone)
    assert example_rows({}, [a_measure("one")], calculate) == []
