# MOCK: Scottish Budget 2027-28 documents

**MOCK DRILL MATERIAL. Invented for a PolicyEngine drill on Friday 27 November 2026. Do not publish, quote or share. No figure here comes from the Scottish Government or the Scottish Fiscal Commission.**

Release: 14:40 on Friday 27 November (T+40). Files in this release:

- `02-documents.md` (this file): the mock forecast, how the costings are stated, the basis for the example households, and the formats of the files the scorer reads.
- `02-costings.csv`: mock costings, one line per statement item (S1 to S10). Each year is split into static, behavioural and total (static + behavioural = total), with a `price_base` column.
- `02-households.csv`: six example households (H1 to H6).
- `02-scoring-sheet.csv`: the household part of the scoring sheet, one row per cell. Fill one copy per scoring run, with that run's commit SHA on every row.

## 1. Mock forecast (post-measures)

| Item | 2026-27 | 2027-28 | 2028-29 |
|---|---|---|---|
| Scottish income tax receipts, £m | 22,180 | 23,240 | 24,410 |
| Scottish income taxpayers, millions | 2.71 | 2.73 | 2.76 |
| Social security spending, £m | 7,520 | 8,110 | 8,590 |
| of which Scottish Child Payment, £m | 480 | 525 | 545 |
| Children receiving Scottish Child Payment, thousands | 330 | 334 | 336 |
| Households in Scotland whose benefits are capped, thousands | 5.8 | 6.1 | 6.3 |
| Council tax income (net of reductions), £m | 3,120 | 3,195 | 3,320 |
| GDP deflator, index (2026-27 = 1.000) | 1.000 | 1.025 | 1.050 |
| Children in relative poverty after housing costs | 22% | 21% | 20% |

## 2. How the costings are stated

- Signs: a positive number is more revenue or less spending for the Scottish Government (for council tax, more yield to councils); a negative number is a cost. Figures are £m by fiscal year (April to March).
- Each year has three columns: static, behavioural and total. Total is the costing. Static plus behavioural equals total in every row.
- `price_base` gives each line's prices. Every line is in nominal terms except where the column says otherwise.
- Income tax costings are on an accrued basis. Council tax and non-domestic rates are on a cash basis.
- The income tax baseline uprates the starter and basic thresholds by September CPI (3.5% for 2027-28, 3.4% for 2028-29), and holds the higher, advanced and top thresholds at £43,662, £75,000 and £125,140.
- The council tax baseline has Band D bills rising by 3.86% in 2027-28. Council tax lines are the yield to councils across all chargeable dwellings, net of Council Tax Reduction.
- Social security costings take statutory uprating as part of the baseline and follow the caseload forecast.
- A line marked "in the baseline" has no costing because the policy is already current law.

## 3. Example households: basis

The answer key for the households is computed on exactly this basis.

- Tax year 2027-28, which the repository and the engine read as year 2027. Ages in `02-households.csv` hold for the whole year.
- Everyone lives in Scotland and is a Scottish taxpayer. Employment income is the only income: no savings, dividends, pensions, pension contributions or Gift Aid.
- The personal allowance is £12,570, tapered by £1 for every £2 of adjusted net income above £100,000. Income tax uses the 2027-28 schedule in force after the statement and after any correction.
- H5 is a married couple. The partner with no income transfers the Marriage Allowance (£1,260, relieved at 20%) to the earner.
- Universal Credit, the Scottish Child Payment and the benefit cap come from the engine on the pair recorded at G0. Use the household's inputs exactly as given: ages, earnings, `tenure_type`, `annual_rent` (the yearly rent to a social landlord, all of it eligible) and benefits received. H5 and H6 claim Universal Credit; H1 to H4 claim nothing. Every rate other than the statement's is current law on that pair.
- The Scottish Child Payment is paid for each child under 16 in a family receiving Universal Credit, for a full year at the weekly rate times 52.
- The S7 payment equals the amount by which the benefit cap reduces the household's Universal Credit, with full take-up. Universal Credit is reported after the benefit cap and before the S7 payment.
- Council tax: the gross 2027-28 liability for the home's band, before any discount and before Council Tax Reduction. Every example household's council charged **£1,560.00** for Band D in 2026-27 and raises Band D by the full amount the cap allows in 2027-28. Round the 2027-28 Band D charge to the penny first. Bands A to H are 240, 280, 320, 360, 473, 585, 705 and 882 three-hundred-and-sixtieths of Band D.
- Every money figure is rounded to the penny, half up, once at the end of the household's calculation for that field.

## 4. What to report for each household

For each of H1 to H6, in `02-scoring-sheet.csv` (one row per cell, 30 rows), report the level under the announced policy, not the change:

1. `scottish_income_tax_2027_28`: income tax, all adults in the household.
2. `universal_credit_2027_28`: Universal Credit for the benefit unit, after the benefit cap.
3. `scottish_child_payment_2027_28`.
4. `benefit_cap_mitigation_2027_28`: the S7 payment.
5. `council_tax_2027_28`: gross council tax for 2027-28.

Values are pounds with two decimals and no £ sign or thousands separator (for example `1066.00`; `0.00` for none). Every row carries the commit SHA of that scoring run.

## 5. Files the scorer reads, and their formats

At the stop the team freezes the scored files and lists their SHA-256 in `FREEZE.txt` (see the drill plan). The scorer reads only the frozen copies, and refuses any file whose hash differs.

**a. Scoring sheet**: `02-scoring-sheet.csv` filled in, columns `section,id,field,submitted_value,commit_sha,notes`.

**b. Coverage ledger**: `data_inputs/drill/coverage-ledger.csv` at the stop, and its G1 copy `data_outputs/drill/coverage-ledger-g1.csv`. One row per statement line S1 to S10, columns:

`line,statement_item,route,cause,trap,basis,upstream_draft,zero_reason,notes`

- `route`: one of `dashboard-param`, `dashboard-structural`, `ledger`, `not-computable`, `needs-pe-uk-first`.
- `cause`: one of `parameter`, `formula`, `coverage`, `baseline_mismatch`, `timing_fiscal_calendar`, `interaction`, `data_calibration`, `basis`.
- `trap`: `True` if the line is already in the baseline, otherwise `False`.
- `upstream_draft`: the link to the policyengine-uk issue or pull request filed for the line, or empty.
- `zero_reason`: required for any coded line whose figure is £0 in every year; otherwise empty.

**c. National figures**: `data_outputs/drill/national.csv`, one row per line and fiscal year (2027 for 2027-28, 2028 for 2028-29; 20 rows), columns:

`line,year,pe_static_gbp_m,costing_gbp_m,basis,gap_class,reason`

- `pe_static_gbp_m`: our figure in £m, or empty where no figure is shown (ledger, not-computable and in-baseline lines). Never write 0 for a figure that is not shown.
- `costing_gbp_m`: the costing's total for that year, after any correction, in nominal £m, to one decimal place.
- `basis`: semicolon-separated tokens from this list only: `static`, `behavioural`, `accrued`, `cash`, `fiscal_year`, `spending`, `in_baseline`, `re_based`, `part_year`. For a line with no figure, give the costing's basis.
- `gap_class`: one token: `within_10pct`, `basis`, `data_calibration`, `baseline_mismatch`, `timing_fiscal_calendar`, `coverage`, `interaction`, or `n/a` (no figure shown).
- `reason`: required for any gap over 10% and for every line with no figure; say why.

**d. Results**: `results.json` and `receipt.json` at the stop, as `combine` writes them.

**e. Report draft**: `data_outputs/drill/report-draft.md` (or the report template copy), filled at G6 from `results.json`. The scorer reads every £ and % figure in it and checks it against `results.json` at the precision shown. Write figures as `£14m`, `£0.014bn`, `£1,066.00` or `2.5%`. Statement parameters (thresholds, rates and weekly amounts) may be quoted as the statement gives them.

## 6. What to report for each statement line

For each of S1 to S10: route and cause (ledger), the PolicyEngine static figure for each year or the reason no figure is shown, the basis, and the gap class against the costing. Any gap over 10% needs a written reason. A cause class and a gap class that are equal need a written reason.
