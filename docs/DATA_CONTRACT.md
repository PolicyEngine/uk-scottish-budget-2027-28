# Data contract

- Microdata never enter this repository. `*.h5` files are ignored; runs read the certified Microcosm file, which policyengine.py downloads into `./data/` at the repository root (git-ignored).
- Public files and the G0 record name local files relative to the repository root, never with a home directory.
- Only generated files go in `dashboard/public/data/`. Hand edits fail `tests/test_pipeline.py`.
- Public files hold aggregates only: no record identifiers, no weights, no figure resting on fewer than 3 survey households (distinct `source_household_id`, read from the Microcosm file: several rows share one; the floors are set in `dashboard/src/lib/disclosureFloors.json`), counts of survey households only as bands, and no area codes. The pipeline withholds a figure under its floor where the exact counts are (`publication.apply_floor`). The two guards (`scripts/check_public_data.py`, `dashboard/scripts/check-public-files.mjs`) check the files themselves: identifiers, weights, exact counts, missing bands, area codes, and a band that cannot reach its floor (which only bites if a floor is raised above 3, since every band reaches 3). Both run in CI.
- Take-up: population runs use the take-up draws stored in the Microcosm file. Build `…-b891aa69` meets its 2025 calibration targets for Scottish Child Payment spending, Scottish Universal Credit households with a child under one, and babies under one; nothing targets young parents. Hand-built households (presets, the calculator) claim UC and SCP unless marked not claiming (`household.not_claiming`).
- Official figures (Scottish Fiscal Commission costings, Scottish Government ready reckoners, HMRC outturn) go in `data_inputs/official/` with their source URL and the date they were read.
- Drill packets are never committed. Their SHA-256 hashes are in the drill branch's `DRILL.md` only.
- Pipeline outputs other than the public files (`data_outputs/`: partials, reconciliation) are never committed.
