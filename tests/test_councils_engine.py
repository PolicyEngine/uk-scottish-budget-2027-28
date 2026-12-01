"""Council runs against the pinned release (light: no Microcosm load).

Run with the model extra: ``uv run --extra model pytest -m engine``.
"""

import pytest

pytestmark = pytest.mark.engine


def test_the_release_pins_the_local_area_file():
    from scottish_budget import engine
    from scottish_budget.data_build import LOCAL_AREA

    found = engine.installed_local_area()
    assert found == {
        "path": LOCAL_AREA.hf_path,
        "sha256": LOCAL_AREA.sha256,
        "revision": LOCAL_AREA.revision,
    }
    assert engine.local_area_differences(found) == []
    engine.check_local_area()


def test_a_local_area_pin_off_local_area_is_refused(monkeypatch):
    from scottish_budget import engine

    monkeypatch.setattr(
        engine,
        "installed_local_area",
        lambda: {"path": "x", "sha256": "0" * 64, "revision": "r"},
    )
    with pytest.raises(engine.EngineMismatch, match="local-area build"):
        engine.check_local_area()


def test_the_council_list_is_the_releases():
    """scottishCouncils.json holds exactly the Scottish councils of the
    area list policyengine.py ships, with its names."""
    import pandas as pd
    from policyengine.data.uk_geography_assets import (
        packaged_uk_area_list_path,
    )

    from scottish_budget.publication import COUNCILS

    shipped = pd.read_csv(packaged_uk_area_list_path("local_authority"))
    scottish = shipped[shipped.code.astype(str).str.startswith("S12")]
    assert dict(COUNCILS) == dict(zip(scottish.code, scottish.name))


def _tiny_dataset(path, projection="obr_savings_income_2022_2025"):
    """Two households, one in a Scottish council and one in England, each
    with one person in one benefit unit."""
    import pandas as pd
    from policyengine_uk.data.dataset_schema import UKSingleYearDataset

    UKSingleYearDataset(
        person=pd.DataFrame(
            {
                "person_id": [1, 2],
                "person_household_id": [10, 20],
                "person_benunit_id": [100, 200],
                "age": [40, 50],
            }
        ),
        benunit=pd.DataFrame({"benunit_id": [100, 200]}),
        household=pd.DataFrame(
            {
                "household_id": [10, 20],
                "region": ["SCOTLAND", "SOUTH_EAST"],
                "la_code_oa": ["S12000036", "E06000014"],
                "source_household_id": [7, 8],
            }
        ),
        fiscal_year=2024,
        savings_income_projection=projection,
    ).save(str(path))


def test_scottish_rows_carry_the_files_projection_rules(tmp_path):
    """Written through the dataset class, the Scottish rows keep the
    savings income projection the file declares: written with pandas
    alone they lost it, and savings income was projected on the default
    rule (1 December 2026)."""
    from policyengine_uk.data.dataset_schema import UKSingleYearDataset

    from scottish_budget import engine

    source, rows = tmp_path / "local.h5", tmp_path / "rows.h5"
    _tiny_dataset(source)
    assert engine.write_scottish_rows(source, rows) == 1
    extract = UKSingleYearDataset(file_path=str(rows))
    assert list(extract.household.household_id) == [10]
    assert list(extract.person.person_id) == [1]
    assert list(extract.benunit.benunit_id) == [100]
    assert extract.savings_income_projection == "obr_savings_income_2022_2025"
    assert extract.time_period == "2024"
    ids, codes = engine.council_table(str(rows))
    assert list(ids) == [10] and list(codes) == ["S12000036"]


def test_rows_in_a_scottish_council_outside_scotland_are_refused(tmp_path):
    import pandas as pd
    from policyengine_uk.data.dataset_schema import UKSingleYearDataset

    from scottish_budget import engine

    source = tmp_path / "local.h5"
    UKSingleYearDataset(
        person=pd.DataFrame(
            {
                "person_id": [1],
                "person_household_id": [10],
                "person_benunit_id": [100],
            }
        ),
        benunit=pd.DataFrame({"benunit_id": [100]}),
        household=pd.DataFrame(
            {
                "household_id": [10],
                "region": ["WALES"],
                "la_code_oa": ["S12000036"],
            }
        ),
        fiscal_year=2024,
    ).save(str(source))
    with pytest.raises(engine.DatasetMismatch, match="not the households"):
        engine.write_scottish_rows(source, tmp_path / "rows.h5")
