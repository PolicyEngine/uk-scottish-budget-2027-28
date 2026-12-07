from scottish_budget.household import (
    SCOTTISH_TAX_INPUT,
    presets,
    rest_of_uk_twin,
)


def test_presets_are_scottish_and_well_formed():
    all_presets = presets(2027)
    assert len(all_presets) >= 6
    for key, preset in all_presets.items():
        situation = preset["situation"]
        household = situation["households"]["household"]
        assert household["region"] == {"2027": "SCOTLAND"}, key
        members = set(household["members"])
        assert members == set(situation["people"]), key
        assert set(situation["benunits"]["benunit"]["members"]) == members


def test_twin_is_the_household_under_englands_rules_and_nothing_else():
    from scottish_budget.years import POLICY_YEARS

    situation = presets(2027)["single_45k"]["situation"]
    twin = rest_of_uk_twin(situation, 2027)
    assert SCOTTISH_TAX_INPUT not in situation["people"]["adult"]
    assert twin["people"]["adult"][SCOTTISH_TAX_INPUT] == {"2027": False}
    # England's rules in every year the simulations run
    assert twin["households"]["household"]["country"] == {
        str(y): "ENGLAND" for y in POLICY_YEARS
    }
    twin["people"]["adult"].pop(SCOTTISH_TAX_INPUT)
    twin["households"]["household"].pop("country")
    assert twin == situation


def test_lone_parent_preset_has_a_child_under_one():
    situation = presets(2027)["lone_parent_under_one"]["situation"]
    assert situation["people"]["baby"]["age"] == {"2027": 0}


def test_household_fixtures_match_the_presets():
    import importlib.util
    import json
    from pathlib import Path

    root = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location(
        "fixtures", root / "scripts" / "write_household_fixtures.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    folder = root / "data_inputs" / "household_fixtures"
    expected = module.fixtures()
    assert {p.stem for p in folder.glob("*.json")} == set(expected)
    for key, body in expected.items():
        assert json.loads((folder / f"{key}.json").read_text()) == body, key


def test_not_claiming_sets_take_up_false_on_the_benefit_unit_and_members():
    from scottish_budget.household import (
        SCP_CLAIM_INPUT,
        UC_CLAIM_INPUT,
        not_claiming,
    )

    situation = presets(2027)["lone_parent_under_one"]["situation"]
    out = not_claiming(situation, 2027)
    assert out["benunits"]["benunit"][UC_CLAIM_INPUT] == {"2027": False}
    for person in ("parent", "baby"):
        assert out["people"][person][SCP_CLAIM_INPUT] == {"2027": False}
    # The preset itself still claims (the defaults stay true).
    assert UC_CLAIM_INPUT not in situation["benunits"]["benunit"]
    assert SCP_CLAIM_INPUT not in situation["people"]["parent"]


def test_not_claiming_refuses_an_unknown_benefit_unit():
    import pytest

    from scottish_budget.household import not_claiming

    with pytest.raises(KeyError):
        not_claiming(presets(2027)["single_25k"]["situation"], 2027, ["x"])


def test_household_rows_honour_a_does_not_claim_preset(monkeypatch):
    from scottish_budget import pipeline
    from scottish_budget.household import UC_CLAIM_INPUT

    preset = presets(2027)["lone_parent_under_one"]
    monkeypatch.setattr(
        pipeline,
        "presets",
        lambda: {
            "claims": preset,
            "does_not_claim": {**preset, "claims": False},
        },
    )
    seen = {}

    def fake(
        situation, year, reforms=(), council_tax_bill=None, programmes=False
    ):
        unit = situation["benunits"]["benunit"]
        claims = unit.get(UC_CLAIM_INPUT, {}).get(str(year), True)
        seen.setdefault(claims, 0)
        seen[claims] += 1
        return {"household_net_income": 20_000.0 if claims else 15_000.0}

    rows = {r["id"]: r for r in pipeline.household_rows([], calculate=fake)}
    assert rows["claims"]["baseline_net_income"] == 20_000.0
    assert rows["does_not_claim"]["baseline_net_income"] == 15_000.0
    # Every run keeps the flag: baseline, reform and the rest-of-UK twin,
    # and any run behind the row's full result (household_examples).
    assert set(seen) == {True, False}
    assert seen[True] == seen[False] >= 3


def test_fixtures_export_a_does_not_claim_preset_as_not_claiming(monkeypatch):
    # REVIEW2 S1: the fixture writer goes through situation_for, so a preset
    # marked "claims": False exports (with its twin) as not claiming.
    import importlib.util
    from pathlib import Path

    from scottish_budget.household import SCP_CLAIM_INPUT, UC_CLAIM_INPUT

    root = Path(__file__).resolve().parents[1]
    spec = importlib.util.spec_from_file_location(
        "fixtures", root / "scripts" / "write_household_fixtures.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    preset = presets(2027)["lone_parent_under_one"]
    monkeypatch.setattr(
        module,
        "presets",
        lambda: {"claims": preset, "no": {**preset, "claims": False}},
    )
    out = module.fixtures()
    assert out["claims"]["claims"] is True
    assert (
        UC_CLAIM_INPUT not in out["claims"]["situation"]["benunits"]["benunit"]
    )
    assert out["no"]["claims"] is False
    for body in (out["no"]["situation"], out["no"]["rest_of_uk_twin"]):
        assert body["benunits"]["benunit"][UC_CLAIM_INPUT] == {"2027": False}
        assert body["people"]["baby"][SCP_CLAIM_INPUT] == {"2027": False}


def test_scp_only_not_claiming_leaves_uc_alone():
    # REVIEW2 S1b: "claims UC but not SCP" can be expressed.
    from scottish_budget.household import (
        SCP_CLAIM_INPUT,
        UC_CLAIM_INPUT,
        not_claiming,
        situation_for,
    )

    preset = presets(2027)["lone_parent_under_one"]
    out = not_claiming(preset["situation"], 2027, benefits=["scp"])
    assert UC_CLAIM_INPUT not in out["benunits"]["benunit"]
    for person in ("parent", "baby"):
        assert out["people"][person][SCP_CLAIM_INPUT] == {"2027": False}
    via_preset = situation_for({**preset, "not_claiming": ["scp"]})
    assert via_preset == out
    uc_only = situation_for({**preset, "not_claiming": ["uc"]})
    assert uc_only["benunits"]["benunit"][UC_CLAIM_INPUT] == {"2027": False}
    assert SCP_CLAIM_INPUT not in uc_only["people"]["baby"]


def test_unknown_take_up_values_are_refused():
    import pytest

    from scottish_budget.household import not_claimed, not_claiming

    preset = presets(2027)["lone_parent_under_one"]
    with pytest.raises(ValueError):
        not_claimed({**preset, "not_claiming": ["sc p"]})
    with pytest.raises(TypeError):
        not_claimed({**preset, "not_claiming": "scp"})
    with pytest.raises(TypeError):
        not_claimed({**preset, "claims": "no"})
    with pytest.raises(ValueError):
        not_claiming(preset["situation"], 2027, benefits=["pension_credit"])
    assert not_claimed({**preset, "claims": False}) == ("uc", "scp")
    assert not_claimed(preset) == ()


def test_every_preset_pays_scotlands_average_council_tax_for_its_band():
    from scottish_budget.household import (
        SCOTLAND_BAND_D_2026,
        SCOTTISH_BAND_RATIOS,
        SINGLE_PERSON_DISCOUNT,
        resident_adults,
    )

    for key, preset in presets(2027).items():
        situation = preset["situation"]
        household = situation["households"]["household"]
        band = household["council_tax_band"]["2027"]
        share = SCOTLAND_BAND_D_2026 * SCOTTISH_BAND_RATIOS[band]
        # One adult pays three quarters: the single person discount
        if resident_adults(situation, 2027) == 1:
            share *= 1 - SINGLE_PERSON_DISCOUNT
        assert preset["council_tax"] == round(share, 2), key
        # The bill is not an input of the situation: each run grows it
        assert "council_tax" not in household, key
    ratios = SCOTTISH_BAND_RATIOS
    assert ratios["D"] == 1 and ratios["A"] < ratios["B"] < ratios["H"]
    # A couple pays for two: no example has one
    people = {"a": {"age": {"2027": 34}}, "b": {"age": {"2027": 32}}}
    assert resident_adults({"people": people}, 2027) == 2


def test_household_rows_give_every_run_the_presets_bill(monkeypatch):
    from scottish_budget import pipeline

    preset = presets(2027)["single_25k"]
    monkeypatch.setattr(pipeline, "presets", lambda: {"one": preset})
    bills = []

    def fake(
        situation, year, reforms=(), council_tax_bill=None, programmes=False
    ):
        bills.append(council_tax_bill)
        return {"household_net_income": 20_000.0}

    pipeline.household_rows([], calculate=fake)
    # The three runs of the five figures, and any run behind the row's
    # full result (household_examples)
    assert len(bills) >= 3 and set(bills) == {preset["council_tax"]}
