"""Render the app-v2 briefing from the dashboard's published results.

Every figure in the post comes from ``results.json`` (and ``outlook.json``);
none is typed by hand. Run from the repository root:

    uv run python post/render_post.py --app-v2 ../policyengine-app-v2

writes into that checkout:
  app/src/data/posts/articles/uk-scottish-budget-2027-28-briefing.md
  app/src/data/posts/posts.json       (this post's entry, added or updated)

What it reads:
  template.md   the article; tokens in double braces
  prose.md      the sentences people write; they may use the same tokens
  meta.json     the posts.json entry

A figure or sentence that is still to come renders as ``[[FILL: ...]]``,
which app-v2's post-placeholders test refuses. A withheld figure renders as
"withheld", never as 0 or a blank, and the chart's row label says so.

``--placeholder`` renders the template with every figure a marker. It reads
no figure from the results file. Without it, a placeholder file, or a file
whose SHA-256 is not its receipt's, is refused.

Council areas are below region level, so their section needs ``--councils``,
given once the council check is signed off.
"""

import argparse
import csv
import hashlib
import json
import re
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "dashboard/public/data"
SLUG = "uk-scottish-budget-2027-28-briefing"
ARTICLE = f"app/src/data/posts/articles/{SLUG}.md"
POSTS = "app/src/data/posts/posts.json"
# One package run of all the measures together. Its tables carry this id.
PACKAGE = "package"
ALL = "All measures together"
# The results table with the package's own cost, as rows of measure_id,
# year and value_bn. None until the pipeline publishes one; its decile
# cells would be decile_impact rows with the package's id.
PACKAGE_COST_TABLE: str | None = None
COUNCILS = ROOT / "dashboard/src/lib/scottishCouncils.json"
FORECAST = "OBR EFO October 2026"
SOURCE = "PolicyEngine UK microsimulation, Scottish Budget 2027-28 dashboard"
MINUS = "−"
BASES = {"ahc": "After housing costs", "bhc": "Before housing costs"}
COLOURS = ("primary", "tertiary", "quinary")
NUMBERS = "no one two three four five six seven eight nine ten".split()
# The rows of the placeholder post's tables, and of its example households.
SLOTS = ("m1", "m2")
EXAMPLES = (
    "single_25k",
    "single_45k",
    "single_60k",
    "single_100k",
    "couple_two_children_uc",
    "lone_parent_under_one",
    "pensioner_full_state_pension",
    "carer_part_time",
)


class RenderError(ValueError):
    pass


class Missing:
    """A figure the results do not hold yet."""

    def __init__(self, name):
        self.name = name


class Withheld:
    """A figure below the disclosure floor."""


class NotPublished:
    """An official figure its publisher does not give."""


WITHHELD = Withheld()
NOT_PUBLISHED = NotPublished()


def is_figure(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def fill(text) -> str:
    return f"[[FILL: {text}]]"


# ------------------------------------------------------------- formats


def rnd(x, places=0) -> Decimal:
    quantum = Decimal(1).scaleb(-places)
    out = Decimal(repr(float(x))).quantize(quantum, rounding=ROUND_HALF_UP)
    return out + 0 if out else Decimal(0).quantize(quantum)


def num(x, places=0) -> str:
    d = rnd(x, places)
    return (MINUS if d < 0 else "") + f"{abs(d):,.{places}f}"


def signed(x, places=0, unit="") -> str:
    d = rnd(x, places)
    sign = "+" if d > 0 else MINUS if d < 0 else ""
    return f"{sign}{unit}{abs(d):,.{places}f}"


def count(x) -> str:
    """A change in a number of children, to the nearest hundred."""
    if x and abs(x) < 50:
        return "under 50"
    return signed(rnd(x / 100) * 100)


FORMATS = {
    "gbp": lambda x: (MINUS if rnd(x) < 0 else "") + "£" + num(abs(x)),
    "sgbp": lambda x: signed(x, 0, "£"),
    "pct": lambda x: num(100 * x, 1) + "%",
    "count": count,
    "gini": lambda x: signed(x, 4),
}


def cell(value, style) -> str:
    """A table's cell: the figure, or the word that stands for it."""
    if isinstance(value, Missing):
        return fill(value.name)
    if value is WITHHELD:
        return "withheld"
    if value is NOT_PUBLISHED:
        return "not published"
    return FORMATS[style](value) if isinstance(style, str) else style(value)


def prose(value, style) -> str:
    """The same in a sentence."""
    return "a withheld amount" if value is WITHHELD else cell(value, style)


# ------------------------------------------------------------- figures


def _get(row, key, name):
    """``row``'s figure: withheld where the row says so, never None."""
    if row is None:
        raise RenderError(f"No row for {name}")
    if row.get("withheld"):
        return WITHHELD
    if not is_figure(row.get(key)):
        raise RenderError(f"{name} has no figure and no reason")
    return row[key]


class Post:
    """The figures the template uses, read from the published files."""

    def __init__(
        self,
        results,
        outlook=None,
        costings=(),
        receipt=None,
        placeholder=False,
        councils=False,
    ):
        self.results = results
        self.meta = results["meta"]
        self.placeholder = placeholder
        self.years = self.meta["years"]
        self.year = self.years[0]["year"]
        self.receipt = receipt or {}
        self.costings = list(costings)
        self.signed_councils = councils
        rows = results["measures"]
        self.baseline = [m for m in rows if m.get("in_baseline")]
        if placeholder:
            self.measures = [{"id": s} for s in SLOTS]
            self.unmodelled = [{"id": s} for s in ("u1", "u2")]
        else:
            own = [m for m in rows if not m.get("in_baseline")]
            self.measures = [m for m in own if m.get("budgetary_impact")]
            self.unmodelled = [m for m in own if not m.get("budgetary_impact")]
            if not self.measures:
                raise RenderError("No measure has figures")
        self.ids = [m["id"] for m in self.measures]
        outlook_meta = (outlook or {}).get("meta", {})
        usable = (
            bool(outlook)
            and not outlook_meta.get("placeholder", True)
            and (outlook_meta.get("forecast") or {}).get("vintage")
            == self.meta["forecast"]["vintage"]
        )
        self.outlook = outlook if usable else None

    # Which parts of the post there is something to show in

    def has(self, part) -> bool:
        if part == "draft":
            return self.placeholder
        if part == "councils":
            rows = self.placeholder or self.results.get("council_impact")
            return bool(rows) and (self.placeholder or self.signed_councils)
        if self.placeholder:
            return part != "one"
        if part == "one":
            return len(self.measures) == 1
        if part == "package":
            return self.package_cost_known and self.package_deciles_known
        if part == "outlook":
            return self.outlook is not None
        if part == "unmodelled":
            return bool(self.unmodelled)
        if part == "costings":
            return bool(self.results.get("official_costings"))
        tables = {
            "gini": "gini_change",
            "bands": "council_tax_bands",
            "curve": "income_tax_curve",
            "households": "households",
            "ruk": "scotland_vs_rest_of_uk",
            "poverty": "poverty",
            "winners": "winners_losers",
        }
        rows = self.results.get(tables[part]) or []
        if part in ("gini", "poverty"):
            rows = [r for r in rows if r.get("measure_id") == PACKAGE]
        return bool(rows)

    @property
    def package_cost_known(self) -> bool:
        return (
            self.placeholder
            or len(self.measures) == 1
            or bool(
                PACKAGE_COST_TABLE and self.results.get(PACKAGE_COST_TABLE)
            )
        )

    @property
    def package_deciles_known(self) -> bool:
        return (
            self.placeholder
            or len(self.measures) == 1
            or any(
                r["measure_id"] == PACKAGE
                for r in self.results.get("decile_impact", [])
            )
        )

    @property
    def columns(self) -> list:
        """The measures, and all together where that is a separate run."""
        return self.ids + ([PACKAGE] if len(self.ids) > 1 else [])

    def name(self, measure_id) -> str:
        if measure_id == PACKAGE:
            return ALL
        if self.placeholder:
            return fill(f"measures.{measure_id}.name")
        return self.measure(measure_id)["name"]

    def measure(self, measure_id) -> dict:
        for m in self.measures + self.unmodelled:
            if m["id"] == measure_id:
                return m
        raise RenderError(f"No measure {measure_id!r} in the results")

    def _row(self, table, **keys):
        found = [
            r
            for r in self.results.get(table, [])
            if all(r.get(k) == v for k, v in keys.items())
        ]
        if len(found) > 1:
            raise RenderError(f"{table} has {len(found)} rows for {keys}")
        return found[0] if found else None

    def _table(self, table, field, **keys):
        name = ".".join([table, *map(str, keys.values()), field])
        if self.placeholder:
            return Missing(name)
        return _get(self._row(table, **keys), field, name)

    # A measure's figures; the package's where the id is the package's

    def cost(self, measure_id, year):
        """£ million; a negative number is a cost."""
        year = int(year)
        if self.placeholder:
            return Missing(f"{measure_id}.{year}.value_bn")
        if measure_id == PACKAGE and len(self.ids) == 1:
            measure_id = self.ids[0]
        if measure_id == PACKAGE:
            if not self.package_cost_known:
                raise RenderError("The results have no package cost")
            row = self._row(PACKAGE_COST_TABLE, measure_id=PACKAGE, year=year)
        else:
            rows = self.measure(measure_id).get("budgetary_impact") or []
            row = next((r for r in rows if r["year"] == year), None)
        value = _get(row, "value_bn", f"{measure_id} {year} cost")
        return value if value is WITHHELD else 1000 * value

    def official(self, measure_id, year, field="official_value_bn"):
        year = int(year)
        if self.placeholder:
            return Missing(f"{measure_id}.{year}.{field}")
        row = self._row("official_costings", measure_id=measure_id, year=year)
        if row is None or row.get(field) is None:
            return NOT_PUBLISHED
        return 1000 * row[field]

    def official_sum(self, year):
        """Over the same measures; only where each one has a costing."""
        if self.placeholder:
            return Missing(f"official.{year}.sum")
        values = [self.official(m, year) for m in self.ids]
        return sum(values) if all(map(is_figure, values)) else NOT_PUBLISHED

    def decile(self, measure_id, year, decile, field="avg_change_gbp"):
        if measure_id == PACKAGE and len(self.ids) == 1:
            measure_id = self.ids[0]
        return self._table(
            "decile_impact",
            field,
            measure_id=measure_id,
            year=int(year),
            decile=int(decile),
        )

    # The package's tables

    def winners(self, year, field):
        year = int(year)
        if field != "little_change":
            return self._table(
                "winners_losers", field, measure_id=PACKAGE, year=year
            )
        gain, lose = (
            self.winners(year, k) for k in ("gain_share", "lose_share")
        )
        if is_figure(gain):
            return max(0.0, 1 - gain - lose)
        return (
            Missing(f"winners_losers.package.{year}.little_change")
            if (self.placeholder)
            else WITHHELD
        )

    def poverty(self, measure_id, basis, year, field):
        return self._table(
            "poverty",
            field,
            measure_id=measure_id,
            basis=basis,
            year=int(year),
        )

    def gini(self, basis, year):
        return self._table(
            "gini_change",
            "value",
            measure_id=PACKAGE,
            basis=basis,
            year=int(year),
        )

    def band(self, year, band):
        return self._table(
            "council_tax_bands",
            "avg_change_gbp",
            measure_id=PACKAGE,
            year=int(year),
            band=band,
        )

    def council(self, measure_id, year, name):
        """A council's own cells, added up for all measures as the map
        does: withheld where any part is."""
        if self.placeholder:
            return Missing(f"council_impact.{measure_id}.{name}")
        if measure_id != PACKAGE:
            return self._table(
                "council_impact",
                "avg_change_gbp",
                measure_id=measure_id,
                year=int(year),
                council_name=name,
            )
        parts = [self.council(m, year, name) for m in self.ids]
        return sum(parts) if all(map(is_figure, parts)) else WITHHELD

    def ruk(self, scenario, year, field):
        return self._table(
            "scotland_vs_rest_of_uk",
            field,
            scenario=scenario,
            year=int(year),
        )

    def curve(self, scenario, gross):
        """Income tax in Scotland less on the rest-of-UK schedule."""
        own = self._table("income_tax_curve", scenario, gross=gross)
        other = self._table("income_tax_curve", "rest_of_uk", gross=gross)
        return own - other if is_figure(own) else own

    def household(self, household_id, field):
        return self._table("households", field, id=household_id)

    def projected(self, table, year, **keys):
        if self.placeholder:
            return Missing(
                ".".join(["outlook", table, str(year), *keys.values()])
            )
        for row in self.outlook.get(table, []):
            if row["year"] == year and all(
                row.get(k) == v for k, v in keys.items()
            ):
                return _get(row, "value", f"outlook {table} {year} {keys}")
        raise RenderError(f"outlook.json has no {table} {year} {keys}")

    # How costs are written: one decimal where a figure is under £10m

    @property
    def cost_places(self) -> int:
        values = [
            self.cost(m, y["year"]) for m in self.ids for y in self.years
        ]
        small = [v for v in values if is_figure(v) and 0 < abs(v) < 10]
        return 1 if small else 0

    def cost_cell(self, value) -> str:
        return cell(value, lambda x: signed(x, self.cost_places))

    def cost_phrase(self, measure_id, year) -> str:
        value = self.cost(measure_id, year)
        if isinstance(value, Missing):
            return fill(f"{measure_id}: a cost or yield in {self.label(year)}")
        if value is WITHHELD:
            return f"a withheld amount in {self.label(year)}"
        amount = num(abs(value), self.cost_places)
        if not rnd(value, self.cost_places):
            words = (
                "no cost"
                if not value
                else "a cost or yield of under £0.1 million"
            )
            return f"{words} in {self.label(year)}"
        kind = "a cost" if value < 0 else "a yield"
        return f"{kind} of £{amount} million in {self.label(year)}"

    def label(self, year) -> str:
        year = int(year)
        return f"{year}-{(year + 1) % 100:02d}"

    def focus(self, measure_id) -> int:
        """The year a measure's paragraph leads with."""
        first = self.measure(measure_id).get("first_year")
        return max(self.year, first or self.year)


# -------------------------------------------------------------- blocks


def table(head, rows, left=1) -> str:
    def line(cells):
        return "| " + " | ".join(cells) + " |"

    align = ["-"] * left + ["-:"] * (len(head) - left)
    return "\n".join([line(head), line(align), *map(line, rows)])


def chart(post, number, title, subtitle, x, labels, series, value, **rest):
    """A ```chart block. ``value(key, label)`` is each bar's figure. A
    figure that is withheld or still to come has no bar: a withheld one is
    named in the row's label, and what is to come by a marker. A series
    withheld throughout is named in the subtitle instead of drawn."""
    places = rest["format"]["decimals"] + 2
    reads = rest.pop("reads")
    labels = list(labels)
    values = {s["key"]: [value(s["key"], v) for v in labels] for s in series}
    throughout = [
        s for s in series if all(v is WITHHELD for v in values[s["key"]])
    ]
    if throughout and len(throughout) < len(series):
        series = [s for s in series if s not in throughout]
        names = ", ".join(s["name"] for s in throughout)
        subtitle += f". Withheld throughout for {names}"
        if rest.get("select"):
            rest.pop("select")
            rest.update(choose(series))
    data, missing, hidden = [], False, {}
    for i, label in enumerate(labels):
        bars, out = {}, []
        for s in series:
            v = values[s["key"]][i]
            if is_figure(v):
                bars[s["key"]] = float(rnd(v, places))
            elif isinstance(v, Missing):
                missing = True
            else:
                out.append(s["name"])
        shown = str(label)
        if len(out) == len(series):
            shown += " (withheld)"
        elif out:
            shown += " (part withheld)"
            for name in out:
                hidden.setdefault(name, []).append(str(label))
        data.append({x: shown, **bars})
    for name, rows in hidden.items():
        subtitle += f". Withheld for {name}: {x} {', '.join(rows)}"
    if missing:
        subtitle += ". " + fill(f"data: {reads}")
    spec = {
        "type": "bar",
        "title": f"Figure {{{{fig#{number}}}}}: {title}",
        "subtitle": subtitle,
        "xKey": x,
        "series": series,
        "data": data,
        "source": SOURCE,
        **rest,
    }
    parts = []
    for key, v in spec.items():
        if key in ("series", "data"):
            inner = ",\n".join(
                "    " + json.dumps(i, ensure_ascii=False) for i in v
            )
            parts.append(f'  "{key}": [\n{inner}\n  ]')
        else:
            parts.append(f'  "{key}": {json.dumps(v, ensure_ascii=False)}')
    return "```chart\n{\n" + ",\n".join(parts) + "\n}\n```"


def by_measure(post, with_package) -> list:
    """A series for each measure, all together first where it is known."""
    ids = ([PACKAGE] if with_package and len(post.ids) > 1 else []) + post.ids
    return [
        {"key": m, "name": post.name(m), "color": COLOURS[i % len(COLOURS)]}
        for i, m in enumerate(ids)
    ]


def choose(series, label="Measure") -> dict:
    """The chart's drop-down, where there is a choice to make."""
    if len(series) < 2:
        return {"legend": False}
    return {"select": {"label": label, "default": series[0]["key"]}}


def asks(series) -> str:
    return ". Choose a measure" if len(series) > 1 else ""


GBP = {"decimals": 0, "prefix": "£", "signed": True, "separator": True}


def blocks(post) -> dict:
    """Each block of the template, made when the template asks for it."""
    years = [y["year"] for y in post.years]
    labels = [y["label"] for y in post.years]
    by_label = dict(zip(labels, years))
    first, first_label = years[0], labels[0]
    focus = post.year
    name = post.name

    def table_measures():
        rows = []
        for m in post.ids:
            what = (
                fill(f"measures.{m}.description and what_changes")
                if post.placeholder
                else post.measure(m)["description"].rstrip(".")
            )
            start = (
                fill(f"measures.{m}.first_year, or From April {first}")
                if post.placeholder
                else f"From April {post.focus(m)}"
            )
            rows.append([name(m), what, start])
        return table(["Measure", "What changes", "When"], rows, left=3)

    def table_baseline():
        rows = [
            [m["name"], m.get("origin_label") or fill("origin_label")]
            for m in post.baseline
        ]
        head = ["Decision", "Where it was decided"]
        return table(head, rows, left=2)

    def figure_cost():
        series = by_measure(post, post.package_cost_known)
        return chart(
            post,
            "cost",
            f"Cost to the Scottish budget, static, {labels[0]} to {labels[-1]}",
            "£ million a year; a negative number is a cost" + asks(series),
            "year",
            labels,
            series,
            lambda m, lab: post.cost(m, by_label[lab]),
            yLabel="£ million",
            format={
                "decimals": post.cost_places,
                "signed": True,
                "separator": True,
            },
            reads="measures.budgetary_impact.value_bn; package cost",
            **choose(series),
        )

    def table_cost():
        rows = [
            [name(m), *(post.cost_cell(post.cost(m, y)) for y in years)]
            for m in post.columns
            if m != PACKAGE or post.package_cost_known
        ]
        if post.has("costings"):
            rows.append(
                [
                    "Scottish Fiscal Commission, the same measures, static",
                    *(post.cost_cell(post.official_sum(y)) for y in years),
                ]
            )
        return table([" ", *labels], rows)

    def figure_deciles():
        series = by_measure(post, post.package_deciles_known)
        return chart(
            post,
            "deciles",
            "Change in household net income by Scottish income decile, "
            + first_label,
            "Percentage of net income" + asks(series),
            "decile",
            range(1, 11),
            series,
            lambda m, d: post.decile(m, first, d, "pct_change"),
            yLabel="Change in net income (%)",
            format={"decimals": 2, "suffix": "%", "signed": True},
            reads="decile_impact.pct_change; package deciles",
            **choose(series),
        )

    def table_deciles():
        ids = [
            m
            for m in post.columns
            if m != PACKAGE or post.package_deciles_known
        ]
        ends = {1: "1 (lowest)", 10: "10 (highest)"}
        rows = [
            [
                ends.get(d, str(d)),
                *(cell(post.decile(m, first, d), "sgbp") for m in ids),
            ]
            for d in range(1, 11)
        ]
        return table(["Income decile", *map(name, ids)], rows)

    def table_winners():
        keys = ("gain_share", "lose_share", "little_change")
        rows = [
            [lab, *(cell(post.winners(y, k), "pct") for k in keys)]
            for y, lab in zip(years, labels)
        ]
        return table(["Year", "Gain", "Lose", "Little change"], rows)

    def figure_poverty():
        def change(basis, lab):
            before, after = (
                post.poverty(PACKAGE, basis, by_label[lab], k)
                for k in ("baseline_rate", "reform_rate")
            )
            if not is_figure(before):
                return before
            return 100 * (after - before)

        return chart(
            post,
            "poverty",
            "Change in relative child poverty in Scotland, all measures "
            "together",
            "Percentage points",
            "year",
            labels,
            [
                {"key": "ahc", "name": BASES["ahc"], "color": "primary"},
                {"key": "bhc", "name": BASES["bhc"], "color": "quinary"},
            ],
            change,
            yLabel="Change in rate (percentage points)",
            format={"decimals": 1, "signed": True},
            valueLabels=False,
            reads="poverty, package rows",
        )

    def table_poverty():
        fields = {
            "baseline_rate": ("current law", "pct"),
            "reform_rate": ("with the measures", "pct"),
            "change_count": ("change in children", "count"),
        }
        head = [
            f"{BASES[b]}, {text}" for b in BASES for text, _ in fields.values()
        ]
        rows = [
            [
                lab,
                *(
                    cell(post.poverty(PACKAGE, b, y, f), style)
                    for b in BASES
                    for f, (_, style) in fields.items()
                ),
            ]
            for y, lab in zip(years, labels)
        ]
        return table(["Year", *head], rows)

    def figure_bands():
        series = [
            {"key": f"y{y}", "name": lab, "color": "primary"}
            for y, lab in zip(years, labels)
        ]
        return chart(
            post,
            "bands",
            "Change in household net income by council tax band, all "
            "measures together",
            "Average, £ a year per household. Choose a year",
            "band",
            "ABCDEFGH",
            series,
            lambda key, b: post.band(key[1:], b),
            yLabel="Average change (£ a year)",
            format=GBP,
            reads="council_tax_bands.avg_change_gbp",
            **choose(series, "Year"),
        )

    def figure_councils():
        names = [
            c["name"] for c in json.loads(COUNCILS.read_text())["councils"]
        ]
        series = by_measure(post, True)
        return chart(
            post,
            "councils",
            f"Change in household net income by council area, {first_label}",
            "Average, £ a year per household" + asks(series),
            "council",
            names,
            series,
            lambda m, c: post.council(m, first, c),
            yLabel="Average change (£ a year)",
            orientation="horizontal",
            format=GBP,
            reads="council_impact.avg_change_gbp",
            **choose(series),
        )

    def table_ruk():
        scenarios = {
            "current_law": "current law",
            "with_measures": "with the measures",
        }
        shares = {
            "share_paying_less": "Pay less",
            "share_paying_more": "Pay more",
        }
        head = [
            f"{text}, {s}"
            for s in scenarios.values()
            for text in shares.values()
        ]
        rows = [
            [
                lab,
                *(
                    cell(post.ruk(s, y, k), "pct")
                    for s in scenarios
                    for k in shares
                ),
            ]
            for y, lab in zip(years, labels)
        ]
        return table(["Year", *head], rows)

    def figure_curve():
        gross = {f"£{k}k": 1000 * k for k in range(20, 151, 10)}
        return chart(
            post,
            "curve",
            "Income tax in Scotland less income tax on the rest-of-UK "
            f"schedule, single adult, {first_label}",
            "£ a year, by gross earnings; above zero, more tax in Scotland",
            "gross",
            list(gross),
            [
                {
                    "key": "scotland_current_law",
                    "name": "Current law",
                    "color": "quinary",
                },
                {
                    "key": "scotland_with_measures",
                    "name": "With the measures",
                    "color": "primary",
                },
            ],
            lambda key, g: post.curve(key, gross[g]),
            yLabel="Difference in income tax (£ a year)",
            format=GBP,
            valueLabels=False,
            reads="income_tax_curve, each Scottish column less rest_of_uk",
        )

    def table_households():
        fields = {
            "baseline_net_income": ("Current law", "gbp"),
            "reform_net_income": ("With the measures", "gbp"),
            "change": ("Change", "sgbp"),
            "rest_of_uk_net_income": (
                "On the rest-of-UK income tax schedule",
                "gbp",
            ),
            "scotland_minus_rest_of_uk": (
                "With the measures, less rest-of-UK schedule",
                "sgbp",
            ),
        }
        if post.placeholder:
            examples = [(h, fill(f"households.{h}.label")) for h in EXAMPLES]
        else:
            examples = [
                (h["id"], h["label"]) for h in post.results["households"]
            ]
        rows = [
            [
                text,
                *(
                    cell(post.household(h, f), style)
                    for f, (_, style) in fields.items()
                ),
            ]
            for h, text in examples
        ]
        return table(["Household", *(t for t, _ in fields.values())], rows)

    def paragraphs_measures():
        out = []
        for m in post.ids:
            y = focus if post.placeholder else post.focus(m)
            lab = post.label(y)
            ends = [prose(post.decile(m, y, d), "sgbp") for d in (1, 10)]
            costs = [post.cost_phrase(m, y)]
            if y != years[-1]:
                costs.append(post.cost_phrase(m, years[-1]))
            text = [
                f"**{name(m)}.** {{{{prose:measure.{m}|what {m} changes, "
                "with its dates and a gov.scot link}}",
                f"We estimate {' and '.join(costs)}.",
                f"In {lab} it changes average net income by {ends[0]} a year "
                f"in the lowest income decile and by {ends[1]} in the "
                "highest.",
                poverty_sentence(m, y),
                f"{{{{prose?:note.{m}|a caveat for {m}, from its caveats "
                "and basis_note, or delete}}",
            ]
            out.append(" ".join(t for t in text if t))
        return "\n\n".join(out)

    def poverty_sentence(m, y):
        if not post.placeholder and not post._row(
            "poverty", measure_id=m, basis="ahc", year=y
        ):
            return ""
        before, after = (
            post.poverty(m, "ahc", y, k)
            for k in ("baseline_rate", "reform_rate")
        )
        if before is WITHHELD:
            return "Its effect on relative child poverty is withheld."
        shown = [cell(v, "pct") for v in (before, after)]
        if is_figure(before) and shown[0] == shown[1]:
            return (
                "Run on its own, it leaves relative child poverty after "
                f"housing costs at {shown[0]}, to one decimal place."
            )
        return (
            "Run on its own, it takes relative child poverty after housing "
            f"costs from {shown[0]} to {shown[1]}."
        )

    def table_official():
        rows = []
        for m in post.ids:
            kinds = {
                "PolicyEngine, static": lambda y, m=m: post.cost(m, y),
                "Commission, static": lambda y, m=m: post.official(m, y),
                "Commission, after behaviour": lambda y, m=m: post.official(
                    m, y, "official_post_behavioural_bn"
                ),
            }
            for text, value in kinds.items():
                rows.append(
                    [name(m), text, *(post.cost_cell(value(y)) for y in years)]
                )
        return table(["Measure", "Estimate", *labels], rows, left=2)

    def bullets_gaps():
        return "\n".join(
            f"- **{name(m)}.** {gap_reason(post, m, years)}" for m in post.ids
        )

    def figure_outlook():
        span = outlook_years(post)
        return chart(
            post,
            "outlook",
            "Relative child poverty in Scotland under current law",
            f"Share of children, {post.label(span[0])} to "
            f"{post.label(span[-1])}, before any measure in the Budget",
            "year",
            [post.label(y) for y in span],
            [
                {"key": "ahc", "name": BASES["ahc"], "color": "primary"},
                {"key": "bhc", "name": BASES["bhc"], "color": "quinary"},
            ],
            lambda b, lab: _times(
                post.projected(
                    "poverty",
                    int(lab[:4]),
                    measure=f"relative_{b}",
                    group="children",
                ),
                100,
            ),
            yLabel="Share of children (%)",
            format={"decimals": 1, "suffix": "%"},
            valueLabels=False,
            source=SOURCE + ", current-law outlook",
            reads="outlook.json poverty, children",
        )

    def table_outlook():
        rows = []
        for y in outlook_years(post):
            row = [post.label(y)]
            for b in ("bhc", "ahc"):
                row.append(
                    cell(post.projected("median_income", y, basis=b), "gbp")
                )
            for b in ("bhc", "ahc"):
                rate = post.projected(
                    "poverty", y, measure=f"relative_{b}", group="children"
                )
                row.append(cell(rate, "pct"))
            rows.append(row)
        head = [
            "Median income before housing costs (£ a year)",
            "Median income after housing costs (£ a year)",
            "Children in relative poverty before housing costs",
            "Children in relative poverty after housing costs",
        ]
        return table(["Year", *head], rows)

    def table_unmodelled():
        rows = []
        for m in post.unmodelled:
            i = m["id"]
            if post.placeholder:
                title = fill(f"measures.{i}.name")
                why = fill(f"measures.{i}.reason")
            else:
                title = m["name"]
                why = (m.get("reason") or "").rstrip(".") or (
                    f"{{{{prose:reason.{i}|why we don't model {i}}}}}"
                )
            rows.append([title, why, post.cost_cell(post.official(i, first))])
        head = [
            "Measure",
            "Why",
            f"Scottish Fiscal Commission, {first_label} (£ million)",
        ]
        return table(head, rows, left=2)

    return {
        f.__name__: f
        for f in (
            table_measures,
            table_baseline,
            figure_cost,
            table_cost,
            figure_deciles,
            table_deciles,
            table_winners,
            figure_poverty,
            table_poverty,
            figure_bands,
            figure_councils,
            table_ruk,
            figure_curve,
            table_households,
            paragraphs_measures,
            table_official,
            bullets_gaps,
            figure_outlook,
            table_outlook,
            table_unmodelled,
        )
    }


def _times(value, by):
    return by * value if is_figure(value) else value


def outlook_years(post) -> list:
    if post.placeholder:
        return list(range(2024, 2032))
    return [y["year"] for y in post.outlook["meta"]["years"]]


def gap_reason(post, measure_id, years) -> str:
    """Why ours differs: the costings file's reasons, or that no gap is
    over a tenth. ``gap.<id>`` in prose.md replaces them."""
    ask = f"{{{{prose?:gap.{measure_id}|}}}}"
    if post.placeholder:
        return fill(
            f"{measure_id} reason, from the costings file's reason column"
        )
    reasons = {}
    for row in post.costings:
        text = (row.get("reason") or "").strip().rstrip(".")
        if row.get("measure_id") == measure_id and text:
            reasons.setdefault(text, []).append(int(row["year"]))
    if f"gap.{measure_id}" in post.prose:
        return ask
    if len(reasons) == 1:
        return f"{next(iter(reasons))}."
    if reasons:
        return " ".join(
            f"{', '.join(map(post.label, ys))}: {text}."
            for text, ys in reasons.items()
        )
    pairs = [
        (post.cost(measure_id, y), post.official(measure_id, y)) for y in years
    ]
    both = [(a, b) for a, b in pairs if is_figure(a) and is_figure(b)]
    if not both:
        return "There is no figure to compare in any year."
    if all(abs(a - b) <= 0.1 * abs(b) for a, b in both):
        return "Our estimate is within 10% of the Commission's in each year compared."
    return fill(
        f"why our {measure_id} differs, in the costings file's reason column"
    )


# ------------------------------------------------------------- template

SECTION = re.compile(r"<!-- if:(!?)(\w+) -->\n(.*?)<!-- end -->\n", re.S)
BLOCK = re.compile(r"\{\{block:(\w+)\}\}")
PROSE = re.compile(r"\{\{prose(\??):([\w.]+)\|([^}]*)\}\}")
TOKEN = re.compile(r"\{\{(\w+)((?::[\w.]+)*)\}\}")
DEFINED = re.compile(r"\{\{(fig|tab)#(\w+)\}\}")
REFERRED = re.compile(r"\{\{(fig|tab):(\w+)\}\}")


def read_prose(text) -> dict:
    """prose.md's slots: a ``## slot`` heading and the text under it."""
    out = {}
    for part in re.split(r"^## ", text, flags=re.M)[1:]:
        slot, _, body = part.partition("\n")
        body = re.sub(r"<!--.*?-->", "", body, flags=re.S).strip()
        if body:
            out[slot.strip()] = " ".join(body.split("\n"))
    return out


def inline(post, name, args):
    """A figure in a sentence: {{name:arg:arg}}."""
    a = [x for x in args.split(":") if x]
    places = post.cost_places
    figures = {
        "cost": lambda m, y: prose(
            post.cost(m, y), lambda x: f"£{num(abs(x), places)} million"
        ),
        "cost_phrase": post.cost_phrase,
        "official": lambda m, y: prose(
            post.official(m, y), lambda x: f"£{num(abs(x), places)} million"
        ),
        "decile": lambda m, y, d: prose(post.decile(m, y, d), "sgbp"),
        "winners": lambda y, k: cell(post.winners(y, k), "pct"),
        "poverty": lambda m, b, y, k: cell(
            post.poverty(m, b, y, k), "count" if k == "change_count" else "pct"
        ),
        "gini": lambda b, y: prose(post.gini(b, y), "gini"),
        "band": lambda y, b: prose(post.band(y, b), "sgbp"),
        "ruk": lambda s, y, k: cell(post.ruk(s, y, k), "pct"),
        "household": lambda h, k: cell(
            post.household(h, k),
            "sgbp" if k in ("change", "scotland_minus_rest_of_uk") else "gbp",
        ),
        "measure": post.name,
        "count": lambda: _count(post),
        "label": lambda: _engine_label(post),
        "sha": lambda: (
            post.receipt["results_sha256"][:12]
            if not post.placeholder
            else fill("receipt.json results_sha256")
        ),
    }
    if name not in figures:
        raise RenderError(f"Unknown token {{{{{name}{args}}}}}")
    try:
        return figures[name](*a)
    except TypeError as error:
        raise RenderError(f"{{{{{name}{args}}}}}: {error}") from error


def _engine_label(post) -> str:
    if "engine_label" not in post.meta:
        raise RenderError("The results have no meta.engine_label")
    return post.meta["engine_label"]


def _count(post) -> str:
    if post.placeholder:
        return fill("count of measures with figures")
    n = len(post.measures)
    word = NUMBERS[n] if n < len(NUMBERS) else str(n)
    return f"{word} measure" + ("" if n == 1 else "s")


def render(template, post, prose_text="") -> str:
    post.prose = {} if post.placeholder else read_prose(prose_text)
    made = blocks(post)

    def section(m):
        return m[3] if post.has(m[2]) != bool(m[1]) else ""

    def block(m):
        if m[1] not in made:
            raise RenderError(f"Unknown block {m[1]}")
        return made[m[1]]()

    def written(m):
        optional, slot, hint = m[1], m[2], m[3]
        if slot in post.prose:
            return sentence(post, slot)
        if optional and not post.placeholder:
            return ""
        return fill(hint) if hint else ""

    out = SECTION.sub(section, template)
    out = BLOCK.sub(block, out)
    out = PROSE.sub(written, out)
    out = TOKEN.sub(
        lambda m: (
            m[0] if m[1] in ("fig", "tab") else str(inline(post, m[1], m[2]))
        ),
        out,
    )
    numbers = {"fig": {}, "tab": {}}
    for kind, key in DEFINED.findall(out):
        numbers[kind].setdefault(key, len(numbers[kind]) + 1)

    def number(m):
        if m[2] not in numbers[m[1]]:
            raise RenderError(f"No {m[1]} {m[2]!r} in the post to refer to")
        return str(numbers[m[1]][m[2]])

    out = REFERRED.sub(number, DEFINED.sub(number, out))
    if "{{" in out:
        raise RenderError("Token left in: " + out[out.index("{{") :][:60])
    # What an empty optional sentence leaves behind, outside chart blocks
    parts = re.split(r"(```chart\n.*?\n```)", out, flags=re.S)
    for i in range(0, len(parts), 2):
        text = re.sub(r"^- [;.]?\n", "", parts[i], flags=re.M)
        text = re.sub(r"(?<=\S)[ \t]+$", "", text, flags=re.M)
        parts[i] = re.sub(r"\n{3,}", "\n\n", text)
    out = "".join(parts)
    return out.strip() + "\n"


def sentence(post, slot) -> str:
    """A written sentence. A withheld figure in it is an error: the
    sentence has to be reworded, not patched."""

    def token(m):
        if m[1] in ("fig", "tab"):
            return m[0]
        text = str(inline(post, m[1], m[2]))
        if "withheld" in text:
            raise RenderError(f"prose.md, {slot}: {m[0]} is withheld")
        return text

    return TOKEN.sub(token, post.prose[slot])


# ------------------------------------------------------------ the files


def load(args) -> Post:
    raw = args.results.read_bytes()
    results = json.loads(raw)
    meta = results["meta"]
    if args.placeholder:
        return Post(results, placeholder=True)
    if meta.get("placeholder") or "template" in meta.get("status", ""):
        raise RenderError(
            f"{args.results} holds placeholder figures: run with "
            "--placeholder to render the template"
        )
    if not args.receipt.exists():
        raise RenderError(f"No receipt at {args.receipt}")
    receipt = json.loads(args.receipt.read_text())
    sha = hashlib.sha256(raw).hexdigest()
    if receipt.get("results_sha256") != sha:
        raise RenderError(
            f"{args.results} is not the file {args.receipt} describes"
        )
    if meta["forecast"]["vintage"] != FORECAST:
        raise RenderError(
            f"The runs are on {meta['forecast']['vintage']}; the template "
            f"names {FORECAST}"
        )
    outlook = (
        json.loads(args.outlook.read_text()) if args.outlook.exists() else None
    )
    costings = []
    if args.costings.exists():
        with open(args.costings, newline="", encoding="utf-8-sig") as handle:
            costings = list(csv.DictReader(handle))
    return Post(results, outlook, costings, receipt, councils=args.councils)


def posts_entry(meta, post) -> dict:
    entry = dict(meta["post"])
    text = post.prose.get("description")
    entry["description"] = (
        sentence(post, "description")
        if text
        else fill("one or two sentences with the headline results")
    )
    if not entry.get("unfilled"):
        entry.pop("unfilled", None)
    if not post.placeholder and post.meta["status"] != "published":
        entry["unfilled"] = fill(
            f"the results are {post.meta['status']}; render the final file"
        )
    return entry


def write_entry(text, entry) -> str:
    """posts.json with this post's entry, its other lines untouched."""
    body = json.dumps(entry, indent=2, ensure_ascii=False)
    # Short lists on one line, as posts.json has them
    body = re.sub(
        r"\[\s*((?:\"[^\"]*\",?\s*)+)\]",
        lambda m: "[" + ", ".join(re.findall(r"\"[^\"]*\"", m[1])) + "]",
        body,
    )
    body = "\n".join("  " + line for line in body.splitlines())
    own = re.compile(
        r"  \{\n(?:(?!  \{\n).)*?\"filename\": \"%s\.md\".*?\n  \}" % SLUG,
        re.S,
    )
    if own.search(text):
        out = own.sub(lambda m: body, text, count=1)
    elif text.startswith("[\n"):
        out = "[\n" + body + ",\n" + text[2:]
    else:
        raise RenderError("posts.json does not start as a list")
    json.loads(out)
    return out


def report(post) -> None:
    """What the author still has to read, on standard error."""

    def say(text):
        print(text, file=sys.stderr)

    if post.placeholder:
        return
    for m in post.measures:
        for text in [*m.get("caveats", []), m.get("basis_note")]:
            if text:
                say(f"read, {m['id']}: {text}")
    if len(post.ids) > 1 and not post.package_cost_known:
        say("no package cost in the results: its rows are left out")
    if len(post.ids) > 1 and not post.package_deciles_known:
        say("no package deciles in the results: its rows are left out")
    if not post.has("outlook"):
        say("no outlook on this forecast: its section is left out")
    if not post.has("councils"):
        say("council areas are left out (--councils, once signed off)")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--results", type=Path, default=DATA / "results.json")
    parser.add_argument("--receipt", type=Path, default=DATA / "receipt.json")
    parser.add_argument("--outlook", type=Path, default=DATA / "outlook.json")
    parser.add_argument(
        "--costings",
        type=Path,
        default=ROOT / "data_inputs/official/sfc_costings_2027_28.csv",
    )
    parser.add_argument(
        "--placeholder",
        action="store_true",
        help="render the template, with no figure from the results",
    )
    parser.add_argument(
        "--councils",
        action="store_true",
        help="include council areas, once the council check is signed off",
    )
    parser.add_argument(
        "--final",
        action="store_true",
        help="fail if anything is still to fill, or the results are not final",
    )
    parser.add_argument("--app-v2", type=Path, help="checkout to write into")
    parser.add_argument("--out", type=Path, help="write only the article")
    args = parser.parse_args(argv)
    try:
        post = load(args)
        article = render(
            (HERE / "template.md").read_text(),
            post,
            (HERE / "prose.md").read_text(),
        )
        entry = posts_entry(json.loads((HERE / "meta.json").read_text()), post)
        if args.app_v2:
            posts = args.app_v2 / POSTS
            updated = write_entry(posts.read_text(), entry)
    except RenderError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    report(post)
    left = re.findall(r"\[\[FILL: ([^\]]*)\]\]", article + json.dumps(entry))
    print(f"{len(left)} markers left")
    if args.final and (left or post.meta["status"] != "published"):
        for text in left:
            print(f"  {text}")
        print(f"results status: {post.meta['status']}", file=sys.stderr)
        return 1
    if args.out:
        args.out.write_text(article)
        print(args.out)
    if args.app_v2:
        (args.app_v2 / ARTICLE).write_text(article)
        posts.write_text(updated)
        print(f"wrote {ARTICLE} and {POSTS} in {args.app_v2}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
