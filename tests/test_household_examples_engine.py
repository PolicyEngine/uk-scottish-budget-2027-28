"""The example households on the pinned engine: hand-built households and
registry measures, no microdata. Run with
``uv run --extra model pytest -m engine -k examples_engine``.

They check behaviour, never a figure. The examples run together, one
simulation a policy side for all of them and every policy year, and each
must get what a simulation of its own in one year gives it; what makes up
its net income must add up to it; and a second call is answered from the
kept runs without the engine.
"""

import copy

import pytest

pytest.importorskip("policyengine_uk")

pytestmark = pytest.mark.engine

from scottish_budget import (  # noqa: E402
    engine,
    household,
    household_examples,
    pipeline,
    reforms,
)
from scottish_budget.calculator import (  # noqa: E402
    calculator_measures,
    programme_changes,
)
from scottish_budget.household import (  # noqa: E402
    GROUP_SIGNS,
    calculate,
    calculate_together,
    in_years,
    income_tax_curves,
    presets,
    rest_of_uk_twin,
    situation_for,
    with_earnings,
)
from scottish_budget.household_examples import (  # noqa: E402
    DETAIL_FIELDS,
    example_rows,
)
from scottish_budget.years import POLICY_YEARS  # noqa: E402


@pytest.fixture(autouse=True)
def no_survey_data(monkeypatch):
    def refuse(*args, **kwargs):
        raise AssertionError("an example must not read survey data")

    import huggingface_hub
    import policyengine_uk

    for name in ("hf_hub_download", "snapshot_download"):
        monkeypatch.setattr(huggingface_hub, name, refuse, raising=False)
    monkeypatch.setattr(engine, "build_microsimulation", refuse)
    monkeypatch.setattr(engine, "fetch_certified_file", refuse)
    monkeypatch.setattr(policyengine_uk.Microsimulation, "__init__", refuse)
    return refuse


@pytest.fixture(scope="module")
def measures():
    """Every measure the registry can run in the calculator, whatever they
    are on the day."""
    found = calculator_measures("placeholder")
    if not found:
        pytest.skip("the registry has no measure the calculator can run")
    return found


@pytest.fixture(scope="module")
def together(measures):
    """Every example with every measure in one simulation, in every policy
    year, across earnings and with its twin."""
    runs = calculate_together(
        [
            {
                "situation": in_years(preset, POLICY_YEARS),
                "council_tax_bill": preset["council_tax"],
                "sweep": True,
                "twin": True,
            }
            for preset in presets().values()
        ],
        next(iter(presets().values()))["year"],
        [m.reform for m in measures],
        POLICY_YEARS,
    )
    return dict(zip(presets(), runs, strict=True))


def alone(example, measures, household, year, **wanted):
    """One household of an example's in a simulation of its own."""
    return calculate(
        household,
        year,
        [m.reform for m in measures],
        council_tax_bill=presets()[example]["council_tax"],
        **wanted,
    )


@pytest.mark.parametrize("example", list(presets()))
def test_an_example_run_with_the_others_is_as_if_run_alone(
    example, together, measures
):
    preset, run = presets()[example], together[example]
    own = alone(
        example,
        measures,
        situation_for(preset),
        preset["year"],
        programmes=True,
    )
    assert run["household_net_income"] == pytest.approx(
        own["household_net_income"], abs=0.005
    )
    for mine, its in zip(run["programmes"], own["programmes"], strict=True):
        assert mine["id"] == its["id"]
        assert mine["value"] == pytest.approx(its["value"], abs=0.005)
        assert [child["value"] for child in mine["children"]] == (
            pytest.approx(
                [child["value"] for child in its["children"]], abs=0.005
            )
        )


# Between them: benefits, a rent and a child; a pensioner's Council Tax
# Reduction; a small and a large rental profit
@pytest.mark.parametrize(
    "example",
    [
        "lone_parent_under_one",
        "pensioner_band_f",
        "landlord_45k",
        "landlord_60k",
    ],
)
def test_its_twin_its_sweep_and_its_later_years_are_too(
    example, together, measures
):
    preset, run = presets()[example], together[example]
    situation, year = situation_for(preset), preset["year"]

    def net(household, in_year=year):
        return alone(example, measures, household, in_year)[
            "household_net_income"
        ]

    # Under England's rules, given the household's own council tax, Council
    # Tax Reduction and the rest a comparison leaves out (ruk_left_out)
    own = alone(example, measures, situation, year)
    raw = alone(example, measures, rest_of_uk_twin(situation, year), year)
    twin = (
        raw["household_net_income"] - raw["ruk_left_out"] + own["ruk_left_out"]
    )
    assert run["twin_net_income"] == pytest.approx(twin, abs=0.005)
    at = run["sweep"]["grid"].index(50_000)
    assert run["sweep"]["net"][at] == pytest.approx(
        net(with_earnings(situation, year, 50_000)), abs=0.005
    )
    # In that year alone, its council tax bill grown to it
    later = POLICY_YEARS[-1]
    assert run["net_income_by_year"][str(later)] == pytest.approx(
        net(in_years(preset, [later]), later), abs=0.005
    )


def test_every_example_adds_up_and_is_kept(
    tmp_path, monkeypatch, no_survey_data, measures
):
    # Two measures, so that each is run by itself too
    two = measures[:2]
    cache = tmp_path / "household_examples.json"
    rows = example_rows(presets(), two, cache_path=cache)
    assert [row["id"] for row in rows] == list(presets())
    sides = {"baseline": "baseline_net_income", "reform": "reform_net_income"}
    for row in rows:
        key = row["id"]
        for field in DETAIL_FIELDS:
            assert row[field] is not None, (key, field)
        for side, figure in sides.items():
            # Income and benefits, less taxes and pension contributions,
            # are net income, to the penny
            total = sum(
                GROUP_SIGNS[p["group"]] * p[side] for p in row["programmes"]
            )
            assert round(total, 2) == row[figure], (key, side)
            assert row["sweep"]["own_point"][side] == row[figure], key
            own = next(y for y in row["by_year"] if y["year"] == row["year"])
            assert own[side] == row[figure], key
            for point, parts in zip(
                row["sweep"]["points"],
                row["sweep"]["net_income_parts"][side],
                strict=True,
            ):
                assert round(sum(parts.values()), 2) == point[side], key
        # Current law leaves nothing over for an "other" row
        assert not any(
            p["id"].startswith("other_") and p["baseline"]
            for p in row["programmes"]
        ), key
        for part in row["by_measure"]:
            moved = sum(
                GROUP_SIGNS[p["group"]] * p["change"]
                for p in part["programmes"]
            )
            assert round(moved, 2) == part["change"], (key, part["id"])
        assert [m["id"] for m in row["measures"]] == [m.id for m in two]
        assert [y["year"] for y in row["by_year"]] == list(POLICY_YEARS)
    # A single earner: more pay never means less net income
    single = next(row for row in rows if row["id"] == "single_45k")
    nets = [point["baseline"] for point in single["sweep"]["points"]]
    assert nets == sorted(nets) and nets[0] < nets[-1]
    at = {p["employment_income"]: p for p in single["sweep"]["points"]}
    assert at[45_000]["baseline"] == single["baseline_net_income"]

    # Asked again, they are the kept runs: no simulation is built
    monkeypatch.setattr(household, "_simulation", no_survey_data)
    assert example_rows(presets(), two, cache_path=cache) == rows
    # And in another order of measures, only the package would be. The day
    # can leave the calculator a single measure, which has no other order.
    if len(two) > 1:
        with pytest.raises(AssertionError):
            example_rows(presets(), two[::-1], cache_path=cache)


def test_the_band_f_pensioner_gets_the_payment_because_of_the_reduction():
    """A home in Bands E to H is paid the £100 while it gets Council Tax
    Reduction: the example does, in 2026-27, exactly once. The same home
    without the reduction (a higher income) is not paid, and nor is one in
    Bands E to H that pays in full (the £60,000 and £100,000 examples)."""
    payment = reforms.measure("council_tax_energy_credit").reform
    preset = presets()["pensioner_band_f"]
    household_ = preset["situation"]["households"]["household"]
    assert household_["council_tax_band"] == {"2027": "F"}
    situation = in_years(preset, POLICY_YEARS)

    def run(year, reforms_=(), own=situation):
        out = calculate(
            own,
            year,
            list(reforms_),
            council_tax_bill=preset["council_tax"],
            programmes=True,
        )
        rows = {row["id"]: row["value"] for row in out["programmes"]}
        return out["household_net_income"], rows

    for year in POLICY_YEARS:
        net, rows = run(year)
        paid, _ = run(year, [payment])
        assert rows["council_tax_benefit"] > 0, year
        # Council Tax Reduction meets part of the bill, not all of it
        assert rows["council_tax_benefit"] < rows["council_tax"], year
        expected = 100.0 if year == 2026 else 0.0
        assert paid - net == pytest.approx(expected, abs=0.005), year

    richer = with_income(situation, 2026, 40_000)
    net, rows = run(2026, own=richer)
    paid, _ = run(2026, [payment], own=richer)
    assert rows["council_tax_benefit"] == 0
    assert paid == pytest.approx(net, abs=0.005)
    for example in ("single_60k", "single_100k"):
        own = in_years(presets()[example], POLICY_YEARS)
        net, rows = run(2026, own=own)
        paid, _ = run(2026, [payment], own=own)
        assert rows["council_tax_benefit"] == 0, example
        assert paid == pytest.approx(net, abs=0.005), example


def in_band(preset, band, years=POLICY_YEARS):
    """The example, moved to a home in ``band``."""
    out = in_years(preset, years)
    for fields in out["households"].values():
        fields["council_tax_band"] = {str(year): band for year in years}
    return out


def test_the_payment_goes_by_band_and_by_the_reduction():
    """£100 in 2026-27 to a home in Bands A to D whatever its income, and to
    one in Bands E to H while it gets Council Tax Reduction. Current law pays
    none of it, and no later year does."""
    payment = reforms.measure("council_tax_energy_credit").reform
    cases = [
        (example, band)
        for example in (
            "single_25k",
            "lone_parent_under_one",
            "pensioner_band_f",
        )
        for band in "ABCDEFGH"
    ]
    homes = [
        {
            "situation": in_band(presets()[example], band),
            "council_tax_bill": 1_100.0,
        }
        for example, band in cases
    ]

    def run(year, reforms_=()):
        return [
            (
                out["household_net_income"],
                {row["id"]: row["value"] for row in out["programmes"]},
            )
            for out in calculate_together(homes, year, list(reforms_))
        ]

    before, after = run(2026), run(2026, [payment])
    extended = set()
    for case, (net, rows), (paid, _) in zip(cases, before, after, strict=True):
        band = case[1]
        assert not rows.get("household_energy_payment", 0), case
        if band in "EFGH" and rows["council_tax_benefit"] > 0:
            extended.add(case)
        expected = 100 if band in "ABCD" or case in extended else 0
        assert paid - net == pytest.approx(expected, abs=0.005), case
    # Some in Bands E to H are paid, and some are not
    assert ("pensioner_band_f", "F") in extended
    assert ("single_25k", "E") not in extended
    for case, (net, _), (paid, _) in zip(
        cases, run(2027), run(2027, [payment]), strict=True
    ):
        assert paid == pytest.approx(net, abs=0.005), case


def with_income(situation, year, private_pension):
    """The pensioner with another private pension in ``year``."""
    out = copy.deepcopy(situation)
    out["people"]["pensioner"]["private_pension_income"][str(year)] = (
        private_pension
    )
    return out


def test_the_examples_are_worked_out_in_every_policy_year(
    monkeypatch, tmp_path
):
    """Every policy year, as the page's year pill offers them. The two
    measures the calculator has: the payment moves net income in 2026-27
    alone, and the property rates from 2027-28."""
    monkeypatch.setattr(
        household_examples, "CACHE_PATH", tmp_path / "kept.json"
    )
    applied = calculator_measures("published")
    assert [m.id for m in applied] == [
        "scottish_property_income_rates",
        "council_tax_energy_credit",
    ]
    rows = {
        (row["id"], row["year"]): row
        for row in pipeline.household_rows(applied)
    }
    assert {year for _, year in rows} == set(POLICY_YEARS)
    for (key, year), row in rows.items():
        # The same measures in every year, in force or not
        assert [m["id"] for m in row["measures"]] == [m.id for m in applied]
        assert [y["year"] for y in row["by_year"]] == list(POLICY_YEARS)
        assert row["by_year"] == rows[key, 2027]["by_year"]
        part = {p["id"]: p["change"] for p in row["by_measure"]}
        if year >= 2027:
            assert part["council_tax_energy_credit"] == 0, key
        else:
            assert part["scottish_property_income_rates"] == 0, key
            assert part["council_tax_energy_credit"] in (0, 100), key
        # The payment is a row of its own, named for what it is
        payment = [
            p
            for p in row["programmes"]
            if p["id"] == "household_energy_payment"
        ]
        if part["council_tax_energy_credit"]:
            (its,) = payment
            assert (its["baseline"], its["reform"]) == (0, 100), key
            assert its["label"] == "Household Energy Payment", key
            assert its["change"] == row["change"] == 100, key
        else:
            assert not payment, key
        assert not any(
            p["id"] == "energy_bills_rebate" for p in row["programmes"]
        ), key
    paid = {
        key for (key, year), r in rows.items() if year == 2026 and r["change"]
    }
    # Bands A to D, and Band F on Council Tax Reduction; the larger
    # landlord's Band F home pays its bill in full
    assert paid == set(presets()) - {
        "single_60k",
        "single_100k",
        "landlord_60k",
    }
    assert rows["pensioner_band_f", 2026]["change"] == 100
    assert rows["pensioner_band_f", 2027]["change"] == 0
    # 6p on £5,000 of rental profit, from 2027-28
    assert rows["landlord_45k", 2027]["change"] == -300
    assert [y["change"] for y in rows["landlord_45k", 2027]["by_year"]] == [
        100,
        -300,
        -300,
        -300,
        -300,
        -300,
    ]
    # 6p on £30,000 of rental profit, in the higher and advanced bands
    assert rows["landlord_60k", 2027]["change"] == -1_800
    assert rows["landlord_60k", 2031]["change"] == -1_800


def test_a_capped_family_keeps_its_mitigation_row_beside_the_payment():
    """The payment and benefit cap mitigation are paid through one variable
    of the engine: the mitigation stays in its own row, and what the measure
    adds is the payment's."""
    y = "2026"
    children = {f"c{i}": {"age": {y: 3 + i}} for i in range(4)}
    members = ["parent", *children]
    situation = {
        "people": {"parent": {"age": {y: 34}}, **children},
        "benunits": {"benunit": {"members": members}},
        "households": {
            "household": {
                "members": members,
                "region": {y: "SCOTLAND"},
                "council_tax_band": {y: "A"},
                "rent": {y: 9_000},
            }
        },
    }
    payment = reforms.measure("council_tax_energy_credit").reform
    before, after = (
        calculate(
            situation, 2026, r, programmes=True, council_tax_bill=1_100.0
        )
        for r in ([], [payment])
    )
    rows = {r["id"]: r for r in programme_changes(before, after)}
    mitigation = rows["energy_bills_rebate"]
    assert mitigation["baseline"] > 0 and mitigation["change"] == 0
    assert mitigation["label"].startswith("Benefit cap mitigation")
    assert rows["household_energy_payment"]["change"] == 100
    assert rows["household_energy_payment"]["baseline"] == 0


def test_a_curves_household_run_with_the_others_is_as_if_run_alone(measures):
    year = next(iter(presets().values()))["year"]
    y = str(year)
    reforms = [m.reform for m in measures]
    curves = {c["id"]: c["rows"] for c in income_tax_curves(year, reforms)}
    assert list(curves) == [
        "single_earner",
        "couple_one_earner",
        "couple_two_earners",
        "lone_parent",
        "pensioner",
        "landlord",
    ]
    assert {row["year"] for rows in curves.values() for row in rows} == {year}
    for key, rows in curves.items():
        assert [row["gross"] for row in rows] == list(
            range(0, 150_001, 1_000)
        ), key

    def alone(people, reforms=()):
        situation = {
            "people": people,
            "benunits": {"benunit": {"members": list(people)}},
            "households": {
                "household": {
                    "members": list(people),
                    "region": {y: "SCOTLAND"},
                    "council_tax_band": {y: "C"},
                }
            },
        }
        ours = calculate(situation, year, reforms)
        twin = calculate(rest_of_uk_twin(situation, year), year)
        alone.net = (
            ours["household_net_income"],
            twin["household_net_income"],
        )
        return ours["income_tax"], twin["income_tax"]

    couple = {
        name: {"age": {y: 40}, "employment_income": {y: 30_000}}
        for name in ("a", "b")
    }
    scotland, rest_of_uk = alone(couple, reforms)
    at = curves["couple_two_earners"][60]
    assert at["scotland_with_measures"] == pytest.approx(scotland, abs=0.01)
    assert at["rest_of_uk"] == pytest.approx(rest_of_uk, abs=0.01)
    # Net income, as the household's own runs give it (no council tax bill,
    # so no Council Tax Reduction to leave out)
    assert at["scotland_with_measures_net"] == pytest.approx(
        alone.net[0], abs=0.01
    )
    assert at["rest_of_uk_net"] == pytest.approx(alone.net[1], abs=0.01)
    # The rest of the UK differs by income tax alone
    assert at["scotland_with_measures_net"] - at["rest_of_uk_net"] == (
        pytest.approx(rest_of_uk - scotland, abs=0.02)
    )
    pensioner = {
        "p": {
            "age": {y: 70},
            "state_pension": {y: household.state_pension_amount(year)},
            "private_pension_income": {y: 20_000},
        }
    }
    scotland, rest_of_uk = alone(pensioner)
    at = curves["pensioner"][20]
    assert at["scotland_current_law"] == pytest.approx(scotland, abs=0.01)
    assert at["rest_of_uk"] == pytest.approx(rest_of_uk, abs=0.01)
    # The single adult's rows are the table the marginal-rate card reads
    (first, *_) = household.single_earner_rows(
        [{"id": "single_earner", "rows": curves["single_earner"]}], year
    )
    assert list(first) == [
        "year",
        "gross",
        "scotland_current_law",
        "scotland_with_measures",
        "rest_of_uk",
        "scotland_current_law_net",
        "scotland_with_measures_net",
        "rest_of_uk_net",
    ]


def test_the_lone_parents_curve_shows_the_scottish_child_payment_cliff():
    """Net income with benefits: in Scotland the Scottish Child Payment
    stops when Universal Credit does, a cliff the rest of the UK's rules do
    not have; England's funded childcare is left out of both sides."""
    year = next(iter(presets().values()))["year"]
    curves = {c["id"]: c["rows"] for c in income_tax_curves(year)}
    rows = curves["lone_parent"]
    ours = [r["scotland_current_law_net"] for r in rows]
    theirs = [r["rest_of_uk_net"] for r in rows]
    drops = [i for i in range(1, len(rows)) if ours[i] < ours[i - 1] - 1_000]
    assert drops, "no cliff where the Scottish Child Payment stops"
    assert all(theirs[i] >= theirs[i - 1] - 1_000 for i in range(1, len(rows)))
    # On Universal Credit, the Scottish Child Payment for two children
    on_uc = rows[10]
    assert on_uc["scotland_current_law_net"] - on_uc["rest_of_uk_net"] > 2_000


def test_the_twin_keeps_the_households_own_council_tax_reduction():
    """A working-age household on Council Tax Reduction: under England's
    rules the model has no scheme for it, so the twin is given the
    household's own, and differs by nothing else here."""
    year = next(iter(presets().values()))["year"]
    y = str(year)
    situation = {
        "people": {"adult": {"age": {y: 35}, "employment_income": {y: 8_000}}},
        "benunits": {"benunit": {"members": ["adult"]}},
        "households": {
            "household": {
                "members": ["adult"],
                "region": {y: "SCOTLAND"},
                "council_tax_band": {y: "B"},
            }
        },
    }
    bill = 1_400.0
    own = calculate(situation, year, council_tax_bill=bill)
    raw = calculate(
        rest_of_uk_twin(situation, year), year, council_tax_bill=bill
    )
    # Under England's rules the model has no Council Tax Reduction for it
    assert raw["ruk_left_out"] < own["ruk_left_out"] - 100
    (result,) = calculate_together(
        [{"situation": situation, "council_tax_bill": bill, "twin": True}],
        year,
    )
    assert result["household_net_income"] == pytest.approx(
        own["household_net_income"], abs=0.01
    )
    assert result["twin_net_income"] == pytest.approx(
        raw["household_net_income"]
        - raw["ruk_left_out"]
        + own["ruk_left_out"],
        abs=0.01,
    )
    assert result["twin_net_income"] == pytest.approx(
        result["household_net_income"], abs=1
    )
