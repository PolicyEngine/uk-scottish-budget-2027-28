"""The household calculator's web service, as the Autumn Budget 2026
dashboard's (``uk_budget_data.api``): FastAPI, served by uvicorn on Cloud
Run (docs/HOUSEHOLD_API.md).

- ``POST /api/household-impact``: one household in one policy year, before
  and after the calculator's measures (``calculator.household_impact``).
- ``GET /api/version``: the build's commit, the engine, the mode and the
  measures it applies, each with its definition's fingerprint (what the
  deploy's smoke test compares).
- ``GET /api/health``.

Run locally (the page's ``NEXT_PUBLIC_HOUSEHOLD_API_URL`` is then
``http://localhost:8010/api/household-impact``)::

    HOUSEHOLD_WORKERS=2 PORT=8010 uv run --extra model --extra api scottish-budget-api

The calculation runs in a worker thread, through its own limiter, so the
event loop keeps answering ``/api/health`` meanwhile; the simulations run
in ``HOUSEHOLD_WORKERS`` worker processes (``calculator.Runner``). No
survey data and no secret is read.
"""

import functools
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

import anyio
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from scottish_budget.calculator import (
    HouseholdImpactRequest,
    MeasuresMismatch,
    Runner,
    calculator_measures,
    default_workers,
    household_impact,
    measures_mode,
)
from scottish_budget.years import POLICY_YEARS, fiscal_year_label

TIMEOUT_ENV = "HOUSEHOLD_CALCULATION_TIMEOUT"
CONCURRENT_ENV = "HOUSEHOLD_CONCURRENT_REQUESTS"
# Requests an instance runs at once; the rest wait for a slot. A headline
# with measures is at least two runs, so 4 fill the eight workers. Cloud
# Run's --concurrency is the same number (_CONCURRENCY in cloudbuild.yaml,
# which also sets HOUSEHOLD_CONCURRENT_REQUESTS; test_api.py checks they
# match), so a burst starts new instances instead of queueing here.
DEFAULT_CONCURRENT_REQUESTS = 4
WARM_ENV = "HOUSEHOLD_WARM"
WARM_TIMEOUT_ENV = "HOUSEHOLD_WARM_TIMEOUT"
# Under Cloud Run's 240 s for a new instance to start listening
DEFAULT_WARM_SECONDS = 180.0
# Under Cloud Run's 300 s request limit, so a slow calculation is a 504
# the page can explain, not a dropped connection
DEFAULT_TIMEOUT_SECONDS = 240.0
# The largest request body: a household with ten children and 64 measure
# ids is a few kilobytes
MAX_BODY_BYTES = 64 * 1024
# The longest part of a field's location a 422 repeats
MAX_LOCATION = 64
ENGINE_PACKAGES = {
    "policyengine": "policyengine",
    "policyengine_uk": "policyengine-uk",
    "policyengine_core": "policyengine-core",
}


def _env_number(name: str, default: float, cast=float):
    try:
        value = cast(os.environ.get(name, default))
    except ValueError:
        return default
    return value if value > 0 else default


def engine_versions() -> dict:
    """The installed engine, keyed as results.json's meta keys it, so the
    page can check an answer was computed on the published figures'
    engine."""
    from scottish_budget.engine import installed_version

    return {
        key: installed_version(package)
        for key, package in ENGINE_PACKAGES.items()
    }


def identity(mode: str) -> dict:
    """What this build is: its commit (``GIT_SHA``, set when the image is
    built), the engine, the mode, the years and the measures it applies,
    each with the fingerprint of its definition (``fingerprint.py``)."""
    from scottish_budget.fingerprint import (
        forecast_fingerprint,
        measure_fingerprint,
    )
    from scottish_budget.household import RUK_BASIS

    return {
        "service": "scottish-budget-household-api",
        "git_sha": os.environ.get("GIT_SHA") or None,
        "engine": engine_versions(),
        "mode": mode,
        # What its rest-of-UK figures are: the page checks each answer's
        "rest_of_uk_basis": RUK_BASIS,
        "years": [
            {"year": y, "label": fiscal_year_label(y)} for y in POLICY_YEARS
        ],
        "forecast": forecast_fingerprint(),
        "measures": [
            {
                "id": m.id,
                "name": m.reform.name,
                "placeholder": m.placeholder,
                "fingerprint": measure_fingerprint(m),
            }
            for m in calculator_measures(mode)
        ],
    }


def refusal(error: dict) -> dict:
    """One answer the 422 refuses: where (each part of the location cut to
    ``MAX_LOCATION`` characters, as an unknown field's name is the
    caller's), why, and the kind of error. Never the value sent, so a
    refusal does not echo the request back."""
    return {
        "loc": [
            part if isinstance(part, int) else str(part)[:MAX_LOCATION]
            for part in error.get("loc", ())
        ],
        "msg": str(error.get("msg", "")),
        "type": str(error.get("type", "")),
    }


class BodyLimit:
    """Refuses a request body over ``limit`` bytes with a 413 before it is
    parsed, by its Content-Length or, without one, as it arrives. A body
    within the limit is passed on whole."""

    def __init__(self, app, limit: int = MAX_BODY_BYTES):
        self.app = app
        self.limit = limit

    async def refuse(self, scope, receive, send):
        response = JSONResponse(
            status_code=413,
            content={
                "detail": f"The request is larger than {self.limit} bytes."
            },
        )
        await response(scope, receive, send)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST":
            await self.app(scope, receive, send)
            return
        length = dict(scope["headers"]).get(b"content-length", b"")
        if length.isdigit() and int(length) > self.limit:
            await self.refuse(scope, receive, send)
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] != "http.request":
                return  # the caller went away
            body += message.get("body", b"")
            if len(body) > self.limit:
                await self.refuse(scope, receive, send)
                return
            if not message.get("more_body", False):
                break
        replayed = False

        async def replay():
            nonlocal replayed
            if replayed:
                return await receive()
            replayed = True
            return {"type": "http.request", "body": bytes(body)}

        await self.app(scope, replay, send)


def server_timing(calculating: float, queued: float) -> str:
    """The calculation's own time and its wait, for ``curl -i``."""
    return (
        f"calculate;dur={calculating * 1000:.0f}, "
        f"queue;dur={queued * 1000:.0f}"
    )


def create_app(
    mode: Optional[str] = None, runner: Optional[Runner] = None
) -> FastAPI:
    """The service. ``mode`` defaults to ``CALCULATOR_MEASURES`` (refused
    at start-up if unknown) and ``runner`` to ``HOUSEHOLD_WORKERS``
    worker processes."""
    mode = mode or measures_mode()
    runner = runner or Runner(workers=default_workers())
    timeout = _env_number(TIMEOUT_ENV, DEFAULT_TIMEOUT_SECONDS)
    requests = anyio.CapacityLimiter(
        _env_number(CONCURRENT_ENV, DEFAULT_CONCURRENT_REQUESTS, int)
    )

    warm_for = _env_number(WARM_TIMEOUT_ENV, DEFAULT_WARM_SECONDS)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Load the engine in every worker before taking requests: on Cloud
        # Run the CPU is throttled between requests, so a warm-up left to
        # run in the background would wait for the first visitor
        # (--cpu-boost speeds start-up instead). HOUSEHOLD_WARM=0 skips it.
        if os.environ.get(WARM_ENV, "1") != "0":
            await anyio.to_thread.run_sync(
                functools.partial(runner.warm, timeout=warm_for)
            )
        try:
            yield
        finally:
            runner.stop()

    app = FastAPI(
        title="Scottish Budget 2027-28 household calculator",
        description=(
            "One household's net income before and after the Scottish "
            "Budget 2027-28 measures, from PolicyEngine UK"
        ),
        version="1.0.0",
        lifespan=lifespan,
    )
    # Added first, so it sits inside CORS and its 413 carries CORS headers
    app.add_middleware(BodyLimit, limit=MAX_BODY_BYTES)
    # A public calculation with no credentials: any page may ask
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
        expose_headers=["Server-Timing", "Retry-After"],
    )

    @app.exception_handler(RequestValidationError)
    async def refused(request: Request, exc: RequestValidationError):
        """422 naming each field and what is wrong with it, without the
        values sent (FastAPI's own handler echoes them, and answers 500
        for a NaN or an infinity)."""
        return JSONResponse(
            status_code=422,
            content={"detail": [refusal(error) for error in exc.errors()]},
        )

    def too_slow() -> HTTPException:
        return HTTPException(
            status_code=504,
            detail=f"The calculation took longer than {timeout:.0f} seconds.",
        )

    def timed(data: HouseholdImpactRequest, received: float):
        # One time limit for the request, the wait for a slot included
        started = time.perf_counter()
        left = timeout - (started - received)
        if left <= 0:
            raise TimeoutError
        result = household_impact(data, mode, runner, timeout=left)
        return result, time.perf_counter() - started

    @app.post("/api/household-impact")
    async def calculate(data: HouseholdImpactRequest, response: Response):
        """One household's net income in one policy year under current
        law and with the measures, the same household in the rest of the
        UK, what makes up its net income, its net income and marginal tax
        rates across earnings, and with ``include: ["by_measure"]`` each
        measure's own effect. A page that names other measures than
        this build applies is answered 409; a calculation over the time
        limit 504."""
        received = time.perf_counter()
        # The wait for a slot counts towards the time limit: a request
        # still waiting at the limit is answered then
        try:
            with anyio.fail_after(timeout):
                await requests.acquire()
        except TimeoutError:
            raise too_slow()
        try:
            result, calculating = await anyio.to_thread.run_sync(
                functools.partial(timed, data, received)
            )
        except MeasuresMismatch as error:
            raise HTTPException(
                status_code=409,
                detail={
                    "message": str(error),
                    "expected": error.expected,
                    "applied": error.applied,
                },
            )
        except TimeoutError:
            raise too_slow()
        except Exception as error:  # noqa: BLE001 - answered, not raised
            # The answers were checked before the calculation, so an error
            # here is the engine's or this code's: say so, without its text
            raise HTTPException(
                status_code=500,
                detail=f"Calculation error: {type(error).__name__}",
            )
        finally:
            requests.release()
        response.headers["Server-Timing"] = server_timing(
            calculating, time.perf_counter() - received - calculating
        )
        result["engine"] = engine_versions()
        result["git_sha"] = os.environ.get("GIT_SHA") or None
        return result

    @app.get("/api/health")
    async def health():
        return {"status": "healthy"}

    @app.get("/api/version")
    async def version():
        return identity(mode)

    return app


app = create_app()


def main():
    """Serve the API with uvicorn on ``PORT`` (default 8010)."""
    import uvicorn

    port = int(os.environ.get("PORT", 8010))
    uvicorn.run(app, host="0.0.0.0", port=port)


if __name__ == "__main__":
    main()
