"""What the combine command prints about rows it leaves out.

``combine`` drops every row still marked ``placeholder=True``. A statement
line left that way (a ledger row has no values to set, so G1 can pass it by)
is then missing from the file, and only the receipt said so. The command now
prints the list, as it prints ``not_yet_run`` (review of 2 December 2026).
"""

import json
from pathlib import Path


def _run(monkeypatch, tmp_path, capsys, dropped):
    from scottish_budget import cli, pipeline

    receipt = {
        "official_costings": {"path": None, "sha256": None},
        "not_yet_run": [],
        "changes_nobody": [],
        "placeholders_dropped": dropped,
    }
    monkeypatch.setattr(pipeline, "choose_costings", lambda given, path: None)
    monkeypatch.setattr(pipeline, "last_costings", lambda path: None)
    monkeypatch.setattr(pipeline, "combine", lambda **kwargs: ({}, receipt))
    monkeypatch.setattr(pipeline, "write", lambda data, path: Path(path))
    monkeypatch.setattr(cli, "manifest", lambda results: {})
    monkeypatch.setattr(cli, "repo_path", lambda path: Path(path).name)
    out = tmp_path / "results.json"
    assert cli.main(["combine", "--provisional", "--out", str(out)]) == 0
    return json.loads(capsys.readouterr().out)


def test_combine_names_the_placeholders_it_left_out(
    monkeypatch, tmp_path, capsys
):
    printed = _run(
        monkeypatch,
        tmp_path,
        capsys,
        ["air_departure_tax", "non_domestic_rates"],
    )
    assert printed["placeholders_dropped"] == [
        "air_departure_tax",
        "non_domestic_rates",
    ]
    assert printed["written"] == "results.json"


def test_combine_says_nothing_when_none_is_left_out(
    monkeypatch, tmp_path, capsys
):
    assert "placeholders_dropped" not in _run(
        monkeypatch, tmp_path, capsys, []
    )
