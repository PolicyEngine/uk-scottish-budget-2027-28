# Event-day checklist (one page)

The order of 3 December on one page. Detail and reasons are in [`RUNBOOK.md`](RUNBOOK.md); where the two differ, the runbook wins. T+0 is the statement (time to be confirmed). Roles: the integrator generates and commits; the reconciler owns the ledger and the reconciliation; the scorer checks example households; the integrator or the reviewer gives the go-ahead for a merge or the release. Names go in the PR, not here.

The release of 3 December is phase 1 (RUNBOOK, Phase 1): the household calculator, Forecast changes and Policies, with no population result. Its file needs no run below; the rows on measures, councils, the package and reconciliation are for the release that shows them.

| When | Who | Step |
|---|---|---|
| T−120 | Integrator | `uv sync --locked --extra dev --extra model`; `uv run python -m scottish_budget.certified_data` passes; the local-area file fetched once (RUNBOOK, Set-up) |
| T−120 | Integrator | If runs may go to Modal (RUNBOOK, Runs on Modal): `scripts/modal_smoke.py` passes and `modal-run --prime` has filled the dataset cache |
| T−120 | Integrator | Freeze: no merge to main from here until the release, so the runs use the commit the smoke test and `freeze` checked (a later merge that changes the forecast, `engine.py` or another fingerprinted file makes every partial stale: RUNBOOK, Corrections, step 2) |
| by T−60 | Dashboard owner | The repository variable `API_MIN_INSTANCES` is 6, and "Deploy the household API" has run since it was set, so six instances stay warm (24 requests at once with no cold start; each visitor makes two). No other API deploy after T−60 except the release or a G5 correction (HOUSEHOLD_API, Accounts and settings) |
| by T−60 | Integrator | **G0**: `data_outputs/partials/` emptied, with `councils/` (a file from a drill or a rehearsal stops the first `combine`); `uv run --extra model scottish-budget freeze` (fetches the data file as runs do), pasted into the PR |
| T+0 | Reconciler | **G1** starts: one ledger line per statement item, route and cause |
| T+0 | Integrator | The runs stay on the OBR's October 2026 forecast (María Juaristi, 2 December 2026): no forecast file changes, and the committed `outlook.json` stands (RUNBOOK, Current-law outlook) |
| T+0 to T+10 | Integrator | Values into `reforms.py`; `placeholder=False` on every row the statement has, ledger rows too (`combine` leaves out a row still marked placeholder and names it under `placeholders_dropped`); unannounced placeholders deleted (never a baseline row); `first_year` on a measure that starts after 2027-28; no measure contains another's changes, and no two set the same parameter path; `ruff format`, `ruff check`, `pytest`, then the registry's engine checks (RUNBOOK, G1); commit on the day's branch, not main |
| T+10 to T+95 | Integrator | Under the lock, one process each: `generate --reforms ID`; then `generate --package provisional`; `combine --provisional`; commit (about 8.5 minutes a measure and 13 for the package) |
| or, T+10 to T+60 | Integrator | The same runs on Modal, no lock, from a tree with nothing uncommitted (after a `combine`, commit `results.json`, `receipt.json` and the costings file first): `make modal-runs IDS="..." COUNCILS=1 PACKAGE=provisional` (after G3, `PACKAGE=final`; a packet takes 40 to 50 minutes). Modal restarts a run it preempts by itself; a run that still fails is listed with the command that runs the failed runs again: run that, or run them under the lock. Before using a Modal partial, compare one with a local run's (RUNBOOK, Runs on Modal) |
| by T+60 on Modal, T+95 under the lock | Scorer | **G2**: one hand-checked household per coded measure |
| after G2 | Integrator | Under the lock: `make councils IDS="..."` for every computable measure; `combine --provisional`; `council-check`; the integrator reads `data_outputs/council_check.md` council by council before anything is published; commit. If a council run fails and cannot be re-run in time, combine with `--no-councils` (or delete `data_outputs/partials/councils/` and combine again): the file then has no council results, and the national figures go out without the map. |
| documents | Reconciler | Fill `data_inputs/official/sfc_costings_2027_28.csv` from the costings: £bn (the Commission's £ million divided by 1,000), a cost negative, saved as CSV UTF-8 (RUNBOOK, On the day, step 4) |
| documents | Integrator | Forecast changes: `uv run python scripts/sfc_forecasts.py WORKBOOK.xlsx --url PAGE` on the Commission's Economy figures workbook; check the diff against its headline economy forecasts table, with the new forecast last; commit (RUNBOOK, Forecast changes: what to do if the script refuses the workbook) |
| documents + 30 | Reconciler | **G3**: `scottish-budget reconcile --official ...` exits 0 (no `publish=True` step: the sign-off switch is off). A measure to leave out gets `held` (RUNBOOK, On the day, step 4) |
| after G3 | Integrator | `generate --package final`, only if a measure was held, added or changed since G2's package run; `combine --official data_inputs/official/sfc_costings_2027_28.csv`; `council-check`; public data checks. A council run that fails: as after G2 |
| after G3 | Integrator | **G4**: under the lock, `cd dashboard && bun run build && bun run start`; from the repository root, `scripts/smoke-built-site.sh`; kill the server |
| any time | Integrator | **G5** on a correction: re-run affected measures, nationally and by council (a council re-run that fails: as after G2), and the package; correct `data_inputs/official/sfc_costings_2027_28.csv` in place and commit it; `reconcile` until it exits 0; `combine --official data_inputs/official/sfc_costings_2027_28.csv` and record the costings SHA-256 it prints; new SHA; G4 again; redeploy the household calculator and check its `/api/version` names the commit |
| on go-ahead | Dashboard owner | Build with `NEXT_PUBLIC_RELEASE=1` (drops banner, noindex and the pre-release title), smoke with `RELEASE`; deploy only with the go-ahead |
| after the release | Dashboard owner | On policyengine.org (RUNBOOK, On the day, step 7): merge app-v2 #1641 (the zone rewrite); wait for the website deploy; `scripts/smoke-built-site.sh https://www.policyengine.org/uk/budgets/scottish-2027-28 RELEASE` passes (every tab 200, no `X-Robots-Tag: noindex`); `curl <service URL>/api/version` names the publishing merge's commit, or a later commit on main that changed the calculator; then merge app-v2 #1638 (the briefing) |
| after the event | Dashboard owner | Delete both Modal Volumes holding the pinned files (RUNBOOK, Runs on Modal, Disclosure); set `API_MIN_INSTANCES` back to 0 and run "Deploy the household API", so the service scales to zero again |

## Never

1. Never run two heavy jobs at once, or a heavy job without the lock (the file `/tmp/pe-heavy.lock`, removed only by its owner) and 22 GB free+inactive.
2. Never run more than one measure in a `generate --reforms` call.
3. Never publish a figure from an engine and data pair not recorded at G0.
4. Never show a not-computable measure as £0.
5. Never deploy from a drill, and never merge without the go-ahead.
6. Never print `HUGGING_FACE_TOKEN`.
7. Never delete, cost or offer in the dropdown a baseline row (`in_baseline=True`) at G1. A statement line that restates one is recorded on it; one that settles a baseline assumption (the under-one premium's start date) edits the overlay (`UNDER_ONE_SHARE_OF_2027`); another standard Scottish Child Payment rate does not touch the overlay: it is the dropdown measure `scp_increase`, with `under_one` set beside it for every year; only a change beyond the earlier decision is a new measure (RUNBOOK, Decisions made before the statement).
8. Never hand-check a G2 household on the bare release: the overlay and its current-policy layer apply, as in `household.calculate`.
