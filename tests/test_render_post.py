"""The briefing's renderer (post/render_post.py), on synthetic results.

Every figure here is made up for the test: none comes from a model run.
"""

import copy
import hashlib
import importlib.util
import json
import re
import shutil
import subprocess
from pathlib import Path

import pytest
from test_combine import _package, day, fake_calculate  # noqa: F401

from scottish_budget import pipeline
from scottish_budget.years import POLICY_YEARS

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
BASELINE = "b" * 64
RECEIPT = {"results_sha256": "f" * 64, "forecast_fingerprint": BASELINE}


RATES = {
    "all": (0.16, 0.155),
    "children": (0.2, 0.19),
    "working_age": (0.5, 0.6),
    "pensioners": (0.5, 0.6),
}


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
            "policyengine": "1.0",
            "policyengine_uk": "2.0",
            "dataset": "the build",
            "dataset_sha256": "d" * 64,
            "forecast": {"vintage": rp.FORECAST},
            "disclosure_floor": 3,
            "headline_floor": 3,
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
                "group": g,
                "basis": b,
                "baseline_rate": RATES[g][0],
                "reform_rate": RATES[g][1],
                "change_count": -1234 if i == "package" else None,
            }
            for i in both
            for y in YEARS
            for g in ("all", "children", "working_age", "pensioners")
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
                "year": 2027,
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
                "basis": "static",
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
            "status": "pre-measures outlook",
            "price_base": "2027-28",
            "forecast": {"vintage": rp.FORECAST, "fingerprint": BASELINE},
            "engine": {"policyengine": "1.0", "policyengine_uk": "2.0"},
            "dataset": "the build",
            "dataset_sha256": "d" * 64,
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
                "group": g,
                "value": 0.22 if g == "children" else 0.18,
            }
            for y in years
            for g in ("all", "children", "working_age", "pensioners")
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


def provisional(res):
    """The same as a G2 file."""
    for m in [res["meta"], *res["measures"]]:
        if m["status"] == "published":
            m["status"] = "provisional"
    return res


def article(res, prose="", **options):
    options.setdefault("receipt", RECEIPT)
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
    poverty = chart(text, "Change in relative poverty")["data"]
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
    assert other == {"council": "Moray", "a": 7.0, "b": 7.0, "sum": 14.0}


def test_the_council_sum_is_named_as_one():
    """No run covers the measures together by council."""
    text = article(results(), councils=True)
    councils = chart(text, "council area")
    assert [s["name"] for s in councils["series"]] == [
        "Measure a",
        "Measure b",
        rp.SUM_NAME,
    ]
    assert councils["select"]["default"] == "a"
    assert "it leaves out how they interact" in text
    alone = article(results(("a",)), councils=True)
    assert [s["key"] for s in chart(alone, "council area")["series"]] == ["a"]
    assert "The sum adds up" not in alone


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
        "| Measure held | The data lack it | not available |"
    )
    assert "Measure held" not in text[: text.index("Measures outside")]
    assert row(text, "Measure old") == "| Measure old | UK Budget 2025 |"


def test_a_measure_not_run_yet_is_listed():
    res = results()
    res["measures"][1].update(
        status="pending", reason="Not run yet.", budgetary_impact=None
    )
    text = article(res)
    assert row(text, "Measure b") == (
        "| Measure b | Not run yet | −51 (static), 2027-28 |"
    )


def test_figures_and_tables_number_in_order_whatever_is_left_out():
    for options in ({}, {"outlook": outlook(), "councils": True}):
        text = article(results(), **options)
        figures = [int(n) for n in re.findall(r"\"Figure (\d+):", text)]
        tables = [int(n) for n in re.findall(r"\*\*Table (\d+):", text)]
        assert figures == list(range(1, len(figures) + 1))
        assert tables == list(range(1, len(tables) + 1))


@pytest.mark.parametrize(
    "path, value",
    [
        (("forecast", "vintage"), "another"),
        (("forecast", "fingerprint"), "0" * 64),
        (("engine", "policyengine"), "1.1"),
        (("engine", "policyengine_uk"), "2.1"),
        (("dataset",), "another build"),
        (("dataset_sha256",), "0" * 64),
        (("placeholder",), True),
        (("status",), "synthetic"),
    ],
)
def test_an_outlook_on_another_baseline_is_left_out(path, value):
    other = outlook()
    meta = other["meta"]
    for key in path[:-1]:
        meta = meta[key]
    meta[path[-1]] = value
    assert "outlook under current law" not in article(results(), outlook=other)


def test_an_outlook_needs_the_receipts_fingerprint():
    assert "outlook under current law" in article(results(), outlook=outlook())
    receipt = {"results_sha256": "f" * 64}
    text = article(results(), outlook=outlook(), receipt=receipt)
    assert "outlook under current law" not in text


def official_rows(text, name):
    part = text[text.index("Commission costings by measure") :]
    return [
        line
        for line in part.splitlines()
        if line.startswith(f"| Measure {name} |")
    ]


@pytest.mark.parametrize(
    "basis",
    ["behavioural", "post-behavioural", "Post-behavioural; one figure"],
)
def test_a_costing_after_behaviour_is_never_in_the_static_row(basis):
    res = results()
    for r in res["official_costings"]:
        if r["measure_id"] == "a":
            r.update(official_value_bn=-0.4, basis=basis)
    text = article(res)
    ours, after = official_rows(text, "a")
    assert "| PolicyEngine, static | −50 |" in ours
    assert "| Commission, after behaviour | −400 |" in after
    # Measure b's costing is static, so there is no static total of the two
    assert "the same measures, static" not in text
    assert "| Commission, static | −51 |" in official_rows(text, "b")[1]


def test_the_figure_beside_a_static_costing_is_shown_where_published():
    res = results(("a",))
    for r in res["official_costings"]:
        r["official_post_behavioural_bn"] = -0.045
    rows = official_rows(article(res), "a")
    assert "| Commission, static | −51 |" in rows[1]
    assert "| Commission, after behaviour | −45 |" in rows[2]
    assert len(official_rows(article(results(("a",))), "a")) == 2


@pytest.mark.parametrize("basis", ["", None, "unclear", "mixed static"])
def test_a_costing_without_a_stated_basis_is_an_error(basis):
    res = results()
    res["official_costings"][0]["basis"] = basis
    with pytest.raises(rp.RenderError, match="basis"):
        article(res)


def test_a_small_gap_names_the_figure_compared():
    assert "within 10% of the Commission's static costing" in (
        article(results())
    )
    res = results()
    for r in res["official_costings"]:
        r["basis"] = "behavioural"
    assert "within 10% of the Commission's figure after behaviour" in (
        article(res)
    )


def test_the_years_come_from_the_results():
    res = results()
    res["meta"]["years"] = res["meta"]["years"][:2]
    for m in res["measures"]:
        m["budgetary_impact"] = (m["budgetary_impact"] or [])[:2] or None
    text = article(res)
    assert "from 2027-28 to 2028-29, in cash terms" in text
    assert "2031-32" not in text and "2029-30" not in text


def test_a_baseline_row_without_an_origin_still_renders():
    res = results()
    for m in res["measures"]:
        m.pop("origin_label", None)
    text = article(res)
    assert row(text, "Measure old") == "| Measure old |"
    assert "[[FILL: origin" not in text
    res["measures"] = [m for m in res["measures"] if not m["in_baseline"]]
    text = article(res)
    assert "We score these measures against current law." in text
    assert "- **Baseline.** Current law.\n" in text


def table_under(text, caption):
    """The body rows of the table with that caption."""
    part = text[text.index(caption) :].split("\n\n")[1]
    return part.splitlines()[2:]


def test_poverty_is_reported_for_all_people_and_for_children():
    text = article(results(("a",)), outlook=outlook())
    top = text[: text.index("These figures cover")]
    for people, before, after in (
        ("people", "16.0%", "15.5%"),
        ("children", "20.0%", "19.0%"),
    ):
        assert (
            f"The share of {people} in relative poverty after housing costs "
            f"goes from {before} under current law to {after} with the "
            "measures in 2027-28."
        ) in top
        assert (
            f"it takes the share of {people} in relative poverty after "
            f"housing costs from {before} to {after} in 2027-28."
        ) in text
    bars = chart(text, "Change in relative poverty")
    assert [s["name"] for s in bars["series"]] == ["All people", "Children"]
    assert bars["data"][0] == {
        "year": "2027-28",
        "all": -0.5,
        "children": -1.0,
    }
    everyone = table_under(text, ": People in relative poverty")
    assert everyone[0].startswith("| 2027-28 | 16.0% | 15.5% | −1,200 |")
    children = table_under(text, ": Children in relative poverty")
    assert children[0].startswith("| 2027-28 | 20.0% | 19.0% | −1,200 |")
    ahead = chart(text, "under current law")["data"][0]
    assert ahead == {"year": "2024-25", "all": 18.0, "children": 22.0}
    assert table_under(text, "poverty in Scotland under current law**")[0] == (
        "| 2024-25 | 18.0% | 18.0% | 22.0% | 22.0% |"
    )
    # The other groups' figures stay on the dashboard
    assert "60.0%" not in text and "Working" not in text


def test_results_with_child_poverty_only_still_render():
    res = results(("a",))
    res["poverty"] = [r for r in res["poverty"] if r["group"] == "children"]
    text = article(res)
    assert "The share of children in relative poverty" in text
    assert "share of people in relative poverty" not in text
    assert ": People in relative poverty" not in text
    bars = chart(text, "Change in relative poverty")
    assert [s["key"] for s in bars["series"]] == ["children"]
    res["poverty"] = []
    text = article(res)
    assert "### Relative poverty" not in text
    assert "Change in relative poverty" not in text


def test_one_group_can_be_withheld_and_the_other_shown():
    res = results(("a",))
    hide(res, "poverty", measure_id="package", group="children", year=2027)
    hide(res, "poverty", measure_id="a", group="children", year=2027)
    text = article(res)
    assert "The share of people in relative poverty after" in text
    assert (
        "The shares of children in relative poverty are withheld for" in text
    )
    assert "effect on the share of children in relative poverty is" in text
    bars = chart(text, "Change in relative poverty")
    assert bars["data"][0] == {"year": "2027-28 (part withheld)", "all": -0.5}
    assert "Withheld for Children: year 2027-28" in bars["subtitle"]


def test_a_withheld_headline_says_so():
    res = results(("a",))
    hide(res, "winners_losers", year=2027)
    hide(res, "decile_impact", decile=10, year=2027)
    hide(res, "poverty", measure_id="package", year=2027)
    hide(res, "scotland_vs_rest_of_uk", year=2027, scenario="current_law")
    text = article(res)
    top = text[: text.index("These figures cover")]
    assert top.count("withheld for 2027-28.") == 5
    assert "withheld of people" not in text and "to withheld" not in top


def test_the_direction_of_a_small_change_in_children_is_kept():
    assert rp.count(40) == "up by under 50"
    assert rp.count(-40) == "down by under 50"
    assert rp.count(0) == "0"
    assert rp.count(-1234) == "−1,200"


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


def reason(measure_id, year, text, cause="basis"):
    return {
        **{"measure_id": measure_id, "year": str(year)},
        **{"reason": text, "cause": cause},
    }


def gap(text, name="a"):
    part = text[text.index("Why each differs") :]
    return next(
        line
        for line in part.splitlines()
        if line.startswith(f"- **Measure {name}.** ")
    ).removeprefix(f"- **Measure {name}.** ")


def apart(res, measure_id="a", years=YEARS, value=-0.4):
    """Official costings far from ours in those years."""
    for r in res["official_costings"]:
        if r["measure_id"] == measure_id and r["year"] in years:
            r["official_value_bn"] = value
    return res


def test_a_reason_for_every_year_needs_no_year():
    costings = [reason("a", y, "One reason.") for y in YEARS]
    text = article(apart(results()), costings=costings)
    assert gap(text) == "One reason."
    assert gap(text, "b") == (
        "Our estimate is within 10% of the Commission's static costing in "
        "each year compared."
    )


def test_a_reason_for_one_year_does_not_speak_for_another():
    """The case in the review of #48: an explanation for 2027-28 only."""
    res = apart(results(), years=[2027, 2028])
    text = article(res, costings=[reason("a", 2027, "Behaviour.")])
    assert gap(text) == (
        "In 2027-28: Behaviour. Our estimate is within 10% of the "
        "Commission's static costing in 2029-30, 2030-31 and 2031-32. "
        "[[FILL: why our a differs in 2028-29, with a cause, in the costings "
        "file]]"
    )


def test_each_reason_keeps_its_years():
    costings = [
        reason("a", 2027, "First."),
        reason("a", 2028, "Second."),
        reason("a", 2029, "First."),
        reason("a", 2030, "Second."),
        reason("a", 2031, "Second."),
    ]
    assert gap(article(apart(results()), costings=costings)) == (
        "In 2027-28 and 2029-30: First. In 2028-29, 2030-31 and 2031-32: "
        "Second."
    )


def test_a_reason_without_a_cause_is_still_a_gap():
    """reconcile asks for both."""
    costings = [reason("a", y, "One reason.", cause="") for y in YEARS]
    assert gap(article(apart(results()), costings=costings)).startswith(
        "[[FILL: why our a differs in 2027-28, 2028-29"
    )


def test_a_written_reason_does_not_hide_a_year_without_one():
    res = apart(results(), years=[2027, 2028])
    text = article(
        res,
        "## gap.a\n\nThe measure differs.\n",
        costings=[reason("a", 2027, "Behaviour.")],
    )
    assert gap(text).startswith("The measure differs. [[FILL: why our a")
    assert "Behaviour." not in gap(text)


def test_a_costing_of_zero_needs_a_reason_too():
    res = apart(results(), years=[2027], value=0.0)
    assert "[[FILL: why our a differs in 2027-28" in gap(article(res))


def test_a_withheld_year_has_nothing_to_compare():
    res = results()
    figure = res["measures"][0]["budgetary_impact"][1]
    figure.update(value_bn=None, survey_households=None, withheld=FLOOR)
    text = gap(article(res))
    assert "Ours is withheld for 2028-29." in text
    assert "[[FILL" not in text


def test_every_gap_g3_flags_is_a_marker():
    """The post and ``scottish-budget reconcile`` apply one rule."""
    from scottish_budget.reconcile import unreasoned

    res = apart(results(), years=[2028, 2031])
    post = rp.Post(res, costings=[reason("a", 2028, "Why.")], receipt=RECEIPT)
    flagged = unreasoned(list(rp.gap_rows(post).values()))
    assert [(r["measure_id"], r["year"]) for r in flagged] == [("a", 2031)]
    text = rp.render(TEMPLATE, post, "")
    assert "[[FILL: why our a differs in 2031-32," in text
    assert text.count("[[FILL: why our") == 1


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


@pytest.fixture
def files(tmp_path, monkeypatch):
    """Results, their receipt and their costings file, and the arguments
    that name them."""

    def write(res, costings=None, **receipt):
        raw = json.dumps(res).encode()
        (tmp_path / "results.json").write_bytes(raw)
        made = {
            "results_sha256": hashlib.sha256(raw).hexdigest(),
            "forecast_fingerprint": BASELINE,
            "official_costings": {"path": "costings.csv", "sha256": None},
        }
        if costings is not None:
            data = costings.encode()
            (tmp_path / "costings.csv").write_bytes(data)
            made["official_costings"]["sha256"] = hashlib.sha256(
                data
            ).hexdigest()
        (tmp_path / "receipt.json").write_text(json.dumps({**made, **receipt}))

    monkeypatch.setattr(rp, "ROOT", tmp_path)
    write.out = tmp_path / "article.md"
    write.folder = tmp_path
    write.args = [
        *("--results", str(tmp_path / "results.json")),
        *("--receipt", str(tmp_path / "receipt.json")),
        *("--outlook", str(tmp_path / "none")),
        *("--out", str(write.out)),
    ]
    return write


CSV = "measure_id,year,reason\na,2027,The first reason.\n"


def test_the_files_are_checked_before_anything_is_written(files):
    files(results(), CSV)
    (files.folder / "receipt.json").unlink()
    assert rp.main(files.args) == 1
    files(results(), CSV, results_sha256="0" * 64)
    assert rp.main(files.args) == 1
    assert not files.out.exists()
    files(results(), CSV)
    assert rp.main(files.args) == 0
    assert files.out.exists()
    files.out.unlink()
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()


def test_the_reasons_are_those_of_the_receipts_costings(files, capsys):
    files(results(), CSV)
    assert rp.main(files.args) == 0
    assert "The first reason." in files.out.read_text()
    files.out.unlink()
    (files.folder / "costings.csv").write_text(CSV.replace("first", "stale"))
    assert rp.main(files.args) == 1
    assert "not the costings file" in capsys.readouterr().err
    (files.folder / "costings.csv").unlink()
    assert rp.main(files.args) == 1
    files(results())
    assert rp.main(files.args) == 1, "costings the receipt does not name"
    assert not files.out.exists()
    res = results()
    res["official_costings"] = []
    files(res)
    assert rp.main(files.args) == 0


def slots(text):
    ids = re.findall(r"\{\{prose\??:([\w.]+)\|", TEMPLATE)
    ids += ["description", "measure.a", "measure.b"]
    return "".join(f"## {s}\n\n{text}\n\n" for s in ids)


@pytest.fixture
def written(files, monkeypatch):
    """A post with every sentence written: ``written(text)`` for ``cost``."""

    def write(text="A sentence."):
        folder = files.folder / "post"
        folder.mkdir(exist_ok=True)
        (folder / "template.md").write_text(TEMPLATE)
        (folder / "prose.md").write_text(
            slots("A sentence.") + f"## cost\n\n{text}\n"
        )
        meta = json.loads((ROOT / "post/meta.json").read_text())
        meta["post"].pop("unfilled")
        (folder / "meta.json").write_text(json.dumps(meta))
        monkeypatch.setattr(rp, "HERE", folder)

    return write


def test_final_passes_once_everything_is_written(files, written):
    files(results(), CSV)
    written()
    assert rp.main([*files.args, "--final"]) == 0
    files(provisional(results()), CSV)
    assert rp.main([*files.args, "--final"]) == 1


@pytest.mark.parametrize(
    "marker",
    [
        "[[FILL: see [the page](https://example.com)]]",
        "[[FILL: not closed",
        "[[ fill: lower case]]",
        "FILL: replace this text after reconciliation",
        "[FILL: one bracket lost]",
        "[CHECK: confirm this sentence before publication]",
        "**[Pending the model run]**",
        "[TODO]",
        "[TBC: the date]",
        "[[a marker that lost its word]]",
    ],
)
def test_final_finds_every_form_of_marker(files, written, marker):
    files(results(), CSV)
    written(marker)
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()
    app = host(files.folder, check=False)
    args = [*files.args[:-2], "--app-v2", str(app)]
    assert rp.main([*args, "--final"]) == 1
    assert rp.main(args) == 1, "an ordinary write needs the host's check"
    assert not (app / rp.ARTICLE).exists()
    assert (app / rp.POSTS).read_text() == OTHER_POST


@pytest.mark.parametrize(
    "text",
    [
        "See [[1]](https://example.com).",
        "[Pending bills](/us) and a [CHECK](https://example.com) link.",
        "We fill the gap, and backfill: nothing.",
    ],
)
def test_ordinary_text_is_no_marker(text):
    assert rp.find_markers(text) == []


def test_gaps_are_found_as_app_v2_finds_them():
    good = article(results(), slots("A sentence."), outlook=outlook())
    assert rp.find_gaps(good) == []
    assert rp.find_gaps(good.replace("| −50 |", "|  |", 1))
    bar = '"decile": "2", "a": 0.1'
    assert bar in good
    lost = good.replace(bar, '"decile": "2"', 1)
    assert [g[-13:] for g in rp.find_gaps(lost)] == ["no value at 2"]
    named = good.replace(bar, '"decile": "2 (withheld)"', 1)
    assert rp.find_gaps(named) == []


def test_final_needs_the_cover_in_the_checkout(files, written, capsys):
    files(results(), CSV)
    written()
    app = host(files.folder, check=False)
    args = [*files.args[:-2], "--app-v2", str(app), "--final"]
    assert rp.main(args) == 1
    assert "no cover image" in capsys.readouterr().err
    add_cover(app)
    assert rp.main(args) == 0
    assert "[[" not in (app / rp.ARTICLE).read_text()


OTHER_POST = '[\n  {\n    "filename": "x.md"\n  }\n]\n'


def add_cover(app):
    path = app / rp.COVERS / rp.SLUG / "cover.webp"
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(b"")


def host(folder, check):
    app = folder / "app-v2"
    for path in (rp.ARTICLE, rp.POSTS, rp.HOST_CHECK):
        (app / path).parent.mkdir(parents=True, exist_ok=True)
    (app / rp.POSTS).write_text(OTHER_POST)
    if check:
        (app / rp.HOST_CHECK).write_text("")
    return app


@pytest.mark.parametrize("mode", [["--placeholder"], []])
def test_a_draft_is_written_only_where_the_host_refuses_markers(
    files, mode, capsys
):
    files(results(), CSV)
    app = host(files.folder, check=False)
    args = [*files.args[:-2], *mode, "--app-v2", str(app)]
    assert rp.main(args) == 1
    assert "not ready to publish" in capsys.readouterr().err
    assert not (app / rp.ARTICLE).exists()
    assert (app / rp.POSTS).read_text() == OTHER_POST
    host(files.folder, check=True)
    assert rp.main(args) == 0
    assert "[[FILL: " in (app / rp.ARTICLE).read_text()


def test_a_finished_post_needs_no_host_check(files, written):
    files(results(), CSV)
    written()
    app = host(files.folder, check=False)
    add_cover(app)
    assert rp.main([*files.args[:-2], "--app-v2", str(app)]) == 0
    assert "[[" not in (app / rp.ARTICLE).read_text()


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
    text = out.read_text()
    shown = [c["title"].split(": ")[1][:20] for c in charts(text)]
    assert shown == ["Cost to the Scottish", "Change in household "]
    assert "relative poverty" not in text
    everything = [x for part in rp.PARTS for x in ("--with", part)]
    assert rp.main(["--placeholder", "--out", str(out), *everything]) == 0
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
    post = rp.Post(provisional(results()), receipt=RECEIPT)
    rp.render(TEMPLATE, post, "")
    entry = rp.posts_entry({"post": dict(ENTRY)}, post)
    assert "provisional" in entry["unfilled"]


# ---------------------------------------------- the review of 7869efc


UNSIGNED = "Awaiting sign-off after reconciliation."


def unsigned(res, name="b"):
    """The file the final combine writes for a measure not signed off: the
    row keeps its status and has no figure in any table."""
    for m in res["measures"]:
        if m["id"] == name:
            m.update(
                status="provisional", reason=UNSIGNED, budgetary_impact=None
            )
    for table, rows in res.items():
        if table not in ("meta", "measures", "official_costings"):
            res[table] = [r for r in rows if r.get("measure_id") != name]
    return res


def test_a_measure_awaiting_sign_off_is_a_marker(files, written):
    """It is one we model, so it is not listed with those we don't."""
    files(unsigned(results()), CSV)
    written()
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()
    text = article(unsigned(results()))
    outside = text[text.index("Measures outside our estimates\n") :]
    assert "Measure b" not in outside and "Measure held" in outside
    assert (
        "[[FILL: Measure b has no figures yet. Awaiting sign-off"
        in (text[: text.index("## The combined effect")])
    )
    assert "what the one measure for households" in text


def test_the_statuses_we_model_are_the_dashboards():
    source = ROOT / "dashboard/src/components/policies/policyStatus.js"
    line = re.search(
        r"MODELLED_STATUSES = new Set\(\[(.*?)\]\)", source.read_text()
    )
    assert set(re.findall(r'"([\w-]+)"', line[1])) == set(rp.MODELLED)


@pytest.mark.parametrize(
    "status", ["provisional", "placeholder", "pending", "ledger", "unknown"]
)
def test_figures_with_a_status_that_contradicts_them_stop_the_render(status):
    res = results()
    res["measures"][1]["status"] = status
    with pytest.raises(rp.RenderError, match="Measure b has figures"):
        article(res)


def test_a_provisional_file_has_provisional_measures():
    assert "has no figures" not in article(provisional(results()))


@pytest.mark.parametrize(
    "text",
    [
        "Measure a costs £12.3 million in 2027-28.",
        "It costs £ 12 a week.",
        "It costs 12m.",
        "It costs 12 million pounds.",
        "It costs twelve million.",
        "Poverty falls to 17.4%.",
        "Poverty falls by 0.4 percentage points.",
        "Poverty falls by 0.4 points.",
        "Poverty falls by 4 per cent.",
        "It lifts 10,000 children out of poverty.",
        "A cost of {{cost:a:2027}}, or £50m.",
    ],
)
def test_a_typed_figure_stops_the_render(files, written, text):
    files(results(), CSV)
    written(text)
    assert rp.main(files.args) == 1
    assert not files.out.exists()


@pytest.mark.parametrize(
    "text",
    [
        "TBC",
        "The cost is TBD.",
        "TODO: check the cost",
        "A cost of £XXm.",
        "A cost of £Xm.",
        "It rises to {{given:£XX}} a week.",
        "tbc",
        "A cost of £X million.",
        "A fall of XX%.",
        "[TBD]",
    ],
)
def test_a_note_to_self_stops_the_render(files, written, text):
    files(results(), CSV)
    written(text)
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()
    assert rp.main(files.args) == 1, "not in a draft either: no host finds it"
    assert not files.out.exists()


def test_a_note_to_self_in_the_costings_file_stops_the_render():
    res = apart(results())
    costings = [reason("a", y, "TBC") for y in YEARS]
    with pytest.raises(rp.RenderError, match="TBC"):
        article(res, costings=costings)


@pytest.mark.parametrize(
    "text",
    [
        "On 3 December 2026, for 2027-28 to 2031-32, Bands E to H change.",
        "See [the document](https://example.com/2,000-homes/50%25?x=£5m).",
        "It covers 16- and 17-year-olds and 32 councils (section 5.2).",
        "We estimate {{cost_phrase:a:2027}}, as Figure {{fig:cost}} shows.",
    ],
)
def test_ordinary_sentences_pass(files, written, text):
    files(results(), CSV)
    written(text)
    assert rp.main([*files.args, "--final"]) == 0


def test_a_figure_from_a_document_is_marked_as_given(files, written, capsys):
    """What the Budget sets, with its source: shown as written, and listed
    so that someone checks it."""
    files(results(), CSV)
    written("The payment rises to {{given:£40 a week}} in April 2027.")
    assert rp.main([*files.args, "--final"]) == 0
    assert "rises to £40 a week in April 2027." in files.out.read_text()
    assert "check against its source, cost: £40 a week" in (
        capsys.readouterr().err
    )


def test_the_committed_sentences_state_the_baselines_assumptions():
    """As METHOD does: a change to either constant has to change these."""
    from scottish_budget.forecast import (
        CAP_MITIGATION_TAKE_UP,
        UNDER_ONE_SHARE_OF_2027,
    )

    slots = ("cap_mitigation", "under_one_premium")
    written = rp.read_prose((ROOT / "post/prose.md").read_text())
    prose = "".join(f"## {s}\n\n{written[s]}\n\n" for s in slots)
    text = article(results(), prose)
    bullets = [x for x in text.splitlines() if x.startswith("- assume")]
    assert len(bullets) == 2 and all(x.endswith(";") for x in bullets)
    cap, premium = bullets
    assert f"makes up {CAP_MITIGATION_TAKE_UP:.0%} of each" in cap
    assert "[£5.4 million councils spent](" in cap
    assert UNDER_ONE_SHARE_OF_2027 == 0.5 and "half of 2027-28" in premium


def test_a_provisional_article_says_so_itself(files, written, capsys):
    """Without its posts.json entry, as --out writes it."""
    files(provisional(results()), CSV)
    written()
    assert rp.main(files.args) == 0
    markers = rp.find_markers(files.out.read_text())
    assert len(markers) == 1 and "provisional" in markers[0]
    assert "the results are provisional" in capsys.readouterr().err
    files.out.unlink()
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()


def test_out_says_what_is_not_ready(files, written, capsys):
    files(results(), CSV)
    assert rp.main(files.args) == 0
    assert "not ready to publish" in capsys.readouterr().err
    written()
    assert rp.main(files.args) == 0
    assert "not ready" not in capsys.readouterr().err


# Ties, and what the dashboard writes for each (Math.round and toFixed on
# the same floating-point numbers, worked out with Node)
POUNDS = [(-12.5, "−£12"), (12.5, "+£13"), (-0.5, "£0"), (0.5, "+£1")]
SHARES = [(0.1745, "17.4%"), (0.0185, "1.8%"), (0.0005, "0.1%")]
GINIS = [(-0.00035, "−0.0003"), (0.00045, "+0.0004"), (-0.00005, "−0.0001")]


@pytest.mark.parametrize("value, shown", POUNDS)
def test_pounds_round_as_the_dashboard_does(value, shown):
    res = results(("a",))
    for r in res["decile_impact"]:
        if r["decile"] == 1:
            r["avg_change_gbp"] = value
    assert row(article(res), "1 (lowest)") == f"| 1 (lowest) | {shown} |"


@pytest.mark.parametrize("value, shown", SHARES)
def test_shares_round_as_the_dashboard_does(value, shown):
    res = results(("a",))
    for r in res["winners_losers"]:
        r["gain_share"] = value
    assert f"| 2027-28 | {shown} |" in article(res)


@pytest.mark.parametrize("value, shown", GINIS)
def test_the_gini_rounds_as_the_dashboard_does(value, shown):
    res = results(("a",))
    for r in res["gini_change"]:
        r["value"] = value
    assert f"changes by {shown} before housing costs" in article(res)


def test_costs_round_as_the_dashboard_does():
    res = results(("a",))
    res["measures"][0] = measure("a", -0.0125)
    text = article(res)
    assert "We estimate a cost of £12 million in 2027-28" in text
    assert row(text, "Measure a", "by measure, static").count("−12") == 5
    res["measures"][0] = measure("a", 0.0125)
    assert "a yield of £13 million in 2027-28" in article(res)


@pytest.mark.parametrize("value", [-12.5, 12.5, -0.5, 37.5, 12.34, -0.004])
def test_a_bars_label_is_its_tables_figure(value):
    """app-v2 labels a bar with toFixed (formatChartValue)."""
    res = results(("a",))
    res["measures"][0] = measure("a", value / 1000 if abs(value) > 10 else -1)
    for r in res["council_tax_bands"]:
        r["avg_change_gbp"] = value
    text = article(res)
    bar = chart(text, "council tax band")["data"][0]["y2027"]
    assert rp.to_fixed(bar, 0) == rp.nearest(value)
    if abs(value) > 10:
        bar = chart(text, "Cost to the Scottish")["data"][0]["a"]
        assert rp.to_fixed(bar, 0) == rp.nearest(value)


@pytest.mark.skipif(not shutil.which("node"), reason="needs Node")
def test_the_rounding_is_the_dashboards_own_code(tmp_path):
    """The dashboard's formatters, run on every tie there is to a few
    places, against the post's."""
    utils = ROOT / "dashboard/src"
    for name, path in {
        "format": "utils/format.js",
        "money": "components/finances/moneyFormat.js",
    }.items():
        (tmp_path / f"{name}.mjs").write_text((utils / path).read_text())
    gini = (utils / "components/living/giniData.js").read_text()
    assert "Math.abs(value).toFixed(decimals)" in gini
    grid = {
        "pounds": [i / 2 for i in range(-401, 402)],
        "shares": [i / 10_000 for i in range(0, 10_001)],
        "ginis": [i / 100_000 for i in range(-300, 301)],
        "costs": [i / 10_000 for i in range(-9_994, 9_995, 7)]
        + [i / 10_000 for i in range(-995, 996, 5)],
    }
    script = tmp_path / "run.mjs"
    script.write_text(
        'import * as f from "./format.mjs";\n'
        'import * as m from "./money.mjs";\n'
        f"const g = {json.dumps(grid)};\n"
        "const gini = (v) => Math.abs(v).toFixed(4);\n"
        "console.log(JSON.stringify({\n"
        "  pounds: g.pounds.map(f.formatChangeGbp),\n"
        "  shares: g.shares.map(f.formatShare),\n"
        "  ginis: g.ginis.map(gini),\n"
        "  costs: g.costs.map((v) => Math.round(m.shownBn(v) * 1000)),\n"
        "}));\n"
    )
    made = subprocess.run(
        ["node", str(script)], capture_output=True, text=True, check=True
    )
    theirs = json.loads(made.stdout)
    ours = {
        "pounds": [rp.FORMATS["sgbp"](v) for v in grid["pounds"]],
        "shares": [rp.FORMATS["pct"](v) for v in grid["shares"]],
        "ginis": [
            rp.FORMATS["gini"](v).lstrip("+" + rp.MINUS) for v in grid["ginis"]
        ],
        "costs": [int(rp.nearest(1000 * v)) for v in grid["costs"]],
    }
    for name, values in ours.items():
        wrong = [
            (v, a, b)
            for v, a, b in zip(grid[name], values, theirs[name])
            if a != b
        ]
        assert not wrong, f"{name}: {wrong[:5]}"


def test_choose_a_measure_goes_with_its_drop_down():
    res = results()
    for figure in res["measures"][0]["budgetary_impact"]:
        figure.update(value_bn=None, survey_households=None, withheld=FLOOR)
    hide(res, "decile_impact", measure_id="a")
    text = article(res)
    for title in ("Cost to the Scottish budget", "income decile"):
        made = chart(text, title)
        assert "select" not in made
        assert "Choose" not in made["subtitle"]
    both = chart(article(results()), "Cost to the Scottish budget")
    assert both["subtitle"].endswith(". Choose a measure")


def test_the_floor_is_the_results_own():
    assert "rests on fewer than three survey households" in article(results())
    res = results()
    res["meta"].update(disclosure_floor=10, headline_floor=10)
    assert "rests on fewer than ten survey households" in article(res)
    res["meta"].update(headline_floor=3)
    with pytest.raises(rp.RenderError, match="floors"):
        article(res)


def test_the_withholding_rule_is_stated_as_the_pipeline_applies_it():
    text = " ".join(article(results()).split())
    assert "other figures where subtraction would give it back" not in text
    assert "Where the parts of one run add up to a total" in text


def test_an_official_figure_we_do_not_have_stops_a_sentence():
    res = results()
    res["official_costings"] = [
        r for r in res["official_costings"] if r["measure_id"] != "a"
    ]
    for token in ("official", "official_phrase"):
        with pytest.raises(rp.RenderError, match="not available"):
            article(res, f"## cost\n\nIt costs {{{{{token}:a:2027}}}}.\n")


@pytest.mark.parametrize("marker", [True, False])
def test_an_unfilled_note_is_never_ready(files, written, marker):
    files(results(), CSV)
    written()
    path = files.folder / "post/meta.json"
    meta = json.loads(path.read_text())
    note = "confirm the authors"
    meta["post"]["unfilled"] = rp.fill(note) if marker else note
    path.write_text(json.dumps(meta))
    assert rp.main([*files.args, "--final"]) == 1
    assert not files.out.exists()
    app = host(files.folder, check=True)
    add_cover(app)
    assert rp.main([*files.args[:-2], "--app-v2", str(app)]) == 0
    entry = (app / rp.POSTS).read_text()
    assert rp.find_markers(entry), "app-v2's check finds it too"


def test_other_posts_are_never_replaced():
    """Entries joined on one line, as a formatter may leave them."""
    others = [{"filename": "a.md"}, {"filename": "b.md"}]
    own = {"filename": f"{rp.SLUG}.md"}
    text = (
        "[\n  "
        + ", ".join(
            json.dumps(e, indent=2).replace("\n", "\n  ")
            for e in [*others, own]
        )
        + "\n]\n"
    )
    assert json.loads(text) == [*others, own]
    try:
        out = rp.write_entry(text, ENTRY)
    except rp.RenderError:
        return
    assert json.loads(out) == [*others, ENTRY]


def test_a_yield_is_never_written_as_a_cost():
    res = results()
    res["measures"][0] = measure("a", 0.05)
    for r in res["official_costings"]:
        if r["measure_id"] == "a":
            r["official_value_bn"] = 0.051
    for token in ("cost", "official"):
        with pytest.raises(rp.RenderError, match="yield"):
            article(res, f"## cost\n\nIt costs {{{{{token}:a:2027}}}}.\n")
    text = article(
        res,
        "## cost\n\nWe estimate {{cost_phrase:a:2027}}; the Commission's "
        "figure is {{official_phrase:a:2027}}.\n",
    )
    assert (
        "We estimate a yield of £50 million in 2027-28; the Commission's "
        "figure is a yield of £51 million in 2027-28 (static)."
    ) in text


def test_the_commissions_figures_have_their_own_decimal_places():
    res = results()
    for r in res["official_costings"]:
        if r["measure_id"] == "a":
            r["official_value_bn"] = -0.0004
    text = article(res, costings=[reason("a", y, "Why.") for y in YEARS])
    rows = official_rows(text, "a")
    assert "| PolicyEngine, static | −50 |" in rows[0]
    assert "| Commission, static | −0.4 |" in rows[1]
    assert "| −51.4 |" in row(text, "Scottish Fiscal Commission, the same")


def test_the_gini_is_a_coefficient():
    text = article(results())
    assert "The Gini coefficient of" in text and "Gini index" not in text


@pytest.mark.parametrize("table", ["households", "income_tax_curve"])
def test_a_years_figures_are_read_by_year(table):
    res = results()
    for r in res[table]:
        r["year"] = 2028
    with pytest.raises(rp.RenderError, match="No row"):
        article(res)


def test_the_curve_is_the_policy_years():
    res = results()
    res["income_tax_curve"] += [
        {**r, "year": 2028, "rest_of_uk": 0.0}
        for r in copy.deepcopy(res["income_tax_curve"])
    ]
    bars = chart(article(res), "rest-of-UK schedule")["data"]
    assert bars[0]["scotland_current_law"] == 30.0


def test_the_rest_of_uk_column_says_the_measures_are_in():
    head = row(article(results()), "Household", "Net income of example")
    assert (
        "| With the measures, on the rest-of-UK income tax schedule |" in head
    )


def test_an_unmodelled_measures_costing_is_its_first_years():
    res = results()
    held = next(m for m in res["measures"] if m["id"] == "held")
    held["first_year"] = 2028
    res["official_costings"].append(
        {
            "measure_id": "held",
            "year": 2028,
            "official_value_bn": 0.016,
            "basis": "static",
        }
    )
    assert row(article(res), "Measure held") == (
        "| Measure held | The data lack it | +16 (static), 2028-29 |"
    )


def test_the_wording_names_the_fiscal_year():
    res = results()
    res["measures"][1]["first_year"] = 2028
    hide(res, "poverty", measure_id="b", group="children", year=2028)
    text = article(res)
    assert row(text, "Measure b", "The measures we model").endswith(
        "| From 2028-29 |"
    )
    assert "From April" not in text
    assert "relative poverty is withheld for 2028-29." in text
    assert "from 16.0% to 15.5% in 2028-29." in text


def test_the_councils_message_fits_the_case(files, capsys):
    res = results()
    res["council_impact"] = []
    files(res, CSV)
    assert rp.main([*files.args, "--councils"]) == 0
    said = capsys.readouterr().err
    assert "no council rows" in said and "--councils" not in said
    files(results(), CSV)
    assert rp.main(files.args) == 0
    assert "--with councils shows it" in capsys.readouterr().err


# --------------------------------------------- what the post leaves out


def test_a_section_left_out_leaves_no_trace():
    out = article(
        results(),
        outlook=outlook(),
        councils=True,
        leave_out=("poverty", "bands", "councils", "curve", "outlook"),
    )
    assert len(charts(out)) == 2
    for word in ("relative poverty", "council tax band", "Council areas"):
        assert word not in out
    assert "- give no poverty figures, as too many" in out
    assert "[pre-measures forecast](" in out
    numbers = [int(n) for n in re.findall(r"\*\*Table (\d+):", out)]
    assert numbers == list(range(1, len(numbers) + 1))
    full = article(results(), outlook=outlook(), councils=True)
    assert "give no poverty figures" not in full
    assert "pre-measures forecast" not in full


def test_a_section_meta_does_not_know_is_an_error():
    with pytest.raises(rp.RenderError, match="leaves out"):
        article(results(), leave_out=("povety",))


def test_with_brings_a_section_back(files):
    files(results(), CSV)
    assert rp.main(files.args) == 0
    assert "### Relative poverty" not in files.out.read_text()
    assert rp.main([*files.args, "--with", "poverty"]) == 0
    text = files.out.read_text()
    assert "### Relative poverty" in text and "Council areas" not in text
    assert rp.main([*files.args, "--councils"]) == 0
    assert "### Council areas" in files.out.read_text()


def companions(*live):
    return [
        {"file": f, "about": a, "measures": m, "live": f in live}
        for f, a, m in (
            ("post-a", "measure a", ["a"]),
            ("post-c", "measure c", ["c"]),
        )
    ]


def test_only_live_companions_are_linked_each_once():
    none = article(results(), companions=companions())
    assert "post-a" not in none and "other posts" not in none
    both = companions("post-a", "post-c")
    both[0]["measures"] = ["b", "a"]
    text = article(results(), companions=both)
    assert (
        "Our other posts on the Budget cover "
        f"[measure c]({rp.RESEARCH}post-c)."
    ) in text
    assert text.count(f"{rp.RESEARCH}post-a") == 1
    paragraph = next(
        x for x in text.splitlines() if x.startswith("**Measure a.**")
    )
    assert paragraph.endswith(
        f" See [our post on measure a]({rp.RESEARCH}post-a)."
    )
    assert "  " not in paragraph
    draft = article(results(), placeholder=True, companions=companions())
    assert "live: measure a; measure c]]" in draft


def test_a_live_companion_has_to_be_in_the_checkout(files, written, capsys):
    files(results(), CSV)
    written()
    path = files.folder / "post/meta.json"
    meta = json.loads(path.read_text())
    meta["companions"] = companions("post-a")
    path.write_text(json.dumps(meta))
    app = host(files.folder, check=True)
    add_cover(app)
    args = [*files.args[:-2], "--app-v2", str(app), "--final"]
    assert rp.main(args) == 1
    assert "not in the checkout: post-a" in capsys.readouterr().err
    post = app / rp.ARTICLES / "post-a.md"
    post.write_text("A draft: [[FILL: a figure]]")
    assert rp.main(args) == 1
    assert "still has markers: post-a" in capsys.readouterr().err
    post.write_text("A post.")
    assert rp.main(args) == 0


def test_the_committed_companions_are_complete():
    meta = json.loads((ROOT / "post/meta.json").read_text())
    for c in meta["companions"]:
        assert set(c) == {"file", "about", "measures", "live"}
        assert c["file"].startswith("uk-scottish-budget-2027-28-")


def test_the_landlords_note_goes_with_the_landlord():
    assert "The landlord's rental profit" not in article(results())
    res = results()
    res["households"][0]["id"] = "landlord_45k"
    assert "The landlord's rental profit is after" in article(res)


def test_the_baseline_says_what_it_assumes():
    """METHOD: thresholds with CPI; about 3.7% on each council tax bill."""
    text = article(results())
    assert "income tax thresholds rise with CPI inflation" in text
    assert "Council tax bills rise by about 3.7% in 2027-28" in text


def test_the_committed_caveats_follow_their_measures():
    prose = (ROOT / "post/prose.md").read_text()
    ids = ("young_parent_top_up", "lbtt_ads_increase")
    res = results(ids)
    text = rp.render(TEMPLATE, rp.Post(res, receipt=RECEIPT), prose)
    part = text[text.index("## Measure by measure") :]
    assert "it rests on very few survey households" in part
    assert "modelled revenue is below Revenue Scotland's" in part
    assert "Scottish property income rests on few" not in part


def combined(day, tmp_path, ids, provisional):  # noqa: F811
    """What combine writes from stub partials, with every table the post
    reads, and its receipt."""
    package = _package(ids)
    shown = {"n_records": 900, "survey_households": "30+"}
    package["poverty"] = [
        {
            **{"measure_id": "package", "year": y, "group": g},
            **{"basis": b, "baseline_rate": 0.2, "reform_rate": 0.19},
            **{"change_count": -5000, **shown},
        }
        for y in POLICY_YEARS
        for g in ("all", "children", "working_age", "pensioners")
        for b in ("ahc", "bhc")
    ]
    package["council_tax_bands"] = [
        {
            **{"measure_id": "package", "year": y, "band": b},
            **{"avg_change_gbp": 3.0, **shown},
        }
        for y in POLICY_YEARS
        for b in "ABCDEFGH"
    ]
    package["scotland_vs_rest_of_uk"] = [
        {
            **{"year": y, "scenario": s, "share_paying_less": 0.55},
            **{"share_paying_more": 0.4, **shown},
        }
        for y in POLICY_YEARS
        for s in ("current_law", "with_measures")
    ]
    (day / "package.json").write_text(json.dumps(package))
    costings = tmp_path / "costings.csv"
    costings.write_text(
        "measure_id,year,official_value_bn,official_source,basis,reason,"
        "cause\n"
        "starter_basic_thresholds,2027,-0.4,SFC,behavioural,Behaviour.,basis\n"
        "scp_increase,2027,-0.1,SFC,static,,\n"
    )
    return pipeline.combine(
        provisional=provisional,
        out_dir=day,
        calculate=fake_calculate,
        curve=lambda year, reforms: [
            {
                "id": "single_earner",
                "rows": [
                    {
                        **{"gross": g, "rest_of_uk": 1.0},
                        **{"scotland_current_law": 2.0},
                        **{"scotland_with_measures": 3.0},
                    }
                    for g in range(0, 151_000, 1000)
                ],
            }
        ],
        official=costings,
    )


def test_what_combine_writes_renders(day, tmp_path, monkeypatch):  # noqa: F811
    """From stub partials through combine: the fields are the pipeline's
    own, so a rename there fails here."""
    ids = ["starter_basic_thresholds", "scp_increase"]
    res, receipt = combined(day, tmp_path, ids, provisional=True)
    # combine names a file outside the repository by its name only
    monkeypatch.setattr(rp, "ROOT", tmp_path)
    reasons = rp.read_costings(res, receipt)
    text = article(res, receipt=receipt, costings=reasons)
    behaviour = [
        line
        for line in text.splitlines()
        if line.startswith("|") and "Commission, after behaviour" in line
    ]
    assert len(behaviour) == 1 and "| −400 |" in behaviour[0]
    assert sum("| Commission, static |" in x for x in text.splitlines()) == 1
    assert "Behaviour." in text
    first, last = POLICY_YEARS[0], POLICY_YEARS[-1]
    assert (
        f"from {first}-{(first + 1) % 100} to {last}-{(last + 1) % 100}"
    ) in text
    made = outlook()
    made["meta"].update(
        forecast={
            "vintage": res["meta"]["forecast"]["vintage"],
            "fingerprint": receipt["forecast_fingerprint"],
        },
        engine={
            "policyengine": res["meta"]["policyengine"],
            "policyengine_uk": res["meta"]["policyengine_uk"],
        },
        dataset=res["meta"]["dataset"],
        dataset_sha256=res["meta"]["dataset_sha256"],
    )
    assert rp.outlook_problem(made, res, receipt) is None


def test_what_the_final_combine_writes_for_an_unsigned_measure(
    day,  # noqa: F811
    tmp_path,
):
    res, receipt = combined(
        day, tmp_path, ["starter_basic_thresholds"], provisional=False
    )
    scp = next(m for m in res["measures"] if m["id"] == "scp_increase")
    assert scp["status"] == "provisional" and scp["reason"] == UNSIGNED
    text = article(res, receipt=receipt)
    outside = text[text.index("Measures outside our estimates\n") :]
    assert f"| {scp['name']} |" not in outside
    assert f"[[FILL: {scp['name']} has no figures yet." in text
