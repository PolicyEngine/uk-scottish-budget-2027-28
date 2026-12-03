"""Render the app-v2 briefing from the dashboard's published results.

Every figure of ours comes from ``results.json`` (and ``outlook.json``):
the render stops on one typed in ``prose.md``. Run from the repository root:

    uv run python post/render_post.py --app-v2 ../policyengine-app-v2

writes into that checkout:
  app/src/data/posts/articles/uk-scottish-budget-2027-28-briefing.md
  app/src/data/posts/posts.json       (this post's entry, added or updated)

What it reads:
  template.md   the article; tokens in double braces
  prose.md      the sentences people write; they may use the same tokens,
                and ``{{given:...}}`` for a figure a document states
  meta.json     the posts.json entry, the sections to leave out (``--with``
                brings one back) and the companion posts to link once live

A figure or sentence that is still to come renders as ``[[FILL: ...]]``,
which app-v2's post-placeholders test refuses. A withheld figure renders as
"withheld", never as 0 or a blank, and the chart's row label says so.

``--placeholder`` renders the template with every figure a marker. It reads
no figure from the results file. Without it, a placeholder file, or a file
whose SHA-256 is not its receipt's, is refused, and so is a costings file
other than the one the receipt names.

An article that still holds a marker, or whose results are not final (it
then holds one that says so), is written into an app-v2 checkout only if that
checkout has the test that refuses one (``HOST_CHECK``). A plain note to self
("TBC") stops the render, as that test does not find it.

Council areas are below region level, so their section needs ``--councils``,
given once the council check is signed off.
"""

import argparse
import csv
import hashlib
import io
import json
import math
import re
import sys
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
DATA = ROOT / "dashboard/public/data"
SLUG = "uk-scottish-budget-2027-28-briefing"
ARTICLE = f"app/src/data/posts/articles/{SLUG}.md"
POSTS = "app/src/data/posts/posts.json"
# app-v2's own check that no post holds a marker.
ARTICLES = "app/src/data/posts/articles"
RESEARCH = "https://www.policyengine.org/uk/research/"
HOST_CHECK = "website/src/__tests__/content/post-placeholders.test.ts"
COVERS = "app/public/assets/posts"
# What app-v2's check refuses, kept the same here (website/src/__tests__/
# helpers/postPlaceholders.ts): a marker, found by its opener as a hint may
# hold a Markdown link, or by its word where an edit broke the brackets; and
# a note to self in another format, but not a link's text. JavaScript's \b
# is ASCII, so the edges are spelled out.
MARKERS = (
    re.compile(
        r"\[\[\s*FILL(?![A-Za-z0-9_])[^\]\n]*\]{0,2}"
        r"|(?<![A-Za-z0-9_])FILL\s*:[^\]\n]*\]{0,2}",
        re.I,
    ),
    re.compile(
        r"\[(?:TBC|TODO|CHECK|PENDING|Pending)(?![A-Za-z0-9_])[^\]\n]*\]"
        r"(?!\()"
    ),
)
# Notes to self that no marker rule finds: TBC, TODO, £XXm.
NOTE = re.compile(
    r"(?<![A-Za-z0-9])(?i:TBC|TBD|TODO|FIXME)(?![A-Za-z0-9])"
    r"|£\s?[Xx?_]"
    r"|(?<![A-Za-z0-9])(?:X{2,}(?:m|bn|k)?(?![A-Za-z0-9])|X+\s?%)"
)
# A figure typed in a sentence: an amount, a share, a count. Years, dates,
# ages and section numbers are none. Only a token writes "million".
FIGURE = re.compile(
    r"£\s?\d[\d,.]*"
    r"|\d[\d,.]*\s?(?:%|percent(?:age)?\b|pp\b|points?\b|(?:m|mn|bn|k|p)\b"
    r"|thousand\b)"
    r"|\d{1,3}(?:,\d{3})+"
    r"|(?:[\w.,]+\s)?(?:millions?|billions?|per\s?cent|percentage\spoints?)\b"
    r"|%",
    re.I,
)
LINK_TARGET = re.compile(r"\]\([^)]*\)")
CHART = re.compile(r"^```chart[ \t]*\r?\n(.*?)^```[ \t]*\r?$", re.M | re.S)
# One package run of all the measures together. Its tables carry this id.
PACKAGE = "package"
ALL = "All measures together"
# A council's cells added up over the measures: not a run of them together.
SUM = "sum"
SUM_NAME = "Sum of each measure's own effect"
# The results table with the package's own cost, as rows of measure_id,
# year and value_bn. None until the pipeline publishes one; its decile
# cells would be decile_impact rows with the package's id.
PACKAGE_COST_TABLE: str | None = None
COUNCILS = ROOT / "dashboard/src/lib/scottishCouncils.json"
FORECAST = "OBR EFO October 2026"
SOURCE = "PolicyEngine UK microsimulation, Scottish Budget 2027-28 dashboard"
MINUS = "−"
# The groups whose poverty the post reports, as a chart and as a sentence
# name them. The results may have others too, and some versions have
# children only.
GROUPS = {
    "all": ("All people", "people"),
    "children": ("Children", "children"),
}
GROUP_COLOURS = {"all": "primary", "children": "quinary"}
BASES = {"ahc": "After housing costs", "bhc": "Before housing costs"}
COLOURS = ("primary", "tertiary", "quinary")
# The statuses of a measure we model, as the dashboard has them
# (MODELLED_STATUSES, dashboard/src/components/policies/policyStatus.js).
MODELLED = ("placeholder", "provisional", "published")
NUMBERS = "no one two three four five six seven eight nine ten".split()
# The sections meta.json may leave out.
PARTS = (
    *("winners", "poverty", "gini", "bands", "councils"),
    *("ruk", "curve", "households", "outlook"),
)
# The rows of the placeholder post's tables, and of its example households.
SLOTS = ("m1", "m2")
EXAMPLES = (
    "single_25k",
    "single_45k",
    "single_60k",
    "single_100k",
    "couple_two_children_uc",
    "lone_parent_under_one",
    "landlord_45k",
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


class NotAvailable:
    """An official figure the costings file does not have."""


WITHHELD = Withheld()
NOT_AVAILABLE = NotAvailable()


def is_figure(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def fill(text) -> str:
    return f"[[FILL: {text}]]"


# ------------------------------------------------------------- formats


# The dashboard writes the same figures with JavaScript's Math.round and
# toFixed, on the same floating-point numbers. The post rounds as they do, so
# a tie never reads one way here and another there: scaling a share by 100
# stays in floating point, as there (formatShare), and the rounding is exact.


def math_round(x) -> int:
    """Math.round: to the nearest whole number, a half towards +infinity."""
    return math.floor(Fraction(x) + Fraction(1, 2))


def nearest(x, places=0) -> Decimal:
    """Math.round to ``places``: pounds and millions of pounds."""
    return Decimal(math_round(x * 10**places)).scaleb(-places)


def to_fixed(x, places) -> Decimal:
    """``Math.abs(x).toFixed(places)`` with the sign: shares and the Gini."""
    size = math_round(Fraction(abs(x)) * 10**places)
    return Decimal(-size if x < 0 else size).scaleb(-places)


def num(d: Decimal, places=0) -> str:
    return (MINUS if d < 0 else "") + f"{abs(d):,.{places}f}"


def signed(d: Decimal, places=0, unit="") -> str:
    sign = "+" if d > 0 else MINUS if d < 0 else ""
    return f"{sign}{unit}{abs(d):,.{places}f}"


def gbp(x) -> str:
    d = nearest(x)
    return (MINUS if d < 0 else "") + "£" + num(abs(d))


def count(x) -> str:
    """A change in a number of people, to the nearest hundred."""
    if x and abs(x) < 50:
        return f"{'up' if x > 0 else 'down'} by under 50"
    return signed(100 * nearest(x / 100))


FORMATS = {
    "gbp": gbp,
    "sgbp": lambda x: signed(nearest(x), 0, "£"),
    "pct": lambda x: num(to_fixed(100 * x, 1), 1) + "%",
    "count": count,
    "gini": lambda x: signed(to_fixed(x, 4), 4),
}


def cell(value, style) -> str:
    """A table's cell: the figure, or the word that stands for it."""
    if isinstance(value, Missing):
        return fill(value.name)
    if value is WITHHELD:
        return "withheld"
    if value is NOT_AVAILABLE:
        return "not available"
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


# The first word of a costing's basis says which figure it is (data_inputs/
# official/README.md).
STATIC, BEHAVIOUR = "static", "after behaviour"
BASIS = {
    "static": STATIC,
    "behavioural": BEHAVIOUR,
    "post-behavioural": BEHAVIOUR,
}


def costing_basis(row) -> str:
    first = re.split(r"[\s;,]", (row.get("basis") or "").strip().lower())[0]
    if first not in BASIS:
        raise RenderError(
            f"The costing of {row['measure_id']} in {row['year']} has basis "
            f"{row.get('basis')!r}: it must start with {', '.join(BASIS)}"
        )
    return BASIS[first]


def outlook_problem(outlook, results, receipt) -> str | None:
    """Why the outlook is not on the baseline the results were made on.

    The forecast's name stays the same when the baseline changes, so the
    fingerprint, the engine pair and the dataset must all be the same too.
    """
    if not outlook:
        return "there is no outlook.json"
    meta, run = outlook.get("meta", {}), results["meta"]
    if meta.get("placeholder", True) or "synthetic" in meta.get("status", ""):
        return "outlook.json is not from a run"
    forecast, engine = meta.get("forecast") or {}, meta.get("engine") or {}
    pairs = {
        "forecast": (forecast.get("vintage"), run["forecast"]["vintage"]),
        "baseline fingerprint": (
            forecast.get("fingerprint"),
            receipt.get("forecast_fingerprint"),
        ),
        "policyengine": (engine.get("policyengine"), run.get("policyengine")),
        "policyengine-uk": (
            engine.get("policyengine_uk"),
            run.get("policyengine_uk"),
        ),
        "dataset": (meta.get("dataset"), run.get("dataset")),
        "dataset SHA-256": (
            meta.get("dataset_sha256"),
            run.get("dataset_sha256"),
        ),
    }
    for what, (theirs, ours) in pairs.items():
        if not ours or theirs != ours:
            return f"outlook.json and the results differ in {what}"
    return None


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
        leave_out=(),
        companions=(),
    ):
        self.results = results
        self.meta = results["meta"]
        self.placeholder = placeholder
        self.years = self.meta["years"]
        self.year = self.years[0]["year"]
        self.receipt = receipt or {}
        self.costings = list(costings)
        self.signed_councils = councils
        self.leave_out = set(leave_out)
        if self.leave_out - set(PARTS):
            raise RenderError(
                f"meta.json leaves out {sorted(self.leave_out - set(PARTS))}: "
                f"the sections are {', '.join(PARTS)}"
            )
        self.companions = list(companions)
        rows = results["measures"]
        self.baseline = [m for m in rows if m.get("in_baseline")]
        # Measures we model that have no figures yet: not signed off.
        self.waiting = []
        if placeholder:
            self.measures = [{"id": s} for s in SLOTS]
            self.unmodelled = [{"id": s} for s in ("u1", "u2")]
        else:
            own = [m for m in rows if not m.get("in_baseline")]
            self.measures = [m for m in own if m.get("budgetary_impact")]
            for m in self.measures:
                if m.get("status") != self.meta["status"]:
                    raise RenderError(
                        f"{m['name']} has figures and status "
                        f"{m.get('status')!r} in a {self.meta['status']} file"
                    )
            rest = [m for m in own if not m.get("budgetary_impact")]
            self.waiting = [m for m in rest if m.get("status") in MODELLED]
            self.unmodelled = [m for m in rest if m not in self.waiting]
            if not self.measures:
                raise RenderError("No measure has figures")
        self.ids = [m["id"] for m in self.measures]
        self.given = []
        self.outlook_problem = (
            None
            if placeholder
            else outlook_problem(outlook, results, self.receipt)
        )
        self.outlook = None if self.outlook_problem else outlook

    # Which parts of the post there is something to show in

    def has(self, part) -> bool:
        if part.split("_")[0] in self.leave_out:
            return False
        if part == "companions":
            return bool(self.companions if self.placeholder else self.others)
        if part == "landlord":
            rows = self.results.get("households") or []
            return self.has("households") and any(
                r["id"].startswith("landlord") for r in rows
            )
        if part == "draft":
            return self.placeholder
        if part == "council_sum":
            return self.has("councils") and len(self.ids) > 1
        if part == "councils":
            rows = self.placeholder or self.results.get("council_impact")
            return bool(rows) and (self.placeholder or self.signed_councils)
        if part == "baseline":
            return bool(self.baseline)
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
        if part == "poverty":
            return bool(self.groups)
        if part in ("poverty_all", "poverty_children"):
            return part.removeprefix("poverty_") in self.groups
        tables = {
            "gini": "gini_change",
            "bands": "council_tax_bands",
            "curve": "income_tax_curve",
            "households": "households",
            "ruk": "scotland_vs_rest_of_uk",
            "winners": "winners_losers",
        }
        rows = self.results.get(tables[part]) or []
        if part == "gini":
            rows = [r for r in rows if r.get("measure_id") == PACKAGE]
        return bool(rows)

    @property
    def live(self) -> list:
        """The companion posts to link."""
        return [c for c in self.companions if c["live"]]

    def companion_of(self, measure_id) -> list:
        """The live companions to link after a measure: each one once, after
        the first measure it is about."""
        return [
            c
            for c in self.live
            if measure_id
            == next((m for m in self.ids if m in c["measures"]), None)
        ]

    @property
    def others(self) -> list:
        """The live companions about none of the measures with figures."""
        return [c for c in self.live if not set(self.ids) & set(c["measures"])]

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
        for m in self.measures + self.waiting + self.unmodelled:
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

    def costing(self, measure_id, year):
        return self._row(
            "official_costings", measure_id=measure_id, year=int(year)
        )

    def official(self, measure_id, year, basis=None):
        """The Commission's figure, £ million: the one compared with ours,
        or the one on ``basis``, where the costings have it."""
        if self.placeholder:
            what = f"official {basis}" if basis else "official"
            return Missing(f"{measure_id}.{year}.{what}")
        row = self.costing(measure_id, year)
        if row is None:
            return NOT_AVAILABLE
        value = row.get("official_value_bn")
        if value is not None and basis not in (None, costing_basis(row)):
            # The other figure, which some versions of the results carry
            # beside a static costing.
            value = (
                row.get("official_post_behavioural_bn")
                if basis == BEHAVIOUR
                else None
            )
        return NOT_AVAILABLE if value is None else 1000 * value

    def official_text(self, measure_id, year, fmt):
        """The figure compared with ours, and its basis."""
        value = self.official(measure_id, year)
        if not is_figure(value):
            return cell(value, fmt)
        basis = costing_basis(self.costing(measure_id, year))
        return f"{fmt(value)} ({basis})"

    def official_phrase(self, measure_id, year) -> str:
        """The same, saying whether it is a cost or a yield, and its year."""
        places = self.official_places
        return self.official_text(
            measure_id, year, lambda x: self.amount(x, year, places)
        )

    def official_sum(self, year):
        """Over the same measures; only where each one has a static
        costing, as ours are."""
        if self.placeholder:
            return Missing(f"official.{year}.sum")
        values = [self.official(m, year, STATIC) for m in self.ids]
        if not all(map(is_figure, values)):
            return NOT_AVAILABLE
        # To the nearest £1,000 first, so float residue makes no tie
        return float(nearest(sum(values), 3))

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

    @property
    def groups(self) -> list:
        """The groups whose poverty the results have, all people first."""
        if "poverty" in self.leave_out:
            return []
        if self.placeholder:
            return list(GROUPS)
        rows = self.results.get("poverty", [])
        have = {r.get("group") for r in rows if r["measure_id"] == PACKAGE}
        return [g for g in GROUPS if g in have]

    def poverty(self, measure_id, group, basis, year, field):
        return self._table(
            "poverty",
            field,
            measure_id=measure_id,
            group=group,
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
        """A council's cell for a measure; for SUM, its cells added up as
        the map does, withheld where any part is. No run covers the
        measures together by council."""
        if self.placeholder:
            return Missing(f"council_impact.{measure_id}.{name}")
        if measure_id != SUM:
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
        """Income tax in Scotland less on the rest-of-UK schedule, in the
        first policy year."""
        keys = {"year": self.year, "gross": gross}
        own = self._table("income_tax_curve", scenario, **keys)
        other = self._table("income_tax_curve", "rest_of_uk", **keys)
        return own - other if is_figure(own) else own

    def household(self, household_id, field):
        return self._table(
            "households", field, id=household_id, year=self.year
        )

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

    # How costs are written: one decimal where a figure is under £10m, for
    # our figures and for the Commission's separately

    @property
    def cost_places(self) -> int:
        return places_of(
            self.cost(m, y["year"]) for m in self.ids for y in self.years
        )

    @property
    def official_places(self) -> int:
        fields = ("official_value_bn", "official_post_behavioural_bn")
        return places_of(
            1000 * row[f]
            for row in self.results.get("official_costings", [])
            for f in fields
            if is_figure(row.get(f))
        )

    def cost_cell(self, value) -> str:
        return cell(value, lambda x: millions(x, self.cost_places))

    def official_cell(self, value) -> str:
        return cell(value, lambda x: millions(x, self.official_places))

    def cost_phrase(self, measure_id, year) -> str:
        value = self.cost(measure_id, year)
        if isinstance(value, Missing):
            return fill(f"{measure_id}: a cost or yield in {self.label(year)}")
        if value is WITHHELD:
            return f"a withheld amount in {self.label(year)}"
        return self.amount(value, year, self.cost_places)

    def amount(self, value, year, places) -> str:
        """A figure in £ million as a cost or a yield, and its year."""
        shown = nearest(value, places)
        if not shown:
            words = (
                "no cost"
                if not value
                else "a cost or yield of under £0.1 million"
            )
            return f"{words} in {self.label(year)}"
        kind = "a cost" if value < 0 else "a yield"
        return (
            f"{kind} of £{num(abs(shown), places)} million in "
            f"{self.label(year)}"
        )

    @property
    def floor(self) -> str:
        """The survey households a published figure rests on at least."""
        if self.placeholder:
            return fill("meta.disclosure_floor and headline_floor")
        floors = {
            self.meta.get(k) for k in ("disclosure_floor", "headline_floor")
        }
        if len(floors) > 1 or not floors <= set(range(1, 1000)):
            raise RenderError(
                "The template states one floor for every figure; the "
                f"results' floors are {sorted(map(str, floors))}"
            )
        return in_words(floors.pop())

    @property
    def price_base(self) -> str:
        if self.placeholder:
            return fill("outlook.json price_base")
        return self.outlook["meta"]["price_base"]

    def label(self, year) -> str:
        year = int(year)
        return f"{year}-{(year + 1) % 100:02d}"

    def focus(self, measure_id) -> int:
        """The year a measure's paragraph leads with."""
        first = self.measure(measure_id).get("first_year")
        return max(self.year, first or self.year)


def places_of(values) -> int:
    return int(any(is_figure(v) and 0 < abs(v) < 10 for v in values))


def millions(x, places) -> str:
    return signed(nearest(x, places), places)


def in_words(n) -> str:
    return NUMBERS[n] if n < len(NUMBERS) else str(n)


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
    withheld throughout is named in the subtitle instead of drawn. ``rule``
    is how the tables round the same figure."""
    decimals = rest["format"]["decimals"]
    reads = rest.pop("reads")
    rule = rest.pop("rule", to_fixed)
    ask = rest.pop("ask", None)
    labels = list(labels)
    values = {s["key"]: [value(s["key"], v) for v in labels] for s in series}
    throughout = [
        s for s in series if all(v is WITHHELD for v in values[s["key"]])
    ]
    drop = throughout and len(throughout) < len(series)
    if drop:
        series = [s for s in series if s not in throughout]
    if ask:
        rest.update(choose(series, ask))
        if "select" in rest:
            subtitle += f". Choose a {ask.lower()}"
    if drop:
        names = ", ".join(s["name"] for s in throughout)
        subtitle += f". Withheld throughout for {names}"
    data, missing, hidden = [], False, {}
    for i, label in enumerate(labels):
        bars, out = {}, []
        for s in series:
            v = values[s["key"]][i]
            if is_figure(v):
                bars[s["key"]] = bar(v, decimals, rule)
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


def bar(v, decimals, rule) -> float:
    """A bar's value, to two more places than its label. The label is
    app-v2's (formatChartValue, which is toFixed): where it would differ from
    the figure the tables show, the bar takes that figure."""
    shown, fine = rule(v, decimals), float(to_fixed(v, decimals + 2))
    return fine if to_fixed(fine, decimals) == shown else float(shown)


def by_measure(post, with_package) -> list:
    """A series for each measure, all together first where it is known."""
    ids = ([PACKAGE] if with_package and len(post.ids) > 1 else []) + post.ids
    return [
        {"key": m, "name": post.name(m), "color": COLOURS[i % len(COLOURS)]}
        for i, m in enumerate(ids)
    ]


def group_series(groups) -> list:
    """A series for each group whose poverty is reported."""
    return [
        {"key": g, "name": GROUPS[g][0], "color": GROUP_COLOURS[g]}
        for g in groups
    ]


def choose(series, label) -> dict:
    """The chart's drop-down, where there is a choice to make."""
    if len(series) < 2:
        return {"legend": False}
    return {"select": {"label": label, "default": series[0]["key"]}}


GBP = {"decimals": 0, "prefix": "£", "signed": True, "separator": True}


def blocks(post) -> dict:
    """Each block of the template, made when the template asks for it."""
    years = [y["year"] for y in post.years]
    labels = [y["label"] for y in post.years]
    by_label = dict(zip(labels, years))
    first, first_label = years[0], labels[0]
    focus = post.year
    name = post.name

    def headlines():
        """The key results that are fixed sentences. One whose figure is
        withheld says so instead."""
        lab = first_label
        out = []

        def add(values, sentence, subject):
            if any(v is WITHHELD for v in values):
                sentence = f"{subject} withheld for {lab}."
            out.append(f"- {sentence}")

        if post.has("package"):
            ends = [post.decile(PACKAGE, first, d) for d in (1, 10)]
            low, high = (cell(v, "sgbp") for v in ends)
            add(
                ends,
                f"In {lab}, average household net income changes by {low} "
                f"a year in the lowest income decile and by {high} in the "
                "highest.",
                "The changes in average income by decile are",
            )
        if post.has("winners"):
            shares = [
                post.winners(first, k) for k in ("gain_share", "lose_share")
            ]
            gain, lose = (cell(v, "pct") for v in shares)
            add(
                shares,
                f"In {lab}, {gain} of people live in households whose net "
                f"income rises by more than £1 a year, and {lose} in "
                "households whose net income falls by more than £1.",
                "The shares of people in households that gain and lose are",
            )
        for g in post.groups:
            rates = [
                post.poverty(PACKAGE, g, "ahc", first, k)
                for k in ("baseline_rate", "reform_rate")
            ]
            before, after = (cell(v, "pct") for v in rates)
            people = GROUPS[g][1]
            add(
                rates,
                f"The share of {people} in relative poverty after housing "
                f"costs goes from {before} under current law to {after} "
                f"with the measures in {lab}.",
                f"The shares of {people} in relative poverty are",
            )
        if post.has("ruk"):
            shares = [
                post.ruk(s, first, "share_paying_less")
                for s in ("with_measures", "current_law")
            ]
            new, now = (cell(v, "pct") for v in shares)
            add(
                shares,
                f"With the measures, {new} of Scottish income taxpayers pay "
                "less income tax than they would on the rest-of-UK "
                f"schedule in {lab}, against {now} under current law.",
                "The shares of Scottish income taxpayers who pay less than "
                "on the rest-of-UK schedule are",
            )
        return "\n".join(out)

    def table_measures():
        rows = []
        for m in post.ids:
            what = (
                fill(f"measures.{m}.description and what_changes")
                if post.placeholder
                else post.measure(m)["description"].rstrip(".")
            )
            start = (
                fill(f"measures.{m}.first_year, or From {first_label}")
                if post.placeholder
                else f"From {post.label(post.focus(m))}"
            )
            rows.append([name(m), what, start])
        for m in post.waiting:
            i = m["id"]
            why = (m.get("reason") or "").strip()
            to_do = f"{m['name']} has no figures yet. {why}".strip()
            rows.append(
                [
                    name(i),
                    fill(to_do),
                    f"From {post.label(post.focus(i))}",
                ]
            )
        return table(["Measure", "What changes", "When"], rows, left=3)

    def table_baseline():
        # Some versions of the results do not say where a row was decided
        origins = all(m.get("origin_label") for m in post.baseline)
        rows = [
            [m["name"], *([m["origin_label"]] if origins else [])]
            for m in post.baseline
        ]
        head = ["Decision", *(["Where it was decided"] if origins else [])]
        return table(head, rows, left=len(head))

    def figure_cost():
        series = by_measure(post, post.package_cost_known)
        return chart(
            post,
            "cost",
            f"Cost to the Scottish budget, static, {labels[0]} to {labels[-1]}",
            "£ million a year; a negative number is a cost",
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
            rule=nearest,
            ask="Measure",
        )

    def table_cost():
        rows = [
            [name(m), *(post.cost_cell(post.cost(m, y)) for y in years)]
            for m in post.columns
            if m != PACKAGE or post.package_cost_known
        ]
        sums = [post.official_sum(y) for y in years]
        if any(s is not NOT_AVAILABLE for s in sums):
            rows.append(
                [
                    "Scottish Fiscal Commission, the same measures, static",
                    *map(post.official_cell, sums),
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
            "Percentage of net income",
            "decile",
            range(1, 11),
            series,
            lambda m, d: post.decile(m, first, d, "pct_change"),
            yLabel="Change in net income (%)",
            format={"decimals": 2, "suffix": "%", "signed": True},
            reads="decile_impact.pct_change; package deciles",
            ask="Measure",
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
        def change(group, lab):
            before, after = (
                post.poverty(PACKAGE, group, "ahc", by_label[lab], k)
                for k in ("baseline_rate", "reform_rate")
            )
            if not is_figure(before):
                return before
            # As the dashboard works it out, to a thousandth of a point
            return math_round((after - before) * 100_000) / 1000

        return chart(
            post,
            "poverty",
            "Change in relative poverty in Scotland, all measures together",
            "Percentage points, after housing costs",
            "year",
            labels,
            group_series(post.groups),
            change,
            yLabel="Change in rate (percentage points)",
            format={"decimals": 1, "signed": True},
            valueLabels=False,
            reads="poverty, package rows",
        )

    def table_poverty(group):
        fields = {
            "baseline_rate": ("current law", "pct"),
            "reform_rate": ("with the measures", "pct"),
            "change_count": (f"change in {GROUPS[group][1]}", "count"),
        }
        head = [
            f"{BASES[b]}, {text}" for b in BASES for text, _ in fields.values()
        ]
        rows = [
            [
                lab,
                *(
                    cell(post.poverty(PACKAGE, group, b, y, f), style)
                    for b in BASES
                    for f, (_, style) in fields.items()
                ),
            ]
            for y, lab in zip(years, labels)
        ]
        return table(["Year", *head], rows)

    def table_poverty_all():
        return table_poverty("all")

    def table_poverty_children():
        return table_poverty("children")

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
            "Average, £ a year per household",
            "band",
            "ABCDEFGH",
            series,
            lambda key, b: post.band(key[1:], b),
            yLabel="Average change (£ a year)",
            format=GBP,
            reads="council_tax_bands.avg_change_gbp",
            rule=nearest,
            ask="Year",
        )

    def figure_councils():
        names = [
            c["name"] for c in json.loads(COUNCILS.read_text())["councils"]
        ]
        series = by_measure(post, False)
        if len(post.ids) > 1:
            series.append({"key": SUM, "name": SUM_NAME, "color": "quinary"})
        return chart(
            post,
            "councils",
            f"Change in household net income by council area, {first_label}",
            "Average, £ a year per household",
            "council",
            names,
            series,
            lambda m, c: post.council(m, first, c),
            yLabel="Average change (£ a year)",
            orientation="horizontal",
            format=GBP,
            reads="council_impact.avg_change_gbp",
            rule=nearest,
            ask="Measure",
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
            rule=nearest,
        )

    def table_households():
        fields = {
            "baseline_net_income": ("Current law", "gbp"),
            "reform_net_income": ("With the measures", "gbp"),
            "change": ("Change", "sgbp"),
            "rest_of_uk_net_income": (
                "With the measures, on the rest-of-UK income tax schedule",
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
                poverty_sentences(m, y),
                f"{{{{prose?:note.{m}|a caveat for {m}, from its caveats "
                "and basis_note, or delete}}",
                *(
                    f"See {companion_link(c, 'our post on ')}."
                    for c in post.companion_of(m)
                ),
            ]
            out.append(" ".join(t for t in text if t))
        return "\n\n".join(out)

    def companions():
        if post.placeholder:
            names = "; ".join(c["about"] for c in post.companions)
            return fill(f"links to the companion posts that are live: {names}")
        links = [companion_link(c) for c in post.others]
        return f"Our other posts on the Budget cover {listed(links)}."

    def poverty_sentences(m, y):
        """What the measure alone does to each group's poverty."""
        out = []
        for g in post.groups:
            people = GROUPS[g][1]
            if not post.placeholder and not post._row(
                "poverty", measure_id=m, group=g, basis="ahc", year=y
            ):
                continue
            before, after = (
                post.poverty(m, g, "ahc", y, k)
                for k in ("baseline_rate", "reform_rate")
            )
            shown = [cell(v, "pct") for v in (before, after)]
            if before is WITHHELD:
                out.append(
                    f"Its effect on the share of {people} in relative "
                    f"poverty is withheld for {post.label(y)}."
                )
            elif is_figure(before) and shown[0] == shown[1]:
                out.append(
                    f"Run on its own, it leaves the share of {people} in "
                    f"relative poverty after housing costs at {shown[0]} "
                    f"in {post.label(y)}, to one decimal place."
                )
            else:
                out.append(
                    f"Run on its own, it takes the share of {people} in "
                    "relative poverty after housing costs from "
                    f"{shown[0]} to {shown[1]} in {post.label(y)}."
                )
        return " ".join(out)

    def table_official():
        rows = []
        for m in post.ids:
            ours = [post.cost_cell(post.cost(m, y)) for y in years]
            rows.append([name(m), "PolicyEngine, static", *ours])
            found = False
            for basis in (STATIC, BEHAVIOUR):
                values = [post.official(m, y, basis) for y in years]
                if any(v is not NOT_AVAILABLE for v in values):
                    found = True
                    theirs = map(post.official_cell, values)
                    rows.append([name(m), f"Commission, {basis}", *theirs])
            if not found:
                none = [post.official_cell(NOT_AVAILABLE)] * len(years)
                rows.append([name(m), "Commission", *none])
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
            "Relative poverty in Scotland under current law",
            f"Share of each group after housing costs, {post.label(span[0])} "
            f"to {post.label(span[-1])}, before any measure in the Budget",
            "year",
            [post.label(y) for y in span],
            group_series(GROUPS),
            lambda g, lab: _times(
                post.projected(
                    "poverty", int(lab[:4]), measure="relative_ahc", group=g
                ),
                100,
            ),
            yLabel="Share of the group (%)",
            format={"decimals": 1, "suffix": "%"},
            valueLabels=False,
            source=SOURCE + ", current-law outlook",
            reads="outlook.json poverty",
        )

    def table_outlook_income():
        rows = [
            [
                post.label(y),
                *(
                    cell(post.projected("median_income", y, basis=b), "gbp")
                    for b in BASES
                ),
            ]
            for y in outlook_years(post)
        ]
        head = [f"{BASES[b]} (£ a year)" for b in BASES]
        return table(["Year", *head], rows)

    def table_outlook_poverty():
        rows = [
            [
                post.label(y),
                *(
                    cell(
                        post.projected(
                            "poverty", y, measure=f"relative_{b}", group=g
                        ),
                        "pct",
                    )
                    for g in GROUPS
                    for b in BASES
                ),
            ]
            for y in outlook_years(post)
        ]
        head = [
            f"{GROUPS[g][0]}, {BASES[b].lower()}"
            for g in GROUPS
            for b in BASES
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
            y = post.year if post.placeholder else post.focus(i)
            costing = post.official_text(
                i, y, lambda x: millions(x, post.official_places)
            )
            if is_figure(post.official(i, y)):
                costing += f", {post.label(y)}"
            rows.append([title, why, costing])
        head = [
            "Measure",
            "Why",
            "Scottish Fiscal Commission, first year (£ million)",
        ]
        return table(head, rows, left=2)

    return {
        f.__name__: f
        for f in (
            headlines,
            table_measures,
            table_baseline,
            figure_cost,
            table_cost,
            figure_deciles,
            table_deciles,
            table_winners,
            figure_poverty,
            table_poverty_all,
            table_poverty_children,
            figure_bands,
            figure_councils,
            table_ruk,
            figure_curve,
            table_households,
            companions,
            paragraphs_measures,
            table_official,
            bullets_gaps,
            figure_outlook,
            table_outlook_income,
            table_outlook_poverty,
            table_unmodelled,
        )
    }


def _times(value, by):
    return by * value if is_figure(value) else value


def outlook_years(post) -> list:
    if post.placeholder:
        return list(range(2024, 2032))
    return [y["year"] for y in post.outlook["meta"]["years"]]


def gap_rows(post) -> dict:
    """Each comparison as ``scottish-budget reconcile`` (G3) makes it, by
    measure and year: one rule says which gaps need a reason."""
    from scottish_budget.reconcile import reconcile

    written = {
        (row["measure_id"], int(row["year"])): row for row in post.costings
    }
    rows = []
    for costing in post.results.get("official_costings", []):
        key = (costing["measure_id"], costing["year"])
        value = costing.get("official_value_bn")
        own = written.get(key, {})
        rows.append(
            {
                "measure_id": key[0],
                "year": key[1],
                "official_value_bn": "" if value is None else repr(value),
                "reason": (own.get("reason") or "").strip(),
                "cause": (own.get("cause") or "").strip(),
            }
        )
    return {
        (r["measure_id"], r["year"]): r for r in reconcile(post.results, rows)
    }


def gap_reason(post, measure_id, years) -> str:
    """Why ours differs, year by year: the costings file's reason for that
    year, or that the gap is within a tenth, or a marker where the year's
    gap needs a reason and has none. ``gap.<id>`` in prose.md replaces the
    reasons, never the markers."""
    if post.placeholder:
        return fill(
            f"{measure_id} reason, from the costings file's reason column"
        )
    found = gap_rows(post)
    reasons, close, hidden, missing = {}, [], [], []
    for y in years:
        r = found.get((measure_id, y))
        if r is None or r["flag"] == "no figure to compare":
            continue
        if r["flag"].startswith("ours withheld"):
            hidden.append(y)
        elif r["flag"]:
            missing.append(y)
        elif r["reason"]:
            reasons.setdefault(r["reason"].rstrip("."), []).append(y)
        else:
            close.append(y)
    compared = len(missing) + len(close) + sum(map(len, reasons.values()))
    out = []

    def when(ys):
        return listed([post.label(y) for y in ys])

    if f"gap.{measure_id}" in post.prose:
        out.append(f"{{{{prose?:gap.{measure_id}|}}}}")
    else:
        for text, ys in reasons.items():
            whole = len(ys) == compared and not hidden
            out.append(f"{text}." if whole else f"In {when(ys)}: {text}.")
        if close:
            bases = {costing_basis(post.costing(measure_id, y)) for y in close}
            figure = {
                frozenset([STATIC]): "static costing",
                frozenset([BEHAVIOUR]): "figure after behaviour",
            }.get(frozenset(bases), "figure")
            span = (
                "in each year compared"
                if len(close) == compared
                else f"in {when(close)}"
            )
            out.append(
                "Our estimate is within 10% of the Commission's "
                f"{figure} {span}."
            )
        if hidden:
            out.append(f"Ours is withheld for {when(hidden)}.")
    if missing:
        out.append(
            fill(
                f"why our {measure_id} differs in {when(missing)}, with a "
                "cause, in the costings file"
            )
        )
    return " ".join(out) or "There is no figure to compare in any year."


def companion_link(companion, start="") -> str:
    return f"[{start}{companion['about']}]({RESEARCH}{companion['file']})"


def listed(words) -> str:
    """a, b and c"""
    return " and ".join(
        [", ".join(words[:-1]), words[-1]] if len(words) > 1 else words
    )


# ------------------------------------------------- ready to publish


def find_markers(text) -> list[str]:
    return [m.group(0) for p in MARKERS for m in p.finditer(text)]


def find_gaps(article) -> list[str]:
    """Figures left out without a marker, as app-v2's check finds them: a
    chart row with no value that does not say it is withheld, and an empty
    table cell."""
    out = []
    for body in CHART.findall(article):
        spec = json.loads(body)
        x = spec["xKey"]
        out += [
            f"{spec['title']}: no value at {r[x]}"
            for r in spec["data"]
            if any(s["key"] not in r for s in spec["series"])
            and "withheld" not in str(r[x]).lower()
        ]
    lines = CHART.sub("", article).splitlines()

    def dashes(line):
        return re.fullmatch(r"\|[\s|:-]+", line.strip()) is not None

    for i, line in enumerate(lines):
        after = lines[i + 1] if i + 1 < len(lines) else ""
        if not line.strip().startswith("|") or dashes(line) or dashes(after):
            continue
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if "" in cells:
            out.append(f"table row {cells[0]!r}: an empty cell")
    return out


def not_ready(article, entry, status, app_v2=None, live=()) -> list[str]:
    """Why the post cannot be published: all that app-v2's check refuses,
    and results that are not final."""
    text = json.dumps(entry, ensure_ascii=False)
    out = find_markers(article) + find_markers(text) + find_gaps(article)
    if not out and re.search(r"\[\[|\{\{", article):
        out.append("a double bracket left in the article")
    cover = entry.get("image")
    if app_v2 and not (cover and (app_v2 / COVERS / cover).is_file()):
        out.append(f"no cover image at {COVERS}/{cover}")
    for c in live if app_v2 else ():
        path = app_v2 / ARTICLES / f"{c['file']}.md"
        if not path.is_file():
            out.append(f"linked as live, but not in the checkout: {c['file']}")
        elif find_markers(path.read_text()):
            out.append(f"linked as live, but still has markers: {c['file']}")
    note = entry.get("unfilled")
    if note and not find_markers(note):
        out.append(f"posts.json: {note}")
    if status != "published":
        out.append(f"the results are {status}")
    return out


# ------------------------------------------------------------- template

SECTION = re.compile(r"<!-- if:(!?)(\w+) -->\n(.*?)<!-- end -->\n", re.S)
BLOCK = re.compile(r"\{\{block:(\w+)\}\}")
PROSE = re.compile(r"\{\{prose(\??):([\w.]+)\|([^}]*)\}\}")
TOKEN = re.compile(r"\{\{(\w+)((?::[\w.]+)*)\}\}")
# A figure a document states, such as a rate the Budget sets. The author
# types it with its source beside it, and the render lists it to check.
GIVEN = re.compile(r"\{\{given:([^{}]+)\}\}")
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
    a = [str(post.year) if x == "first" else x for x in args.split(":") if x]

    def a_cost(places):
        def text(x):
            if x > 0:
                raise RenderError(
                    f"{{{{{name}{args}}}}} is a yield: use {name}_phrase, "
                    "which says so"
                )
            return f"£{num(abs(nearest(x, places)), places)} million"

        return text

    figures = {
        "cost": lambda m, y: prose(post.cost(m, y), a_cost(post.cost_places)),
        "cost_phrase": post.cost_phrase,
        "official": lambda m, y: post.official_text(
            m, y, a_cost(post.official_places)
        ),
        "official_phrase": post.official_phrase,
        "floor": lambda: post.floor,
        "first": lambda: post.years[0]["label"],
        "last": lambda: post.years[-1]["label"],
        "price_base": lambda: post.price_base,
        "decile": lambda m, y, d: prose(post.decile(m, y, d), "sgbp"),
        "winners": lambda y, k: cell(post.winners(y, k), "pct"),
        "poverty": lambda m, g, b, y, k: cell(
            post.poverty(m, g, b, y, k),
            "count" if k == "change_count" else "pct",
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
    return f"{in_words(n)} measure" + ("" if n == 1 else "s")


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
    if "<!-- " in out:
        raise RenderError("A section inside another: sections do not nest")
    if "{{" in out:
        raise RenderError("Token left in: " + out[out.index("{{") :][:60])
    # What an empty optional sentence leaves behind, outside chart blocks
    parts = re.split(r"(```chart\n.*?\n```)", out, flags=re.S)
    for i in range(0, len(parts), 2):
        text = re.sub(r"^- [;.]?\n", "", parts[i], flags=re.M)
        text = re.sub(r"(?<=\S)[ \t]+$", "", text, flags=re.M)
        text = re.sub(r"(?<=\S) {2,}(?=\S)", " ", text)
        parts[i] = re.sub(r"\n{3,}", "\n\n", text)
    out = "".join(parts)
    note = find_note(out)
    if note:
        raise RenderError(f"A note to self is left in the article: {note!r}")
    if not post.placeholder and post.meta["status"] != "published":
        # In the article itself, so that it never passes for a final one
        status = post.meta["status"]
        out = (
            f"> {fill(f'the results are {status}: render the final file')}"
            + (f"\n\n{out.lstrip()}")
        )
    return out.strip() + "\n"


def find_note(text) -> str | None:
    """A note to self in plain text, outside links' addresses."""
    found = NOTE.search(LINK_TARGET.sub("]", text))
    return found and found[0]


def sentence(post, slot) -> str:
    """A written sentence. A withheld figure in it is an error: the
    sentence has to be reworded, not patched. So are a typed figure, which
    no file vouches for, and a note to self."""
    text = post.prose[slot]
    note = find_note(text)
    if note:
        raise RenderError(f"prose.md, {slot}: a note to self, {note!r}")
    bare = LINK_TARGET.sub("]", TOKEN.sub("", GIVEN.sub("", text)))
    typed = FIGURE.search(bare)
    if typed:
        raise RenderError(
            f"prose.md, {slot}: {typed[0]!r} is typed. Use a figure's token, "
            "or {{given:...}} for a figure a document states"
        )

    def token(m):
        if m[1] in ("fig", "tab"):
            return m[0]
        text = str(inline(post, m[1], m[2]))
        for word in ("withheld", "not available"):
            if word in text:
                raise RenderError(f"prose.md, {slot}: {m[0]} is {word}")
        return text

    def given(m):
        post.given.append((slot, m[1]))
        return m[1]

    return GIVEN.sub(given, TOKEN.sub(token, text))


# ------------------------------------------------------------ the files


def load(args, meta_file=None) -> Post:
    meta_file = meta_file or {}
    shown = {*(args.with_part or ()), *(["councils"] if args.councils else ())}
    layout = {
        "leave_out": set(meta_file.get("leave_out", ())) - shown,
        "companions": meta_file.get("companions", ()),
    }
    raw = args.results.read_bytes()
    results = json.loads(raw)
    meta = results["meta"]
    if args.placeholder:
        return Post(results, placeholder=True, **layout)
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
    return Post(
        results,
        outlook,
        read_costings(results, receipt),
        receipt,
        councils=args.councils,
        **layout,
    )


def read_costings(results, receipt) -> list:
    """The costings file the results were made from, for its reasons: the
    path and the SHA-256 are the receipt's, so a figure never appears with
    the explanation of another version of the file."""
    recorded = receipt.get("official_costings") or {}
    if not recorded.get("sha256"):
        if results.get("official_costings"):
            raise RenderError(
                "The results have official costings but the receipt does "
                "not name their file"
            )
        return []
    path = ROOT / recorded["path"]
    if not path.is_file():
        raise RenderError(f"The receipt's costings file is missing: {path}")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != recorded["sha256"]:
        raise RenderError(
            f"{recorded['path']} is not the costings file the results were "
            "made from: combine again, or restore it"
        )
    return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))


def posts_entry(meta, post) -> dict:
    entry = dict(meta["post"])
    text = post.prose.get("description")
    entry["description"] = (
        sentence(post, "description")
        if text
        else fill("one or two sentences with the headline results")
    )
    note = entry.pop("unfilled", None)
    if note:
        # A marker, so that app-v2's check refuses it too
        entry["unfilled"] = note if find_markers(note) else fill(note)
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
    before, after = (
        [e for e in json.loads(x) if e.get("filename") != f"{SLUG}.md"]
        for x in (text, out)
    )
    if before != after or len(json.loads(out)) != len(after) + 1:
        raise RenderError(
            "posts.json is not laid out as expected: writing this post's "
            "entry would change another's"
        )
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
    if post.outlook_problem:
        say(f"the outlook is left out: {post.outlook_problem}")
    for part in sorted(post.leave_out):
        say(f"left out in meta.json (--with {part} shows it): {part}")
    for c in post.companions:
        if not c["live"]:
            say(
                f"not linked, as meta.json does not say it is live: {c['file']}"
            )
    if "councils" in post.leave_out:
        pass
    elif not post.results.get("council_impact"):
        say("council areas are left out: no council rows in the results")
    elif not post.has("councils"):
        say("council areas are left out (--councils, once signed off)")
    for slot, text in post.given:
        say(f"check against its source, {slot}: {text}")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--results", type=Path, default=DATA / "results.json")
    parser.add_argument("--receipt", type=Path, default=DATA / "receipt.json")
    parser.add_argument("--outlook", type=Path, default=DATA / "outlook.json")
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
        "--with",
        dest="with_part",
        action="append",
        choices=PARTS,
        help="show a section that meta.json leaves out",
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
        meta = json.loads((HERE / "meta.json").read_text())
        post = load(args, meta)
        article = render(
            (HERE / "template.md").read_text(),
            post,
            (HERE / "prose.md").read_text(),
        )
        entry = posts_entry(meta, post)
        if args.app_v2:
            posts = args.app_v2 / POSTS
            updated = write_entry(posts.read_text(), entry)
    except RenderError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    report(post)
    problems = not_ready(
        article, entry, post.meta["status"], args.app_v2, post.live
    )
    text = json.dumps(entry, ensure_ascii=False)
    print(f"{len(find_markers(article) + find_markers(text))} markers left")
    if problems and not args.placeholder:
        print("not ready to publish:", file=sys.stderr)
        for problem in problems:
            print(f"  {problem[:100]}", file=sys.stderr)
    if args.final and problems:
        return 1
    host_checks = args.app_v2 and (args.app_v2 / HOST_CHECK).is_file()
    if args.app_v2 and problems and not host_checks:
        print(
            f"error: the article is not ready to publish, and {args.app_v2} "
            f"has no {HOST_CHECK} to stop it being published. Use a checkout "
            "that has it, or --out.",
            file=sys.stderr,
        )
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
