"""Fingerprints of what a partial was computed from (Max's review of #10)."""

import functools
import json
import os
import subprocess
import sys
from pathlib import Path
from types import SimpleNamespace

from scottish_budget import fingerprint
from scottish_budget.fingerprint import (
    forecast_fingerprint,
    measure_fingerprint,
)
from scottish_budget.models import Reform

ROOT = Path(__file__).resolve().parents[1]


def _measure(**fields):
    return SimpleNamespace(reform=Reform(id="t", name="t", **fields))


def _payment(sim, amount=100, year=2027):
    return sim


def test_parameter_changes_are_read_by_value():
    path = "gov.hmrc.income_tax.rates.scotland.rates[1].rate"
    one = _measure(parameter_changes={path: {"2027": 0.2}})
    same = _measure(parameter_changes={path: {"2027": 0.2}})
    other = _measure(parameter_changes={path: {"2027": 0.21}})
    assert measure_fingerprint(one) == measure_fingerprint(same)
    assert measure_fingerprint(one) != measure_fingerprint(other)


def test_a_modifier_is_read_by_its_arguments_and_captured_values():
    def at(amount):
        return _measure(
            simulation_modifier=functools.partial(_payment, amount=amount)
        )

    assert measure_fingerprint(at(100)) == measure_fingerprint(at(100))
    assert measure_fingerprint(at(100)) != measure_fingerprint(at(200))

    def capturing(value):
        return lambda sim: _payment(sim, amount=value)

    assert measure_fingerprint(
        _measure(simulation_modifier=capturing(1))
    ) != measure_fingerprint(_measure(simulation_modifier=capturing(2)))


def test_a_measure_module_is_read_whole():
    """Structural measures keep their values in their defaults, so the
    module's whole source is read, not only the function."""
    from scottish_budget.measures.energy_payment_scotland import (
        energy_payment_scotland,
    )

    described = fingerprint._describe(energy_payment_scotland, set())
    assert described["source"].startswith('"""')
    assert "def energy_payment_scotland" in described["source"]


def test_the_forecast_is_read_by_value(monkeypatch):
    before = forecast_fingerprint()
    assert forecast_fingerprint() == before
    monkeypatch.setattr(
        fingerprint, "forecast_parameter_changes", lambda: {"p": {"2027": 1}}
    )
    assert forecast_fingerprint() != before


def test_fingerprints_are_the_same_in_another_process():
    """No object ids: combine runs in another process than the measures."""
    from scottish_budget.reforms import MEASURES

    here = {m.id: measure_fingerprint(m) for m in MEASURES}
    code = (
        "import json\n"
        "from scottish_budget.reforms import MEASURES\n"
        "from scottish_budget.fingerprint import measure_fingerprint as f\n"
        "print(json.dumps({m.id: f(m) for m in MEASURES}))\n"
    )
    env = {**os.environ, "PYTHONPATH": str(ROOT / "src")}
    out = subprocess.run(
        [sys.executable, "-c", code],
        capture_output=True,
        text=True,
        check=True,
        env=env,
    )
    assert json.loads(out.stdout) == here


def test_the_pipeline_is_read_with_its_floors(monkeypatch, tmp_path):
    """The code that counts and floors a partial's figures, and the floors
    file, are read whole: a partial made under other rules is refused."""
    from scottish_budget import publication

    before = fingerprint.pipeline_fingerprint()
    assert fingerprint.pipeline_fingerprint() == before
    raised = tmp_path / "disclosureFloors.json"
    raised.write_text('{"disclosure_floor": 10, "headline_floor": 3}')
    monkeypatch.setattr(publication, "FLOORS_FILE", raised)
    assert fingerprint.pipeline_fingerprint() != before
    monkeypatch.undo()
    assert fingerprint.pipeline_fingerprint() == before
    more = (*fingerprint.PIPELINE_MODULES, "scottish_budget.years")
    monkeypatch.setattr(fingerprint, "PIPELINE_MODULES", more)
    assert fingerprint.pipeline_fingerprint() != before


def test_the_pipeline_fingerprint_reads_the_counting_code():
    """``engine.survey_household_ids`` reads the survey households every
    floor counts, so its module is in the fingerprint (review of #28)."""
    assert {
        "scottish_budget.engine",
        "scottish_budget.models",
        "scottish_budget.national",
        "scottish_budget.publication",
    } <= set(fingerprint.PIPELINE_MODULES)
