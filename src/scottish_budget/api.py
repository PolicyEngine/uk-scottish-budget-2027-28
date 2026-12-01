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
import math
import os
import time
from contextlib import asynccontextmanager
from typing import Optional

import anyio
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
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
WARM_ENV = "HOUSEHOLD_WARM"
WARM_TIMEOUT_ENV = "HOUSEHOLD_WARM_TIMEOUT"
# Under Cloud Run's 240 s for a new instance to start listening
DEFAULT_WARM_SECONDS = 180.0
# Under Cloud Run's 300 s request limit, so a slow calculation is a 504
# the page can explain, not a dropped connection
DEFAULT_TIMEOUT_SECONDS = 240.0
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

    return {
        "service": "scottish-budget-household-api",
        "git_sha": os.environ.get("GIT_SHA") or None,
        "engine": engine_versions(),
        "mode": mode,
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


def _json_safe(value):
    """``value`` with every NaN or infinity written as text, so a refusal
    can echo the input as JSON."""
    if isinstance(value, float) and not math.isfinite(value):
        return str(value)
    if isinstance(value, dict):
        return {key: _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_json_safe(item) for item in value]
    return value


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
    requests = anyio.CapacityLimiter(_env_number(CONCURRENT_ENV, 4, int))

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
        """422 naming each field, with any NaN or infinity in the input
        written as text (FastAPI's own handler answers 500 for them)."""
        return JSONResponse(
            status_code=422,
            content={"detail": _json_safe(jsonable_encoder(exc.errors()))},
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
        UK, its taxes and benefits, and with ``include: ["by_measure"]``
        each measure's own effect. A page that names other measures than
        this build applies is answered 409; a calculation over the time
        limit 504."""
        received = time.perf_counter()
        try:
            result, calculating = await anyio.to_thread.run_sync(
                functools.partial(timed, data, received), limiter=requests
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
            raise HTTPException(
                status_code=504,
                detail=f"The calculation took longer than {timeout:.0f} seconds.",
            )
        except Exception as error:  # noqa: BLE001 - answered, not raised
            # The answers were checked before the calculation, so an error
            # here is the engine's or this code's: say so, without its text
            raise HTTPException(
                status_code=500,
                detail=f"Calculation error: {type(error).__name__}",
            )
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
