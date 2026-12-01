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
