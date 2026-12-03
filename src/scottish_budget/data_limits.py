"""What the data cannot show, and the rule that follows from it.

Pruned from the Autumn Budget repo's data limits to the Scottish Budget.
A measure that acts only through an input the data lack is published as
not computable, with the reason, and never as £0. Figures are from the
model and data audit of 5 November 2026 (Microcosm builds a6299504 and
0639b9c7, 2024-25 values for Scotland).
"""

from dataclasses import dataclass


@dataclass(frozen=True)
class DataLimit:
    id: str
    inputs: tuple[str, ...]
    reason: str
    issue: int | None = None
    blocks: bool = True
    """True: a measure acting only through these inputs is not computable.
    False: computable, but the Method tab states the caveat."""


DATA_LIMITS: tuple[DataLimit, ...] = (
    DataLimit(
        id="council_results_reweight_scotland",
        inputs=("local_authority", "council_tax"),
        reason=(
            "Council results come from the bundle's local-area file, which "
            "reweights the Scottish sample to each council. Checked on 1 "
            "December 2026, differences between councils come out narrower "
            "than in official figures (by about 30% for income tax per "
            "taxpayer), and council tax follows each survey household's "
            "reported bill rather than its council's charge."
        ),
        issue=8,
        blocks=False,
    ),
    DataLimit(
        id="no_band_j_homes",
        inputs=("council_tax_band",),
        reason=(
            "Bands I and J apply from 2028-29. Scottish home values in the "
            "data are not revalued from sale prices, no Scottish home in the "
            "data is worth over £2m and the model has no Band J, so the new "
            "bands cannot be costed."
        ),
        issue=5,
    ),
    DataLimit(
        id="adp_carried_as_pip",
        inputs=("adult_disability_payment",),
        reason=(
            "Adult Disability Payment is carried as PIP; a change to ADP "
            "rules cannot be applied to the data."
        ),
        issue=6,
    ),
    DataLimit(
        id="scottish_disability_carer_caseloads",
        inputs=("adult_disability_payment", "carer_support_payment"),
        reason=(
            "The data are not calibrated to Social Security Scotland's "
            "caseloads for Adult Disability Payment and Carer Support "
            "Payment, so costs of changes to them may differ from official "
            "estimates."
        ),
        issue=6,
        blocks=False,
    ),
    DataLimit(
        id="thin_scottish_property_income",
        inputs=("property_income",),
        reason=(
            "Our data hold more Scottish property income than official "
            "figures do, so our estimates of the property income rates are "
            "likely to be too high. In 2027-28 they hold £2.6 billion of "
            "net property income for Scottish taxpayers, against £1.66 "
            "billion in the Scottish Fiscal Commission's forecast "
            "(December 2026, paragraph A.5). About 6.7% of Scottish "
            "taxpayers have some in our data for 2024-25, against about "
            "4.5% in HMRC's outturn for 2023-24. The data match property "
            "income to UK totals by income band, not to a Scottish total, "
            "and the Scottish figures rest on few survey households. We "
            "use the data as they are and do not scale them to the "
            "Commission's total. Our figures are also static: the "
            "Commission takes about 8% off its static costing for "
            "behaviour."
        ),
        issue=2,
        blocks=False,
    ),
    DataLimit(
        id="main_homes_only",
        inputs=("council_tax_band", "council_tax"),
        reason=(
            "The data hold main homes only (1.83m Scottish households in "
            "Bands A to D against about 1.9m dwellings), so payments keyed "
            "on dwellings are slightly understated."
        ),
        issue=3,
        blocks=False,
    ),
    DataLimit(
        id="scottish_council_tax_reduction_undercounted",
        inputs=("council_tax_reduction",),
        reason=(
            "In our data about 152,000 Scottish households get Council Tax "
            "Reduction, against over 450,000 in official figures, so the "
            "payment to homes on it in Bands E to H is understated."
        ),
        issue=3,
        blocks=False,
    ),
    DataLimit(
        id="council_tax_is_an_input",
        inputs=("council_tax",),
        reason=(
            "Council tax is a stored input grown each year; a freeze or "
            "cap needs the dataset re-projected."
        ),
        issue=4,
        blocks=False,
    ),
)

_BY_ID = {limit.id: limit for limit in DATA_LIMITS}


def data_limit(limit_id: str) -> DataLimit:
    try:
        return _BY_ID[limit_id]
    except KeyError as exc:
        raise KeyError(f"No data limit {limit_id!r}") from exc


def blocking_limits(limit_ids) -> list[DataLimit]:
    """The limits among ``limit_ids`` that make a measure not computable."""
    return [data_limit(i) for i in limit_ids if data_limit(i).blocks]
