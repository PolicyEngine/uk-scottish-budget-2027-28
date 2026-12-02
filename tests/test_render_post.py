"""The briefing's renderer (post/render_post.py), on synthetic results.

Every figure here is made up for the test: none comes from a model run.
"""

import copy
import hashlib
import importlib.util
import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location(
    "render_post", ROOT / "post/render_post.py"
)
rp = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rp)

TEMPLATE = (ROOT / "post/template.md").read_text()
YEARS = [2027, 2028, 2029, 2030, 2031]
COUNCILS = [c["name"] for c in json.loads(rp.COUNCILS.read_text())["councils"]]
FLOOR = "fewer than 3 survey households"


def measure(measure_id, value=-0.05, **rest):
    return {
        "id": measure_id,
        "name": f"Measure {measure_id}",
        "description": f"What {measure_id} changes.",
        "status": "published",
        "in_baseline": False,
        "first_year": None,
        "reason": None,
        "basis_note": None,
        "caveats": [],
        "budgetary_impact": [
            {"year": y, "value_bn": value, "survey_households": "30+"}
            for y in YEARS
        ],
        **rest,
    }


def results(ids=("a", "b")):
    """A final results.json with every table, two measures by default."""
    both = [*ids, "package"]
    return {
        "meta": {
            "status": "published",
            "placeholder": False,
            "engine_label": "the label of the run",
            "forecast": {"vintage": rp.FORECAST},
            "years": [
                {"year": y, "label": f"{y}-{(y + 1) % 100:02d}"} for y in YEARS
            ],
        },
        "measures": [
            *(measure(i) for i in ids),
            measure(
                "held",
                status="not-computable",
                reason="The data lack it.",
                budgetary_impact=None,
            ),
            measure(
                "old",
                status="ledger",
                in_baseline=True,
                origin_label="UK Budget 2025",
                budgetary_impact=None,
            ),
        ],
        "decile_impact": [
            {
                "measure_id": i,
                "year": y,
                "decile": d,
                "avg_change_gbp": 10.0 * d,
                "pct_change": 0.1,
                "survey_households": "30+",
            }
            for i in ids
            for y in YEARS
            for d in range(1, 11)
        ],
        "winners_losers": [
            {
                "measure_id": "package",
                "year": y,
                "gain_share": 0.25,
                "lose_share": 0.05,
            }
            for y in YEARS
        ],
        "poverty": [
            {
                "measure_id": i,
                "year": y,
                "basis": b,
                "baseline_rate": 0.2,
                "reform_rate": 0.19,
                "change_count": -1234 if i == "package" else None,
            }
            for i in both
            for y in YEARS
            for b in ("ahc", "bhc")
        ],
        "gini_change": [
            {"measure_id": i, "year": y, "basis": b, "value": -0.0003}
            for i in both
            for y in YEARS
            for b in ("ahc", "bhc")
        ],
        "council_tax_bands": [
            {
                "measure_id": "package",
                "year": y,
                "band": b,
                "avg_change_gbp": 12.0,
            }
            for y in YEARS
            for b in "ABCDEFGH"
        ],
        "council_impact": [
            {
                "measure_id": i,
                "year": y,
                "council_name": c,
                "avg_change_gbp": 7.0,
            }
            for i in ids
            for y in YEARS
            for c in COUNCILS
        ],
        "scotland_vs_rest_of_uk": [
            {
                "year": y,
                "scenario": s,
                "share_paying_less": 0.5,
                "share_paying_more": 0.4,
            }
            for y in YEARS
            for s in ("current_law", "with_measures")
        ],
        "income_tax_curve": [
            {
                "year": 2027,
                "gross": g,
                "scotland_current_law": 2.0 * g,
                "scotland_with_measures": 2.0 * g - 10,
                "rest_of_uk": 2.0 * g - 30,
            }
            for g in range(0, 151_000, 1000)
        ],
        "households": [
            {
                "id": "h",
                "label": "Example household",
                "baseline_net_income": 100.0,
                "reform_net_income": 110.0,
                "change": 10.0,
                "rest_of_uk_net_income": 105.0,
                "scotland_minus_rest_of_uk": 5.0,
            }
        ],
        "official_costings": [
            {
                "measure_id": i,
                "year": y,
                "official_value_bn": -0.051,
                "official_post_behavioural_bn": None,
            }
            for i in ids
            for y in YEARS
        ],
    }


def outlook():
    years = range(2024, 2032)
    return {
        "meta": {
            "placeholder": False,
            "forecast": {"vintage": rp.FORECAST},
            "years": [{"year": y} for y in years],
        },
        "median_income": [
            {"year": y, "basis": b, "value": 30000}
            for y in years
            for b in ("bhc", "ahc")
        ],
        "poverty": [
            {
                "year": y,
                "measure": f"relative_{b}",
                "group": "children",
                "value": 0.2,
            }
            for y in years
            for b in ("bhc", "ahc")
        ],
    }


def hide(res, table, **keys):
    """Withhold the rows of ``table`` that match, as the pipeline does."""
    rows = [
        r for r in res[table] if all(r.get(k) == v for k, v in keys.items())
    ]
    assert rows
    for row in rows:
        for key, value in row.items():
            if isinstance(value, float):
                row[key] = None
        row.update(survey_households=None, withheld=FLOOR)


def article(res, prose="", **options):
    options.setdefault("receipt", {"results_sha256": "f" * 64})
    return rp.render(TEMPLATE, rp.Post(res, **options), prose)


def charts(text):
    return [
        json.loads(body)
        for body in re.findall(r"```chart\n(.*?)\n```", text, flags=re.S)
    ]


def chart(text, title):
    return next(c for c in charts(text) if title in c["title"])


def row(text, start, under=""):
    """The first row with that label, under a caption where one is given."""
    text = text[text.index(under) :]
    return next(
        line for line in text.splitlines() if line.startswith(f"| {start} ")
    )


def test_the_template_holds_no_figure_of_the_results():
    res = results()
    res["measures"][0]["budgetary_impact"][0]["value_bn"] = -98.7654
    text = article(res, placeholder=True)
    assert "[[FILL: " in text
    assert "98" not in re.sub(r"\[\[FILL:[^\]]*\]\]", "", text)
    assert "Measure a" not in text
    assert all(len(r) == 1 for c in charts(text) for r in c["data"]), (
        "a chart row of the template has a value"
    )


def test_every_chart_of_the_template_says_what_fills_it():
    text = article(results(), placeholder=True)
    assert len(charts(text)) == 7
    assert all("[[FILL: data: " in c["subtitle"] for c in charts(text))


def test_a_full_run_leaves_only_written_sentences_to_fill():
    text = article(results(), outlook=outlook(), councils=True)
    left = set(re.findall(r"\[\[FILL: ([^\]]*)\]\]", text))
    hints = set(re.findall(r"\{\{prose:[\w.]+\|([^}]*)\}\}", TEMPLATE)) - {
        next(iter(re.findall(r"draft_note\|([^}]*)", TEMPLATE)))
    }
    per_measure = {
        f"what {i} changes, with its dates and a gov.scot link"
        for i in ("a", "b")
    }
    assert left == hints | per_measure
    assert "{{" not in text and not re.search(r"\b(None|nan)\b", text)


def test_costs_are_in_millions_with_the_published_sign():
    text = article(results())
    assert row(text, "Measure a", "by measure, static").count("−50") == 5
    assert "We estimate a cost of £50 million in 2027-28" in text


def test_a_yield_and_a_small_cost():
    res = results()
    res["measures"][0] = measure("a", 0.02)
    res["measures"][1] = measure("b", -0.0034)
    text = article(res)
    assert "a yield of £20.0 million in 2027-28" in text
    assert "a cost of £3.4 million in 2027-28" in text


def test_a_withheld_cost_reads_withheld_everywhere():
    res = results()
    for figure in res["measures"][0]["budgetary_impact"]:
        figure.update(value_bn=None, survey_households=None, withheld=FLOOR)
    text = article(res)
    for caption in ("by measure, static", "Commission costings by measure"):
        assert row(text, "Measure a", caption).count("withheld") == 5
    assert "a withheld amount in 2027-28" in text
    cost = chart(text, "Cost to the Scottish budget")
    assert [s["key"] for s in cost["series"]] == ["b"]
    assert "select" not in cost
    assert cost["subtitle"].endswith("Withheld throughout for Measure a")


def test_a_cost_withheld_in_one_year_is_named():
    res = results()
    figure = res["measures"][0]["budgetary_impact"][1]
    figure.update(value_bn=None, survey_households=None, withheld=FLOOR)
    cost = chart(article(res), "Cost to the Scottish budget")
    assert cost["data"][1] == {"year": "2028-29 (part withheld)", "b": -50.0}
    assert cost["subtitle"].endswith("Withheld for Measure a: year 2028-29")


def test_a_withheld_decile_has_no_bar_and_no_zero():
    res = results(("a",))
    hide(res, "decile_impact", decile=3)
    text = article(res)
    bars = chart(text, "income decile")["data"]
    assert bars[2] == {"decile": "3 (withheld)"}
    assert bars[3] == {"decile": "4", "a": 0.1}
    assert row(text, "3") == "| 3 | withheld |"


def test_withheld_package_rows():
    res = results()
    hide(res, "winners_losers", year=2028)
    hide(res, "poverty", measure_id="package", year=2028)
    hide(res, "scotland_vs_rest_of_uk", year=2028)
    hide(res, "council_tax_bands", year=2027, band="H")
    text = article(res)
    assert "| 2028-29 | withheld | withheld | withheld |" in text
    poverty = chart(text, "relative child poverty")["data"]
    assert poverty[1] == {"year": "2028-29 (withheld)"}
    assert chart(text, "council tax band")["data"][7]["band"] == (
        "H (part withheld)"
    )


def test_a_withheld_council_withholds_the_sum():
    res = results()
    hide(res, "council_impact", measure_id="a", council_name="Fife", year=2027)
    text = article(res, councils=True)
    bars = chart(text, "council area")["data"]
    fife = next(r for r in bars if r["council"].startswith("Fife"))
    assert fife == {"council": "Fife (part withheld)", "b": 7.0}
    other = next(r for r in bars if r["council"] == "Moray")
    assert other == {"council": "Moray", "package": 14.0, "a": 7.0, "b": 7.0}


def test_councils_need_their_flag():
    assert "Council areas" not in article(results())
    assert "Council areas" in article(results(), councils=True)
    res = results()
    res["council_impact"] = []
    assert "Council areas" not in article(res, councils=True)


def test_without_package_figures_there_is_no_total():
    text = article(results())
    assert rp.ALL not in "".join(
        s["name"] for c in charts(text) for s in c["series"]
    )
    assert f"| {rp.ALL} |" not in text
    assert "sentence on incomes by decile" not in text


def test_package_deciles_are_used_once_published():
    res = results()
    res["decile_impact"] += [
        {**r, "measure_id": "package", "pct_change": 0.2}
        for r in copy.deepcopy(res["decile_impact"])
        if r["measure_id"] == "a"
    ]
    text = article(res)
    series = chart(text, "income decile")["series"]
    assert [s["key"] for s in series] == ["package", "a", "b"]


def test_package_cost_is_used_once_published(monkeypatch):
    monkeypatch.setattr(rp, "PACKAGE_COST_TABLE", "package_cost")
    res = results()
    res["package_cost"] = [
        {"measure_id": "package", "year": y, "value_bn": -0.09} for y in YEARS
    ]
    assert row(article(res), rp.ALL).count("−90") == 5


def test_one_measure_is_its_own_total():
    text = article(results(("a",)))
    assert "what the one measure for households" in text
    assert "We run the measures together" not in text
    assert "changes by +£10 a year in the lowest" in text
    assert all("select" not in c for c in charts(text)[:2])


def test_a_measure_we_do_not_model_is_listed_with_its_reason():
    text = article(results())
    assert row(text, "Measure held") == (
        "| Measure held | The data lack it | not published |"
    )
    assert "Measure held" not in text[: text.index("Measures outside")]
    assert row(text, "Measure old") == "| Measure old | UK Budget 2025 |"


def test_a_measure_not_run_yet_is_listed():
    res = results()
    res["measures"][1].update(
        status="pending", reason="Not run yet.", budgetary_impact=None
    )
    text = article(res)
    assert row(text, "Measure b") == ("| Measure b | Not run yet | −51 |")


def test_figures_and_tables_number_in_order_whatever_is_left_out():
    for options in ({}, {"outlook": outlook(), "councils": True}):
        text = article(results(), **options)
        figures = [int(n) for n in re.findall(r"\"Figure (\d+):", text)]
        tables = [int(n) for n in re.findall(r"\*\*Table (\d+):", text)]
        assert figures == list(range(1, len(figures) + 1))
        assert tables == list(range(1, len(tables) + 1))


def test_an_outlook_on_another_forecast_is_left_out():
    other = outlook()
    other["meta"]["forecast"]["vintage"] = "another"
    assert "outlook under current law" not in article(results(), outlook=other)
    assert "outlook under current law" in article(results(), outlook=outlook())


def test_a_missing_row_is_an_error_never_a_blank():
    res = results()
    res["winners_losers"] = res["winners_losers"][:-1]
    with pytest.raises(rp.RenderError, match="No row"):
        article(res)
    res = results()
    res["winners_losers"][0]["gain_share"] = None
    with pytest.raises(rp.RenderError, match="no figure and no reason"):
        article(res)


def test_sentences_use_figures_by_token():
    text = article(
        results(),
        "## cost\n\nWe estimate {{cost_phrase:a:2027}}, or {{cost:a:2028}}.\n",
    )
    assert "We estimate a cost of £50 million in 2027-28, or £50 million." in (
        text
    )


def test_a_sentence_on_a_withheld_figure_stops_the_render():
    res = results()
    hide(res, "decile_impact", measure_id="a", decile=1, year=2027)
    with pytest.raises(rp.RenderError, match="withheld"):
        article(res, "## deciles\n\nIt changes {{decile:a:2027:1}}.\n")


def test_unknown_tokens_stop_the_render():
    with pytest.raises(rp.RenderError, match="Unknown token"):
        article(results(), "## cost\n\n{{nonsense:a}}\n")
    with pytest.raises(rp.RenderError, match="No measure"):
        article(results(), "## cost\n\n{{cost:nobody:2027}}\n")


def test_gap_reasons_come_from_the_costings_file():
    costings = [
        {"measure_id": "a", "year": "2027", "reason": "One reason."},
        {"measure_id": "a", "year": "2028", "reason": "One reason."},
    ]
    text = article(results(), costings=costings)
    assert "- **Measure a.** One reason." in text
    assert "- **Measure b.** Our estimate is within 10%" in text


def test_a_large_gap_without_a_reason_is_a_marker():
    res = results()
    for r in res["official_costings"]:
        r["official_value_bn"] = -0.5
    assert "[[FILL: why our a differs" in article(res)


def test_no_empty_cell_and_no_bare_label_in_any_case():
    for res in (results(), results(("a",))):
        text = article(res, outlook=outlook(), councils=True)
        for line in text.splitlines():
            if line.startswith("|") and not re.match(r"\|[ |:-]+$", line):
                assert "" not in [c.strip() for c in line.split("|")[2:-1]]
        assert not re.search(r"^- *[;.]?$", text, flags=re.M)


def test_a_list_ends_with_a_blank_line():
    for options in ({"placeholder": True}, {"outlook": outlook()}):
        lines = article(results(), **options).splitlines()
        for line, after in zip(lines, lines[1:]):
            if line.startswith("- "):
                assert after == "" or after.startswith("- "), after


def test_the_files_are_checked_before_anything_is_written(tmp_path, capsys):
    raw = json.dumps(results()).encode()
    path, receipt = tmp_path / "results.json", tmp_path / "receipt.json"
    path.write_bytes(raw)
    out = tmp_path / "article.md"
    args = ["--results", str(path), "--receipt", str(receipt)]
    args += ["--outlook", str(tmp_path / "none"), "--out", str(out)]
    assert rp.main(args) == 1
    receipt.write_text(json.dumps({"results_sha256": "0" * 64}))
    assert rp.main(args) == 1
    assert not out.exists()
    good = {"results_sha256": hashlib.sha256(raw).hexdigest()}
    receipt.write_text(json.dumps(good))
    assert rp.main(args) == 0
    assert out.exists()
    out.unlink()
    assert rp.main([*args, "--final"]) == 1
    assert not out.exists()


def test_a_placeholder_file_is_refused(tmp_path):
    res = results()
    res["meta"].update(placeholder=True, status="pre-release template")
    path = tmp_path / "results.json"
    path.write_text(json.dumps(res))
    out = tmp_path / "article.md"
    args = ["--results", str(path), "--out", str(out)]
    assert rp.main(args) == 1
    assert rp.main([*args, "--placeholder"]) == 0


def test_the_committed_results_render_as_a_template(tmp_path):
    out = tmp_path / "article.md"
    assert rp.main(["--placeholder", "--out", str(out)]) == 0
    assert len(charts(out.read_text())) == 7


ENTRY = {
    "title": "The briefing",
    "tags": ["uk", "policy"],
    "filename": f"{rp.SLUG}.md",
}


def test_posts_json_changes_only_this_entry():
    before = '[\n  {\n    "title": "Other",\n    "tags": ["uk"],\n'
    before += '    "filename": "other.md"\n  }\n]\n'
    once = rp.write_entry(before, ENTRY)
    assert '"tags": ["uk", "policy"],' in once
    assert once.endswith(before[2:])
    again = rp.write_entry(once, {**ENTRY, "title": "Renamed"})
    assert [p["title"] for p in json.loads(again)] == ["Renamed", "Other"]


def test_a_provisional_run_marks_the_entry():
    res = results()
    res["meta"]["status"] = "provisional"
    post = rp.Post(res, receipt={"results_sha256": "f"})
    rp.render(TEMPLATE, post, "")
    entry = rp.posts_entry({"post": dict(ENTRY)}, post)
    assert "provisional" in entry["unfilled"]
