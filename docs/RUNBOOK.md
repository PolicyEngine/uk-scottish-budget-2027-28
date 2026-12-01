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

Council runs (`generate --councils --reforms ID`) load only the Scottish rows of the local-area file: on 1 December a measure by council took 55 seconds and peaked at 3.7 GB (the first one also downloads the file). `make councils IDS="a b c"` runs one per measure under the lock. They write to `data_outputs/partials/councils/`, and `combine` adds their cells to `council_impact`. With no council partial `combine` writes no council table, so the national figures never wait for the council runs. Once there is one, `combine` needs one for every scored measure, since the map adds up the selected measures' cells: run the rest, or delete `data_outputs/partials/councils/` to publish without council results. The package is not run by council: beside the measures' cells, its cell in a council less the other measures' would give back a withheld one. Unit tests, lint and the household engine tests (`pytest -m engine`) do not need the lock.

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
3. G2: under the lock, `generate --reforms ID` for each computable measure (one process each), then `generate --package provisional`, then `combine --provisional`. Hand-check one household per measure. Then the council runs: `make councils IDS="..."` for every computable measure (about a minute each), `combine --provisional` again, and `uv run --extra model scottish-budget council-check`, which writes `data_outputs/council_check.md`: every council's cell for every measure and year, shown with its band or withheld and why. Read it before anything is published: council results are below region level and need this check (the global disclosure rule).
4. G3: copy `data_inputs/official/costings_template.csv` to `sfc_costings_2027_28.csv`, fill it from the costings, run `reconcile` until it exits 0, then set `publish=True` on each reconciled measure. A cost resting on fewer than 3 survey households is withheld: `reconcile` flags it `ours withheld` and the page shows no figure for it, so say so in the measure's note.
5. G4: `generate --package final` (the measures' council partials from G2 stand unless a measure changed), `combine --official data_inputs/official/sfc_costings_2027_28.csv` (writes `results.json` and `receipt.json`; always name the costings file, so the record shows which costings `combine` read), `council-check` again, `uv run python scripts/check_public_data.py dashboard/public/data`, then under the lock `cd dashboard && bun run build && bun run start`, and from the repository root in a second shell `scripts/smoke-built-site.sh`. Kill the server and release the lock.
6. Release only when every published measure has passed G3, and only with the go-ahead to publish: build with `NEXT_PUBLIC_RELEASE=1` (`src/lib/release.mjs`), which drops the banner, the noindex meta, the `X-Robots-Tag` header and the pre-release title together; the build's first step (`scripts/check-public-files.mjs`, run by `bun run build`) refuses placeholder or provisional results, and a forecasts file still marked `pending`. Check the served build with `scripts/smoke-built-site.sh <url> RELEASE`.

## Corrections (G5)

1. Record the correction (time received, what it changes) as a PR comment.
2. Change the affected measures; re-run each one and the package under the lock. `combine` checks this: each partial records fingerprints of its measure's definition, of the forecast overlay, and of the code and floors that compute and withhold its figures (`engine.py`, `models.py`, `forecast/__init__.py`, `national.py`, `publication.py`, `councils.py`, `dashboard/src/lib/disclosureFloors.json`, `dashboard/src/lib/scottishCouncils.json`). A partial or package made before a change is refused until it is re-run. An edit to a measure's module under `src/scottish_budget/measures/`, even a comment, re-runs that measure, nationally and by council, and the package; an edit to the forecast or its code, `engine.py`, `models.py`, `national.py`, `publication.py`, `councils.py`, the floors file or `dashboard/src/lib/scottishCouncils.json` re-runs every measure, nationally and by council, and the package. Council partials are checked the same way (`data_outputs/partials/councils/`). When the correction changes the costings, correct `data_inputs/official/sfc_costings_2027_28.csv` in place and commit it (git keeps the uncorrected version), then run `reconcile --official data_inputs/official/sfc_costings_2027_28.csv` until it exits 0, and `combine --official data_inputs/official/sfc_costings_2027_28.csv` (or `make combine OFFICIAL=data_inputs/official/sfc_costings_2027_28.csv`). `--official` must name a file that exists inside the repository; if a combine ever reads another costings file, a later plain `combine` refuses until that file is named again. The output and `receipt.json` give the path (relative to the repository) and SHA-256 of the costings file read: put that SHA-256 in the G5 comment.
3. The new `results.json` SHA-256 (`receipt.json`, `results_sha256`) is the new scoring SHA; record it beside the old one.
4. On a published page, add a dated correction note to the Methodology tab saying what changed, and keep the old figures out of the page.

## Rollback

- Vercel: promote the previous production deployment (Vercel dashboard, Deployments, "Instant rollback", or `vercel promote <deployment url>` with the team scope). This needs no new build.
- Repository: revert the publishing PR with a new PR (`git revert -m 1 <merge sha>` on a branch), never a force-push to `main`.
- Record the rollback, the deployment it went back to and the reason in the PR.

## Production setup (for the dashboard owner, before the event)

Nothing deploys from this repository yet: `deploy.yml` runs on manual dispatch only and does nothing. Before 3 December:

1. Decide the address (issue on the multizone address): `/uk/scottish-budget-2027-28`, as `dashboard/src/lib/basePath.json` has it, or `/uk/budgets/<event>`.
2. Create the Vercel project in the `policy-engine` team from `PolicyEngine/uk-scottish-budget-2027-28`, root directory `dashboard/`, framework Next.js, build `bun run build`, production branch `main`.
3. Add the app-v2 zone route and rewrite once the project's domain exists.
4. Add this repository to the `PE_UK_PRIVATE_HF_READ_TOKEN` secret's selected repositories (an organisation admin), so the certified-data CI job can pass.
5. Drills use a local production build only, never a deployment.

## Basis

State gross or net, cash or accrued, fiscal or calendar year, and static or behavioural once, on the Method tab. Most reconciliation gaps against official costings come from basis, not the model.

### Gap reasons at G3

- Fill `official_value_bn` with the Commission's static costing wherever it publishes one: each tax measure's table in its Annex A has a static row, the behavioural change and the figure after behaviour (as in its December 2024 and January 2026 reports). The figure after behaviour goes in `official_post_behavioural_bn`; the page compares ours with the static figure and shows the other beside it, and `reconcile` checks the static one. A social security costing has one figure: it goes in `official_value_bn`.
- A gap over 10% against a costing that includes behaviour (one with no static figure), or that is a grant to councils, is cause `basis`. Our figures are static and household-level; that costing is not. Do not call it take-up. On the last check, 7 of the 11 line-years over 10% were of this kind (María Juaristi, 13 November 2026).
- Take-up or caseload is a reason only where the official costing has no behaviour in it. On that check this applied to two lines only: the Scottish Child Payment under-one premium and the young parent top-up. Record it with cause `data_calibration` and name take-up or caseload in the reason.
- Before writing take-up or caseload, check what the build is calibrated to. Build `…-b891aa69` meets its 2025 targets for Scottish Child Payment spending, Scottish Universal Credit households with a child under one, and babies under one. Nothing targets young parents, so a young parent top-up gap can be caseload; an under-one premium gap on this build is less likely to be.
- Household examples are not take-up evidence: hand-built households claim everything they are eligible for unless marked not claiming (`household.not_claiming`). Population runs use the stored take-up draws.

## Forecast changes

Once the Scottish Fiscal Commission's forecasts are out (the checklist's row after the costings), download its Economy chapter figures workbook ("Chapter 3 – Economy – Figures" in January 2026) and run `uv run python scripts/sfc_forecasts.py WORKBOOK.xlsx --url PAGE`, where PAGE is the publication's web page. It finds the headline economy forecasts table by its title and writes `dashboard/public/data/sfc_forecasts.json` with the new forecast beside January 2026's. Check the diff against the Commission's table, commit it, and build as at G4. It loads no survey data, so it needs no lock, and nothing else reads the file: our figures stay on the OBR forecast unless the runs switch to the Commission's (Current-law outlook, below, and the checklist's row at T+0). A released build (`NEXT_PUBLIC_RELEASE=1`) refuses the file while it still names a forecast as `pending`. To release without the new forecast (if the Commission's workbook is late), delete the `pending` line: the tab then shows January 2026's forecast alone, and the tests accept that.

## Current-law outlook

The Pre-measures forecast's Living standards and Poverty cards read `dashboard/public/data/outlook.json` (`docs/RESULTS_SCHEMA.md`, The current-law outlook). It is made once on the final baseline, on María's go and after the baseline work lands: before the day while the runs stay on the OBR forecast, or on 3 December after the Commission publishes if they move to its forecast (fill `forecast/sfc_december_2026.json`, switch `FORECAST_FILE`, then run it before the measures' runs, which use the same forecast; `docs/OUTLOOK.md`). The command is `make outlook` (one current-law simulation: the lock, about 20 minutes); then commit the public file it writes. It is never re-run with the measures. Its forecast must be `results.json`'s, and a released build refuses it on another forecast or marked placeholder or synthetic. Until it exists, the two sub-tabs show placeholders. Running it and its fingerprints are in `docs/OUTLOOK.md`, which lands with the outlook code.
