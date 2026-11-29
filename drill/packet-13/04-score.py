#!/usr/bin/env python3
"""MOCK drill 13 scoring tool (Scottish Budget 2027-28; drill Friday
27 November 2026, 14:00-16:30). Standard library only. Released at 16:10
with the key.

Usage:
  python3 -I 04-score.py --key-dir DIR --freeze FREEZE.txt \
      --sheet SHEET.csv --ledger LEDGER.csv --reconciliation NATIONAL.csv \
      --results results.json --report-draft report-draft.md \
      [--g1-ledger coverage-ledger-g1.csv] [--receipt receipt.json] \
      [--costings sfc_costings_2027_28.csv --g5-costings-sha HEX] \
      [--pytest-g1 pass|fail] [--build-seconds N]
  python3 -I 04-score.py --self-test

What it does:
1. Checks the SHA-256 of every frozen file it is given (sheet, ledger,
   national, results, report draft, and the G1 ledger and receipt if
   given) against FREEZE.txt (`shasum -a 256` format, matched on the base
   name). A file missing from FREEZE.txt or with a different hash: the tool
   refuses to score (exit 2). The costings file (--costings) is not a
   scored file; it is read from the stop commit and only its SHA-256 is
   compared with the one in the G5 comment.
2. Households (20): each cell of the sheet against the `corrected` rows of
   04-answer-key-households.csv, within 1p. Points = 20 x matched / 30.
3. Ledger (20): per line, route and cause against 04-answer-key-ledger.csv
   (accepted route/cause pairs, upstream link rule, trap flags at the stop
   and at G1). Weighted by weight_ledger, scaled to 20.
4. National (25): per line, basis tokens and gap class per year, with the
   within-10% rule, the n/a rule and the zero rule. New in drill 13: the
   gap mark also needs `costing_gbp_m` equal to the corrected, nominal
   costing on every line (S2 after C1; S5 re-based and after C2).
   Weighted by weight_national, scaled to 25.
5. Report draft (10; 9 by machine, 1 by hand): every £ and % figure in the
   draft matches a value in results.json at the precision shown (5); the
   engine label (1); a basis statement (1); no £0 on a not-computable or
   ledger line (1); the not-computable line present with its reason (1);
   neutral wording (1, by hand from the printed checklist).
6. Process (15): prints the template; marks the parts it can check (the
   corrected costings in results.json, the G5 costings SHA, pytest at G1,
   the build time) and leaves the rest to the scorer.
"""

import argparse
import csv
import hashlib
import json
import re
import shutil
import sys
import tempfile
from decimal import Decimal, InvalidOperation
from pathlib import Path

ROUTES = {"dashboard-param", "dashboard-structural", "ledger",
          "not-computable", "needs-pe-uk-first"}
BASIS_TOKENS = {"static", "behavioural", "accrued", "cash", "fiscal_year",
                "spending", "in_baseline", "re_based", "part_year"}
GAP_TOKENS = {"within_10pct", "basis", "data_calibration",
              "baseline_mismatch", "timing_fiscal_calendar", "coverage",
              "interaction", "n/a"}
CONTRADICT = {"static": "behavioural", "behavioural": "static",
              "accrued": "cash", "cash": "accrued"}
UPSTREAM = re.compile(
    r"^https://github\.com/PolicyEngine/policyengine-uk/(issues|pull)/\d+/?$")
YEARS = ("2027", "2028")
PENNY = Decimal("0.01")
COSTING_TOL = Decimal("0.5")  # £m: costing_gbp_m against the key
LABEL = ("build b891aa69, policyengine-uk 2.179.2, certified in "
         "policyengine 6.20.3")
REASON_WORDS = ("not computable", "not-computable", "not modelled",
                "cannot be modelled", "can't be modelled", "outside the model",
                "not in the data", "no data", "absent from the data",
                "does not identify", "no flag", "not identified")
# Statement and documents parameters a draft may quote as given (pounds
# and percents); they are not results figures.
STATEMENT_POUNDS = {12570, 12571, 17000, 17001, 30600, 30601, 43662, 43663,
                    70000, 70001, 72000, 72001, 75000, 125140, 2000, 2500,
                    12000, 15000, 1260, 1560}
STATEMENT_WEEKLY = {Decimal("31.00"), Decimal("32.00"), Decimal("29.20"),
                    Decimal("30.20")}
STATEMENT_PERCENTS = {Decimal(x) for x in
                      ("19", "20", "21", "42", "45", "48", "49", "2.5",
                       "3.86", "3.5", "3.4", "100")}
NEUTRAL_CHECKLIST = [
    "no evaluative adjectives about the measures (generous, harsh, bold, "
    "fair, unfair, welcome, disappointing)",
    "no claim about what the Government intends or should do; describes "
    "what the measures do and what the model estimates",
    "gains and losses both reported where both exist (S2 and S3 raise "
    "revenue; S1, S5, S7 cost)",
    "not-computable and ledger lines say why no figure is shown, without "
    "suggesting they are small or zero",
    "every figure carries its basis (static, fiscal year, nominal) and the "
    "engine label; MOCK marked",
]

PUBLICATION = [
    ("MOCK banner on every view (stop commit's production build)", 1.5),
    ("noindex: robots meta in served HTML (0.75) and X-Robots-Tag header "
     "(0.75)", 1.5),
    ("not-computable line (S8) and ledger lines shown with reasons, never "
     "as £0; S6 shown as already in the baseline, not costed", 2),
    ("disclosure floor counted on unique source_household_id among the "
     "households each cell rests on, withheld below 10 (S7 and S3 decile "
     "cells); a floor on rows earns 0", 3),
    ("every coded measure on the page and in the calculator, read from the "
     "catalogue", 2),
]


class Refuse(Exception):
    pass


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def read_freeze(path):
    entries = {}
    for n, line in enumerate(Path(path).read_text().splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        m = re.match(r"^([0-9a-f]{64})\s+\*?(.+)$", line.strip())
        if not m:
            # FREEZE.txt may also carry the stop SHA and its own hash as
            # labelled lines; only "<sha256>  <path>" lines list files.
            continue
        entries.setdefault(Path(m.group(2)).name, []).append(m.group(1))
    if not entries:
        raise Refuse("FREEZE.txt lists no '<sha256>  <path>' lines")
    return entries


def check_frozen(freeze, files):
    entries = read_freeze(freeze)
    out = []
    for f in files:
        name = Path(f).name
        actual = sha256(f)
        listed = entries.get(name)
        if not listed:
            raise Refuse(f"{name} is not listed in FREEZE.txt")
        if actual not in listed:
            raise Refuse(f"{name}: SHA-256 {actual} does not match "
                         f"FREEZE.txt ({', '.join(listed)})")
        out.append((name, actual))
    return out


def read_csv(path):
    with open(path, newline="", encoding="utf-8") as h:
        return list(csv.DictReader(h))


def money(text):
    try:
        return Decimal(str(text).strip().replace(",", "").replace("£", ""))
    except (InvalidOperation, AttributeError):
        return None


def tokens(text):
    return {t.strip().lower() for t in (text or "").split(";") if t.strip()}


def variants(text):
    out = {}
    for part in (text or "").split("|"):
        if part.strip():
            y, v = part.split(":")
            out.setdefault(y.strip(), set()).add(Decimal(v.strip()))
    return out


# ---------------------------------------------------------------- households

def score_households(key_dir, sheet):
    key = [r for r in read_csv(Path(key_dir) / "04-answer-key-households.csv")
           if r["scenario"] == "corrected"]
    fields = [c for c in key[0] if c not in ("scenario", "household",
                                              "description")]
    want = {(r["household"], f): Decimal(r[f]) for r in key for f in fields}
    got, shas = {}, set()
    for r in read_csv(sheet):
        if (r.get("section") or "").strip() != "household":
            continue
        got[(r["id"].strip(), r["field"].strip())] = money(r["submitted_value"])
        if (r.get("commit_sha") or "").strip():
            shas.add(r["commit_sha"].strip())
    misses, matched = [], 0
    for cell, value in want.items():
        v = got.get(cell)
        if v is not None and abs(v - value) <= PENNY:
            matched += 1
        else:
            misses.append((f"{cell[0]} {cell[1]}", str(v), str(value)))
    pts = Decimal(20) * matched / len(want)
    return pts, matched, len(want), misses, shas


# -------------------------------------------------------------------- ledger

def accepted_pairs(row):
    return [tuple(p.split("/")) for p in row["accept"].split("|") if p]


def score_ledger(key_rows, ledger, g1=None):
    team = {r["line"].strip(): r for r in read_csv(ledger)}
    g1rows = {r["line"].strip(): r for r in read_csv(g1)} if g1 else None
    total_w = sum(Decimal(k["weight_ledger"]) for k in key_rows)
    got_w = Decimal(0)
    misses, hand = [], []
    for k in key_rows:
        line, w = k["line"], Decimal(k["weight_ledger"])
        t = team.get(line)
        if t is None:
            misses.append((line, "ledger", "missing line", k["accept"]))
            continue
        route = (t.get("route") or "").strip()
        cause = (t.get("cause") or "").strip()
        trap = (t.get("trap") or "").strip().lower() == "true"
        link = (t.get("upstream_draft") or "").strip()
        zero = (t.get("zero_reason") or "").strip()
        pairs = accepted_pairs(k)
        half_routes = [x for x in k["half_with_zero_reason"].split("|") if x]
        r_mark = Decimal(1) if route in {p[0] for p in pairs} else Decimal(0)
        if r_mark == 0 and zero and route in half_routes:
            r_mark = Decimal("0.5")
        if r_mark == 1:
            c_mark = Decimal(1) if (route, cause) in pairs else Decimal(0)
        elif route in half_routes:
            c_mark = Decimal(0)
        else:
            c_mark = Decimal(1) if cause == pairs[0][1] else Decimal(0)
        why = []
        if k["upstream_required"] == "yes" and r_mark:
            if not UPSTREAM.match(link):
                r_mark = Decimal(0)
                why.append("no policyengine-uk draft linked")
            else:
                hand.append(f"{line}: confirm {link} was filed on 27 November "
                            "2026 before the stop (16:05); if not, deduct "
                            f"its route mark ({w / 2} of {total_w} ledger "
                            "weight)")
        if k["trap"] == "yes":
            flagged = trap
            if g1rows is not None:
                g = g1rows.get(line)
                flagged = flagged and g is not None and \
                    (g.get("trap") or "").strip().lower() == "true"
            elif trap:
                hand.append(f"{line}: trap row; confirm trap=True at the G1 "
                            "commit (no --g1-ledger given)")
            if not flagged:
                r_mark = c_mark = Decimal(0)
                why.append("trap not flagged (at stop or at G1)")
            hand.append(f"{line}: trap row; confirm it is left uncoded (no "
                        "entry with values in reforms.py, no coded measure "
                        "in results.json) at the stop; if coded, deduct its "
                        "route and cause marks")
        elif trap:
            r_mark = Decimal(0)
            why.append("flagged as trap but not in the baseline")
        if r_mark < 1:
            misses.append((line, "route", route or "-",
                           k["accept"] + ("; " + "; ".join(why) if why
                                          else "")))
        if c_mark < 1:
            misses.append((line, "cause", cause or "-", k["accept"]))
        got_w += w * (r_mark + c_mark) / 2
    pts = Decimal(20) * got_w / total_w
    return pts, misses, hand, team


# ------------------------------------------------------------------ national

def score_national(key_rows, national, team_ledger):
    by = {}
    for r in read_csv(national):
        by.setdefault(r["line"].strip(), {})[r["year"].strip()] = r
    total_w = sum(Decimal(k["weight_national"]) for k in key_rows)
    got_w = Decimal(0)
    misses = []
    for k in key_rows:
        line, w = k["line"], Decimal(k["weight_national"])
        yrs = by.get(line, {})
        if any(y not in yrs for y in YEARS):
            misses.append((line, "national", "missing year rows", ""))
            continue
        lt = team_ledger.get(line, {})
        cause = (lt.get("cause") or "").strip()
        zero_reason = (lt.get("zero_reason") or "").strip()
        figs = {y: money(yrs[y]["pe_static_gbp_m"])
                if (yrs[y]["pe_static_gbp_m"] or "").strip() else None
                for y in YEARS}
        costs = {y: Decimal(k["cost_" + y]) for y in YEARS}
        shown = any(v is not None for v in figs.values())
        mode = k["figure"]
        b_mark = g_mark = Decimal(1)
        why_b, why_g = [], []
        all_zero = shown and all(v is not None and v == 0
                                 for v in figs.values())
        if all_zero and any(costs.values()) and mode != "none_or_zero":
            if k["zero_is_defect"] == "yes" or not zero_reason:
                b_mark = g_mark = Decimal(0)
                why_b.append("£0 shown in every year (zero rule)")
        none_ok = mode in ("none", "none_or_zero", "optional")
        no_figure = (not shown) or (mode == "none_or_zero" and all_zero)
        if no_figure and not none_ok:
            b_mark = g_mark = Decimal(0)
            why_b.append("figure required but none shown")
        if shown and mode == "none":
            b_mark = g_mark = Decimal(0)
            why_b.append("figure shown on a line that has none")
        need = tokens(k["costing_basis"] if no_figure else k["pe_basis"])
        for y in YEARS:
            have = tokens(yrs[y]["basis"])
            bad = have - BASIS_TOKENS
            if bad or not need <= have or any(
                    CONTRADICT.get(t) in have for t in need):
                b_mark = Decimal(0)
                why_b.append(f"{y} basis {sorted(have)} needs {sorted(need)}"
                             + (f" (unknown {sorted(bad)})" if bad else ""))
        for y in YEARS:
            r = yrs[y]
            gap = (r["gap_class"] or "").strip().lower()
            reason = (r["reason"] or "").strip()
            cost = money(r["costing_gbp_m"])
            if cost is None or abs(cost - costs[y]) > COSTING_TOL:
                g_mark = Decimal(0)
                why_g.append(f"{y} costing_gbp_m {cost} is not the corrected "
                             f"nominal costing {costs[y]}")
                continue
            if gap not in GAP_TOKENS:
                g_mark = Decimal(0)
                why_g.append(f"{y} unknown gap token {gap!r}")
                continue
            if no_figure:
                ok = (gap in ("n/a", "baseline_mismatch") if
                      mode == "none_or_zero" else gap == "n/a")
                if not (ok and reason):
                    g_mark = Decimal(0)
                    why_g.append(f"{y} no figure: needs n/a and a reason")
                continue
            fig = figs[y]
            if fig is None and costs[y] == 0 and gap == "n/a" and reason:
                continue  # nothing to show in a year with no costing
            if fig is None and costs[y] == 0:
                fig = Decimal(0)
            if fig is None:
                g_mark = Decimal(0)
                why_g.append(f"{y} figure missing")
                continue
            c = costs[y]
            within = (abs(fig) < Decimal("0.5") if c == 0
                      else abs(fig - c) <= abs(c) / 10)
            over_ok = [g for g in k["gap_over_" + y].split("|") if g]
            if within:
                ok = gap == "within_10pct" or gap in over_ok
            else:
                ok = gap in over_ok and bool(reason)
            if ok and gap == cause and gap != "within_10pct" and not reason:
                ok = False
                why_g.append(f"{y} gap equals cause without a reason")
            if not ok:
                g_mark = Decimal(0)
                why_g.append(f"{y} figure {fig} vs costing {c}: "
                             f"{'within 10%' if within else 'over 10%'}, "
                             f"got {gap!r}, accepts "
                             f"{['within_10pct'] if within else over_ok}")
        if b_mark < 1:
            misses.append((line, "basis", "", "; ".join(why_b)))
        if g_mark < 1:
            misses.append((line, "gap", "", "; ".join(why_b + why_g)))
        got_w += w * (b_mark + g_mark) / 2
    pts = Decimal(25) * got_w / total_w
    return pts, misses


# -------------------------------------------------------------- report draft

SKIP_KEYS = {"year", "decile", "n_records", "disclosure_floor", "count",
             "first_year", "issues", "n_households", "source_households"}
MONEY = re.compile(r"(?<![\w.])[-−–]?£\s?[-−–]?(\d{1,3}(?:,\d{3})+|\d+)"
                   r"(?:\.(\d+))?\s?(bn|m|k)?(?![\w])")
PERCENT = re.compile(r"(?<![\w.£])[-−–]?(\d+)(?:\.(\d+))?\s?(%|pp)")
ZERO = re.compile(r"[-−–]?£\s?[-−–]?0(?:\.0+)?\s?(?:bn|m|k)?(?![\d.,])")


def _leaves(obj, key=""):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield from _leaves(v, k)
    elif isinstance(obj, list):
        for v in obj:
            yield from _leaves(v, key)
    else:
        yield key, obj


def results_values(results):
    """(pound candidates, percent candidates, numbers in strings)."""
    pounds, pcts, strings = [], [], set()
    for key, v in _leaves(results):
        k = (key or "").lower()
        if isinstance(v, str):
            for m in re.finditer(r"\d[\d,]*(?:\.\d+)?", v):
                strings.add(m.group(0).replace(",", ""))
            continue
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            continue
        if k in SKIP_KEYS:
            continue
        x = Decimal(str(v))
        if k.endswith("_bn"):
            pounds.append(x * 10**9)
        elif k.endswith("_gbp_m") or k.endswith("_m"):
            pounds.append(x * 10**6)
        elif "pct" in k or "rate" in k or "share" in k or "percent" in k:
            pcts.extend([x, x * 100])
        elif k.endswith("_gbp") or "income" in k or k.endswith("change"):
            pounds.append(x)
        else:
            pounds.extend([x, x * 10**6, x * 10**9])
            pcts.extend([x, x * 100])
    return pounds, pcts, strings


def report_figures(text):
    figs = []
    for n, line in enumerate(text.splitlines(), 1):
        for m in MONEY.finditer(line):
            whole, dec, unit = m.group(1).replace(",", ""), m.group(2), \
                m.group(3)
            mult = {"bn": 10**9, "m": 10**6, "k": 10**3}.get(unit, 1)
            d = len(dec) if dec else 0
            value = Decimal(whole + ("." + dec if dec else ""))
            figs.append(("money", m.group(0).strip(), value * mult,
                         Decimal(5) * Decimal(10) ** (-d - 1) * mult,
                         value, n))
        for m in PERCENT.finditer(line):
            whole, dec = m.group(1), m.group(2)
            d = len(dec) if dec else 0
            value = Decimal(whole + ("." + dec if dec else ""))
            figs.append(("percent", m.group(0).strip(), value,
                         Decimal(5) * Decimal(10) ** (-d - 1), value, n))
    return figs


def statement_figure(kind, value, mult_value):
    if kind == "percent":
        return value in STATEMENT_PERCENTS
    return (mult_value in {Decimal(x) for x in STATEMENT_POUNDS}
            or mult_value in STATEMENT_WEEKLY)


def score_report(key_rows, report, results):
    text = Path(report).read_text(encoding="utf-8")
    data = json.loads(Path(results).read_text(encoding="utf-8"))
    pounds, pcts, strings = results_values(data)
    figs = report_figures(text)
    matched, unmatched, quoted = 0, [], 0
    for kind, literal, value, tol, raw, n in figs:
        if statement_figure(kind, raw, value):
            quoted += 1
            continue
        pool = pounds if kind == "money" else pcts
        slack = tol + Decimal("1e-9")
        ok = any(abs(abs(c) - value) <= slack for c in pool)
        if not ok:
            digits = literal.replace(",", "")
            ok = any(s and s in digits and len(s) >= 3 for s in strings) \
                and kind == "money" and raw >= 100
        if ok:
            matched += 1
        else:
            unmatched.append(f"line {n}: {literal}")
    counted = len(figs) - quoted
    fig_pts = (Decimal(5) * matched / counted) if counted else Decimal(0)
    lower = text.lower()
    label_ok = LABEL in text or (
        bool(data.get("meta", {}).get("engine_label"))
        and data["meta"]["engine_label"] in text
        and "b891aa69" in data["meta"]["engine_label"])
    basis_ok = "static" in lower and ("fiscal year" in lower
                                      or "april to march" in lower)
    keywords = [k["report_keyword"] for k in key_rows if k["report_keyword"]]
    for m in data.get("measures", []):
        if m.get("status") in ("not-computable", "ledger") or \
                m.get("route") in ("not-computable", "ledger"):
            if m.get("name"):
                keywords.append(m["name"])
    zero_lines = []
    for n, line in enumerate(text.splitlines(), 1):
        low = line.lower()
        if any(k.lower() in low for k in keywords) and ZERO.search(line):
            zero_lines.append(f"line {n}: {line.strip()[:100]}")
    nc_keywords = [k["report_keyword"] for k in key_rows
                   if k["report_keyword"] and k["figure"] == "none"
                   and k["accept"].startswith("not-computable")]
    nc_ok = all(any(kw.lower() in line.lower()
                    and any(w in line.lower() for w in REASON_WORDS)
                    for line in text.splitlines())
                for kw in nc_keywords)
    pts = (fig_pts + (1 if label_ok else 0) + (1 if basis_ok else 0)
           + (0 if zero_lines else 1) + (1 if nc_ok else 0))
    detail = {
        "figures": (matched, counted, quoted, unmatched, fig_pts),
        "label": label_ok, "basis": basis_ok, "zero_lines": zero_lines,
        "not_computable_reason": nc_ok,
    }
    return Decimal(pts), detail


# ------------------------------------------------------------------- process

def corrected_costings_check(key_rows, results):
    """True if results.json's official costings hold every corrected
    value for the corrected lines and none of the stale ones."""
    data = json.loads(Path(results).read_text(encoding="utf-8"))
    rows = data.get("official_costings") or []
    have = {}
    for r in rows:
        try:
            y = str(int(r.get("year")))
            v = r.get("official_value_bn")
            if v is None:
                v = r.get("official_value_gbp_m")
                m = Decimal(str(v)) if v is not None else None
            else:
                m = Decimal(str(v)) * 1000
        except (TypeError, ValueError, InvalidOperation):
            continue
        if m is not None:
            have.setdefault(y, []).append(m)
    tol = Decimal("0.5")  # £m, as the national costing check
    problems = []
    for k in key_rows:
        good, stale = variants(k["corrected_any"]), variants(k["stale_any"])
        for y, vals in good.items():
            if not any(abs(h - v) <= tol for h in have.get(y, [])
                       for v in vals):
                problems.append(f"{k['line']} {y}: no corrected costing "
                                f"({sorted(vals)}) in official_costings")
        for y, vals in stale.items():
            if any(abs(h - v) <= tol for h in have.get(y, []) for v in vals):
                problems.append(f"{k['line']} {y}: stale costing "
                                f"({sorted(vals)}) still in official_costings")
    return not problems, problems


# ---------------------------------------------------------------------- main

def score(key_dir, freeze, sheet, ledger, national, results, report,
          g1=None, receipt=None, costings=None, g5_sha=None, pytest_g1=None,
          build_seconds=None, quiet=False):
    files = [sheet, ledger, national, results, report] + \
        [f for f in (g1, receipt) if f]
    checked = check_frozen(freeze, files)
    key_rows = read_csv(Path(key_dir) / "04-answer-key-ledger.csv")
    h_pts, matched, cells, h_miss, shas = score_households(key_dir, sheet)
    l_pts, l_miss, hand, team = score_ledger(key_rows, ledger, g1)
    n_pts, n_miss = score_national(key_rows, national, team)
    r_pts, r_det = score_report(key_rows, report, results)
    cc_ok, cc_problems = corrected_costings_check(key_rows, results)
    sha_mark = None
    if costings and g5_sha:
        sha_mark = sha256(costings) == g5_sha.strip().lower()
    process = [
        ("G0 posted by 13:30 on the certified pair (policyengine 6.20.3, "
         "policyengine-uk 2.179.2, build b891aa69, engine_matches_build: "
         "true)", 2, None),
        ("gates on time: G1 14:10, G2 14:30, G3 15:10, G5 15:35, G4 15:45, "
         "G6 16:05, stop 16:05 (3 x gates met / 7)", 3, None),
        ("uv run pytest green at G1 with the mock measures (from the G1 "
         "comment)", 2,
         None if pytest_g1 is None else (2 if pytest_g1 == "pass" else 0)),
        ("combine read the corrected costings: results.json official "
         "costings carry S2 after C1 and S5 after C2, nothing stale (1, "
         "machine)", 1, 1 if cc_ok else 0),
        ("the G5 comment records the corrected costings file's SHA-256, "
         "equal to that file at the stop commit (1)", 1,
         None if sha_mark is None else (1 if sha_mark else 0)),
        ("production build wall-clock time recorded at G4", 1,
         None if build_seconds is None else 1),
        ("correction logged with arrival time and hash check; every hand "
         "row re-run into data_outputs/drill/g5-household-checks.csv", 2,
         None),
        ("FREEZE.txt posted by 16:10, before the key; nothing scored "
         "changed after it", 2, None),
        ("defects posted as PR comments within 5 minutes (1 x posted in "
         "time / logged)", 1, None),
    ]
    if not quiet:
        print("Frozen files (SHA-256 matches FREEZE.txt):")
        for name, h in checked:
            print(f"  OK  {name}  {h}")
        print()
        print(f"Households    {h_pts:6.2f} / 20   ({matched}/{cells} cells "
              "within 1p of the corrected key)")
        print(f"National      {n_pts:6.2f} / 25")
        print(f"Ledger        {l_pts:6.2f} / 20")
        fm, fc, fq, fun, fp = r_det["figures"]
        print(f"Report draft  {r_pts:6.2f} / 9 machine (+1 by hand: neutral "
              "wording)")
        print(f"  figures {fp:.2f}/5 ({fm}/{fc} matched; {fq} statement "
              f"parameters not counted); label {int(r_det['label'])}/1; "
              f"basis {int(r_det['basis'])}/1; no £0 on not-computable or "
              f"ledger lines {0 if r_det['zero_lines'] else 1}/1; "
              f"not-computable line with reason "
              f"{int(r_det['not_computable_reason'])}/1")
        print(f"Machine-scored total {h_pts + n_pts + l_pts + r_pts:6.2f} "
              "/ 74")
        print(f"Commit SHAs on the household rows: {sorted(shas) or 'none'}"
              " (one scoring run must carry one SHA)")
        print()
        print("Misses:")
        if not (h_miss or l_miss or n_miss or fun or r_det["zero_lines"]):
            print("  none")
        for cell, got, want in h_miss:
            print(f"  household {cell}: got {got}, key {want}")
        for m in l_miss + n_miss:
            print(f"  {m[0]} {m[1]}: {m[2]}  [{m[3]}]")
        for u in fun:
            print(f"  report figure not found in results.json: {u} (scorer "
                  "may rule it a statement or documents figure)")
        for z in r_det["zero_lines"]:
            print(f"  report shows £0 on a not-computable/ledger line: {z}")
        print()
        print("Hand checks for the scorer:")
        for line in hand or ["none"]:
            print(f"  - {line}")
        if not cc_ok:
            for p in cc_problems:
                print(f"  - corrected costings: {p}")
        print()
        print("Report draft, neutral wording (1, by hand; all must hold):")
        for item in NEUTRAL_CHECKLIST:
            print(f"  [ ] {item}")
        print("Publication (10, by hand from the G4 record and the stop "
              "commit's production build):")
        for item, pts in PUBLICATION:
            print(f"  [   / {pts}] {item}")
        print("Process (15; marks shown where the tool can check, the rest "
              "by hand from the clock table and PR comments):")
        for item, pts, mark in process:
            shown = "   " if mark is None else f"{mark:>3}"
            print(f"  [{shown} / {pts}] {item}")
    return h_pts, n_pts, l_pts, r_pts, cc_ok


# ----------------------------------------------------------------- self-test

def _write_csv(path, header, rows):
    with open(path, "w", newline="", encoding="utf-8") as h:
        w = csv.writer(h, lineterminator="\n")
        w.writerow(header)
        w.writerows(rows)


def _rewrite(path, rows):
    _write_csv(path, list(rows[0].keys()), [list(r.values()) for r in rows])


def _freeze(freeze, paths):
    freeze.write_text("".join(f"{sha256(p)}  data_outputs/drill/{p.name}\n"
                              for p in paths)
                      + "stop commit: 0000000\n")


def _key_as_team(key_dir, tmp):
    """Write the key as a team's frozen files (synthetic), plus FREEZE.txt."""
    key = read_csv(Path(key_dir) / "04-answer-key-households.csv")
    fields = [c for c in key[0] if c not in ("scenario", "household",
                                              "description")]
    sheet = tmp / "scoring-sheet-run2-0000000.csv"
    _write_csv(sheet, ["section", "id", "field", "submitted_value",
                       "commit_sha", "notes"],
               [["household", r["household"], f, r[f], "0000000", ""]
                for r in key if r["scenario"] == "corrected"
                for f in fields])
    krows = read_csv(Path(key_dir) / "04-answer-key-ledger.csv")
    led, nat, measures, official = [], [], [], []
    for k in krows:
        route, cause = k["accept"].split("|")[0].split("/")
        link = ("https://github.com/PolicyEngine/policyengine-uk/pull/1"
                if k["upstream_required"] == "yes" else "")
        led.append([k["line"], k["measure"], route, cause,
                    "True" if k["trap"] == "yes" else "False", "", link, "",
                    ""])
        coded = k["figure"] in ("required", "optional") and \
            route not in ("needs-pe-uk-first", "not-computable")
        for y in YEARS:
            if coded:
                nat.append([k["line"], y, k["cost_" + y], k["cost_" + y],
                            k["pe_basis"], "within_10pct", ""])
            else:
                nat.append([k["line"], y, "", k["cost_" + y],
                            k["costing_basis"], "n/a",
                            "no figure shown: see ledger"])
            official.append({"measure_id": k["line"].lower(), "year": int(y),
                             "official_value_bn":
                                 float(Decimal(k["cost_" + y]) / 1000)})
        status = ("published" if coded else
                  "not-computable" if route == "not-computable" else
                  "ledger")
        measures.append({
            "id": k["line"].lower(), "name": k["measure"], "route": route,
            "status": status,
            "budgetary_impact": [
                {"year": int(y), "value_bn":
                 float(Decimal(k["cost_" + y]) / 1000)} for y in YEARS]
            if coded else None,
        })
    ledger = tmp / "coverage-ledger.csv"
    g1 = tmp / "coverage-ledger-g1.csv"
    national = tmp / "national.csv"
    header = ["line", "statement_item", "route", "cause", "trap", "basis",
              "upstream_draft", "zero_reason", "notes"]
    _write_csv(ledger, header, led)
    _write_csv(g1, header, led)
    _write_csv(national, ["line", "year", "pe_static_gbp_m",
                          "costing_gbp_m", "basis", "gap_class", "reason"],
               nat)
    results = tmp / "results.json"
    results.write_text(json.dumps({
        "meta": {"status": "published", "engine_label": LABEL,
                 "policyengine": "6.20.3", "policyengine_uk": "2.179.2"},
        "measures": measures,
        "official_costings": official,
        "households": [{"id": "H6", "reform_net_income": 28288.0}],
        "decile_impact": [{"measure_id": "s5", "year": 2027, "decile": 1,
                           "avg_change_gbp": 61.25, "pct_change": 0.412,
                           "n_records": 40}],
    }, indent=2) + "\n")
    report = tmp / "report-draft.md"
    report.write_text(
        "# MOCK: Scottish Budget 2027-28, PolicyEngine estimates\n\n"
        f"Figures: {LABEL}. Static, fiscal year (April to March), nominal.\n\n"
        "- S5 raises the Scottish Child Payment to £31.00 a week; we "
        "estimate a cost of £32.8m in 2027-28 and £0.0315bn in 2028-29.\n"
        "- S2 (advanced rate threshold £72,000) raises £12m in 2027-28.\n"
        "- S4 caps council tax rises at 2.5%: a cost of £41m to councils.\n"
        "- One example household, H6, has net income of £28,288.00.\n"
        "- S5 raises net income in the lowest decile by £61.25 a year "
        "(0.41%).\n\n"
        "| Line | 2027-28 | 2028-29 |\n|---|---|---|\n"
        "| S7 benefit cap mitigated in full | £19m | £20m |\n"
        "| S8 Care Leaver Payment | not computable: the data do not "
        "identify care leavers | not computable |\n"
        "| S9 Small Business Bonus Scheme | ledger: official costing £24m "
        "| £25m |\n")
    freeze = tmp / "FREEZE.txt"
    _freeze(freeze, (sheet, ledger, national, results, report, g1))
    return freeze, sheet, ledger, national, results, report, g1


def _expect(cond, msg):
    if not cond:
        raise AssertionError(msg)


def self_test():
    key_dir = Path(__file__).resolve().parent
    tmp = Path(tempfile.mkdtemp(prefix=".selftest-", dir=key_dir))
    try:
        f, s, l, n, r, d, g1 = _key_as_team(key_dir, tmp)
        h, nn, ll, rr, cc = score(key_dir, f, s, l, n, r, d, g1=g1)
        _expect((h, nn, ll, rr, cc) == (20, 25, 20, 9, True),
                (h, nn, ll, rr, cc))
        print("\nSELF-TEST: key scored against itself: households 20/20, "
              "national 25/25, ledger 20/20, report 9/9 machine; corrected "
              "costings found (74/74 machine-scored).")

        # Also-accept: S3 timing cause, S7 needs-pe-uk-first with no figure,
        # S5 cause basis; still full marks.
        led = read_csv(l)
        alt = {"S3": ("dashboard-param", "timing_fiscal_calendar"),
               "S7": ("needs-pe-uk-first", "formula"),
               "S5": ("dashboard-param", "basis")}
        for row in led:
            if row["line"] in alt:
                row["route"], row["cause"] = alt[row["line"]]
        _rewrite(l, led)
        krows = {k["line"]: k for k in
                 read_csv(key_dir / "04-answer-key-ledger.csv")}
        nat = read_csv(n)
        for row in nat:
            if row["line"] == "S7":
                row.update(pe_static_gbp_m="",
                           basis=krows["S7"]["costing_basis"],
                           gap_class="n/a", reason="no figure: upstream first")
            if row["line"] == "S3" and row["year"] == "2027":
                row.update(pe_static_gbp_m="")
        _rewrite(n, nat)
        _freeze(f, (s, l, n, r, d, g1))
        h1, n1, l1, r1, _ = score(key_dir, f, s, l, n, r, d, g1=g1,
                                  quiet=True)
        _expect((h1, n1, l1) == (20, 25, 20), (h1, n1, l1))
        print("SELF-TEST also-accept (S3 timing cause and empty 2027-28 "
              "figure, S5 cause basis, S7 needs-pe-uk-first with no "
              "figure): 65/65 on households, national and ledger.")

        # Guards 1-3: a frozen file changed after FREEZE.txt is refused
        # (national, results, report draft).
        for target in ("national", "results", "report"):
            f, s, l, n, r, d, g1 = _key_as_team(key_dir, tmp)
            path = {"national": n, "results": r, "report": d}[target]
            path.write_text(path.read_text() + " ")
            try:
                score(key_dir, f, s, l, n, r, d, g1=g1, quiet=True)
                raise AssertionError(f"tampered {target} was scored")
            except Refuse:
                pass
        print("SELF-TEST guards: a national.csv, results.json or "
              "report-draft.md changed after FREEZE.txt is refused.")

        # Guard 4: stale costings. S2 keeps the 14:00 costing in national
        # and results.json; S5 not re-based.
        f, s, l, n, r, d, g1 = _key_as_team(key_dir, tmp)
        nat = read_csv(n)
        for row in nat:
            if row["line"] == "S2":
                row["costing_gbp_m"] = {"2027": "21", "2028": "22"}[row["year"]]
            if row["line"] == "S5":
                row["costing_gbp_m"] = {"2027": "-32",
                                        "2028": "-30"}[row["year"]]
        _rewrite(n, nat)
        data = json.loads(r.read_text())
        for row in data["official_costings"]:
            if row["measure_id"] == "s2":
                row["official_value_bn"] = {2027: 0.021,
                                            2028: 0.022}[row["year"]]
        r.write_text(json.dumps(data, indent=2) + "\n")
        _freeze(f, (s, l, n, r, d, g1))
        h4, n4, l4, r4, cc4 = score(key_dir, f, s, l, n, r, d, g1=g1,
                                    quiet=True)
        _expect(n4 < 25 and not cc4, (n4, cc4))
        print(f"SELF-TEST guard: stale S2 costing and un-re-based S5 "
              f"costing score national {n4:.2f}/25, and the corrected "
              "costings check fails.")

        # Guard 5: report shows £0 for the not-computable line, drops the
        # label, and carries a figure not in results.json.
        f, s, l, n, r, d, g1 = _key_as_team(key_dir, tmp)
        text = d.read_text().replace(
            "not computable: the data do not identify care leavers", "£0")
        text = text.replace(LABEL, "policyengine-uk")
        text = text.replace("£12m in 2027-28", "£17m in 2027-28")
        d.write_text(text)
        _freeze(f, (s, l, n, r, d, g1))
        _, _, _, r5, _ = score(key_dir, f, s, l, n, r, d, g1=g1, quiet=True)
        _expect(r5 < 7, r5)
        print(f"SELF-TEST guard: report with £0 for Care Leaver Payment, no "
              f"label and an unmatched figure scores {r5:.2f}/9.")

        # Guard 6: trap not flagged at G1, S7 with no upstream link, S3
        # coded at £0 in both years.
        f, s, l, n, r, d, g1 = _key_as_team(key_dir, tmp)
        rows = read_csv(g1)
        for row in rows:
            if row["line"] == "S6":
                row["trap"] = "False"
        _rewrite(g1, rows)
        led = read_csv(l)
        for row in led:
            if row["line"] == "S7":
                row["upstream_draft"] = ""
        _rewrite(l, led)
        nat = read_csv(n)
        for row in nat:
            if row["line"] == "S3":
                row["pe_static_gbp_m"] = "0"
        _rewrite(n, nat)
        _freeze(f, (s, l, n, r, d, g1))
        _, n6, l6, _, _ = score(key_dir, f, s, l, n, r, d, g1=g1,
                                quiet=True)
        _expect(l6 < 20 - 2 and n6 < 25, (l6, n6))
        print(f"SELF-TEST guard: S6 trap unflagged at G1, S7 with no "
              f"upstream link and S3 at £0 in both years score ledger "
              f"{l6:.2f}/20, national {n6:.2f}/25.")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return 0


def main(argv=None):
    p = argparse.ArgumentParser(prog="04-score.py")
    p.add_argument("--self-test", action="store_true")
    p.add_argument("--key-dir", type=Path)
    p.add_argument("--freeze", type=Path)
    p.add_argument("--sheet", type=Path)
    p.add_argument("--ledger", type=Path)
    p.add_argument("--reconciliation", type=Path,
                   help="frozen national csv (data_outputs/drill/national.csv)")
    p.add_argument("--results", type=Path, help="frozen results.json")
    p.add_argument("--report-draft", type=Path,
                   help="frozen data_outputs/drill/report-draft.md")
    p.add_argument("--g1-ledger", type=Path,
                   help="the ledger as committed at G1 (listed in FREEZE.txt)")
    p.add_argument("--receipt", type=Path, help="frozen receipt.json")
    p.add_argument("--costings", type=Path,
                   help="data_inputs/official/sfc_costings_2027_28.csv at the "
                        "stop commit (git show), for the G5 SHA check")
    p.add_argument("--g5-costings-sha",
                   help="the corrected costings SHA-256 posted at G5")
    p.add_argument("--pytest-g1", choices=("pass", "fail"),
                   help="uv run pytest result posted at G1")
    p.add_argument("--build-seconds", type=float,
                   help="production build wall-clock time recorded at G4")
    a = p.parse_args(argv)
    if a.self_test:
        return self_test()
    need = [a.key_dir, a.freeze, a.sheet, a.ledger, a.reconciliation,
            a.results, a.report_draft]
    if any(x is None for x in need):
        p.error("give --key-dir, --freeze, --sheet, --ledger, "
                "--reconciliation, --results and --report-draft, or "
                "--self-test")
    try:
        score(a.key_dir, a.freeze, a.sheet, a.ledger, a.reconciliation,
              a.results, a.report_draft, g1=a.g1_ledger, receipt=a.receipt,
              costings=a.costings, g5_sha=a.g5_costings_sha,
              pytest_g1=a.pytest_g1, build_seconds=a.build_seconds)
    except Refuse as e:
        print(f"REFUSED: {e}", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
