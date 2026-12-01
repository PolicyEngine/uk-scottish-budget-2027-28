# The household calculator's web service (src/scottish_budget/api.py), as
# the Autumn Budget 2026 dashboard's: FastAPI on uvicorn, on Cloud Run.
# Built by cloudbuild.yaml from an exact archive of a commit on main, so the
# measures it applies are that commit's registry (docs/HOUSEHOLD_API.md).
# It builds each household from the answers: no survey data, no dataset
# download and no Hugging Face token.
FROM python:3.13-slim

WORKDIR /app

RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates && \
    apt-get clean && rm -rf /var/lib/apt/lists/*

# uv, the version the lockfile was written with
COPY --from=ghcr.io/astral-sh/uv:0.13.0 /uv /usr/local/bin/uv

ENV UV_PYTHON_DOWNLOADS=never \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# The package, its lockfile and what its metadata names
COPY pyproject.toml uv.lock README.md LICENSE ./
COPY src/ ./src/
# The dashboard's shared JSON (the disclosure floors and the council
# list), which the pipeline reads when it is imported (publication.py);
# the service imports it for the measure rules. All of the folder's JSON,
# so the next file the pipeline reads from it is there too
COPY dashboard/src/lib/*.json ./dashboard/src/lib/

# The engine and the web service, exactly as locked; no dev tools
RUN uv sync --locked --extra model --extra api

# Build identity reported by /api/version (cloudbuild.yaml passes the commit)
ARG GIT_SHA=""
ENV GIT_SHA=${GIT_SHA} \
    CALCULATOR_MEASURES=published \
    PORT=8080

EXPOSE 8080

# --no-sync: the image is already synced
CMD ["uv", "run", "--no-sync", "uvicorn", "scottish_budget.api:app", "--host", "0.0.0.0", "--port", "8080"]
