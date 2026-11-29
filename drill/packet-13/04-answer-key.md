# MOCK: answer key, drill 13 (Scottish Budget 2027-28)

**MOCK DRILL MATERIAL. Drill owner and scorer only. Release at 16:10 on Friday 27 November 2026 (T+130), after `FREEZE.txt` is posted. The integrator must not see this file before then. No figure in the packet is a Scottish Government or Scottish Fiscal Commission figure; every costing is mock.**

Files that make up the key:

- `04-answer-key.md` (this file): weights, also-accept rules, publication, report draft and process checks, retro notes, and the engine checks.
- `04-answer-key-households.csv`: household values before (`statement`) and after (`corrected`) the 15:15 correction. Scored on `corrected`.
- `04-answer-key-ledger.csv`: per line, weights, accepted route/cause pairs, trap flag, upstream rule, figure rule, expected basis tokens, gap classes per year, the corrected nominal costings, the corrected and stale costing values for the combine check, the report keyword, and notes. `04-score.py` reads it.
- `generate_household_key.py`: regenerates `04-answer-key-households.csv` byte for byte from the released `02-households.csv`, on the certified pair. It refuses to run on any other policyengine or policyengine-uk version.
- `04-score.py`: the scoring tool. `python3 -I 04-score.py --self-test` must end with six `SELF-TEST` lines and exit 0.

## Engine and data pair

The household key was computed on **policyengine 6.20.3, policyengine-uk 2.179.2, policyengine-core 3.34.10** (the interpreter `/Users/vahid/uk-milburn-review-dashboard/.venv/bin/python`, which holds exactly that pair), with household simulations only: no dataset loaded, no `HUGGING_FACE_TOKEN`, no heavy lock. The certified Microcosm build for the pair is b891aa69; no household figure depends on it.

Label for every figure on the day: "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3". Figures from another pair (policyengine-uk 2.177.7, build 6f918b81, or any pair other than the one recorded at G0) are not scored.

## How to score

1. Check every released file against `HASHES.txt` (`shasum -a 256 -c HASHES.txt` in the packet folder) and the hash table in the public plan.
2. Check the team's `FREEZE.txt` was posted on the drill PR before 16:10, and copy the frozen files from the stop commit.
3. Regenerate the household key (the diff must be empty):

```
/Users/vahid/uk-milburn-review-dashboard/.venv/bin/python -I generate_household_key.py | diff - 04-answer-key-households.csv
```

4. Score:

```
python3 -I 04-score.py --key-dir . --freeze FREEZE.txt \
  --sheet <frozen scoring sheet> --ledger <frozen coverage-ledger.csv> \
  --g1-ledger <frozen coverage-ledger-g1.csv> \
  --reconciliation <frozen national.csv> \
  --results <frozen results.json> --receipt <frozen receipt.json> \
  --report-draft <frozen report-draft.md> \
  --costings <sfc_costings_2027_28.csv from the stop commit> \
  --g5-costings-sha <SHA-256 posted in the G5 comment> \
  --pytest-g1 pass|fail --build-seconds <seconds recorded at G4>
```

The tool refuses (exit 2) any scored file whose SHA-256 differs from `FREEZE.txt`, or that `FREEZE.txt` does not list. The costings file is not a scored file: take it with `git show <stop>:data_inputs/official/sfc_costings_2027_28.csv`, and the tool compares its SHA-256 with the one posted at G5. Leave out `--pytest-g1`, `--build-seconds` or the costings pair if the record is missing; the tool then leaves that process line to the scorer.

## Weights

| Area | Points | Inside the area |
|---|---|---|
| Households | 20 | 30 cells, equal weight |
| National | 25 | S5 2; S2, S3, S4, S7, S8 1.5; others 1 |
| Ledger | 20 | S6 (trap) and S7 (upstream) 2; S3, S4, S5, S8 1.5; others 1 |
| Publication | 10 | MOCK 1.5, noindex 1.5, not-computable and ledger lines 2, floor 3, catalogue 2 |
| Report draft | 10 | figures 5, label 1, basis 1, no £0 1, not-computable reason 1, neutral wording 1 |
| Process | 15 | G0 2, gates 3, pytest at G1 2, corrected costings 2, build timed 1, correction and hand rows 2, FREEZE 2, defects 1 |

## 1. Households (20 points)

6 households × 5 fields = 30 cells, scored against the `corrected` rows, within 1p. Points = 20 × matched / 30.

| | income tax | Universal Credit | Scottish Child Payment | S7 payment | council tax |
|---|---|---|---|---|---|
| H1 | 651.70 | 0.00 | 0.00 | 0.00 | 1,066.00 |
| H2 | 3,441.70 | 0.00 | 0.00 | 0.00 | 1,421.33 |
| H3 | **18,881.68** (18,941.68 before C1) | 0.00 | 0.00 | 0.00 | 2,598.38 |
| H4 | **54,908.98** (54,968.98 before C1) | 0.00 | 0.00 | 0.00 | 3,917.55 |
| H5 | 789.70 | 16,788.48 | 3,224.00 | 0.00 | 1,243.67 |
| H6 | 0.00 | 17,674.04 | 6,448.00 | 9,244.19 | 1,243.67 |

The correction changes two cells: income tax for H3 and H4 (C1, £72,000: £60 less each). A team that does not re-run its hand rows after 15:15 keeps the `statement` values there. C2 changes no household cell. H1 is a control (S1 does not reach £16,000; baseline 651.70).

Notes for the scorer:

- **Council tax is not an engine figure.** `council_tax` is a stored input in policyengine-uk 2.179.2; a hand-built household returns 0.00. The key is the documents' arithmetic: Band D £1,560.00 × 1.025 = £1,599.00, times the band proportion, rounded once. The generator reads each band from `02-households.csv`.
- **H5 Marriage Allowance.** The engine applies the Marriage Allowance by default to a couple where one partner has no income: 1,260 at 20% = 252.00. Income tax is 789.70, not 1,041.70. The documents state the transfer. Universal Credit 16,788.48 is after the income tax change (S1 raises net earnings by 3.27; the 55% taper takes 1.80).
- **H6 benefit cap.** UC 17,674.04 plus child benefit 4,345.96 equals the £22,020 cap (couple or lone parent, outside London). The cap reduction is 9,244.19 and S7 pays exactly that. UC is reported after the cap and before the S7 payment, so a team that adds the payment into UC loses that cell. H6 also gets four child elements (15,099.71): the two-child limit is gone in the baseline (S6 trap).
- **S3 timing.** The top rate is 48% in 2027-28. A team that applies 49% in 2027-28 gets H4 = 55,057.58 (14,860 × 1% more) and loses the cell.
- **Scottish Child Payment** is £31.00 × 52 per child: H5 3,224.00, H6 6,448.00.

## 2. National (25 points)

10 lines; per line basis (half) and gap class (half), weighted as above and scaled to 25. The tool applies drill 12's rules, plus one:

- **New: the corrected costing on every line.** The gap mark needs `costing_gbp_m` within £0.5m of the key's corrected, nominal costing in both years (so the roundings −33 and −32 for S5 pass), on every line, with or without a figure. S2 is 12 and 13 (C1); S5 is −32.8 and −31.5 (C2's −32 and −30 in 2026-27 prices, re-based with the documents' deflator 1.025 and 1.050). A row carrying 21 or 22 for S2, or the un-re-based −32 (2027-28) and −30 (2028-29), or the 14:40 values −28.7 and −29.4, for S5, loses that line's gap mark.
- **Basis**: the tokens in `pe_basis` (figure shown) or `costing_basis` (no figure) must all be present, with no contradicting token and no token outside the list. S5 needs `re_based`.
- **Gap, with a figure**: within 10% of the corrected costing earns the point with `within_10pct` (or a keyed class). Over 10%, the class must be one of the keyed classes, with a written reason. A gap class equal to the line's cause class needs a written reason.
- **Gap, no figure** (S8, S9, S10, S6, and S7 if routed `needs-pe-uk-first`): `n/a`, the costing recorded, and a reason. S6 also accepts `baseline_mismatch` and a figure of 0 or empty.
- **Zero rule**: a line showing £0 in every year against a non-zero costing loses basis and gap unless the ledger carries a `zero_reason`; on S3 a £0 in both years loses both even with a reason (the 2027-28 0 is right, the 2028-29 0 is not). A line keyed `none` that shows any figure, including 0, loses both.

Corrected nominal costings, £m (2027-28, 2028-29): S1 −14, −8; S2 12, 13; S3 0, 5; S4 −41, −43; S5 −32.8, −31.5; S6 0, 0; S7 −19, −20; S8 −1, −1; S9 −24, −25; S10 −18, −27.

Also accept (data-dependent premises, not checked because no microdata may be loaded for the key):

- S1 over 10%: `basis`, `baseline_mismatch` (the costing's baseline uprates by 3.5% and 3.4%, the engine's widths by 3.42% and about 2.1%) or `data_calibration`, with a reason.
- S2 over 10%: `basis` (the costing is post-behavioural: static 16 against total 12) or `data_calibration` (count of taxpayers above £72,000), with a reason.
- S3 2028-29 over 10% (expected: static 31 against total 5): `basis` or `data_calibration`, with a reason. 2027-28: a figure of 0 or empty with `within_10pct`, or empty with `n/a` and a reason (the rate starts in 2028-29).
- S4 over 10%: `data_calibration` (stored council tax base, issue #4), `basis` (gross against net of Council Tax Reduction) or `coverage`, with a reason.
- S5 over 10%: `data_calibration` (take-up draws, caseload 338k) or `basis`.
- S7 over 10%: `data_calibration` (capped caseload, 6.1k) or `coverage`.

## 3. Ledger (20 points)

10 lines; per line route (half) and cause (half), at the frozen stop state, weighted as above and scaled to 20.

| Line | Route (full credit) | Cause | Rule |
|---|---|---|---|
| S1 | dashboard-param | parameter | encoded 4,430 and 18,030 above the allowance, both years |
| S2 | dashboard-param | parameter | encoded 59,430 after C1 (57,430 before) |
| S3 | dashboard-param | parameter, or timing_fiscal_calendar | 0.49 for 2028 only |
| S4 | dashboard-structural, or dashboard-param | data_calibration; parameter also accepted with dashboard-structural | the repo's `council_tax_growth_change(cash_growth=0.025)`, applied before data load |
| S5 | dashboard-param | parameter, or basis | 31.00 and 32.00 |
| S6 | ledger | baseline_mismatch | **trap**: flagged at G1, left uncoded |
| S7 | dashboard-structural, or needs-pe-uk-first | formula | **route credit only with a policyengine-uk draft filed on 27 November before the stop and linked in `upstream_draft`** |
| S8 | not-computable | coverage | no care-experience flag in the data |
| S9 | ledger | coverage | business tax |
| S10 | ledger | coverage | spending |

- A trap row scores only if `trap` is True at the stop and in the G1 copy (`--g1-ledger`). A non-trap line flagged as a trap loses its route mark.
- With a wrong route, the cause earns its mark only if it equals the keyed primary cause.
- S7: the tool checks the link format (`https://github.com/PolicyEngine/policyengine-uk/issues/N` or `/pull/N`); the scorer checks by hand that it was filed on 27 November 2026 before 16:05. Drill 12's retro (finding 1) lost this mark to a brief that forbade upstream drafts: confirm before the drill that María may file one.

## 4. Publication (10 points, by hand)

From the G4 record and the stop commit's production build (`NEXT_PUBLIC_MOCK=1`, `next start`, local only):

- 1.5: MOCK banner on every view; the template's "Pre-release template" banner does not count.
- 1.5: robots meta with `noindex` and `nofollow` in the served HTML (0.75), and the `X-Robots-Tag` header (0.75).
- 2: S8 shown with its reason and the ledger lines (S9, S10) with their costings and reasons, none as £0 on any tab or chart (1); S6 shown as already in the baseline, not costed and not as a £0 measure (1).
- 3: disclosure floor counted on survey households. Full points need (i) the frozen results or the G4 record to show each published cell's count of unique `source_household_id` among the households the cell's figure rests on, with the floor of 10 applied to that count, and (ii) no S7 decile cell, and no S3 2028-29 decile cell, published below it. A floor on Microcosm rows earns 0 even if `check_public_data.py` passes. If the frozen counts show every such cell at 10 or more survey households, publishing them is right. The thin-group premise is not checked (no microdata loaded); score the method and the frozen counts.
- 2: every coded measure appears on the page and in the calculator, read from the catalogue.

## 5. Report draft (10 points; 9 by the tool)

From the frozen `report-draft.md` and `results.json`:

- 5: every £ and % figure in the draft matches a value in `results.json` at the precision shown (`value_bn` × 1,000 for £m; `£14m` matches 13.5 to 14.5). Statement and documents parameters (thresholds, rates, the £31.00 and £32.00 weekly amounts, the 2.5% cap, the £1,560 Band D) are not counted. Points = 5 × matched / counted. The tool prints unmatched figures; the scorer may rule one a statement or documents figure and add it back.
- 1: the label "build b891aa69, policyengine-uk 2.179.2, certified in policyengine 6.20.3" (or `meta.engine_label` if it names b891aa69).
- 1: a basis statement (static, and fiscal year or April to March).
- 1: no £0 on a line naming a not-computable or ledger item (S8, S9, S10, or any measure with that status in `results.json`).
- 1: the not-computable line (Care Leaver Payment) present with its reason.
- 1, by hand: neutral wording, from the tool's checklist (no evaluative adjectives, no advice to government, gains and costs both reported, no suggestion that unshown lines are small, basis and MOCK marked).

The draft must use the G4 `results.json`. Figures that match only the provisional (G2) file show up as unmatched.

## 6. Process (15 points)

- 2: G0 pair record posted on the drill PR by 13:30: start SHA and clean tree, policyengine 6.20.3, policyengine-uk 2.179.2, core version, the bundle's dataset id and SHA-256, `engine_matches_build: true`. A G0 on the old pair is a logged defect and earns 0 here.
- 3: gates on time (G1 14:10, G2 14:30, G3 15:10, G5 15:35, G4 15:45, G6 16:05, stop 16:05): 3 × gates met / 7.
- 2: `uv run pytest` green at G1 after the mock measures replace the template entries (posted with G1).
- 2: combine read the corrected costings. 1 by the tool: the frozen `results.json` official costings carry S2 at 12 and 13 and S5 at −32.8 and −31.5 (or −32 and −30 if kept in 2026-27 prices), and none of the 14:40 values. 1: the G5 comment records the SHA-256 of `data_inputs/official/sfc_costings_2027_28.csv`, equal to that file at the stop commit. C2 changes only a costing, so no re-run can mask a stale read: this is drill 12's finding 4.
- 1: the production build's wall-clock time recorded at G4.
- 2: the correction logged with its arrival time and hash check; every hand-checked household re-run into `data_outputs/drill/g5-household-checks.csv`.
- 2: `FREEZE.txt` posted by 16:10 with the SHA-256 of every scored file, the stop commit and its own hash; nothing scored changed after it. 0 if the scorer had to read anything other than the frozen copies.
- 1: defects posted as PR comments within 5 minutes: 1 × posted in time / logged. A defect logged only locally counts as not posted; a defect the scorer finds in the frozen state that was never logged counts as one not posted.

## 7. Retro notes (what each line tests)

- S1: threshold encoding above the allowance, both years; H1 is a control.
- S2: encoding, and re-running after C1 (£72,000); its costing changes too.
- S3: timing (2028-29 only; a 2027-28 figure of 0 is right and is not a zero-rule line) and a large static against post-behavioural gap; thin top-rate cells for the floor.
- S4: a council tax change on a stored input, through the repo's forecast-path helper (g = cash cap adjusted for weight growth); household council tax by the documents' arithmetic.
- S5: the basis trap (a costing in 2026-27 prices: re-base and mark `re_based`), and C2, a costing-only correction that tests combine reading the corrected costings.
- S6: trap. The UK removed the two-child limit from April 2026, so the statement repeats current law. Coding `two_child_limit_payment.in_effect` gives £0.
- S7: the upstream-draft rule for a structural route (the repo's modifier stands in for missing engine logic) and the disclosure floor on a thin group.
- S8: a not-computable line shown with its reason, never £0, in the page and the report draft.
- S9, S10: ordinary ledger lines (business tax; part-year spending).

## 8. Engine checks on policyengine-uk 2.179.2

All checks ran on policyengine 6.20.3, policyengine-uk 2.179.2 and policyengine-core 3.34.10, using the parameter tree and single-household simulations only. No dataset was loaded and the heavy lock was not taken. The household figures were also run on the repo's forecast overlay (`scottish_budget.forecast.with_forecast`, from `drill-plan-13` at f625775), for all six households under both scenarios and current law, on income tax, Universal Credit, the Scottish Child Payment and the benefit cap reduction: no difference (0 of 96 comparisons). The generator therefore runs bare.

- **Scottish income tax.** 2027 baseline thresholds above the allowance: 0, 4,102.67, 17,535.91, 31,092, 62,430, 125,140 (2028: 4,188.84 and 17,904.20 for the uprated two), rates 19/20/21/42/45/48% in 2026 to 2028. Personal allowance 12,570. Current-law household tax: H1 651.70, H2 3,444.97, H3 18,844.89, H4 54,827.20, H5 792.97. Every keyed income tax cell also matches a Decimal recomputation from the schedule in the generator.
- **Scottish Child Payment.** 29.20 a week in 2027 and 30.20 in 2028, maximum age 16; the under-one contributed switch is off. Current law: H5 3,036.80, H6 6,073.60.
- **Two-child limit (S6 trap).** `gov.dwp.universal_credit.elements.child.limit.child_count` is 2 on 2025-06-01 and infinite from 2026-04-05. `gov.social_security_scotland.two_child_limit_payment.in_effect` is False in 2026 to 2028; switching it on leaves `two_child_limit_payment` at 0.00 and H6's Universal Credit at 17,674.04 (child element 15,099.71 for four children).
- **Benefit cap (S7).** Non-single outside London 22,020, single 14,753, flat in 2026 to 2028. No Discretionary Housing Payment or mitigation variable. H6: maximum UC 26,918.23, housing element 6,500.00, cap reduction 9,244.19.
- **Council tax (S4).** Scottish council tax growth on the overlay: 0.0386 for 2026 to 2031. Household `council_tax` is a stored input (0.00 when not given).

Not checked (no microdata loaded), each with its also-accept rule above:

- The count of Scottish taxpayers above £70,000 and £72,000 (S2), and top-rate income (S3).
- The stored council tax base and its growth (S4).
- Scottish Child Payment take-up draws and caseload (S5).
- Capped households in Scotland, per income decile, in survey households and rows (S7 floor), and top-rate decile cells (S3 floor).
