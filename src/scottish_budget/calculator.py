"""The household calculator: one household's answers, the registry's
measures, and the figures the page shows for them.

The measures are the registry's (``reforms.MEASURES``), chosen by the rule
the example households in results.json follow (``calculator_measures``),
and each household is computed by the same code as the examples
(``household.figure_jobs``, ``household.figures`` and
``household.calculate``, on the forecast overlay). So a change to a
measure in the registry or in ``measures/`` changes the calculator with no
second edit; deploying the service from the same commit puts it live
(docs/HOUSEHOLD_API.md).

A household is built from the answers alone (``household_situation``): no
survey data, no dataset and no Hugging Face token are read.

Which measures (``CALCULATOR_MEASURES`` in the environment, read by the
service):

- ``published`` (the default, and the only mode the deploy sets): the
  measures results.json gives figures as ``published`` (signed off,
  ``publish=True``), with ``calculator=True``. Before the day there are
  none, and the calculator gives current law only.
- ``provisional``: every computable measure, signed or not, as
  ``combine --provisional`` (G2 and drills, on a local build).
- ``placeholder``: every measure the registry can run, placeholders
  included, for a local preview before the day. Answers say
  ``placeholder: true`` and the page labels them; never deploy it.

Nothing here needs the engine except the runs themselves (``run``), so the
answers, the measure rules and the response shape are tested without it.
"""

import functools
import json
import os
import threading
import time
from collections import OrderedDict
from concurrent.futures import Future, ProcessPoolExecutor, wait
from multiprocessing import get_context
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, Field, StringConstraints, field_validator

from scottish_budget.data_limits import blocking_limits
from scottish_budget.household import (
    COUNCIL_TAX_BASE_YEAR,
    RESIDENT_AGE,
    SINGLE_PERSON_DISCOUNT,
    estimated_council_tax,
    figure_jobs,
    figures,
    scotland_average_council_tax,
)
from scottish_budget.years import BUDGET_YEAR, POLICY_YEARS, fiscal_year_label

MODES = ("published", "provisional", "placeholder")
MODE_ENV = "CALCULATOR_MEASURES"
WORKERS_ENV = "HOUSEHOLD_WORKERS"
COMPUTABLE_ROUTES = ("dashboard-param", "dashboard-structural")

# --- Which measures -----------------------------------------------------


def measures_mode() -> str:
    """The mode the service runs in, from ``CALCULATOR_MEASURES``
    (``published`` when unset). Anything else is refused at start-up."""
    mode = os.environ.get(MODE_ENV, "published").strip() or "published"
    if mode not in MODES:
        raise ValueError(
            f"{MODE_ENV} is one of {', '.join(MODES)}, not {mode!r}"
        )
    return mode


def calculator_measures(mode: str = "published") -> list:
    """The registry measures the calculator applies, in registry order.

    ``published`` and ``provisional`` take the measures the package run
    covers in that mode (``pipeline.package_measures``: computable, and
    signed off for the final file) that the registry shows in the
    calculator (``calculator=True``) and that no data limit blocks: the
    measures ``combine`` gives figures and the example households apply
    (``pipeline.household_rows``). ``placeholder`` takes every such
    measure the registry can run, placeholders included.
    """
    from scottish_budget import reforms
    from scottish_budget.pipeline import package_measures

    if mode not in MODES:
        raise ValueError(f"Mode is one of {', '.join(MODES)}, not {mode!r}")
    if mode == "placeholder":
        candidates = [
            m
            for m in reforms.MEASURES
            if m.route in COMPUTABLE_ROUTES
            and (m.reform.parameter_changes or m.reform.is_structural())
        ]
    else:
        candidates = package_measures(provisional=mode == "provisional")
    return [
        m
        for m in candidates
        if m.calculator and not blocking_limits(m.data_limits)
    ]


# --- The answers --------------------------------------------------------

# The largest amount a field takes, in £ a year
MAX_AMOUNT = 10_000_000
MAX_RENT_A_MONTH = 100_000
MAX_SPENDING = 100_000
MAX_COUNCIL_TAX = 100_000
OLDEST_CHILD_AGE = 19
YOUNG_PERSON_AGE = 16
MAX_CHILDREN = 10

TENURES = (
    "RENT_PRIVATELY",
    "RENT_FROM_COUNCIL",
    "RENT_FROM_HA",
    "OWNED_WITH_MORTGAGE",
    "OWNED_OUTRIGHT",
)
RENTING = frozenset({"RENT_PRIVATELY", "RENT_FROM_COUNCIL", "RENT_FROM_HA"})
COUNCIL_TAX_BANDS = ("A", "B", "C", "D", "E", "F", "G", "H")
STUDENT_LOAN_PLANS = (
    "NONE",
    "PLAN_1",
    "PLAN_2",
    "PLAN_4",
    "PLAN_5",
    "POSTGRADUATE",
)
# The 32 Scottish councils, as policyengine-uk's LocalAuthority names
# (tests/test_calculator_engine.py checks them against the engine).
SCOTTISH_COUNCILS = (
    "ABERDEEN_CITY",
    "ABERDEENSHIRE",
    "ANGUS",
    "ARGYLL_AND_BUTE",
    "CITY_OF_EDINBURGH",
    "CLACKMANNANSHIRE",
    "DUMFRIES_AND_GALLOWAY",
    "DUNDEE_CITY",
    "EAST_AYRSHIRE",
    "EAST_DUNBARTONSHIRE",
    "EAST_LOTHIAN",
    "EAST_RENFREWSHIRE",
    "FALKIRK",
    "FIFE",
    "GLASGOW_CITY",
    "HIGHLAND",
    "INVERCLYDE",
    "MIDLOTHIAN",
    "MORAY",
    "NA_H_EILEANAN_SIAR",
    "NORTH_AYRSHIRE",
    "NORTH_LANARKSHIRE",
    "ORKNEY_ISLANDS",
    "PERTH_AND_KINROSS",
    "RENFREWSHIRE",
    "SCOTTISH_BORDERS",
    "SHETLAND_ISLANDS",
    "SOUTH_AYRSHIRE",
    "SOUTH_LANARKSHIRE",
    "STIRLING",
    "WEST_DUNBARTONSHIRE",
    "WEST_LOTHIAN",
)


def _amount(default=0.0, top=MAX_AMOUNT, description=""):
    return Field(default=default, ge=0, le=top, description=description)


class Child(BaseModel):
    """A child: everyone under 16 counts as a dependant, and a 16- to
    19-year-old in full-time non-advanced education (school or college).
    ``in_education`` says which a 16- to 19-year-old is (yes when left
    out)."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    age: int = Field(..., ge=0, le=OLDEST_CHILD_AGE)
    in_education: Optional[bool] = None


class HouseholdAnswers(BaseModel):
    """A household in Scotland, as the form asks about it. Amounts are £ a
    year in the year asked about, except the monthly rent."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    age: int = Field(default=40, ge=16, le=100)
    employment_income: float = _amount(35_000, description="Pay before tax")
    local_authority: Optional[Literal[SCOTTISH_COUNCILS]] = Field(
        default=None,
        description="The council (policyengine-uk's LocalAuthority name)",
    )
    has_partner: bool = False
    partner_age: int = Field(default=40, ge=16, le=100)
    partner_employment_income: float = _amount()
    children: list[Child] = Field(
        default_factory=list, max_length=MAX_CHILDREN
    )
    tenure: Literal[TENURES] = "OWNED_WITH_MORTGAGE"
    monthly_rent: float = _amount(top=MAX_RENT_A_MONTH)
    council_tax_band: Literal[COUNCIL_TAX_BANDS] = "D"
    claims_universal_credit: bool = Field(
        default=True,
        description=(
            "Yes: the household claims the Universal Credit its answers "
            "entitle it to (and the Scottish Child Payment that goes with "
            "it). No: it claims neither."
        ),
    )
    is_carer: bool = False
    care_hours_per_week: float = Field(default=35, ge=0, le=168)
    savings_interest_income: float = _amount()
    dividend_income: float = _amount()
    property_income: float = _amount()
    self_employment_income: float = _amount()
    state_pension: float = _amount(top=100_000)
    private_pension_income: float = _amount()
    student_loan_plan: Literal[STUDENT_LOAN_PLANS] = "NONE"
    energy_spending: float = _amount(
        top=MAX_SPENDING, description="Electricity and gas, £ a year"
    )
    fuel_spending: float = _amount(
        top=MAX_SPENDING, description="Petrol and diesel, £ a year"
    )
    council_tax: Optional[float] = Field(
        default=None,
        ge=0,
        le=MAX_COUNCIL_TAX,
        description=(
            "The household's council tax for 2026-27, £ a year, as charged "
            "(after any single person discount), before Council Tax "
            "Reduction and without water and sewerage charges. "
            "It is grown to the year asked about by each side's council tax "
            "growth, so a freeze or a cap shows. Left out: estimated from "
            "the council's Band D and the band (council_tax_estimate)."
        ),
    )


def council_tax_estimate(
    local_authority: Optional[str], band: str, adults: int
) -> tuple[float, str]:
    """A household's council tax for 2026-27, £ a year, when it does not
    say: its council's own Band D for 2026-27 (policyengine-uk's table,
    without water and sewerage), or Scotland's average without a council
    (``household.scotland_average_council_tax``, as the example
    households), for its band, less the single person discount where one
    adult lives there, and nothing where nobody counts as a resident, an
    exempt home (``household.estimated_council_tax``); and the basis,
    "council" or "scotland". Before Council Tax Reduction, which
    policyengine-uk works out."""
    if local_authority is not None:
        from policyengine_uk.system import system

        amount = system.parameters(
            f"{COUNCIL_TAX_BASE_YEAR}-01-01"
        ).gov.local_authorities.council_tax.band_d.amounts._children.get(
            local_authority
        )
        if amount:
            return estimated_council_tax(
                float(amount), band, adults
            ), "council"
    return scotland_average_council_tax(band, adults), "scotland"


def resident_adults(answers: "HouseholdAnswers") -> int:
    """The household's council tax residents who count: the head and
    partner aged 18 or over, and children aged 18 or over who are not in
    full-time education (students and school leavers are disregarded).
    None means everyone is under 18 or a student, a home that is exempt
    (``household.estimated_council_tax``)."""
    adults = int(answers.age >= RESIDENT_AGE)
    if answers.has_partner:
        adults += int(answers.partner_age >= RESIDENT_AGE)
    adults += sum(
        1
        for child in answers.children
        if child.age >= RESIDENT_AGE and child.in_education is False
    )
    return adults


def council_tax_spec(answers: "HouseholdAnswers") -> dict:
    """The household's council tax as a run takes it: the bill as given,
    or what to estimate it from (``run`` estimates it, with the engine)."""
    if answers.council_tax is not None:
        return {"bill": answers.council_tax}
    return {
        "estimate": {
            "local_authority": answers.local_authority,
            "band": answers.council_tax_band,
            "adults": resident_adults(answers),
        }
    }


def _person(year: str, **values) -> dict:
    return {name: {year: value} for name, value in values.items()}


# The stage and starting age policyengine-uk's qualifying young person
# rules read for a 16- to 19-year-old in full-time non-advanced education
# (school or college), as the Autumn Budget 2026 dashboard sets them
# (household_impact.child_inputs)
IN_EDUCATION = {
    "current_education": "POST_SECONDARY",
    "age_started_or_accepted_current_education_or_training": YOUNG_PERSON_AGE,
}
NOT_IN_EDUCATION = {"current_education": "NOT_IN_EDUCATION"}


def _child(child: Child, year: str) -> dict:
    """A child as policyengine-uk inputs: under 16, the age alone (as the
    example households); from 16, never the claimant or partner, and their
    education as answered (in education when not answered), so the
    engine's own rules decide whether they count as a dependant."""
    if child.age < YOUNG_PERSON_AGE:
        return _person(year, age=child.age)
    education = (
        NOT_IN_EDUCATION if child.in_education is False else IN_EDUCATION
    )
    return _person(
        year, age=child.age, is_claimant_or_partner=False, **education
    )


def household_situation(answers: HouseholdAnswers, year: int) -> dict:
    """The household as a policyengine-uk situation in Scotland for one
    year, with its take-up applied (``household.not_claiming``): one
    benefit unit, the head, the partner if any, then the children.

    The head and the partner are the benefit unit's claimant and partner
    (``is_claimant_or_partner``), set for them as the engine would infer
    it. A value set for some people makes the engine take its default,
    False, for everyone left unset: a 16- to 19-year-old's False alone
    would leave the unit with no claimant, and no Universal Credit."""
    from scottish_budget.household import not_claiming

    y = str(year)
    people = {
        "head": _person(
            y,
            age=answers.age,
            is_claimant_or_partner=True,
            employment_income=answers.employment_income,
            self_employment_income=answers.self_employment_income,
            savings_interest_income=answers.savings_interest_income,
            dividend_income=answers.dividend_income,
            property_income=answers.property_income,
            private_pension_income=answers.private_pension_income,
            state_pension=answers.state_pension,
            student_loan_plan=answers.student_loan_plan,
            care_hours=answers.care_hours_per_week if answers.is_carer else 0,
        )
    }
    if answers.has_partner:
        people["partner"] = _person(
            y,
            age=answers.partner_age,
            is_claimant_or_partner=True,
            employment_income=answers.partner_employment_income,
        )
    for index, child in enumerate(answers.children, start=1):
        people[f"child_{index}"] = _child(child, y)
    members = list(people)
    household = {
        "members": members,
        "region": {y: "SCOTLAND"},
        "council_tax_band": {y: answers.council_tax_band},
        "tenure_type": {y: answers.tenure},
        "domestic_energy_consumption": {y: answers.energy_spending},
        "petrol_spending": {y: answers.fuel_spending},
    }
    if answers.local_authority is not None:
        household["local_authority"] = {y: answers.local_authority}
    if answers.tenure in RENTING:
        household["rent"] = {y: round(answers.monthly_rent * 12, 2)}
    situation = {
        "people": people,
        "benunits": {"benunit": {"members": members}},
        "households": {"household": household},
    }
    if not answers.claims_universal_credit:
        situation = not_claiming(situation, year)
    return situation


# --- The request --------------------------------------------------------

PARTS = ("by_measure",)
# More than the registry could ever hold, and longer than any id in it
MAX_MEASURES = 64
MAX_MEASURE_ID = 64
MeasureId = Annotated[str, StringConstraints(max_length=MAX_MEASURE_ID)]


class HouseholdImpactRequest(BaseModel):
    """A household, a policy year, and the slower parts to compute."""

    # Strict: "yes" is not true and "40" is not 40; a whole number is an amount
    model_config = {"extra": "forbid", "strict": True}

    year: int = BUDGET_YEAR
    household: HouseholdAnswers = Field(default_factory=HouseholdAnswers)
    include: list[Literal[PARTS]] = Field(
        default_factory=list,
        max_length=len(PARTS),
        description=(
            "by_measure: each measure's own effect (one more run per "
            "measure). Left out: the headline and the taxes and benefits "
            "only (three runs)."
        ),
    )
    measures: Optional[list[MeasureId]] = Field(
        default=None,
        max_length=MAX_MEASURES,
        description=(
            "The measure ids the page expects the calculator to apply (its "
            "results.json's). Sent, they must be exactly the service's, or "
            "the request is refused (409), so a page and a service built "
            "from different registries never show a mixed answer."
        ),
    )

    @field_validator("year")
    @classmethod
    def _policy_year(cls, year: int) -> int:
        if year not in POLICY_YEARS:
            raise ValueError(
                "Choose a year from "
                + ", ".join(fiscal_year_label(y) for y in POLICY_YEARS)
                + f" ({', '.join(str(y) for y in POLICY_YEARS)})"
            )
        return year


class MeasuresMismatch(ValueError):
    """The page expects other measures than the service applies."""

    def __init__(self, expected: list[str], applied: list[str]):
        self.expected = sorted(expected)
        self.applied = sorted(applied)
        super().__init__(
            "The calculator applies other measures than this page shows."
        )


# --- Runs ---------------------------------------------------------------


def resolve_council_tax(spec: Optional[dict]) -> Optional[float]:
    """A run's council tax for 2026-27 (``council_tax_spec``): the bill as
    given, or the estimate; None for a household without one."""
    if not spec:
        return None
    if "bill" in spec:
        return float(spec["bill"])
    return council_tax_estimate(**spec["estimate"])[0]


def run(job: dict) -> dict:
    """One simulation: ``job`` is ``{situation, year, measures (ids),
    programmes, council_tax}``. Module-level, plain data in and out, so a
    worker process can run it. The measures are looked up in the registry
    here, in the process that runs them, and an unknown council tax bill is
    estimated here, with the engine."""
    from scottish_budget.household import calculate
    from scottish_budget.reforms import measure

    reforms = [measure(measure_id).reform for measure_id in job["measures"]]
    bill = resolve_council_tax(job.get("council_tax"))
    out = calculate(
        job["situation"],
        job["year"],
        reforms,
        programmes=job.get("programmes", False),
        council_tax_bill=bill,
    )
    out["council_tax_bill"] = bill
    return out


def _watch_parent(parent: int, every: float = 1.0) -> None:
    """In a worker: exit when the service that started it is gone, so a
    service killed outright leaves no worker behind."""

    def watch():
        while os.getppid() == parent:
            time.sleep(every)
        os._exit(0)

    threading.Thread(target=watch, daemon=True).start()


def _warm(_=None) -> bool:
    """Load the engine in a worker: one current-law run of a single adult,
    so the first visitor's runs don't pay for it."""
    from scottish_budget.household import calculate

    calculate(
        household_situation(HouseholdAnswers(), BUDGET_YEAR), BUDGET_YEAR
    )
    return True


def default_workers() -> int:
    """Worker processes for runs, from ``HOUSEHOLD_WORKERS`` (default 1:
    every run in this process, one at a time)."""
    try:
        return max(1, int(os.environ.get(WORKERS_ENV, "1")))
    except ValueError:
        return 1


class Runner:
    """Runs simulations, in worker processes when ``workers`` > 1, and
    keeps the last ``kept`` answers by job, so the by-measure request
    reuses the headline's runs and a repeated household is answered at
    once. Two requests asking for the same run at once share it. A run
    that no request waits for any more is cancelled if it has not started;
    one that has finishes, and its answer is kept like any other."""

    def __init__(self, workers: int = 1, kept: int = 512, run_one=run):
        self.workers = workers
        self.kept = kept
        self.run_one = run_one
        self._answers: OrderedDict[str, dict] = OrderedDict()
        self._running: dict[str, Future] = {}
        # How many requests wait for each run in ``_running``
        self._waiting: dict[str, int] = {}
        # Re-entrant: a run's end is settled under it, at times by the
        # thread that holds it (a cancel, or a run that ended already)
        self._lock = threading.RLock()
        self._pool: Optional[ProcessPoolExecutor] = None

    def _executor(self) -> Optional[ProcessPoolExecutor]:
        if self.workers <= 1:
            return None
        if self._pool is None:
            self._pool = ProcessPoolExecutor(
                max_workers=self.workers,
                mp_context=get_context("spawn"),
                initializer=_watch_parent,
                initargs=(os.getpid(),),
            )
        return self._pool

    def warm(self, timeout: Optional[float] = None) -> int:
        """Start every worker and load the engine in each (one
        current-law run), waiting up to ``timeout`` seconds; with one
        worker, load it in this process. Returns how many loaded. A
        failure is left for the first request to meet, not raised here.
        A runner given a stand-in for ``run`` has no engine to load."""
        if self.run_one is not run:
            return 0
        pool = self._executor()
        warming = (
            [pool.submit(_warm) for _ in range(self.workers)]
            if pool is not None
            else None
        )
        if warming is None:
            try:
                return int(_warm())
            except Exception:  # noqa: BLE001 - the first request reports it
                return 0
        done, _ = wait(warming, timeout=timeout)
        return sum(1 for f in done if f.exception() is None)

    def stop(self) -> None:
        """End the workers, waiting for them: the service calls this from
        its lifespan shutdown, once in-flight requests have finished, and
        uvicorn then re-raises SIGTERM, which ends the process before any
        exit handler could end the pool."""
        pool, self._pool = self._pool, None
        if pool is not None:
            pool.shutdown(wait=True, cancel_futures=True)

    @staticmethod
    def key(job: dict) -> str:
        return json.dumps(job, sort_keys=True)

    def _keep(self, key: str, answer: dict) -> None:
        with self._lock:
            self._answers[key] = answer
            self._answers.move_to_end(key)
            while len(self._answers) > self.kept:
                self._answers.popitem(last=False)

    def _settle(self, key: str, future: Future) -> None:
        """When a run ends, whether or not a request still waits for it:
        stop tracking it, and keep its answer if it has one."""
        with self._lock:
            if self._running.get(key) is future:
                del self._running[key]
            if not future.cancelled() and future.exception() is None:
                self._keep(key, future.result())

    def run_many(self, jobs: list[dict], timeout: Optional[float] = None):
        """Each job's answer, in order, within ``timeout`` seconds for them
        all (TimeoutError after). A run that has started cannot be
        stopped. In worker processes, a request stops waiting at the
        limit, and its runs that have not started are cancelled unless
        another request waits for them. With one worker the runs are in
        this process, one after another, and the limit is checked before
        each."""
        deadline = None if timeout is None else time.monotonic() + timeout
        pool = self._executor()
        futures: list[tuple[str, Future]] = []
        waiting: list[str] = []
        try:
            for job in jobs:
                key = self.key(job)
                with self._lock:
                    if key in self._answers:
                        self._answers.move_to_end(key)
                        done: Future = Future()
                        done.set_result(self._answers[key])
                        futures.append((key, done))
                        continue
                    future = self._running.get(key)
                    new = future is None
                    if new:
                        if (
                            pool is None
                            and deadline is not None
                            and time.monotonic() >= deadline
                        ):
                            raise TimeoutError
                        future = (
                            Future()
                            if pool is None
                            else pool.submit(self.run_one, job)
                        )
                        self._running[key] = future
                    self._waiting[key] = self._waiting.get(key, 0) + 1
                    waiting.append(key)
                if new:
                    future.add_done_callback(
                        functools.partial(self._settle, key)
                    )
                    if pool is None:
                        try:
                            future.set_result(self.run_one(job))
                        except Exception as error:  # noqa: BLE001 - kept for .result()
                            future.set_exception(error)
                futures.append((key, future))
            answers = []
            for _, future in futures:
                left = (
                    None
                    if deadline is None
                    else max(0.0, deadline - time.monotonic())
                )
                answers.append(future.result(timeout=left))
            return answers
        finally:
            with self._lock:
                for key in waiting:
                    count = self._waiting.get(key, 1) - 1
                    if count > 0:
                        self._waiting[key] = count
                        continue
                    self._waiting.pop(key, None)
                    future = self._running.get(key)
                    if future is not None and not future.done():
                        # No request waits for it: drop it unless started
                        future.cancel()


# --- The answer ---------------------------------------------------------


def programme_changes(before: list[dict], after: list[dict]) -> list[dict]:
    """Each tax and benefit under current law and with the measures, in
    the engine's order (a programme only one side counts comes after);
    those the household has none of on either side (under half a penny)
    are left out."""
    old = {row["id"]: row for row in before}
    new = {row["id"]: row for row in after}
    rows = []
    for programme in [*old, *(p for p in new if p not in old)]:
        row = old.get(programme) or new[programme]
        was = old[programme]["value"] if programme in old else 0.0
        now = new[programme]["value"] if programme in new else 0.0
        if abs(was) < 0.005 and abs(now) < 0.005:
            continue
        rows.append(
            {
                "id": programme,
                "label": row["label"],
                "kind": row["kind"],
                "baseline": round(was, 2),
                "reform": round(now, 2),
                "change": round(now - was, 2),
            }
        )
    return rows


def measure_names(applied) -> list[dict]:
    """The measures an answer applies, in order, as it names them."""
    return [
        {"id": m.id, "name": m.reform.name, "placeholder": m.placeholder}
        for m in applied
    ]


def council_tax_answer(
    bill: Optional[float], basis: str, adults: Optional[int]
) -> dict:
    """The council tax a household started from: its 2026-27 bill,
    ``basis`` "entered", or estimated from its council's Band D
    ("council") or Scotland's average ("scotland") and its band, for
    ``adults`` residents who count (not read for an entered bill). The
    programmes give it for the year asked about, under current law and
    with the measures."""
    estimated = basis != "entered"
    return {
        "year_label": fiscal_year_label(COUNCIL_TAX_BASE_YEAR),
        "bill": None if bill is None else round(bill, 2),
        "basis": basis,
        # Taken off an estimate for one adult; an entered bill is as
        # charged
        "single_person_discount": (
            SINGLE_PERSON_DISCOUNT if estimated and adults == 1 else 0.0
        ),
        # An estimate for a home where nobody counts as a resident
        # (everyone under 18, or under 18 or a student) is nothing: the
        # home is exempt
        "exempt": estimated and adults == 0,
    }


def measure_split(
    applied, base: float, change: float, alone: Optional[list[float]] = None
) -> tuple[list[dict], float]:
    """Each measure's own change in net income, £ a year, and what the
    measures do together beyond their sum (``change`` less the sum).

    ``alone`` is the household's net income with each measure in force by
    itself, in ``applied``'s order, against ``base`` under current law.
    Left out for one measure (or none): its own effect is the change
    itself."""
    if alone is None:
        singles = [change] * len(applied)
    else:
        singles = [round(net - base, 2) for net in alone]
    rows = [
        {"id": m.id, "name": m.reform.name, "change": single}
        for m, single in zip(applied, singles)
    ]
    return rows, round(change - sum(singles), 2)


def household_impact(
    request: HouseholdImpactRequest,
    mode: str = "published",
    runner: Optional[Runner] = None,
    timeout: Optional[float] = None,
) -> dict:
    """The answer to one request: the household's five figures (as
    results.json's households[] rows), its taxes and benefits, and with
    ``include=["by_measure"]`` each measure's own effect and what the
    measures do together beyond their sum.

    Raises:
        MeasuresMismatch: if the request names other measures than the
            mode applies.
    """
    runner = runner or Runner()
    applied = calculator_measures(mode)
    ids = [m.id for m in applied]
    if request.measures is not None and sorted(
        set(request.measures)
    ) != sorted(ids):
        raise MeasuresMismatch(request.measures, ids)
    year = request.year
    situation = household_situation(request.household, year)
    # Every run of the household has the same council tax for 2026-27,
    # grown to the year by its own side's growth
    council_tax = council_tax_spec(request.household)
    jobs = [
        {
            "situation": people,
            "year": year,
            "measures": list(measures),
            "programmes": index < 2,
            "council_tax": council_tax,
        }
        for index, (people, measures) in enumerate(
            figure_jobs(situation, year, ids)
        )
    ]
    by_measure_wanted = "by_measure" in request.include and len(ids) > 1
    if by_measure_wanted:
        jobs += [
            {
                "situation": situation,
                "year": year,
                "measures": [measure_id],
                "programmes": False,
                "council_tax": council_tax,
            }
            for measure_id in ids
        ]
    answers = runner.run_many(jobs, timeout=timeout)
    base, new, twin_new = (a["household_net_income"] for a in answers[:3])
    bill = answers[0].get("council_tax_bill")
    if "bill" in council_tax:
        basis = "entered"
    elif request.household.local_authority is not None:
        basis = "council"
    else:
        basis = "scotland"
    result = {
        "year": year,
        "year_label": fiscal_year_label(year),
        "mode": mode,
        "placeholder": any(m.placeholder for m in applied),
        "measures": measure_names(applied),
        "figures": figures(base, new, twin_new),
        "programmes": programme_changes(
            answers[0]["programmes"], answers[1]["programmes"]
        ),
        "council_tax": council_tax_answer(
            bill,
            basis,
            None if basis == "entered" else council_tax["estimate"]["adults"],
        ),
        "by_measure": None,
        "interaction": None,
    }
    if "by_measure" in request.include:
        result["by_measure"], result["interaction"] = measure_split(
            applied,
            base,
            result["figures"]["change"],
            # One measure (or none): its own effect is the change itself
            [a["household_net_income"] for a in answers[3:]]
            if by_measure_wanted
            else None,
        )
    return result
