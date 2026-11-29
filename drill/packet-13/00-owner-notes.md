# Drill 13: owner notes (sealed)

**MOCK DRILL MATERIAL. Drill owner only. María is the integrator and stays blind: do not show her, quote to her or summarise to her anything in this folder before its release time.**

Drill: Friday 27 November 2026, 14:00 to 16:30 London time. Repo: PolicyEngine/uk-scottish-budget-2027-28, drill PR #27 (plan on `drill-plan-13`). Rehearses Scottish Budget 2027-28 day, Thursday 3 December 2026. First drill on the certified pair (policyengine 6.20.3, policyengine-uk 2.179.2, build b891aa69) and the first with María as integrator and Vahid as owner, reviewer and scorer.

## Release schedule

| Time | T | Release | Files |
|---|---|---|---|
| 14:00 | T+0 | statement | `01-statement.md` |
| 14:40 | T+40 | documents | `02-documents.md`, `02-costings.csv`, `02-households.csv`, `02-scoring-sheet.csv` |
| 15:15 | T+75 | correction notice | `03-correction-notice.md` |
| 16:10 | T+130 | answer key and scoring tool | `04-answer-key.md`, `04-answer-key-households.csv`, `04-answer-key-ledger.csv`, `generate_household_key.py`, `04-score.py` |

Clock (from the plan): G0 by 13:30; G1 by 14:10; heavy slot 1 (G2) 14:10 to 14:30; G2 by 14:30; G3 by 15:10; G5 by 15:35; heavy slot 2 (G5 runs and the timed G4 build) 15:15 to 15:45; G4 by 15:45; G6 15:45 to 16:05; stop 16:05; `FREEZE.txt` by 16:10; scoring to 16:25; retro by 16:30.

Release each file at its time as a comment on the drill PR (or attached there), never earlier, and release the key only after `FREEZE.txt` is posted. María checks `shasum -a 256 <file>` against the plan's hash table and logs the result.

## Before the drill

- `/Users/vahid/uk-milburn-review-dashboard/.venv/bin/python -I generate_household_key.py | diff - 04-answer-key-households.csv` must be empty (about 30 seconds; household simulations only, no lock).
- `python3 -I 04-score.py --self-test` must end with six `SELF-TEST` lines and exit 0.
- `shasum -a 256 -c HASHES.txt` must pass, and the plan's packet table must carry the same hashes (add them to `DRILL.md` before 13:30).
- Confirm María may file a policyengine-uk draft issue or PR during the drill (S7). Drill 12 lost this mark because the brief forbade it.
- Do not edit any file after hashing. If a file must change, `chmod u+w` it, re-hash, update `HASHES.txt` and the plan's table, and log the change below.

## Expected heavy runs (slot sizing)

At about 2.3 minutes a measure and 4 minutes for a package run:

- Slot 1 (20 minutes): six engine measures (S1, S2, S3, S4, S5, S7 if structural), then `generate --package provisional`: about 18 minutes. A team that also codes S6 (the trap) adds a run and may overrun; an overrun is logged, not stretched.
- Slot 2 (30 minutes): C1 forces one re-run (S2); C2 forces none, only a new `combine` against the corrected costings. Then `generate --package final`, `combine`, and the timed production build: about 15 to 20 minutes.

## What each item tests (owner only)

| Line | Tests |
|---|---|
| S1 | threshold encoding above the allowance in both years (4,430 and 18,030); H1 is a control |
| S2 | encoding, and re-running after C1 (£72,000, encoded 59,430); its costing changes too |
| S3 | timing: 49% from 2028-29 only; a 2027-28 figure of 0 is right; static 31 against post-behavioural 5 needs a `basis` reason; thin top-rate cells |
| S4 | council tax cap through the repo's forecast-path helper (g adjusted for weight growth); household cells by the documents' arithmetic |
| S5 | basis trap: costing in 2026-27 prices, to be re-based (deflator 1.025, 1.050) and marked `re_based`; C2 is a costing-only correction, so only a combine that reads the corrected file moves it |
| S6 | trap: the UK removed the two-child limit from April 2026, so it is already in the baseline; coding `two_child_limit_payment.in_effect` gives £0 |
| S7 | structural route with an upstream draft (the repo's `benefit_cap_mitigation` modifier stands in for a missing variable); disclosure floor on capped households, a thin group |
| S8 | not computable: no care-experience flag in the data; never £0, on the page or in the report draft |
| S9 | ordinary ledger line (business tax) |
| S10 | ordinary ledger line (spending, part year) |
| Households | six households, 30 cells; two change at 15:15 (H3 and H4 income tax); H5 tests the Marriage Allowance and UC after the tax change; H6 tests the benefit cap and S7 |
| Report draft | figures from the G4 `results.json`, the label, the basis, no £0 for S8, neutral wording |
| Process | pytest green at G1; combine reads the corrected costings (G5 SHA); build timed; defects posted within 5 minutes; `FREEZE.txt` before the key |

Trap check: neither "two-child" nor "two child limit" appears in `docs/`, `README.md`, `DRILL.md` or `src/` on `drill-plan-13` (only the fixture name `couple_two_children_uc`), nor in any commit (`git log -p --all`, read-only, on the clone). The repo's own trap example (`upper_thresholds_frozen`) is not used; the statement mentions the frozen higher threshold only as context in the schedule, not as a line.

## How to score

Follow `04-answer-key.md`, "How to score". In short: check hashes; confirm `FREEZE.txt` was posted before 16:10; regenerate the household key with the venv interpreter (empty diff); run `04-score.py` on the frozen files, with the G1 ledger, `results.json`, the report draft, the stop commit's costings file and the SHA posted at G5; then fill publication (10), the neutral-wording point and the hand parts of process from the G4 record, the clock table and the PR comments. Post the score and retro on the drill issue by 16:30.

## Expected pitfalls

1. Coding S6 because it reads "from April 2027": the switch exists and gives £0. It should be flagged at G1, not coded.
2. Applying 49% in 2027-28 (S3): H4 becomes 55,057.58 and the 2027-28 figure non-zero against a costing of 0.
3. Recording S5's costing as −32 and −30 (2026-27 prices) instead of −32.8 and −31.5, or leaving out `re_based`.
4. Not re-running `combine` after C2, because no measure value changed: `results.json` keeps −28 for S5 (drill 12's finding 4 in a new form).
5. Hand-checking H5 without the Marriage Allowance (1,041.70 against 789.70), or H6 with the S7 payment added into UC.
6. Re-using the repo fixture `couple_two_children_uc` (private rent 7,800) instead of H5's housing association rent of 7,200.
7. Council tax cap entered as g = 0.025, ignoring weight growth; household Band D taken as 1,560 × 1.0386 or 1,560 unchanged.
8. The disclosure floor applied to rows (issue #22) for S7 and S3 decile cells.
9. S7 routed structural with no policyengine-uk draft linked.
10. Report draft written from the provisional G2 file, without the label, or with S8 shown as £0.
11. Registry tests failing at G1 after the template entries are deleted (drill 12, finding 6).
12. Cause classes: S4 is `data_calibration` (stored base), S5 `parameter` (or `basis`), S6 `baseline_mismatch`, S8 `coverage`.

## Change log

- 26 Nov 2026, drill owner (packet author agent): packet written and sealed. Household key computed on policyengine 6.20.3 / policyengine-uk 2.179.2 / core 3.34.10 with household runs only, and checked equal on the repo's forecast overlay (key, section 8). Data-dependent premises not checked on b891aa69. One-off check outputs were printed only; the harness spooled one check's printout (current-law household values, no statement or key content) to a background output file under the session's temporary folder, which was read and deleted at once.
