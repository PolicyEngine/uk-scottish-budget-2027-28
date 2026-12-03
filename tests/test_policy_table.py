"""What each measure changes, from a stub parameter tree (no engine).

Every value here is made up for the test: none is a model's or a
statement's.
"""

import functools
import subprocess
import sys

import pytest

from scottish_budget import policy_table as table
from scottish_budget import reforms as registry
from scottish_budget.models import Reform
from scottish_budget.policy_table import what_changes
from scottish_budget.reforms import Measure

YEARS = [2027, 2028]
ALLOWANCE = table.PERSONAL_ALLOWANCE
STARTER = f"{table.SCOT_RATES}[1].threshold"
BASIC = f"{table.SCOT_RATES}[2].threshold"
TOP = f"{table.SCOT_RATES}[5].threshold"
INTERMEDIATE_RATE = f"{table.SCOT_RATES}[2].rate"
FREEZE = f"{table.COUNCIL_TAX_GROWTH}scotland"


class Leaf:
    """A parameter: a value for each year, read on 1 June as the module
    reads it, with the engine's metadata."""

    def __init__(self, values, **metadata):
        self.values = values
        self.metadata = metadata

    def __call__(self, instant):
        assert instant.endswith("-06-01"), instant
        if isinstance(self.values, dict):
            return self.values[int(instant[:4])]
        return self.values


class Node:
    pass


def tree(leaves):
    """A parameter tree from ``{path: Leaf}``, brackets and all."""
    root = Node()
    for path, leaf in leaves.items():
        node = root
        parts = path.replace("]", "").replace("[", ".").split(".")
        for index, part in enumerate(parts):
            last = index == len(parts) - 1
            if part.isdigit():
                brackets = node.__dict__.setdefault("brackets", {})
                node = brackets.setdefault(int(part), leaf if last else Node())
            elif last:
                setattr(node, part, leaf)
            else:
                node = node.__dict__.setdefault(part, Node())
    return root


def measure(route="dashboard-param", in_baseline=False, **reform):
    return Measure(
        reform=Reform(id="t", name="T", description="D", **reform),
        route=route,
        cause="parameter",
        likelihood="high",
        topic="income_tax",
        basis_note="",
        in_baseline=in_baseline,
    )


def flat(value):
    return {"2027": value, "2028": value}


def values(row, side):
    return [point[side] for point in row["points"]]


SCOTTISH_TAX = {
    ALLOWANCE: Leaf(10_000),
    STARTER: Leaf({2027: 4_000.4, 2028: 4_100.0}),
    BASIC: Leaf({2027: 15_000, 2028: 15_300}),
    TOP: Leaf(120_000),
    INTERMEDIATE_RATE: Leaf(0.21),
}


def test_a_threshold_is_shown_as_an_income_level():
    """Stored above the personal allowance: the allowance is added on both
    sides, and the points are one a policy year."""
    out = what_changes(
        measure(parameter_changes={STARTER: flat(4_500), BASIC: flat(16_000)}),
        tree(SCOTTISH_TAX),
        YEARS,
    )
    starter, basic = out["rows"]
    assert starter == {
        "label": "Top of the starter rate band, £ of income a year",
        "unit": "currency-GBP",
        "primary": True,
        "points": [
            {
                "key": "2027",
                "label": "2027-28",
                "year": 2027,
                "before": 14_000.4,
                "after": 14_500.0,
            },
            {
                "key": "2028",
                "label": "2028-29",
                "year": 2028,
                "before": 14_100.0,
                "after": 14_500.0,
            },
        ],
        "source": None,
    }
    assert basic["label"] == "Top of the basic rate band, £ of income a year"
    assert basic["primary"] is False
    assert values(basic, "before") == [25_000.0, 25_300.0]
    assert values(basic, "after") == [26_000.0, 26_000.0]
    # Current law moves over the years, so the two paths part
    assert out["display"] == "path"


def test_the_top_rate_threshold_is_already_an_income_level():
    out = what_changes(
        measure(parameter_changes={TOP: flat(110_000)}),
        tree(SCOTTISH_TAX),
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == "Top rate threshold, £ of income a year"
    assert values(row, "before") == [120_000.0, 120_000.0]
    assert values(row, "after") == [110_000.0, 110_000.0]


def test_a_rate_that_holds_is_a_before_and_after():
    out = what_changes(
        measure(parameter_changes={INTERMEDIATE_RATE: flat(0.22)}),
        tree(SCOTTISH_TAX),
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == "Intermediate rate of Scottish income tax"
    assert row["unit"] == "/1"
    assert values(row, "before") == [0.21, 0.21]
    assert values(row, "after") == [0.22, 0.22]
    assert out["display"] == "before-after"


def test_an_amount_that_changes_each_year_keeps_its_pence_without_noise():
    params = tree({table.SCP_AMOUNT: Leaf({2027: 20.1 + 0.2, 2028: 21.05})})
    out = what_changes(
        measure(
            parameter_changes={table.SCP_AMOUNT: {"2027": 25.0, "2028": 26.4}}
        ),
        params,
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == "Scottish Child Payment, £ a week for each child"
    assert row["unit"] == "currency-GBP"
    assert values(row, "before") == [20.3, 21.05]
    assert values(row, "after") == [25.0, 26.4]
    assert out["display"] == "path"


def test_a_year_the_change_does_not_cover_stays_on_current_law():
    params = tree({table.CARER_SUPPLEMENT: Leaf({2027: 10.0, 2028: 10.5})})
    out = what_changes(
        measure(parameter_changes={table.CARER_SUPPLEMENT: {"2027": 11.0}}),
        params,
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == "Scottish Carer Supplement, £ a week"
    assert values(row, "after") == [11.0, 10.5]
    # In force for a year, then back to current law
    assert out["display"] == "switch"


def test_the_under_one_payment_starts_from_the_standard_payment():
    """Current law has the under-one switch off, so a child under one gets
    the standard payment; the switch has no row of its own."""
    params = tree(
        {
            table.SCP_AMOUNT: Leaf({2027: 20.0, 2028: 21.0}),
            table.SCP_UNDER_ONE_SWITCH: Leaf(False),
            table.SCP_UNDER_ONE: Leaf({2027: 33.0, 2028: 34.0}),
        }
    )
    out = what_changes(
        measure(
            parameter_changes={
                table.SCP_UNDER_ONE_SWITCH: flat(True),
                table.SCP_UNDER_ONE: {"2027": 35.0, "2028": 36.5},
            }
        ),
        params,
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == (
        "Scottish Child Payment for a child under one, £ a week"
    )
    assert values(row, "before") == [20.0, 21.0]
    assert values(row, "after") == [35.0, 36.5]
    # The switch alone turns on the engine's own under-one total
    switched = what_changes(
        measure(parameter_changes={table.SCP_UNDER_ONE_SWITCH: flat(True)}),
        params,
        YEARS,
    )
    assert values(switched["rows"][0], "after") == [33.0, 34.0]


def test_the_council_tax_freeze_reads_as_the_rise_in_a_bill():
    """The stored growth includes growth in the number of households: a
    freeze sets it to that growth, and the page shows 0%."""
    params = tree(
        {
            FREEZE: Leaf(0.05),
            table.HOUSEHOLD_GROWTH: Leaf({2027: 0.002, 2028: 0.003}),
        }
    )
    out = what_changes(
        measure(
            route="dashboard-structural",
            parameter_changes_factory=lambda: {
                FREEZE: {"2027-01-01.2027-12-31": 0.002}
            },
        ),
        params,
        YEARS,
    )
    (row,) = out["rows"]
    assert row["label"] == "Rise in council tax bills on the year before"
    assert row["unit"] == "/1"
    assert values(row, "before") == [
        round(1.05 / 1.002 - 1, 4),
        round(1.05 / 1.003 - 1, 4),
    ]
    # Flat in 2027-28; 2028-29 is not covered, so it is current law's
    assert values(row, "after") == [0.0, round(1.05 / 1.003 - 1, 4)]
    assert out["display"] == "switch"


def scottish_property_rates(sim, add_on=0.03, start_year=2028):
    return sim


def young_parent_top_up(sim, weekly_amount=8.0, max_age=25, start_year=2027):
    return sim


def energy_payment_scotland(
    sim,
    amount=90,
    year=2027,
    country="SCOTLAND",
    bands=("A", "B", "C", "D"),
    ctr_bands=(),
):
    return sim


def benefit_cap_mitigation(sim, take_up=0.5, start_year=2027):
    return sim


def structural(modifier):
    return measure(route="dashboard-structural", simulation_modifier=modifier)


def test_a_modifier_is_read_from_its_keyword_defaults():
    (rates,) = what_changes(structural(scottish_property_rates), None, YEARS)[
        "rows"
    ]
    assert rates["label"] == (
        "Extra rate on property income, on top of each Scottish rate"
    )
    assert rates["unit"] == "/1"
    # Nothing before its start year
    assert values(rates, "before") == [0.0, 0.0]
    assert values(rates, "after") == [0.0, 0.03]

    top_up = what_changes(structural(young_parent_top_up), None, YEARS)
    (row,) = top_up["rows"]
    assert row["label"] == (
        "Top-up for Universal Credit families with a parent under 25, £ a week"
    )
    assert row["unit"] == "currency-GBP"
    assert values(row, "before") == [0.0, 0.0]
    assert values(row, "after") == [8.0, 8.0]
    assert top_up["display"] == "before-after"

    cap = what_changes(structural(benefit_cap_mitigation), None, YEARS)
    assert cap["rows"][0]["unit"] == "/1"
    assert values(cap["rows"][0], "after") == [0.5, 0.5]


def test_property_add_ons_by_band_give_a_row_each():
    from scottish_budget.measures.scottish_property_rates import FAI_TABLE_5

    modifier = functools.partial(
        scottish_property_rates, add_on=FAI_TABLE_5["budget_neutral_2"]
    )
    rows = what_changes(structural(modifier), None, YEARS)["rows"]
    assert [row["label"] for row in rows] == [
        f"Extra rate on property income in the {band} band"
        for band in (
            "starter",
            "basic",
            "intermediate",
            "higher",
            "advanced",
            "top",
        )
    ]
    # The stub starts in 2028
    assert [values(row, "after") for row in rows] == [
        [0.0, rate] for rate in (0.04, 0.05, 0.06, 0.08, 0.07, 0.07)
    ]
    # A schedule that misses a band: no chart, not a wrong one
    broken = functools.partial(scottish_property_rates, add_on={"top": 0.1})
    assert what_changes(structural(broken), None, YEARS) is None


def test_a_partial_gives_its_own_keywords_in_place_of_the_defaults():
    modifier = functools.partial(
        functools.partial(young_parent_top_up, weekly_amount=12.5), max_age=21
    )
    (row,) = what_changes(structural(modifier), None, YEARS)["rows"]
    assert "a parent under 21" in row["label"]
    assert values(row, "after") == [12.5, 12.5]


def test_a_one_off_payment_is_in_its_year_only():
    out = what_changes(structural(energy_payment_scotland), None, YEARS)
    (row,) = out["rows"]
    assert row["label"] == (
        "Payment to each home in council tax Bands A to D, £ paid once"
    )
    assert values(row, "after") == [90.0, 0.0]
    assert out["display"] == "switch"
    also = functools.partial(
        energy_payment_scotland, ctr_bands=("E", "F", "G", "H")
    )
    (row,) = what_changes(structural(also), None, YEARS)["rows"]
    assert row["label"] == (
        "Payment to each home in council tax Bands A to D, and to homes on "
        "Council Tax Reduction in Bands E to H, £ paid once"
    )
    # Those on Council Tax Reduction alone, as the Budget extends it
    extension = functools.partial(
        energy_payment_scotland, bands=(), ctr_bands=("E", "F", "G", "H")
    )
    (row,) = what_changes(structural(extension), None, YEARS)["rows"]
    assert row["label"] == (
        "Payment to homes on Council Tax Reduction in Bands E to H, "
        "£ paid once"
    )
    assert values(row, "after") == [90.0, 0.0]
    nobody = functools.partial(energy_payment_scotland, bands=())
    assert what_changes(structural(nobody), None, YEARS) is None
    assert table._bands_words(("A", "B", "E")) == "A, B and E"
    assert table._bands_words(("A", "B")) == "A and B"


def test_a_modifier_this_module_does_not_know_has_no_chart():
    def new_on_the_day(sim, amount=5):
        return sim

    def renamed(sim, rate=0.02):
        return sim

    renamed.__name__ = "scottish_property_rates"
    assert what_changes(structural(new_on_the_day), None, YEARS) is None
    assert what_changes(structural(lambda sim: sim), None, YEARS) is None
    # A known modifier whose arguments were renamed: no chart, not a wrong one
    assert what_changes(structural(renamed), None, YEARS) is None


def test_parameter_changes_and_a_modifier_both_give_rows():
    out = what_changes(
        measure(
            route="dashboard-structural",
            parameter_changes={INTERMEDIATE_RATE: flat(0.22)},
            simulation_modifier=young_parent_top_up,
        ),
        tree(SCOTTISH_TAX),
        YEARS,
    )
    assert [row["primary"] for row in out["rows"]] == [True, False]
    assert [row["unit"] for row in out["rows"]] == ["/1", "currency-GBP"]


@pytest.mark.parametrize(
    "nothing_to_chart",
    [
        measure(route="ledger"),
        measure(route="not-computable"),
        measure(route="needs-pe-uk-first"),
        # A baseline row, whatever it carries
        measure(in_baseline=True, parameter_changes={STARTER: flat(4_500)}),
        # No values yet
        measure(route="dashboard-structural"),
        # The same as current law in every policy year
        measure(parameter_changes={INTERMEDIATE_RATE: flat(0.21)}),
        # Changes a year that is not a policy year
        measure(parameter_changes={INTERMEDIATE_RATE: {"2030": 0.25}}),
    ],
)
def test_none_with_nothing_to_chart(nothing_to_chart):
    assert what_changes(nothing_to_chart, tree(SCOTTISH_TAX), YEARS) is None
    assert what_changes(measure(), tree(SCOTTISH_TAX), []) is None


def test_a_path_the_dict_does_not_know_takes_the_engines_label_and_unit():
    params = tree(
        {
            "gov.new.weekly_payment": Leaf(
                10.0, label="New payment", unit="currency-GBP", period="week"
            ),
            "gov.new.yearly_limit": Leaf(
                1_000, label="New limit a year", unit="currency-GBP"
            ),
            "gov.new.taper": Leaf(0.5, unit="/1"),
            "gov.new.hours_limit": Leaf(16, label="Hours limit", unit="hour"),
            "gov.new.in_effect": Leaf(
                False, label="New rule in effect", unit="bool"
            ),
        }
    )
    out = what_changes(
        measure(
            parameter_changes={
                "gov.new.in_effect": flat(True),
                "gov.new.hours_limit": flat(20),
                "gov.new.weekly_payment": flat(12.0),
                "gov.new.yearly_limit": flat(1_200),
                "gov.new.taper": flat(0.4),
            }
        ),
        params,
        YEARS,
    )
    rows = {row["label"]: row for row in out["rows"]}
    assert rows["New payment, £ a week"]["unit"] == "currency-GBP"
    # No period from the engine: the label is left as it is
    assert rows["New limit a year"]["unit"] == "currency-GBP"
    # No label from the engine: a tidy form of the path's last parts
    assert rows["New: taper"]["unit"] == "/1"
    # A number in another unit is written as it is, never as pounds
    assert rows["Hours limit"]["unit"] == "text"
    assert values(rows["Hours limit"], "before") == ["16", "16"]
    assert values(rows["Hours limit"], "after") == ["20", "20"]
    assert rows["New rule in effect"]["unit"] == "bool"
    assert values(rows["New rule in effect"], "after") == [True, True]
    # The main row is the first that can be plotted, not the switch
    assert [row["label"] for row in out["rows"] if row["primary"]] == [
        "New payment, £ a week"
    ]


def test_a_measure_that_only_flips_a_switch_still_has_a_main_row():
    params = tree({"gov.new.in_effect": Leaf(False, unit="bool")})
    out = what_changes(
        measure(parameter_changes={"gov.new.in_effect": flat(True)}),
        params,
        YEARS,
    )
    (row,) = out["rows"]
    assert row["primary"] is True
    assert row["label"] == "New: in effect"
    assert out["display"] == "before-after"


def test_a_parameter_that_is_not_one_value_has_no_row():
    params = tree({"gov.new.countries": Leaf(["SCOTLAND"])})
    out = what_changes(
        measure(
            parameter_changes={
                "gov.new.countries": flat(["SCOTLAND", "WALES"])
            }
        ),
        params,
        YEARS,
    )
    assert out is None


def test_five_policy_years_give_five_points():
    years = [2027, 2028, 2029, 2030, 2031]
    out = what_changes(
        measure(parameter_changes={INTERMEDIATE_RATE: flat(0.22)}),
        tree(SCOTTISH_TAX),
        years,
    )
    (row,) = out["rows"]
    assert [point["year"] for point in row["points"]] == years
    assert row["points"][-1]["label"] == "2031-32"
    # Back to current law from 2029-30
    assert values(row, "after") == [0.22, 0.22, 0.21, 0.21, 0.21]
    assert out["display"] == "switch"


def test_a_change_covers_a_year_by_its_key_or_its_period():
    assert table.value_in_year({"2027": 1}, 2027) == (True, 1)
    assert table.value_in_year({2027: 1}, 2027) == (True, 1)
    assert table.value_in_year({"2027": 1}, 2028) == (False, None)
    period = {"2027-01-01.2027-12-31": 2}
    assert table.value_in_year(period, 2027) == (True, 2)
    assert table.value_in_year(period, 2028) == (False, None)
    # A lone date changes one day, not a year
    assert table.value_in_year({"2027-06-01": 3}, 2027) == (False, None)


def test_the_labelled_paths_are_the_registrys():
    """The registry's path constants, where the day has kept them."""
    expected = {
        "SCOT_RATES": table.SCOT_RATES,
        "SCP": table.SCP_AMOUNT.removesuffix(".amount"),
        "SCP_CONTRIB": table.SCP_UNDER_ONE.removesuffix(".under_one"),
        "CARER": table.CARER_SUPPLEMENT.removesuffix(".supplement"),
        "LBTT": table.ADS_RATE.removesuffix(".additional_residence_surcharge"),
    }
    for name, path in expected.items():
        assert getattr(registry, name, path) == path, name
    for label, unit in table.LABELS.values():
        assert unit in ("/1", "currency-GBP")
        # An amount says what it is an amount of, or over what time
        assert unit == "/1" or "£" in label, label


def test_the_frozen_template_registry_charts_its_parameter_measures():
    """The template as committed (``template_registry.py``), so this holds
    before and after the day edits the live registry: each parameter
    measure has a labelled chart, and the trap row, the not-computable line
    and a modifier this module does not know have none."""
    from template_registry import TEMPLATE

    params = tree(
        {
            **SCOTTISH_TAX,
            table.SCP_AMOUNT: Leaf({2027: 20.0, 2028: 21.0}),
        }
    )
    charted = {}
    for m in TEMPLATE:
        for path in m.reform.parameter_changes or {}:
            assert path in table.LABELS, f"{m.id}: {path}"
        charted[m.id] = what_changes(m, params, YEARS)
    assert {key for key, entry in charted.items() if entry} == {
        m.id for m in TEMPLATE if m.reform.parameter_changes
    }
    for entry in filter(None, charted.values()):
        assert entry["display"] in ("before-after", "path", "switch")
        assert sum(row["primary"] for row in entry["rows"]) == 1


def test_the_module_imports_without_the_engine():
    code = (
        "import sys, scottish_budget.policy_table\n"
        "assert 'policyengine_uk' not in sys.modules\n"
        "assert 'policyengine' not in sys.modules\n"
    )
    subprocess.run([sys.executable, "-c", code], check=True)
