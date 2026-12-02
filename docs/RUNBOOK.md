# Runbook for 3 December 2026

The draft Scottish Budget 2027-28 goes to the Scottish Parliament on Thursday 3 December 2026. The Scottish Fiscal Commission publishes its economic and fiscal forecasts, with policy costings, the same day. The statement time is to be confirmed; the clock counts from it (T+0). The one-page order of the day is [`event-day-checklist.md`](event-day-checklist.md); where the two differ, this runbook wins.

One integrator pushes. Everyone else posts defects as PR comments within 5 minutes.

## Set-up

- `uv sync --locked --extra dev --extra model`, then `cd dashboard && bun install --frozen-lockfile`.
- Run every command as `uv run --extra model scottish-budget ...` (or through `make`) inside the checkout you mean; the tables below shorten it. The command uses the code, data and outputs of the checkout it is installed from, so it refuses to run from another directory.
- `HUGGING_FACE_TOKEN` (or `HF_TOKEN`) must be exported in the shell that runs the commands: policyengine.py reads only environment variables (never a saved Hugging Face login), and nothing here reads `.env`. To keep it in `.env`, copy `.env.example` to `.env`, fill it, and run `set -a; . ./.env; set +a` in each new shell. The pinned Microcosm build (`data_build.DATA_BUILD`) is in a private Hugging Face dataset repository; `uv run python -m scottish_budget.certified_data` checks the token can read it and that its SHA-256 matches the pin, without downloading it. With no `--dataset`, G0's `freeze` fetches it the way runs do, through policyengine.py into `./data/` at the repository root (git-ignored, about 430 MB, downloaded once per machine), so G0 fails wherever a run could not load it; runs reuse that copy from any directory. Council runs read the local-area file the same release certifies (`data_build.LOCAL_AREA`, about 910 MB), downloaded the same way on the first council run; to fetch it beforehand, run `uv run --extra model python -c "from policyengine.provenance.dataset_materialization import materialize_dataset as m; m('uk', 'microcosm_uk_2024_25_dense')"` from the repository root. Commands write their default outputs under the repository root (`dashboard/public/data/`, `data_outputs/`) wherever they start, and print paths relative to it. Never print the token.

## Heavy runs

Anything that loads Microcosm (`generate --reforms`, `generate --package`, `generate --councils`) or runs a Next.js production build takes the machine-wide lock and waits for 22 GB of free+inactive memory first. The lock is a file holding "<pid> <label>", created with noclobber (`set -C`) and removed only by the process that wrote it; never delete a lock you do not own. One measure per process; the next waits for the lock.

```
until ( set -C; echo "$$ scottish-budget-manual" > /tmp/pe-heavy.lock ) 2>/dev/null; do sleep 15; done
trap '[ "$(cut -d" " -f1 /tmp/pe-heavy.lock 2>/dev/null)" = "$$" ] && rm -f /tmp/pe-heavy.lock' EXIT
free_gb() { vm_stat | awk '/page size of/ {p=$8} /Pages free/ {f=$3} /Pages inactive/ {i=$3} END {print int((f+i)*p/1e9)}'; }
until [ "$(free_gb)" -ge 22 ]; do sleep 30; done
uv run --extra model scottish-budget generate --reforms <measure id>
```

On 26 November (policyengine 6.20.3, build b891aa69, cached data) a measure took about 2.5 minutes and peaked at 15 to 17 GB resident; the package run, which builds three simulations one after another, took about 4 minutes at 16.5 GB, and `combine` 2 minutes at 1.3 GB. `make measures IDS="a b c"` runs that block once per measure, each in its own process.

Council runs (`generate --councils --reforms ID`) load only the Scottish rows of the local-area file: on 1 December a measure by council took 55 seconds and peaked at 3.7 GB (the first one also downloads the file). `make councils IDS="a b c"` runs one per measure under the lock. They write to `data_outputs/partials/councils/`, and `combine` adds their cells to `council_impact`. With no council partial `combine` writes no council table, so the national figures never wait for the council runs. Once there is one, `combine` needs one for every scored measure, since the map adds up the selected measures' cells: run the rest, or combine with `--no-councils` (or delete `data_outputs/partials/councils/`) to publish without council results. The package is not run by council: beside the measures' cells, its cell in a council less the other measures' would give back a withheld one. Unit tests, lint and the household engine tests (`pytest -m engine`) do not need the lock.

## Runs on Modal

The measures, councils and package runs can go to Modal instead, each run in a container of its own, all side by side (`src/scottish_budget/modal_runner.py`, `modal_app.py`). The partials come back into `data_outputs/partials/` byte for byte, so `combine` and everything after it is unchanged and runs here. Nothing heavy runs on this machine, so no lock is needed. The local commands above remain the fallback, run by run.

Before the day, on the commit the runs will use (the image took about 12 minutes to build for the Autumn Budget, once per `uv.lock`):

```
uv run --extra model --with modal==1.6.2 python scripts/modal_smoke.py                    # invented data, no secret
uv run --extra model --with modal==1.6.2 python -m scottish_budget.cli modal-run --prime  # both dataset files into the cache
```

On the day, from a committed tree:

```
make modal-runs IDS="a b c" COUNCILS=1 PACKAGE=provisional DRY_RUN=1  # the plan and the checks; contacts nothing
make modal-runs IDS="a b c" COUNCILS=1 PACKAGE=provisional            # G2
make modal-runs PACKAGE=final                                         # G4
```

`make modal-runs` is `uv run --extra model --with modal==1.6.2 python -m scottish_budget.cli modal-run --measures a b c --councils --package provisional`; `--councils a b` without `--measures` runs those councils only. Start it with `python -m`: the `scottish-budget` script runs the project's own Python, which has no modal (a launcher's tool, not in `uv.lock`).

- It needs a Modal token for the policyengine workspace (`uv run --with modal==1.6.2 modal token new`) and that workspace's secret `pe-uk-private-hf-read-token`. Only the containers that fill the dataset cache (one for each file) get the secret; `HUGGING_FACE_TOKEN` is not needed here.
- A dirty tree is refused: the containers get the commit's files and nothing else. A partial is written, whole or not at all, only if `combine` would accept it: the run's own file with the tables `combine` reads, this checkout's fingerprints, the pinned engine and dataset.
- One run to a container of 2 CPU: 32 GiB for a measure or the package (they peak at 15 to 17 GB here) and 16 GiB for a council run (3.7 GB), 45 minutes, no retries, at most 16 at once (10 measures, 5 councils, the package), so at most 432 GiB at once. At the Autumn Budget's prices (about $0.35 an hour for 2 CPU and 32 GiB) one wave of 16 containers costs at most about $4, if every container used its 45 minutes; a command with more runs than that queues further waves, and costs more. Modal tags the cost `project: scottish-budget-2027-28`.
- Each dataset file is cached in a call of its own, and the runs that read it start as soon as it is there: a file that is slow or cannot be cached never holds back the others' runs, and costs only its own.
- The council partials of a command are promoted as a set, beside the council partials already there: if a council run fails, none of the others' is written, since `combine` refuses part of a set (run the councils again together). If the process dies half-way, the next local run, council command or `combine` puts the old set back; if the folder was made again meanwhile with other files, it stops and names the set left aside, so nothing is lost. Council runs of measures that are not computable are refused here and do not count. After a command, it names the computable measures that still have no council partial: `combine` needs one for each, or `combine --no-councils` (a national-only file).
- Two commands never run at once in one folder: a second is refused (the lock, `.modal-run.lock`, ends with its process, so there is nothing to clean up). Every write, a local run's too, takes `.write.lock` there, and a partial that another run wrote after this one started is kept, never overwritten by this one's result: run it again.
- A run that fails is listed with its error and the command that runs it again, and the exit code is 1; the other partials are written. In an unexpected error's message each number shows as `#`: run that measure locally to read it. `--modal-output` shows the image build and the containers' logs. Ctrl-C, or this machine going to sleep (`caffeinate -i` keeps it awake), stops the app and loses only the runs still going.
- Before relying on it, compare one partial with a local run's (`modal-run --partial-dir data_outputs/modal_check`, then `cmp`): Linux and macOS can differ in a float's last digit.
- Which runs went to Modal, and from which commit, goes in the PR record: the `modal_runs` line the command prints.
- Disclosure: the Volume is a dataset cache only (the two pinned files, by SHA-256), never partials: the runs cannot write to it, and their partials come back as return values alone. Logs and prints carry no figure or count. Results from mock policies stay local in `data_outputs/` (combine them with `--out data_outputs/results.json`) and are never committed or pushed. Delete both Volumes after the event: `uv run --with modal==1.6.2 modal volume delete scottish-budget-2027-28-dataset-cache` and `... modal volume delete scottish-budget-2027-28-dataset-cache-smoke` (the smoke test's). A cache copy that a stopped container left unfinished (a hidden `.part` file under `sha256/`) is never used, and the next `--prime` removes one older than an hour; `modal volume ls scottish-budget-2027-28-dataset-cache sha256` lists what is there.

## Gates

| Gate | When | What | Command |
|---|---|---|---|
| G0 | by T−60 | Freeze record in the PR: start SHA, policyengine, policyengine-uk and core versions, the bundle's dataset name and SHA-256 (must be the pinned build's), the build's own manifest, the dataset file a run would load (fetched as runs fetch it), `engine_matches_build: true` (installed packages, policyengine.py's pins, the build's manifest and that file all agree with `DATA_BUILD`; the command exits 1 otherwise), and the label "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3" | `uv run --extra model scottish-budget freeze` |
| G1 | T+0 to T+10 | Coverage ledger: every statement line gets a route and a cause class (`docs/candidate-reforms.md` lists the expected lines). Trap rows (already in the baseline) are recorded, not costed. Set each kept measure's values and `placeholder=False`; delete entries the statement does not have. No scored measure contains another's changes | |
| G2 | T+30 | Provisional numbers, and one hand-checked example household per coded measure (`data_inputs/household_fixtures/`). Council results follow the national runs | `generate --reforms ID` per measure, `generate --package provisional`, `combine --provisional`; then `make councils IDS=...` for every computable measure, `combine --provisional` again and `council-check` |
| G3 | documents + 30 min | Re-base and reconcile against the Scottish Fiscal Commission's costings in `data_inputs/official/sfc_costings_2027_28.csv`. Each gap over 10% gets a written reason and a cause class. Then set `publish=True` for each reconciled measure | `scottish-budget reconcile --official data_inputs/official/sfc_costings_2027_28.csv` |
| G4 | before release | Full page on a production build: banner text, noindex meta and `X-Robots-Tag` checked in the served page; every published measure on the page; the council check read and signed | `generate --package final`, `combine --official data_inputs/official/sfc_costings_2027_28.csv`, `council-check`, then the build and `scripts/smoke-built-site.sh` |
| G5 | whenever a correction arrives, before or after G4 | Re-run every affected measure and the package, including hand-computed household rows; new results SHA-256; update ledger causes; if after G4, run G4 again | as G2 to G4 |

## On the day, in order

1. G0: `scottish-budget freeze` (add `--dataset PATH` if running on a named file; it must be a copy of the build's file). On a new machine it downloads the file first. Paste the output into the PR.
2. G1: replace each placeholder's values with the statement's; set `placeholder=False`. No scored measure may contain another's changes: where the statement nests one change inside another, score the part that is not in the other as its own measure. Differences between measures are not checked, so a measure that contains another would give back that measure's withheld decile and council cells by subtraction. Code in waves: parameters first, then modifiers in `src/scottish_budget/measures/`, then anything needing a new variable (held as `needs-pe-uk-first`, with an upstream draft filed the same day).
3. G2: under the lock, `generate --reforms ID` for each computable measure (one process each), then `generate --package provisional`, then `combine --provisional`. Hand-check one household per measure. If some measures' runs have not finished, `combine --provisional` still writes the file: each is listed as not yet run (status `pending`, no figure, and `not_yet_run` in the receipt and the command's output), and the package's tables stay when the package run covers every computable measure (a package run over other measures is refused: re-run it). Combine again as each run finishes. The final combine refuses a measure without its run. If `generate` warns, or the receipt lists a measure under `changes_nobody`, its run moved no Scottish household's income by more than £1: check its values against the statement, and move a measure equal to current law to the ledger as a trap row (`in_baseline=True`) before anything is signed off. Then the council runs: `make councils IDS="..."` for every computable measure (about a minute each), `combine --provisional` again, and `uv run --extra model scottish-budget council-check`, which writes `data_outputs/council_check.md`: every council's cell for every measure and year, shown with its band or withheld and why. Read it before anything is published: council results are below region level and need this check (the global disclosure rule).
4. G3: copy `data_inputs/official/costings_template.csv` to `sfc_costings_2027_28.csv`, fill it from the costings, run `reconcile` until it exits 0, then set `publish=True` on each reconciled measure. A cost resting on fewer than 3 survey households is withheld: `reconcile` flags it `ours withheld` and the page shows no figure for it, so say so in the measure's note.
5. G4: `generate --package final` (the measures' council partials from G2 stand unless a measure changed), `combine --official data_inputs/official/sfc_costings_2027_28.csv` (writes `results.json` and `receipt.json`; always name the costings file, so the record shows which costings `combine` read), `council-check` again, `uv run python scripts/check_public_data.py dashboard/public/data`, then under the lock `cd dashboard && bun run build && bun run start`, and from the repository root in a second shell `scripts/smoke-built-site.sh`. Kill the server and release the lock. Before any measure is signed off (`publish=True`), check that the receipt's `changes_nobody` is empty, or that each measure it lists matches the statement or has moved to the ledger.
6. Remove the pre-release banner and noindex only when every published measure has passed G3, and only with the go-ahead to publish.

## Corrections (G5)

1. Record the correction (time received, what it changes) as a PR comment.
2. Change the affected measures; re-run each one and the package under the lock. `combine` checks this: each partial records fingerprints of its measure's definition, of the forecast overlay, and of the code, years and floors that build the simulations on the forecast, count survey households, compute and withhold its figures (`engine.py`, `forecast/__init__.py`, `models.py`, `national.py`, `publication.py`, `councils.py`, `years.py`, `years.json`, `dashboard/src/lib/disclosureFloors.json`, `dashboard/src/lib/scottishCouncils.json`). A measure's fingerprint also reads the helpers its code calls, including those called inside a nested function or through a module of this package (such as `formula_tools.call_formula`). A partial or package made before a change is refused until it is re-run. An edit to a measure's module under `src/scottish_budget/measures/`, even a comment, re-runs that measure, nationally and by council, and the package; an edit to a helper a measure calls (such as `formula_tools.py`) re-runs the measures that call it, nationally and by council, and the package; an edit to the forecast (its values or `forecast/__init__.py`), `engine.py`, `models.py`, `national.py`, `publication.py`, `councils.py`, `years.py`, `years.json`, the floors file or `dashboard/src/lib/scottishCouncils.json` re-runs every measure, nationally and by council, and the package. Council partials are checked the same way (`data_outputs/partials/councils/`). When the correction changes the costings, correct `data_inputs/official/sfc_costings_2027_28.csv` in place and commit it (git keeps the uncorrected version), then run `reconcile --official data_inputs/official/sfc_costings_2027_28.csv` until it exits 0, and `combine --official data_inputs/official/sfc_costings_2027_28.csv` (or `make combine OFFICIAL=data_inputs/official/sfc_costings_2027_28.csv`). `--official` must name a file that exists inside the repository; if a combine ever reads another costings file, a later plain `combine` refuses until that file is named again. The output and `receipt.json` give the path (relative to the repository) and SHA-256 of the costings file read: put that SHA-256 in the G5 comment.
3. The new `results.json` SHA-256 (`receipt.json`, `results_sha256`) is the new scoring SHA; record it beside the old one.
4. On a published page, add a dated correction note to the Methodology tab saying what changed, and keep the old figures out of the page.

## Rollback

- Vercel: promote the previous production deployment (Vercel dashboard, Deployments, "Instant rollback", or `vercel promote <deployment url>` with the team scope). This needs no new build.
- Household calculator: run the "Deploy the household API" workflow with `rollback` and the revision to go back to (`scottish-budget-api-2027-000NN-xxx`; each deploy's log names the revision it replaced). It smoke-tests that revision before moving traffic.
- Household calculator, after a deploy or rollback build that was cancelled or ran out of time: its tag (`b…` or `rb…`, an address with no traffic) stays. List the tags with `gcloud run services describe scottish-budget-api-2027 --project policyengine-apps --region europe-west1 --format='yaml(status.traffic)'` and remove one with `gcloud run services update-traffic scottish-budget-api-2027 --project policyengine-apps --region europe-west1 --remove-tags <tag>`.
- Repository: revert the publishing PR with a new PR (`git revert -m 1 <merge sha>` on a branch), never a force-push to `main`.
- Record the rollback, the deployment it went back to and the reason in the PR.

## Production setup (for the dashboard owner, before the event)

`deploy.yml` (the page) runs on manual dispatch only and does nothing: the page deploys through the Vercel project below. The household calculator's service deploys through `deploy-api.yml` ([`HOUSEHOLD_API.md`](HOUSEHOLD_API.md)). Before 3 December:

1. Decide the address (issue on the multizone address): `/uk/scottish-budget-2027-28`, as `dashboard/src/lib/basePath.json` has it, or `/uk/budgets/<event>`.
2. Create the Vercel project in the `policy-engine` team from `PolicyEngine/uk-scottish-budget-2027-28`, root directory `dashboard/`, framework Next.js, build `bun run build`, production branch `main`.
3. Add the app-v2 zone route and rewrite once the project's domain exists.
4. Done (the certified-data CI job passes): this repository is among the `PE_UK_PRIVATE_HF_READ_TOKEN` secret's selected repositories. If that job ever fails with "HUGGING_FACE_TOKEN is not set", an organisation admin re-adds it.
5. Drills use a local production build only, never a deployment.
6. Household calculator ([`HOUSEHOLD_API.md`](HOUSEHOLD_API.md), Accounts and settings): create the GitHub environment `household-api` with `main` as its only deployment branch, and a Workload Identity provider that trusts only that environment, run from main (the condition in `HOUSEHOLD_API.md`); set the repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`; create the Cloud Run service `scottish-budget-api-2027` with the first deploy (`_ALLOW_CREATE=true`); set the Vercel variable `NEXT_PUBLIC_HOUSEHOLD_API_URL` to its URL followed by `/api/household-impact`, for the page's household form; decide `API_DEPLOY_ON_PUSH` (each merge that changes `src/scottish_budget/` redeploys it) and `API_MIN_INSTANCES` (1 keeps an instance warm, at the price of an always-on instance).
7. On the day, after the publishing merge, check the calculator serves main: the workflow's last step, or `curl <service URL>/api/version` (its commit and each measure's fingerprint).

## Basis

State gross or net, cash or accrued, fiscal or calendar year, and static or behavioural once, on the Method tab. Most reconciliation gaps against official costings come from basis, not the model.

### Gap reasons at G3

- A gap over 10% against a costing that includes behaviour, or that is a grant to councils, is cause `basis`. Our figures are static and household-level; that costing is not. Do not call it take-up. On the last check, 7 of the 11 line-years over 10% were of this kind (María Juaristi, 13 November 2026).
- Take-up or caseload is a reason only where the official costing has no behaviour in it. On that check this applied to two lines only: the Scottish Child Payment under-one premium and the young parent top-up. Record it with cause `data_calibration` and name take-up or caseload in the reason.
- Before writing take-up or caseload, check what the build is calibrated to. Build `…-b891aa69` meets its 2025 targets for Scottish Child Payment spending, Scottish Universal Credit households with a child under one, and babies under one. Nothing targets young parents, so a young parent top-up gap can be caseload; an under-one premium gap on this build is less likely to be.
- Household examples are not take-up evidence: hand-built households claim everything they are eligible for unless marked not claiming (`household.not_claiming`). Population runs use the stored take-up draws.
