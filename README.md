# Scottish Budget 2027-28 dashboard

PolicyEngine dashboard for the Scottish Budget 2027-28, published on 3 December 2026 alongside the Scottish Fiscal Commission's economic and fiscal forecasts. It shows the tax and benefit changes in the draft Budget and their effect on households in Scotland.

**Status: phase 1.** The page shows three things, and no costing of ours or figure from survey data:

- **Household calculator**: net income for a set of example households, or for your own, in 2026-27 and 2027-28: what changes in each tax and benefit, by policy, across earnings and beside the rest-of-UK equivalent. The two new policies that move a household in our model are in it: the Scottish property income rates, and the £100 Household Energy Payment extended to homes in council tax Bands E to H that get Council Tax Reduction (homes in Bands A to D have the same £100, announced before the Budget, in the baseline).
- **Pre-measures forecast**: what changed in the Scottish Fiscal Commission's economy forecasts.
- **Policies**: the policies we model, the ones already in our baseline, and the ones we do not model, each with what it does, who it reaches and why we leave it out.

The rest is built and comes back with one setting, `dashboard/src/lib/publishedViews.json` ([`docs/RUNBOOK.md`](docs/RUNBOOK.md), Phase 1).

## What the rest will show

- **Cost or yield** of each personal tax and benefit measure in each year from 2026-27 (the year the £100 payment's extension is paid in) to 2031-32, beside the Scottish Fiscal Commission's costing where one exists.
- **Scottish income tax**: how much more or less an identical taxpayer pays in Scotland than in the rest of the UK at each gross income, under current law and with the measures, and the marginal rate.
- **Who gains and who loses**: average change in net income by income decile and by age group, and the share of people better or worse off.
- **By council**: the average change in household net income in each of Scotland's 32 councils, from the bundle's local-area file.
- **Before the measures**: median income, income growth, the Gini coefficient (each for Scotland, beside the UK's where there is one) and poverty under current law, absolute before housing costs first.
- **Social security**: Scottish Child Payment (including the under-one premium), carer payments and other Scottish payments the model covers.
- **Council tax**: any payment keyed on council tax band, and a freeze or cap on bills. Bands I and J (from April 2028) are not modelled.
- **Method and data**: what is modelled, what is not, and why.

## Method in brief

The household calculator and the example households run PolicyEngine UK, a static microsimulation model of the UK tax and benefit system, on invented households: they use no survey data. The population figures will come from the same model run on Microcosm, PolicyEngine's calibrated survey-based dataset. Each measure is a change to model parameters (or, where needed, a change to a formula) compared against current law. Results are static: they do not include changes in behaviour unless a section says so. Costs are on a fiscal-year basis (April to March). A measure that acts only through something the data do not hold is reported as not computable, with the reason, and never as £0.

## Data and model versions

| Component | Version |
|---|---|
| policyengine.py | 6.20.3 (`uv.lock`): the certified bundle, through `pe.uk.managed_microsimulation` |
| policyengine-uk | 2.179.2 (pinned by policyengine.py; the version the build below was made on) |
| policyengine-core | 3.34.10 (likewise) |
| Microcosm | build `uk-frs-calibration-attempt-20261122T100732Z-b891aa69` (SHA-256 `ae116bc3cff7…`), certified in policyengine 6.20.3 |
| Microcosm local-area file | build `uk-local-candidate-f100-s42-20261123T075147Z-7081d968` (SHA-256 `cf1c98acd764…`), certified in the same release; council results only |
| Forecast | OBR October 2026, applied to every simulation |

Every figure is labelled "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3".

`docs/METHOD.md` explains the pin and what it lacks; a run records what it actually loaded in `receipt.json`.

## How to run

Pipeline (Python 3.13, [uv](https://docs.astral.sh/uv/)):

```
uv sync --extra dev
uv run --extra dev pytest
uv run scottish-budget generate --placeholder   # writes dashboard/public/data/results.json
```

On a fresh checkout, name the extras: a bare `uv run pytest` installs the project without the dev extra and cannot find pytest. Once an environment has the extras, a bare `uv run` keeps them.

Real runs need the model extra (`uv sync --extra model --extra dev`) and load Microcosm; see `docs/RUNBOOK.md` first. Each measure runs in its own process (`scottish-budget generate --reforms ID`), then `scottish-budget combine` writes `results.json`. A final file also needs the package run (`make package MODE=final`), which the winners and losers, poverty, council tax band and rest-of-UK tables come from. A placeholder measure refuses to run. `make help` lists the shortcuts.

Dashboard (Next.js 16, React 19, Recharts, [bun](https://bun.sh)):

```
cd dashboard
bun install
bun run test
bun run dev
```

Household calculator service, for the household form ([`docs/HOUSEHOLD_API.md`](docs/HOUSEHOLD_API.md)):

```
uv sync --locked --extra dev --extra model --extra api
HOUSEHOLD_WORKERS=4 PORT=8010 uv run --extra model --extra api scottish-budget-api
```

and run the page with `NEXT_PUBLIC_HOUSEHOLD_API_URL=http://localhost:8010/api/household-impact`. Without it the form is a disabled preview.

The file the page shows in phase 1 needs the model extra and no data: `uv run --extra model scottish-budget combine` computes the example households and reads no partial ([`docs/RUNBOOK.md`](docs/RUNBOOK.md), Phase 1).

Every page shows a pre-release banner and is marked noindex until a build sets `NEXT_PUBLIC_RELEASE=1` on the day (`dashboard/src/lib/release.mjs`). The page is to be deployed on Vercel (`docs/RUNBOOK.md`, Production setup); the household calculator's service deploys to Cloud Run through the "Deploy the household API" workflow (`.github/workflows/deploy-api.yml`, `cloudbuild.yaml`), from main only, as the UK Autumn Budget 2026 dashboard's does.

## Layout

| Path | What |
|---|---|
| `dashboard/src/lib/publishedViews.json`, `publishedViews.mjs`, `src/scottish_budget/published_views.py` | What the public page shows: the one setting, as the page and the pipeline read it |
| `src/scottish_budget/reforms.py` | Measure registry: every policy in the Budget that bears on households or business, its route, its limits and why one is not modelled; and the decisions already in the baseline |
| `src/scottish_budget/data_limits.py`, `model_limits.py` | What the data and the model cannot show yet |
| `src/scottish_budget/household.py`, `household_baseline.py`, `household_examples.py`, `sweep.py` | Any household's result, its rest-of-UK twin and its sweep across earnings; what a hand-built household's baseline adds; the example households; the income tax curves |
| `src/scottish_budget/calculator.py`, `api.py`, `deploy_smoke.py` | The household calculator's service: the registry's measures for one household's answers, its web routes, and the deploy's smoke test |
| `Dockerfile`, `cloudbuild.yaml`, `cloudbuild-rollback.yaml` | The service's image, its deploy to Cloud Run and its rollback |
| `src/scottish_budget/engine.py`, `forecast/` | The engine entry point, provenance and the forecast overlay |
| `src/scottish_budget/national.py`, `pipeline.py`, `cli.py` | One measure per run, combined into `results.json` |
| `src/scottish_budget/councils.py`, `council_check.py` | Council results from the local-area file, and their disclosure check council by council |
| `src/scottish_budget/measures/` | Hand-written modifiers, one per module |
| `src/scottish_budget/reconcile.py` | G3 reconciliation against official costings |
| `src/scottish_budget/publication.py`, `scripts/check_public_data.py` | Disclosure floor and public-data checks; `dashboard/src/lib/scottishCouncils.json` is the one list of area codes a public file may carry |
| `docs/` | Method, schema, runbook, drill, candidate reforms, risk register |
| `data_inputs/` | Expected effects, official figures, drill packet hashes |
| `dashboard/` | The page |

## Licence

[GNU Affero General Public License v3.0](LICENSE), like other PolicyEngine repositories.
