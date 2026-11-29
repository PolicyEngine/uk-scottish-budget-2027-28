"""MOCK drill 13 (Scottish Budget 2027-28, rehearsed Friday 27 November 2026).

Regenerates 04-answer-key-households.csv from the released household file,
on the certified pair: policyengine 6.20.3, which pins policyengine-uk
2.179.2 (policyengine-core 3.34.10). Household simulations only: no
dataset is loaded, so it needs no HUGGING_FACE_TOKEN and no heavy lock.

Every household attribute is read from 02-households.csv in this folder
(adults, ages, earnings, children's ages, council tax band, tenure, rent,
benefits received, and "married" as the first note for a married couple). Nothing about a household is written into this script.
A row the script cannot read in full stops it with an error.

Run with the interpreter that holds exactly the certified pair:

  /Users/vahid/uk-milburn-review-dashboard/.venv/bin/python -I \
      generate_household_key.py | diff - 04-answer-key-households.csv

The script refuses to run on any other policyengine or policyengine-uk
version. Only the CSV goes to stdout; the versions go to stderr.

Fields (the level under the announced policy, 2027-28, as the engine and
the repo read year 2027):
- scottish_income_tax_2027_28: engine ``income_tax``, all adults. Also
  recomputed here in Decimal from the statement's schedule; the two must
  agree within half a penny or the script stops. A married couple in which
  one spouse has income at or below the personal allowance gets the
  Marriage Allowance (1,260 at 20%), as the engine applies it by default.
- universal_credit_2027_28: engine ``universal_credit`` (after the
  benefit cap), benefit unit.
- scottish_child_payment_2027_28: engine ``scottish_child_payment``.
- benefit_cap_mitigation_2027_28: the S7 payment, full take-up: engine
  ``benefit_cap_reduction`` for the household (S7 pays exactly that).
- council_tax_2027_28: NOT an engine figure. ``council_tax`` is a stored
  input in policyengine-uk (a hand-built household returns 0.00), so this
  is the documents' arithmetic: Band D 2026-27 charge x (1 + cap) x band
  proportion / 360, rounded once.

Every money figure is rounded to the penny, half up, once at the end.
"""

import csv
import sys
import warnings
from decimal import ROUND_HALF_UP, Decimal as D
from importlib.metadata import version
from pathlib import Path

warnings.filterwarnings("ignore")

EXPECTED = {"policyengine": "6.20.3", "policyengine-uk": "2.179.2"}
HERE = Path(__file__).resolve().parent
HOUSEHOLDS = HERE / "02-households.csv"
YEAR = "2027"

SCOT = "gov.hmrc.income_tax.rates.scotland.rates"
SCP = "gov.social_security_scotland.scottish_child_payment.amount"
Y27 = "2027-01-01.2027-12-31"
Y28 = "2028-01-01.2028-12-31"
BOTH = "2027-01-01.2028-12-31"

PA = D(12570)
TAPER_START = D(100000)
RATES_2027 = [D("0.19"), D("0.20"), D("0.21"), D("0.42"), D("0.45"),
              D("0.48")]
HIGHER = D(31092)  # higher rate threshold above the allowance (frozen)
TOP = D(125140)
# Marriage Allowance: 10% of the personal allowance (1,260) transferred to a
# spouse who pays no more than the intermediate rate; relief at 20%.
MARRIAGE_ALLOWANCE = D(1260)
MARRIAGE_ALLOWANCE_RATE = D("0.20")

BAND_D_2026 = D("1560.00")
CAP_2027 = D("0.025")
PROPORTIONS = {"A": 240, "B": 280, "C": 320, "D": 360,
               "E": 473, "F": 585, "G": 705, "H": 882}

# Scenarios: as stated at 14:00 and as corrected at 15:15. Thresholds are
# above the personal allowance (the engine's encoding).
SCEN = {
    "statement": {"starter_top": D(4430), "basic_top": D(18030),
                  "advanced": D(57430)},
    "corrected": {"starter_top": D(4430), "basic_top": D(18030),
                  "advanced": D(59430)},
}

KNOWN_BENEFITS = {"none", "universal_credit", "council_tax_reduction"}
TENURES = {"RENT_FROM_COUNCIL", "RENT_FROM_HA", "RENT_PRIVATELY",
           "OWNED_OUTRIGHT", "OWNED_WITH_MORTGAGE"}

COLUMNS = [
    "scenario", "household", "description",
    "scottish_income_tax_2027_28",
    "universal_credit_2027_28",
    "scottish_child_payment_2027_28",
    "benefit_cap_mitigation_2027_28",
    "council_tax_2027_28",
]


def check_versions():
    found = {p: version(p) for p in EXPECTED}
    found["policyengine-core"] = version("policyengine-core")
    for pkg, want in EXPECTED.items():
        if found[pkg] != want:
            raise SystemExit(f"{pkg} {found[pkg]} installed; the key needs "
                             f"{want} (the certified pair)")
    print("versions: " + ", ".join(f"{k} {v}" for k, v in found.items()),
          file=sys.stderr)
    return found


def pen(x):
    return D(str(x)).quantize(D("0.01"), rounding=ROUND_HALF_UP)


def split(value, n, name, hid, cast):
    parts = [p.strip() for p in value.split(";")] if value.strip() else []
    if len(parts) != n:
        raise SystemExit(f"{hid}: {name} has {len(parts)} values, need {n}")
    return [cast(p) for p in parts]


def read_households(path=HOUSEHOLDS):
    with open(path, newline="", encoding="utf-8") as handle:
        rows = list(csv.DictReader(handle))
    out = []
    for r in rows:
        hid = r["household"]
        n = int(r["adults"])
        ages = split(r["adult_ages"], n, "adult_ages", hid, int)
        emp = split(r["employment_income_each"], n, "employment_income_each",
                    hid, int)
        kids = ([int(a) for a in r["children_ages"].split(";")]
                if r["children_ages"].strip() else [])
        band = r["council_tax_band"].strip()
        if band not in PROPORTIONS:
            raise SystemExit(f"{hid}: unknown council tax band {band!r}")
        tenure = r["tenure_type"].strip()
        if tenure not in TENURES:
            raise SystemExit(f"{hid}: unknown tenure {tenure!r}")
        benefits = {b.strip() for b in r["benefits_received"].split(";")}
        unknown = benefits - KNOWN_BENEFITS
        if unknown or not benefits:
            raise SystemExit(f"{hid}: unknown benefits {sorted(unknown)}")
        benefits.discard("none")
        out.append({
            "id": hid, "description": r["description"], "ages": ages,
            "employment": emp, "children": kids, "band": band,
            "tenure": tenure, "rent": int(r["annual_rent"]),
            "benefits": benefits,
            "married": n == 2 and "married" in r["notes"].split(";")[0],
        })
    return out


def situation(h):
    people = {}
    for i, (age, emp) in enumerate(zip(h["ages"], h["employment"])):
        people[f"adult_{i + 1}"] = {"age": {YEAR: age},
                                    "employment_income": {YEAR: emp}}
    for i, age in enumerate(h["children"]):
        people[f"child_{i + 1}"] = {"age": {YEAR: age}}
    members = list(people)
    household = {
        "members": members,
        "region": {YEAR: "SCOTLAND"},
        "council_tax_band": {YEAR: h["band"]},
        "tenure_type": {YEAR: h["tenure"]},
    }
    if h["rent"]:
        household["rent"] = {YEAR: h["rent"]}
    claims = "universal_credit" in h["benefits"]
    benunit = {"members": members}
    if not claims:
        benunit["would_claim_uc"] = {YEAR: False}
    return {
        "people": people,
        "benunits": {"benunit": benunit},
        "households": {"household": household},
    }


def scenario(p):
    from policyengine_uk.utils.scenario import Scenario

    return Scenario(parameter_changes={
        f"{SCOT}[1].threshold": {BOTH: float(p["starter_top"])},
        f"{SCOT}[2].threshold": {BOTH: float(p["basic_top"])},
        f"{SCOT}[4].threshold": {BOTH: float(p["advanced"])},
        f"{SCOT}[5].rate": {Y28: 0.49},  # S3: from 6 April 2028 only
        SCP: {Y27: 31.00, Y28: 32.00},
    })


def band_tax(thresholds, rates, taxable):
    tax = D(0)
    for i, rate in enumerate(rates):
        lo = thresholds[i]
        hi = thresholds[i + 1] if i + 1 < len(thresholds) else None
        top = taxable if hi is None else min(taxable, hi)
        if top > lo:
            tax += (top - lo) * rate
    return tax


def decimal_income_tax(h, p):
    thresholds = [D(0), p["starter_top"], p["basic_top"], HIGHER,
                  p["advanced"], TOP]
    taxes = []
    for e in h["employment"]:
        income = D(e)
        allowance = max(D(0), PA - max(D(0), income - TAPER_START) / 2)
        taxable = max(D(0), income - allowance)
        taxes.append(band_tax(thresholds, RATES_2027, taxable))
    incomes = [D(e) for e in h["employment"]]
    if h["married"] and len(incomes) == 2:
        lo, hi = sorted(range(2), key=lambda i: incomes[i])
        if incomes[lo] <= PA and incomes[hi] - PA <= HIGHER:
            taxes[hi] = max(D(0), taxes[hi] - MARRIAGE_ALLOWANCE
                            * MARRIAGE_ALLOWANCE_RATE)
    return sum(taxes, D(0)).quantize(D("0.01"), rounding=ROUND_HALF_UP)


def council_tax(h):
    band_d = (BAND_D_2026 * (1 + CAP_2027)).quantize(D("0.01"))
    return (band_d * PROPORTIONS[h["band"]] / 360).quantize(
        D("0.01"), rounding=ROUND_HALF_UP)


def rows(households):
    from policyengine_uk import Simulation

    for scen, p in SCEN.items():
        for h in households:
            sim = Simulation(situation=situation(h), scenario=scenario(p))

            def total(var):
                return pen(round(float(sim.calculate(var, int(YEAR)).sum()),
                                 6))

            tax = total("income_tax")
            check = decimal_income_tax(h, p)
            if abs(tax - check) > D("0.005"):
                raise SystemExit(f"{scen} {h['id']}: engine income tax {tax} "
                                 f"differs from the schedule's {check}")
            yield [scen, h["id"], h["description"], tax,
                   total("universal_credit"),
                   total("scottish_child_payment"),
                   total("benefit_cap_reduction"),
                   council_tax(h)]


def main():
    check_versions()
    households = read_households()
    w = csv.writer(sys.stdout, lineterminator="\n")
    w.writerow(COLUMNS)
    for r in rows(households):
        w.writerow([f"{x:.2f}" if isinstance(x, D) else x for x in r])


if __name__ == "__main__":
    main()
