"""Net income and marginal tax rates across the first adult's earnings.

Ported from the Autumn Budget 2026 dashboard's ``household_impact`` (its
earnings sweep), with the Scottish Child Payment and Council Tax Reduction
as parts of their own in place of the parts no measure here moves (the Warm
Home Discount, fuel duty and VAT, which fall in "other"). The arithmetic
only: ``household.calculate_together`` runs the engine, in one simulation a
side, and ``sweep_answer`` turns the two sides into what results.json's
``households[].sweep`` and the calculator's answer hold
(docs/RESULTS_SCHEMA.md).

Only the first adult's employment income varies; everything else is as the
household has it.
"""

# The points: £0 to £150,000, or to twice the first adult's earnings if
# that is more, in equal steps (£2,500 up to £75,000 of earnings).
SWEEP_POINTS = 61
SWEEP_MIN_MAX = 150_000

# The marginal rate at the first adult's own earnings: the change in net
# income when they earn this much more. The sweep's points are £2,500 or
# more apart, so the rate between two of them can average across a kink the
# household has not reached. £200, not less: from £60,000 to £80,000 the
# High Income Child Benefit Charge rises one percentage point per whole
# £200 of income, so a window under £200 usually sees no rise, or a doubled
# one across a step. Any £200 window crosses exactly one step.
OWN_RATE_STEP = 200

# The variables read to split the marginal rate into its parts, summed over
# the household. income_tax includes the Child Benefit charge (CB_HITC),
# which is taken out of it as a part of its own.
RATE_PART_VARIABLES = (
    "income_tax",
    "CB_HITC",
    "personal_allowance",
    "national_insurance",
    "student_loan_repayments",
    "universal_credit",
    "scottish_child_payment",
    "council_tax_benefit",
    "household_benefits",
)

# The parts of the marginal rate, in stacking order: each the share of an
# extra pound of the first adult's employment income that a tax takes or a
# benefit's withdrawal removes, and "other" the rest of the rate (pension
# contributions, other taxes and the rounding), so the parts add up to it.
MARGINAL_RATE_PARTS = (
    "income_tax",
    "child_benefit_charge",
    "personal_allowance_taper",
    "national_insurance",
    "student_loan",
    "universal_credit",
    "scottish_child_payment",
    "council_tax_reduction",
    "other_benefits",
    "other",
)

# The further variables that split net income into its parts: the model's
# net income is market income plus benefits less taxes and pension
# contributions.
NET_INCOME_LEVEL_VARIABLES = (
    "household_market_income",
    "pension_contributions",
    "child_benefit",
    "council_tax",
    "state_pension",
)

# The parts of net income at each point, in stacking order, each in £ with
# its sign (taxes negative): the first adult's employment income, the rest
# of market income, the benefits, then the taxes and deductions. The
# "other" benefits are the rest of household_benefits, and "other_taxes"
# the rest of net income, so the parts add up to it to the penny.
NET_INCOME_PARTS = (
    "employment_income",
    "other_income",
    "universal_credit",
    "child_benefit",
    "scottish_child_payment",
    "state_pension",
    "council_tax_reduction",
    "other_benefits",
    "income_tax",
    "national_insurance",
    "student_loan",
    "council_tax",
    "child_benefit_charge",
    "pension_contributions",
    "other_taxes",
)

LEVEL_VARIABLES = (*RATE_PART_VARIABLES, *NET_INCOME_LEVEL_VARIABLES)


def sweep_grid(earnings: float) -> list[float]:
    """The earnings a sweep computes net income at, £ a year."""
    top = max(SWEEP_MIN_MAX, 2 * earnings)
    return [
        round(top * i / (SWEEP_POINTS - 1), 2) for i in range(SWEEP_POINTS)
    ]


def _money(value: float) -> float:
    # (+ 0.0: no "-0.0" in an answer)
    return round(float(value), 2) + 0.0


def marginal_rates(grid: list[float], net: list[float]) -> list[float]:
    """The marginal effective tax rate between neighbouring points: the
    share of an extra pound of the first adult's employment income that
    does not reach household net income."""
    return [
        1 - (net[i + 1] - net[i]) / (grid[i + 1] - grid[i])
        for i in range(len(grid) - 1)
    ]


def own_rate(net: float, net_higher: float, step: float) -> float:
    """The marginal effective tax rate at the household's own earnings: the
    share of the next ``step`` pounds that does not reach its net income."""
    return 1 - (net_higher - net) / step


def rate_parts(step: float, total: float, low: dict, high: dict) -> dict:
    """A marginal rate ``total`` over ``step`` pounds of employment income,
    split into ``MARGINAL_RATE_PARTS`` from the ``RATE_PART_VARIABLES`` at
    the step's two ends (``low`` and ``high``).

    Each part is the change in its variable over the step, per pound: taxes
    as they rise, benefits as they fall. Income tax less the Child Benefit
    charge is split into its rate and the personal allowance taper: with
    the allowance falling by ``t`` per pound, the extra pound and the lost
    allowance are both taxed at the band's rate ``r``, so the tax rises by
    r(1 + t), of which r is the rate and r·t the taper. "other" is the rest
    of ``total``, so the parts add up to it exactly."""

    def rise(name):
        return (high[name] - low[name]) / step

    charge = rise("CB_HITC")
    tax = rise("income_tax") - charge
    taper = max(0.0, -rise("personal_allowance"))
    rate = tax / (1 + taper)
    named = {
        "universal_credit": -rise("universal_credit"),
        "scottish_child_payment": -rise("scottish_child_payment"),
        "council_tax_reduction": -rise("council_tax_benefit"),
    }
    part = {
        "income_tax": rate,
        "child_benefit_charge": charge,
        "personal_allowance_taper": tax - rate,
        "national_insurance": rise("national_insurance"),
        "student_loan": rise("student_loan_repayments"),
        **named,
        "other_benefits": -rise("household_benefits") - sum(named.values()),
    }
    part["other"] = total - sum(part.values())
    return part


def _at(levels: dict, index: int) -> dict:
    return {name: values[index] for name, values in levels.items()}


def sweep_rate_parts(
    grid: list[float], net: list[float], levels: dict
) -> list[dict]:
    """``rate_parts`` on each step of the sweep, adding up to
    ``marginal_rates``."""
    return [
        rate_parts(
            grid[i + 1] - grid[i], total, _at(levels, i), _at(levels, i + 1)
        )
        for i, total in enumerate(marginal_rates(grid, net))
    ]


def net_income_parts(earnings: float, net: float, levels: dict) -> dict:
    """Net income at one point split into ``NET_INCOME_PARTS``, in £ with
    taxes negative, from the variables read there (``levels``). Rounded to
    the penny, with "other_taxes" taking the rest, so the parts add up to
    net income as the answer reports it."""
    charge = levels["CB_HITC"]
    named_benefits = (
        levels["universal_credit"]
        + levels["child_benefit"]
        + levels["scottish_child_payment"]
        + levels["state_pension"]
        + levels["council_tax_benefit"]
    )
    part = {
        "employment_income": earnings,
        "other_income": levels["household_market_income"] - earnings,
        "universal_credit": levels["universal_credit"],
        "child_benefit": levels["child_benefit"],
        "scottish_child_payment": levels["scottish_child_payment"],
        "state_pension": levels["state_pension"],
        "council_tax_reduction": levels["council_tax_benefit"],
        "other_benefits": levels["household_benefits"] - named_benefits,
        "income_tax": -(levels["income_tax"] - charge),
        "national_insurance": -levels["national_insurance"],
        "student_loan": -levels["student_loan_repayments"],
        "council_tax": -levels["council_tax"],
        "child_benefit_charge": -charge,
        "pension_contributions": -levels["pension_contributions"],
    }
    out = {name: _money(value) for name, value in part.items()}
    out["other_taxes"] = _money(_money(net) - sum(out.values()))
    return out


def sweep_net_income_parts(
    grid: list[float], net: list[float], levels: dict
) -> list[dict]:
    """``net_income_parts`` at each point of the sweep."""
    return [
        net_income_parts(earnings, n, _at(levels, i))
        for i, (earnings, n) in enumerate(zip(grid, net, strict=True))
    ]


def _rounded_parts(parts: dict, total: float) -> dict:
    """The parts to four places, with "other" taking the rounding, so they
    add up to the rounded rate the answer reports."""
    out = {k: round(v, 4) + 0.0 for k, v in parts.items() if k != "other"}
    out["other"] = round(round(total, 4) - sum(out.values()), 4) + 0.0
    return out


def sweep_answer(before: dict, after: dict) -> dict:
    """The sweep as results.json and the calculator's answer hold it, from
    each side's run (``household.calculate_together``'s ``sweep``):
    ``earnings`` (the first adult's own), the ``grid``, ``net`` and
    ``levels`` at each of its points, and ``own`` and ``raised``, the
    ``net`` and ``levels`` at the household's own earnings and at
    ``OWN_RATE_STEP`` more."""
    grid = before["grid"]
    sides = {"baseline": before, "reform": after}
    rates = {k: marginal_rates(grid, s["net"]) for k, s in sides.items()}
    own_rates = {
        k: own_rate(s["own"]["net"], s["raised"]["net"], OWN_RATE_STEP)
        for k, s in sides.items()
    }
    return {
        "variable": "employment_income",
        "person": "first_adult",
        "points": [
            {
                "employment_income": _money(earnings),
                "baseline": _money(was),
                "reform": _money(now),
                "change": _money(_money(now) - _money(was)),
            }
            for earnings, was, now in zip(
                grid, before["net"], after["net"], strict=True
            )
        ],
        "marginal_rates": [
            {
                "from": _money(grid[i]),
                "to": _money(grid[i + 1]),
                **{k: round(rates[k][i], 4) + 0.0 for k in sides},
            }
            for i in range(len(grid) - 1)
        ],
        "own_point": {
            "employment_income": _money(before["earnings"]),
            **{k: _money(s["own"]["net"]) for k, s in sides.items()},
            **{
                f"{k}_marginal_rate": round(own_rates[k], 4) + 0.0
                for k in sides
            },
        },
        "net_income_parts": {
            "parts": list(NET_INCOME_PARTS),
            **{
                k: sweep_net_income_parts(grid, s["net"], s["levels"])
                for k, s in sides.items()
            },
        },
        "marginal_rate_parts": {
            "parts": list(MARGINAL_RATE_PARTS),
            **{
                k: [
                    _rounded_parts(parts, rate)
                    for parts, rate in zip(
                        sweep_rate_parts(grid, s["net"], s["levels"]),
                        rates[k],
                        strict=True,
                    )
                ]
                for k, s in sides.items()
            },
            "own_point": {
                k: _rounded_parts(
                    rate_parts(
                        OWN_RATE_STEP,
                        own_rates[k],
                        s["own"]["levels"],
                        s["raised"]["levels"],
                    ),
                    own_rates[k],
                )
                for k, s in sides.items()
            },
        },
    }
