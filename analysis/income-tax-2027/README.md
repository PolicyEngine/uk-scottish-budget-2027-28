# Scottish income tax in 2027-28: population estimates

Analysis for the post "Scottish income tax in 2027-28: how bills compare with the rest of the UK" ([policyengine-app-v2 #1649](https://github.com/PolicyEngine/policyengine-app-v2/pull/1649)). Not for merge: it adds nothing to the dashboard and touches nothing outside this folder.

## What it estimates

1. The share of Scottish income tax payers in 2027-28 who pay less, the same (within £1 a year) or more income tax than the same person would on the rest-of-UK schedule, under the schedule announced in the Scottish Budget 2027-28; the same for the model's baseline and for 2026-27.
2. The number of taxpayers at the higher, advanced and top rates with the upper thresholds frozen (£43,662, £75,000, £125,140) and with them raised by 3.5% (£44,746, £77,177, £129,503), and the static yield of the freeze in 2027-28.
3. How those compare with the Scottish Government's and the Scottish Fiscal Commission's figures.
4. The post's household figures: income tax at each salary in Scotland and on the rest-of-UK schedule, and the marginal rate on each, for a single adult aged 40 with earnings only, the dashboard's single earner (`households.py`, `households.json`).

## Method

- **Engine.** `scottish_budget.engine.build_microsimulation`, the dashboard's own: `pe.uk.managed_microsimulation()` on the bundle certified in policyengine 6.22.0 (policyengine-uk 2.179.2, Microcosm UK build `uk-frs-calibration-attempt-20261203T195135Z-6608c43f`, SHA-256 `96b1c955…81a7`), on the October 2026 forecast. This build binds the number of Scottish taxpayers with property income and their property income to the Scottish Government's figures. The dashboard's own pin is still policyengine 6.20.3 on this branch, so the run uses the bundle parameter ("Run", below). Static: no behavioural response.
- **Eight simulations**, one at a time (`run.py`):
  - `current_law`: the model's baseline. In 2027-28 it raises the starter and basic limits by CPI, to £4,102.67 and £17,535.91 above the personal allowance, and taxes a Scottish taxpayer's property income on the main Scottish rates.
  - `rest_of_uk`: everyone taxed on the rest-of-UK schedule (`pays_scottish_income_tax` False), including its 24/44/49% property income rates in 2027-28.
  - `announced`: the Budget's schedule: starter and basic limits of £4,106 and £17,547 (band tops of £16,676 and £30,117), the upper thresholds frozen, and property income taxed 6p above the main rates (`scottish_budget.measures.scottish_property_rates`, `add_on=0.06`).
  - `announced_main_rates_only`: the same without the property income rates.
  - `upper_raised`: `announced` with the higher, advanced and top thresholds raised by 3.5%.
  - `higher_raised`: `announced` with the higher rate threshold alone raised, to £44,746.
  - `main_rates_upper_raised` and `main_rates_higher_raised`: the same two counterfactuals on `announced_main_rates_only`, without the property income rates. The freeze is scored from these, so the Budget's property income rates are in neither side of it.
- **Taxpayers.** People in Scotland with income tax above zero under the scenario named, on all income: earnings, pensions, self-employment, property, savings and dividends.
- **Less, same, more.** Income tax under the scenario against the same person's income tax in `rest_of_uk`: less by more than £1, within £1, or more by more than £1 (as the dashboard's `scotland_vs_rest_of_uk`).
- **Bands.** By where non-savings taxable income after allowances (`non_savings_income_after_allowances`) ends, with thresholds extended by gift aid as the model extends them.
- **Small samples.** The file holds 1,684 survey households in Scotland (14,895 person records; 1,429 survey households with an income tax payer). A figure resting on fewer than 3 survey households is withheld (`null` in `results.json`), as on the dashboard; the floor was 30 until 4 December 2026. Counts are of distinct `source_household_id`, not records. Where a figure rests on few survey households, the number is given beside it.
- **Rounding.** `results.json` gives weighted people to the nearest 10,000 only (`people_rounded`) and shares to 0.1 percentage points, the precision of the post; it holds no unrounded count. See "Rounding and what it protects" below.
- **Households.** `households.py` builds each person by hand with policyengine-uk (the version the bundle pins, checked before it runs) and the Budget's thresholds, and reads no survey data: its figures depend on the engine version and not on the Microcosm build. `households.json` holds every point in the post's household figures, the break-even salaries, and the marginal income tax rate from each threshold (the tax on the next £100 of earnings). It also holds income tax under current law, the model's baseline with the starter and basic limits raised by CPI, which is within £0.14 of the Budget's schedule at every salary.

## Results

All estimates. People are to the nearest 10,000 and shares to 0.1 percentage points, here and in the post; the post rounds £ to £5 million.

### Scotland against the rest-of-UK schedule

| Year, schedule | Taxpayers | Pay less | Pay the same or more | Survey households (less / same or more) |
| - | -: | -: | -: | -: |
| 2026-27, current law | 3.30m | 58.2% (1.92m) | 41.8% (1.38m) | 1,041 / 847 |
| 2027-28, model baseline | 3.31m | 58.9% (1.95m) | 41.1% (1.36m) | 1,058 / 837 |
| 2027-28, announced, main rates only | 3.31m | 58.9% (1.95m) | 41.1% (1.36m) | 1,059 / 837 |
| 2027-28, announced | 3.31m | 56.8% (1.88m) | 43.2% (1.43m) | 1,037 / 868 |

- In 2026-27 the three-way split is 58.2% less, 2.1% the same, 39.7% more (37 survey households pay the same). The 2027-28 rows give "same" and "more" together: "pay the same" under two of the schedules differs by one survey household.
- The announced starter and basic limits are £3.33 and £11.09 above the model baseline's, which moves the share by less than 0.1 percentage points.
- The whole fall from 58.9% to 56.8% comes from the property income rates. A Scottish taxpayer with property income pays 19 to 21% on it in the basic bands under the baseline, below the rest of the UK's 24%; under the Budget they pay 25 to 27%, above it. Among taxpayers without property income the share paying less is 59.1% under both.
- Among taxpayers with taxable property income, 55.0% pay less with the main rates only (50 survey households) and 5.3% under the announced schedule (4 survey households, a small sample).
- 55.7% of taxpayers under the announced schedule have total income at or below £34,223, where a person with earnings only starts to pay more in Scotland.

### Property income against the official figures

Build 6608c43f adds two calibration targets ([microcosm#1868](https://github.com/PolicyEngine/microcosm/issues/1868)): the number of Scottish taxpayers with property income and their property income, from the Scottish Government's 2023-24 figures. Before it, on build b891aa69, nothing bound Scotland's share of UK property income.

| 2027-28 | Build b891aa69 (policyengine 6.20.3) | Build 6608c43f (policyengine 6.22.0) | Official |
| - | -: | -: | -: |
| Taxpayers with property income, share of taxpayers | 6.4% (about 210,000) | 4.3% (about 140,000) | about 4.5% (Scottish Government, 2023-24 outturn) |
| Property income, share of taxpayers' total income | 2.0% | 1.2% | about 1.2% (Scottish Government, 2023-24 outturn) |
| Property income of taxpayers | £2,723m | £1,679m | £1,664m (SFC, paragraph A.5) |
| Yield of the 6p, static | £143m | £90m (£89.8m) | £83m (SFC, Figure A.2) |
| Yield of the 6p, after behaviour | not estimated | not estimated | £76m (SFC, Figure A.2) |
| Pay less, announced schedule | 55.2% | 56.8% | "over 52 per cent" (Scottish Government) |

- Sources: Scottish Government, [Scottish Income Tax 2027 to 2028: technical factsheet](https://www.gov.scot/publications/scottish-income-tax-2027-to-2028-technical-factsheet); Scottish Fiscal Commission, Scotland's Economic and Fiscal Forecasts, December 2026, Annex A.
- Both builds have the same 92 survey households with taxable property income; only their weights differ.
- Our share counts taxpayers with taxable property income after allowances. Taxpayers with any property income, the official measure, are one survey household more, so that count is not given beside it.
- The static yield is £89.8 million, the figure the dashboard gives for the property income rates on the same bundle, and 8% above the Commission's static £83 million. The property income itself is within 1% of the Commission's, so the difference is not in its total.

### The Scottish Government's "over 52 per cent"

The Scottish Government forecasts that over 52% pay less, and our estimate is 56.8%. "Over 52%" is not a point estimate, so we give no gap between the two, and we cannot reproduce the calculation: the Budget document gives the figure without its method. What differs or may differ:

- **Data.** The Scottish Government and the Commission use HMRC's Survey of Personal Incomes, a sample of tax records. Ours is survey-based (Family Resources Survey, calibrated), with 1,429 Scottish survey households holding a taxpayer.
- **Where taxpayers sit.** The model has slightly fewer taxpayers above the higher rate threshold: 26.0% of taxpayers against the Commission's 27.2% (below).
- **Scope.** We count income tax on all income, including savings and dividends, which are taxed on the UK schedule in both cases, and treat a difference within £1 as the same. The Budget does not say how it treats either.

### Taxpayers by band

| | Model 2026-27 | SFC 2026-27 | Model 2027-28 | SFC 2027-28 |
| - | -: | -: | -: | -: |
| Taxpayers | 3.30m | 3.19m | 3.31m | 3.30m |
| Higher | 620,000 | 626,000 | 650,000 | 676,000 |
| Advanced | 150,000 | 150,000 | 160,000 | 166,000 |
| Top | 40,000 | 49,000 | 50,000 | 53,000 |
| Higher and above | 810,000 | 825,000 | 860,000 | 896,000 |
| Higher and above, share of taxpayers | 24.6% | 25.9% | 26.0% | 27.2% |

SFC: Scotland's Economic and Fiscal Forecasts, December 2026, Figure S4.4. Model counts are to the nearest 10,000, so the three bands need not sum to "higher and above", and the shares are from the unrounded weights. Model counts rest on 120 to 463 survey households a cell. The model's taxpayers include people who pay tax on savings or dividends only.

### The freeze of the upper thresholds against a 3.5% rise, 2027-28

Scored on its own: frozen against raised thresholds with the main Scottish rates on property income in both runs.

- **Higher rate.** About 40,000 taxpayers (35 survey households) pay the higher rate with the threshold at £43,662 and would not at £44,746. Higher-and-above taxpayers: about 860,000 frozen, about 820,000 raised.
- **Advanced rate.** About 10,000 taxpayers (20 survey households) pay the advanced rate with the threshold at £75,000 and would not at £77,177.
- **Top rate.** Fewer than 5,000 taxpayers (7 survey households, a small sample) pay the top rate with the threshold at £125,140 and would not at £129,503.
- **Taxpayers paying more.** About 860,000 pay more income tax because of the freeze (602 survey households), £244 a year on average. 93.0% of them pay £228, £293 or £424 more, the three steps in the post's household figures.
- **Static yield.** £210 million: £191 million from the higher rate threshold and £19 million from the advanced and top thresholds. One survey household with savings and dividend income only pays £33 less with the thresholds frozen, an artefact of how the model sets allowances against income types; it is under £0.1 million and `summarise.py` checks that without publishing the amount.
- **With the property income rates in both runs** the yield is £210.3 million against £210.4 million: the property rates change the freeze's yield by £0.1 million.

### Against the official costings

| | £ million, 2027-28 |
| - | -: |
| This analysis: freeze against 3.5%, static | 210 |
| This analysis: higher rate threshold, per £1,000 | 177 |
| Ready reckoner: higher rate threshold raised by £1,000 | 157 |
| Ready reckoners scaled to the 3.5% rises (157 × 1.084 + 5 × 2.177 + 1 × 4.363) | 185 |
| SFC, January 2026: freeze against its baseline, static (126 + 9 + 4) | 139 |
| SFC, January 2026: the same after behaviour (116 + 7 + 1) | 124 |

- **Ready reckoner (£157m per £1,000 against our £177m).** The reckoners say "some behavioural responses are captured for Income Tax"; ours is static. A purely mechanical figure from the Commission's own 896,000 taxpayers above the threshold would be about 896,000 × £1,000 × 21% = £188 million, so the reckoner's £157 million is about a sixth below it. Ours is close to the mechanical figure for the model's 860,000 taxpayers above the threshold (860,000 × £210 = £181 million, less the part-effect on those within £1,000 of it).
- **SFC's £124 million.** Scotland's Economic and Fiscal Forecasts, January 2026, Annex A, Figures A.4 to A.6: higher, advanced and top rate thresholds, static and after behavioural change. It measures the freeze against the Commission's baseline, which raises every band with CPI inflation as forecast in January 2026 (paragraphs A.3 and A.7, and its paper on how it sets policy baselines); the annex does not give the baseline thresholds, so we do not scale its figure to a 3.5% rise.

## Rounding and what it protects

`results.json` holds weighted people to the nearest 10,000 and shares to three decimal places, each rounded from the unrounded weights. Two shares are written because the rounded counts would not give them: taxpayers with property income (4.3%) and taxpayers at the higher rate or above (26.0%).

With the floor at 3 survey households, the groups still under it are of one or two. Unrounded counts, or two figures side by side, would give them back:

- **"Pay less" under the model baseline and under the main rates only** differ by one survey household. Both round to 1.95 million and 58.9%.
- **"Higher and above" and "paying more because of the freeze"** differ by one survey household. Both round to 860,000.
- **Taxpayers with any property income and with taxable property income** differ by one survey household. Only the second is counted.
- **Taxpayers who pay the same** under the announced schedule and under its main rates only differ by one survey household, which has property income. The 2027-28 rows, and the split by property income, give "less" and "same or more" only. Commit `cc262ed` on this branch still holds the three-way split for 2027-28.
- **The freeze with and without the property income rates** is given as two yields, not two sets of counts.

Groups that were withheld under the floor of 30 and are now given, each with its survey households: the advanced and top rate slices of the freeze (20 and 7), and taxpayers with property income who pay less under the announced schedule (4).

Commits on this branch before the rounding still hold the unrounded file.

## Run

The results here were made with (policyengine 6.22.0; `HUGGING_FACE_TOKEN` set, never committed):

```bash
uv run --no-project --python 3.13 --with 'policyengine[uk]==6.22.0' --with 'huggingface-hub>=0.25' --with h5py \
  python analysis/income-tax-2027/run.py --bundle 6.22.0 \
  --build uk-frs-calibration-attempt-20261203T195135Z-6608c43f \
  --sha256 96b1c955105721d3db75b0796bb441bfe39bfd9fe52cca295fb7e0ec033581a7
```

and the same arguments to `households.py`. On the dashboard's own pin, with no arguments:

```bash
export HUGGING_FACE_TOKEN=...   # private dataset; never commit it
uv run --extra model python analysis/income-tax-2027/run.py [path/to/microcosm_uk_2024_25.h5]
uv run --extra model python analysis/income-tax-2027/households.py
```

About a minute a simulation. Person arrays are cached in `.cache/income-tax-2027/<policyengine version>-<first 8 of the SHA-256>/` (ignored by git), one folder a bundle, so arrays from one build are never read as another's; `summarise.py` alone rebuilds `results.json` from the dashboard bundle's folder, or from the folder named as its argument.

### On another certified bundle

The bundle is a parameter (`bundle.py`). By default it is the dashboard's pin (`scottish_budget.data_build.DATA_BUILD`: policyengine 6.20.3). To run on a later policyengine release without moving that pin, read the UK `build_id` and `sha256` from the release's `src/policyengine/data/bundle/manifest.json` (`data_releases.uk.certified_data_artifact`) and run in an environment with that release:

```bash
uv run --no-project --python 3.13 --with 'policyengine[uk]==X.Y.Z' --with 'huggingface-hub>=0.25' --with h5py \
  python analysis/income-tax-2027/run.py --bundle X.Y.Z --build BUILD_ID --sha256 SHA256
uv run --no-project --python 3.13 --with 'policyengine[uk]==X.Y.Z' --with 'huggingface-hub>=0.25' --with h5py \
  python analysis/income-tax-2027/households.py --bundle X.Y.Z --build BUILD_ID --sha256 SHA256
```

- `run.py` refuses to start unless the installed policyengine is X.Y.Z and certifies that build and SHA-256, and unless the build was made on the policyengine-uk the release pins. The dashboard's engine guard then checks the installed packages and the SHA-256 of the file each simulation loads against that bundle, and `run.py` checks what each simulation reports.
- `results.json` records the bundle under `provenance`.
- Checked on policyengine 6.21.0, which certifies the same build and engine as 6.20.3: `results.json` and `households.json` came out the same but for the policyengine version. The results in this folder are from the second form, on 6.22.0 (4 December 2026), with the managed download.
- A release with a newer policyengine-uk also changes the engine under the forecast overlay and the property rates modifier in `src/`, which this folder does not test: run the repository's tests on it first.
