"""Stand-ins for the engine's runs, for the calculator's and the examples'
tests: the answer's arithmetic, never the engine's figures."""

from scottish_budget.household import SCOTTISH_TAX_INPUT, first_earnings
from scottish_budget.household_examples import one_at_a_time

# What the stand-in gives: each measure is worth £100, two or more of them
# with scp_increase £7 more together, Scotland's income tax schedule costs
# £30, and the first adult keeps 70p of each £1 they earn
EACH_MEASURE = 100
TOGETHER = 7
SCHEDULE = 30
TAKE_HOME = 0.7


def calculate_stand_in(
    situation, year, reforms=(), council_tax_bill=None, programmes=False
):
    """A stand-in for ``household.calculate`` (``reforms`` or their ids):
    net income that moves with each measure and with the tax schedule, and
    a tax that moves with the measures, so every part of an answer has
    something to show. Its rows add up to its net income."""
    ids = [getattr(reform, "id", reform) for reform in reforms]
    scottish = not any(
        p.get(SCOTTISH_TAX_INPUT) == {str(year): False}
        for p in situation["people"].values()
    )
    gain = EACH_MEASURE * len(ids)
    if "scp_increase" in ids and len(ids) > 1:
        gain += TOGETHER  # the measures together do more than each alone
    pay = first_earnings(situation, year)
    tax = 1_000.0 + SCHEDULE * scottish - gain + (1 - TAKE_HOME) * pay
    net = 18_700.0 + pay + 1_300.0 - tax
    out = {
        "household_net_income": net,
        "income_tax": tax,
        "levels": {
            "income_tax": tax,
            "CB_HITC": 0.0,
            "personal_allowance": 12_570.0,
            "household_market_income": 18_700.0 + pay,
            "household_benefits": 1_300.0,
            "child_benefit": 1_300.0,
        },
    }
    if programmes:
        out["programmes"] = [
            {
                "id": "employment_income",
                "label": "Employment income",
                "group": "income",
                "kind": "income",
                "value": 18_700.0 + pay,
                "children": [],
            },
            {
                "id": "tv_licence",
                "label": "TV licence",
                "group": "tax",
                "kind": "tax",
                "value": 0.0,
                "children": [],
            },
            {
                "id": "income_tax",
                "label": "Income Tax",
                "group": "tax",
                "kind": "tax",
                "value": tax,
                "children": [
                    {
                        "id": "earned_income_tax",
                        "label": "On earnings",
                        "value": tax,
                    },
                    {
                        "id": "savings_income_tax",
                        "label": "On savings",
                        "value": 0.0,
                    },
                ],
            },
            {
                "id": "child_benefit",
                "label": "Child Benefit",
                "group": "benefit",
                "kind": "benefit",
                "value": 1_300.0,
                "children": [],
            },
        ]
    return out


def stand_in(job):
    """A stand-in for ``calculator.run``, one job's simulation."""
    # The council tax the run started from: as given, or a stand-in
    # estimate
    spec = job.get("council_tax") or {}
    bill = spec.get("bill", 1_000.0) if spec else None
    (out,) = one_at_a_time(calculate_stand_in)(
        [
            {
                "situation": job["situation"],
                "council_tax_bill": bill,
                "sweep": job.get("sweep"),
                "twin": job.get("twin"),
            }
        ],
        job["year"],
        job["measures"],
    )
    return {**out, "council_tax_bill": bill}


# What the form asks of the head and of the partner, by input name
HEAD_INPUTS = {
    "employment_income",
    "self_employment_income",
    "savings_interest_income",
    "dividend_income",
    "property_income",
    "private_pension_income",
    "state_pension",
}
PARTNER_INPUTS = {"employment_income"}


def same_household(preset):
    """The form's answers for an example household: its people, incomes,
    rent and band, renting privately as policyengine-uk assumes when an
    example says nothing (``tenure_type``'s default), with no council and
    no bill. Raises ValueError for an example the answers cannot describe
    (an input the form does not ask for)."""
    year = str(preset["year"])
    situation = preset["situation"]
    household = situation["households"]["household"]
    people = list(situation["people"].values())
    adults = [p for p in people if p["age"][year] >= 18]
    children = [p for p in people if p["age"][year] < 18]

    def inputs(person, allowed):
        # Every amount the form asks of this person: the example's, or
        # nothing where the example sets none (the form's own defaults,
        # such as the head's pay, are not the engine's)
        values = {k: v[year] for k, v in person.items() if k != "age"}
        unknown = set(values) - allowed
        if unknown:
            raise ValueError(f"the form does not ask for {sorted(unknown)}")
        return {name: values.get(name, 0) for name in sorted(allowed)}

    head, *partners = adults
    answers = {
        "age": head["age"][year],
        **inputs(head, HEAD_INPUTS),
        "children": [{"age": child["age"][year]} for child in children],
        "tenure": "RENT_PRIVATELY",
        "monthly_rent": household.get("rent", {}).get(year, 0) / 12,
        "council_tax_band": household["council_tax_band"][year],
    }
    if partners:
        (partner,) = partners
        answers["has_partner"] = True
        answers["partner_age"] = partner["age"][year]
        for name, value in inputs(partner, PARTNER_INPUTS).items():
            answers[f"partner_{name}"] = value
    return answers
