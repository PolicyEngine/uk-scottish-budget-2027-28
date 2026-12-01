"""A stand-in for one simulation, for the calculator's tests: the
answer's arithmetic, never the engine's figures."""

from scottish_budget.household import SCOTTISH_TAX_INPUT


def stand_in(job):
    """Net income that moves with each measure and with the tax schedule,
    and a tax that moves with the measures, so every part of the answer
    has something to show."""
    scottish = not any(
        p.get(SCOTTISH_TAX_INPUT) == {str(job["year"]): False}
        for p in job["situation"]["people"].values()
    )
    measures = job["measures"]
    net = 20_000.0 + 100 * len(measures) - 30 * scottish
    if "scp_increase" in measures and len(measures) > 1:
        net += 7  # the measures together do more than each alone
    out = {"household_net_income": net, "income_tax": 0.0}
    # The council tax the run started from: as given, or a stand-in
    # estimate
    spec = job.get("council_tax") or {}
    out["council_tax_bill"] = spec.get("bill", 1_000.0) if spec else None
    if job.get("programmes"):
        out["programmes"] = [
            {
                "id": "income_tax",
                "label": "Income tax",
                "kind": "tax",
                "value": 1_000.0 - 100 * len(measures),
            },
            {
                "id": "tv_licence",
                "label": "TV licence",
                "kind": "tax",
                "value": 0.0,
            },
            {
                "id": "child_benefit",
                "label": "Child benefit",
                "kind": "benefit",
                "value": 1_300.0,
            },
        ]
    return out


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
