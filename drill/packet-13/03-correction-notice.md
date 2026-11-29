# MOCK: correction notice

**MOCK DRILL MATERIAL. Invented for a PolicyEngine drill on Friday 27 November 2026. Do not publish, quote or share.**

Release: 15:15 on Friday 27 November (T+75). Gate G5 (by 15:35): re-run everything affected, run `combine` against the corrected costings and record that file's SHA-256, re-run every hand-checked household into its own file, and record the new scoring SHA.

Two items published at 14:00 and 14:40 are corrected.

## C1. Advanced rate threshold (S2)

The advanced rate starts above **£72,000**, not £70,000, from 6 April 2027, and stays there in 2028-29. The corrected 2027-28 schedule, for a taxpayer with the standard personal allowance, is:

| Band | Income | Rate |
|---|---|---|
| Starter | £12,571 to £17,000 | 19% |
| Basic | £17,001 to £30,600 | 20% |
| Intermediate | £30,601 to £43,662 | 21% |
| Higher | £43,663 to £72,000 | 42% |
| Advanced | £72,001 to £125,140 | 45% |
| Top | over £125,140 | 48% (49% from 2028-29) |

## C2. Scottish Child Payment costing (S5)

The S5 costing is revised for a correction to the caseload forecast. The measure itself does not change: £31.00 a week from 1 April 2027 and £32.00 from 1 April 2028.

## Revised costings

Replace these lines of `02-costings.csv` (£m; static + behavioural = total). Every other line stands.

| Line | 2027-28 static | 2027-28 behavioural | 2027-28 total | 2028-29 static | 2028-29 behavioural | 2028-29 total | Price base | Basis |
|---|---|---|---|---|---|---|---|---|
| S2 | 16 | -4 | 12 | 17 | -4 | 13 | nominal | as before, against an advanced rate threshold held at £75,000 |
| S5 | -32 | 0 | -32 | -30 | 0 | -30 | 2026-27 prices | as before |

## Revised forecast

Scottish income tax receipts are £23,231m in 2027-28 and £24,401m in 2028-29. Children receiving Scottish Child Payment: 338,000 in 2027-28 and 339,000 in 2028-29. Scottish Child Payment spending: £531m in 2027-28 and £549m in 2028-29.

Every other line of the statement and the documents stands.
