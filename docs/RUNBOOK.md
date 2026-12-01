# Runbook for 3 December 2026

The draft Scottish Budget 2027-28 goes to the Scottish Parliament on Thursday 3 December 2026. The Scottish Fiscal Commission publishes its economic and fiscal forecasts, with policy costings, the same day. The statement time is to be confirmed; the clock counts from it (T+0). The one-page order of the day is [`event-day-checklist.md`](event-day-checklist.md); where the two differ, this runbook wins.

One integrator pushes. Everyone else posts defects as PR comments within 5 minutes.

## Set-up

- `uv sync --locked --extra dev --extra model`, then `cd dashboard && bun install --frozen-lockfile`.
- Run every command as `uv run --extra model scottish-budget ...` (or through `make`) inside the checkout you mean; the tables below shorten it. The command uses the code, data and outputs of the checkout it is installed from, so it refuses to run from another directory.
- `HUGGING_FACE_TOKEN` (or `HF_TOKEN`) must be exported in the shell that runs the commands: policyengine.py reads only environment variables (never a saved Hugging Face login), and nothing here reads `.env`. To keep it in `.env`, copy `.env.example` to `.env`, fill it, and run `set -a; . ./.env; set +a` in each new shell. The pinned Microcosm build (`data_build.DATA_BUILD`) is in a private Hugging Face dataset repository; `uv run python -m scottish_budget.certified_data` checks the token can read it and that its SHA-256 matches the pin, without downloading it. With no `--dataset`, G0's `freeze` fetches it the way runs do, through policyengine.py into `./data/` at the repository root (git-ignored, about 430 MB, downloaded once per machine), so G0 fails wherever a run could not load it; runs reuse that copy from any directory. Commands write their default outputs under the repository root (`dashboard/public/data/`, `data_outputs/`) wherever they start, and print paths relative to it. Never print the token.

## Heavy runs

Anything that loads Microcosm (`generate --reforms`, `generate --package`) or runs a Next.js production build takes the machine-wide lock and waits for 22 GB of free+inactive memory first. The lock is a file holding "<pid> <label>", created with noclobber (`set -C`) and removed only by the process that wrote it; never delete a lock you do not own. One measure per process; the next waits for the lock.

```
until ( set -C; echo "$$ scottish-budget-manual" > /tmp/pe-heavy.lock ) 2>/dev/null; do sleep 15; done
trap '[ "$(cut -d" " -f1 /tmp/pe-heavy.lock 2>/dev/null)" = "$$" ] && rm -f /tmp/pe-heavy.lock' EXIT
free_gb() { vm_stat | awk '/page size of/ {p=$8} /Pages free/ {f=$3} /Pages inactive/ {i=$3} END {print int((f+i)*p/1e9)}'; }
until [ "$(free_gb)" -ge 22 ]; do sleep 30; done
uv run --extra model scottish-budget generate --reforms <measure id>
```

On 26 November (policyengine 6.20.3, build b891aa69, cached data) a measure took about 2.5 minutes and peaked at 15 to 17 GB resident; the package run, which builds three simulations one after another, took about 4 minutes at 16.5 GB, and `combine` 2 minutes at 1.3 GB. `make measures IDS="a b c"` runs that block once per measure, each in its own process. Unit tests, lint and the household engine tests (`pytest -m engine`) do not need the lock.

## Gates

| Gate | When | What | Command |
|---|---|---|---|
| G0 | by T−60 | Freeze record in the PR: start SHA, policyengine, policyengine-uk and core versions, the bundle's dataset name and SHA-256 (must be the pinned build's), the build's own manifest, the dataset file a run would load (fetched as runs fetch it), `engine_matches_build: true` (installed packages, policyengine.py's pins, the build's manifest and that file all agree with `DATA_BUILD`; the command exits 1 otherwise), and the label "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3" | `uv run --extra model scottish-budget freeze` |
| G1 | T+0 to T+10 | Coverage ledger: every statement line gets a route and a cause class (`docs/candidate-reforms.md` lists the expected lines). Trap rows (already in the baseline) are recorded, not costed. Set each kept measure's values and `placeholder=False`; delete entries the statement does not have | |
| G2 | T+30 | Provisional numbers, and one hand-checked example household per coded measure (`data_inputs/household_fixtures/`) | `generate --reforms ID` per measure, `generate --package provisional`, `combine --provisional` |
| G3 | documents + 30 min | Re-base and reconcile against the Scottish Fiscal Commission's costings in `data_inputs/official/sfc_costings_2027_28.csv`. Each gap over 10% gets a written reason and a cause class. Then set `publish=True` for each reconciled measure | `scottish-budget reconcile --official data_inputs/official/sfc_costings_2027_28.csv` |
| G4 | before release | Full page on a production build: banner text, noindex meta and `X-Robots-Tag` checked in the served page; every published measure on the page | `generate --package final`, `combine --official data_inputs/official/sfc_costings_2027_28.csv`, then the build and `scripts/smoke-built-site.sh` |
| G5 | whenever a correction arrives, before or after G4 | Re-run every affected measure and the package, including hand-computed household rows; new results SHA-256; update ledger causes; if after G4, run G4 again | as G2 to G4 |

## On the day, in order

1. G0: `scottish-budget freeze` (add `--dataset PATH` if running on a named file; it must be a copy of the build's file). On a new machine it downloads the file first. Paste the output into the PR.
2. G1: replace each placeholder's values with the statement's; set `placeholder=False`. Code in waves: parameters first, then modifiers in `src/scottish_budget/measures/`, then anything needing a new variable (held as `needs-pe-uk-first`, with an upstream draft filed the same day).
3. G2: under the lock, `generate --reforms ID` for each computable measure (one process each), then `generate --package provisional`, then `combine --provisional`. Hand-check one household per measure.
4. G3: copy `data_inputs/official/costings_template.csv` to `sfc_costings_2027_28.csv`, fill it from the costings, run `reconcile` until it exits 0, then set `publish=True` on each reconciled measure. A cost resting on fewer than 3 survey households is withheld: `reconcile` flags it `ours withheld` and the page shows no figure for it, so say so in the measure's note.
5. G4: `generate --package final`, `combine --official data_inputs/official/sfc_costings_2027_28.csv` (writes `results.json` and `receipt.json`; always name the costings file, so the record shows which costings `combine` read), `uv run python scripts/check_public_data.py dashboard/public/data`, then under the lock `cd dashboard && bun run build && bun run start`, and from the repository root in a second shell `scripts/smoke-built-site.sh`. Kill the server and release the lock.
6. Release only when every published measure has passed G3, and only with the go-ahead to publish: build with `NEXT_PUBLIC_RELEASE=1` (`src/lib/release.mjs`), which drops the banner, the noindex meta, the `X-Robots-Tag` header and the pre-release title together, and refuses placeholder or provisional results. Check the served build with `scripts/smoke-built-site.sh <url> RELEASE`.

## Corrections (G5)

1. Record the correction (time received, what it changes) as a PR comment.
2. Change the affected measures; re-run each one and the package under the lock. `combine` checks this: each partial records fingerprints of its measure's definition, of the forecast overlay, and of the code and floors that compute and withhold its figures (`national.py`, `publication.py`, `dashboard/src/lib/disclosureFloors.json`). A partial or package made before a change is refused until it is re-run. An edit to a measure's module under `src/scottish_budget/measures/`, even a comment, re-runs that measure and the package; an edit to the forecast, `national.py`, `publication.py` or the floors file re-runs every measure and the package. When the correction changes the costings, correct `data_inputs/official/sfc_costings_2027_28.csv` in place and commit it (git keeps the uncorrected version), then run `reconcile --official data_inputs/official/sfc_costings_2027_28.csv` until it exits 0, and `combine --official data_inputs/official/sfc_costings_2027_28.csv` (or `make combine OFFICIAL=data_inputs/official/sfc_costings_2027_28.csv`). `--official` must name a file that exists inside the repository; if a combine ever reads another costings file, a later plain `combine` refuses until that file is named again. The output and `receipt.json` give the path (relative to the repository) and SHA-256 of the costings file read: put that SHA-256 in the G5 comment.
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
4. Add this repository to the `PE_UK_PRIVATE_HF_READ_TOKEN` secret's selected repositories (an organisation admin), so the certified-data CI job can pass.
5. Drills use a local production build only, never a deployment.
6. Household calculator ([`HOUSEHOLD_API.md`](HOUSEHOLD_API.md), Accounts and settings): create the GitHub environment `household-api` with `main` as its only deployment branch, and a Workload Identity provider that trusts only that environment, run from main (the condition in `HOUSEHOLD_API.md`); set the repository variables `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_DEPLOY_SERVICE_ACCOUNT`; create the Cloud Run service `scottish-budget-api-2027` with the first deploy (`_ALLOW_CREATE=true`); set the Vercel variable `NEXT_PUBLIC_HOUSEHOLD_API_URL` to its URL followed by `/api/household-impact`, for the page's household form (a production build fails without it, unless `HOUSEHOLD_CALCULATOR=off`); decide `API_DEPLOY_ON_PUSH` (each merge that changes `src/scottish_budget/` redeploys it) and `API_MIN_INSTANCES` (1 keeps an instance warm, at the price of an always-on instance).
7. On the day, after the publishing merge, check the calculator serves main: the workflow's last step, or `curl <service URL>/api/version` (its commit and each measure's fingerprint). Until it does, the page says the calculator is being updated.

## Basis

State gross or net, cash or accrued, fiscal or calendar year, and static or behavioural once, on the Method tab. Most reconciliation gaps against official costings come from basis, not the model.

### Gap reasons at G3

- Fill `official_value_bn` with the Commission's static costing wherever it publishes one: each tax measure's table in its Annex A has a static row, the behavioural change and the figure after behaviour (as in its December 2024 and January 2026 reports). The figure after behaviour goes in `official_post_behavioural_bn`; the page compares ours with the static figure and shows the other beside it, and `reconcile` checks the static one. A social security costing has one figure: it goes in `official_value_bn`.
- A gap over 10% against a costing that includes behaviour (one with no static figure), or that is a grant to councils, is cause `basis`. Our figures are static and household-level; that costing is not. Do not call it take-up. On the last check, 7 of the 11 line-years over 10% were of this kind (María Juaristi, 13 November 2026).
- Take-up or caseload is a reason only where the official costing has no behaviour in it. On that check this applied to two lines only: the Scottish Child Payment under-one premium and the young parent top-up. Record it with cause `data_calibration` and name take-up or caseload in the reason.
- Before writing take-up or caseload, check what the build is calibrated to. Build `…-b891aa69` meets its 2025 targets for Scottish Child Payment spending, Scottish Universal Credit households with a child under one, and babies under one. Nothing targets young parents, so a young parent top-up gap can be caseload; an under-one premium gap on this build is less likely to be.
- Household examples are not take-up evidence: hand-built households claim everything they are eligible for unless marked not claiming (`household.not_claiming`). Population runs use the stored take-up draws.

## Forecast changes

Once the Scottish Fiscal Commission's forecasts are out (the checklist's row after the costings), download its Economy chapter figures workbook ("Chapter 3 – Economy – Figures" in January 2026) and run `uv run python scripts/sfc_forecasts.py WORKBOOK.xlsx --url PAGE`, where PAGE is the publication's web page. It finds the headline economy forecasts table by its title and writes `dashboard/public/data/sfc_forecasts.json` with the new forecast beside January 2026's. Check the diff against the Commission's table, commit it, and build as at G4. It loads no survey data, so it needs no lock, and nothing else reads the file: our figures stay on the OBR forecast. A released build (`NEXT_PUBLIC_RELEASE=1`) refuses the file while it still names a forecast as `pending`.
