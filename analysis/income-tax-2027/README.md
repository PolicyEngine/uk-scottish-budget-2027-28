# Scottish income tax in 2027-28: population estimates

Analysis for the post "Scottish income tax in 2027-28: how bills compare with the rest of the UK" ([policyengine-app-v2 #1649](https://github.com/PolicyEngine/policyengine-app-v2/pull/1649)). Not for merge: it adds nothing to the dashboard and touches nothing outside this folder.

## What it estimates

1. The share of Scottish income tax payers in 2027-28 who pay less, the same (within £1 a year) or more income tax than the same person would on the rest-of-UK schedule, under the schedule announced in the Scottish Budget 2027-28; the same for the model's baseline and for 2026-27.
2. The number of taxpayers at the higher, advanced and top rates with the upper thresholds frozen (£43,662, £75,000, £125,140) and with them raised by 3.5% (£44,746, £77,177, £129,503), and the static yield of the freeze in 2027-28.
3. How those compare with the Scottish Government's and the Scottish Fiscal Commission's figures.

## Method

- **Engine.** `scottish_budget.engine.build_microsimulation`, the dashboard's own: `pe.uk.managed_microsimulation()` on the certified bundle (policyengine 6.20.3, policyengine-uk 2.179.2, Microcosm UK build b891aa69, SHA-256 `ae116bc3…165a`), on the October 2026 forecast. Static: no behavioural response.
- **Six simulations**, one at a time (`run.py`):
  - `current_law`: the model's baseline. In 2027-28 it raises the starter and basic limits by CPI, to £4,102.67 and £17,535.91 above the personal allowance, and taxes a Scottish taxpayer's property income on the main Scottish rates.
  - `rest_of_uk`: everyone taxed on the rest-of-UK schedule (`pays_scottish_income_tax` False), including its 24/44/49% property income rates in 2027-28.
  - `announced`: the Budget's schedule: starter and basic limits of £4,106 and £17,547 (band tops of £16,676 and £30,117), the upper thresholds frozen, and property income taxed 6p above the main rates (`scottish_budget.measures.scottish_property_rates`, `add_on=0.06`).
  - `announced_main_rates_only`: the same without the property income rates.
  - `upper_raised`: `announced` with the higher, advanced and top thresholds raised by 3.5%.
  - `higher_raised`: `announced` with the higher rate threshold alone raised, to £44,746.
- **Taxpayers.** People in Scotland with income tax above zero under the scenario named, on all income: earnings, pensions, self-employment, property, savings and dividends.
- **Less, same, more.** Income tax under the scenario against the same person's income tax in `rest_of_uk`: less by more than £1, within £1, or more by more than £1 (as the dashboard's `scotland_vs_rest_of_uk`).
- **Bands.** By where non-savings taxable income after allowances (`non_savings_income_after_allowances`) ends, with thresholds extended by gift aid as the model extends them.
- **Small samples.** The file holds 1,684 survey households in Scotland (14,895 person records; 1,429 survey households with an income tax payer). A figure resting on fewer than 30 survey households is withheld (`null` in `results.json`), and so is a count from which a withheld one could be had by subtraction: band counts with the thresholds raised are given for higher and above only, and the split by property income gives shares without counts. Counts are of distinct `source_household_id`, not records.
- **Rounding.** `results.json` gives weighted people to the nearest 10,000 only (`people_rounded`) and shares to 0.1 percentage points, the precision of the post; it holds no unrounded count. See "Rounding and what it protects" below.

## Results

All estimates. People are to the nearest 10,000 and shares to 0.1 percentage points, here and in the post; the post rounds £ to £5 million.

### Scotland against the rest-of-UK schedule

| Year, schedule | Taxpayers | Pay less | Pay the same or more | Survey households (less / same or more) |
| - | -: | -: | -: | -: |
| 2026-27, current law | 3.32m | 57.9% (1.92m) | 42.1% (1.40m) | 1,041 / 847 |
| 2027-28, model baseline | 3.32m | 59.1% (1.96m) | 40.9% (1.36m) | 1,058 / 837 |
| 2027-28, announced, main rates only | 3.32m | 59.2% (1.96m) | 40.8% (1.36m) | 1,059 / 837 |
| 2027-28, announced | 3.33m | 55.2% (1.84m) | 44.8% (1.49m) | 1,037 / 868 |

- In 2026-27 the three-way split is 57.9% less, 2.0% the same, 40.0% more (37 survey households pay the same). In 2027-28 the "same" group rests on 22 or 23 survey households, so "same" and "more" are given together.
- The announced starter and basic limits are £3.33 and £11.09 above the model baseline's, which moves the share by less than 0.1 percentage points.
- The whole fall from 59.2% to 55.2% comes from the property income rates. A Scottish taxpayer with property income pays 19 to 21% on it in the basic bands under the baseline, below the rest of the UK's 24%; under the Budget they pay 25 to 27%, above it. Among taxpayers without property income the share paying less is 58.7% under both.
- This step is the least certain. It rests on 92 survey households with taxable property income (about 210,000 taxpayers, 6.4% of the total, against the Scottish Government's "around 4.5 per cent"). The model's static yield from the 6p is £143 million, against the Commission's £76 million forecast. So the model probably overstates how many taxpayers the property rates move from paying less to paying more.
- 55.6% of taxpayers under the announced schedule have total income at or below £34,223, where a person with earnings only starts to pay more in Scotland.

### The Scottish Government's "over 52 per cent"

Our 55.2% is 3 percentage points above the Scottish Government's forecast that over 52% pay less. We cannot reproduce its calculation: the Budget document gives the figure without its method. What differs or may differ:

- **Data.** The Scottish Government and the Commission use HMRC's Survey of Personal Incomes, a sample of tax records. Ours is survey-based (Family Resources Survey, calibrated), with 1,429 Scottish survey households holding a taxpayer.
- **Where taxpayers sit.** The model has slightly fewer taxpayers above the higher rate threshold: 26.3% of taxpayers against the Commission's 27.2% (below).
- **Scope.** We count income tax on all income, including savings and dividends, which are taxed on the UK schedule in both cases, and treat a difference within £1 as the same. The Budget does not say how it treats either.

### Taxpayers by band

| | Model 2026-27 | SFC 2026-27 | Model 2027-28 | SFC 2027-28 |
| - | -: | -: | -: | -: |
| Taxpayers | 3.32m | 3.19m | 3.33m | 3.30m |
| Higher | 620,000 | 626,000 | 670,000 | 676,000 |
| Advanced | 150,000 | 150,000 | 170,000 | 166,000 |
| Top | 40,000 | 49,000 | 40,000 | 53,000 |
| Higher and above | 820,000 | 825,000 | 870,000 | 896,000 |
| Higher and above, share of taxpayers | 24.6% | 25.9% | 26.3% | 27.2% |

SFC: Scotland's Economic and Fiscal Forecasts, December 2026, Figure S4.4. Model counts are to the nearest 10,000, so the three bands need not sum to "higher and above", and the shares are from the unrounded weights. Model counts rest on 120 to 463 survey households a cell. The model's taxpayers include people who pay tax on savings or dividends only.

### The freeze of the upper thresholds against a 3.5% rise, 2027-28

- **Higher rate.** About 50,000 taxpayers (35 survey households) pay the higher rate with the threshold at £43,662 and would not at £44,746. Higher-and-above taxpayers: about 870,000 frozen, about 820,000 raised.
- **Advanced and top rates.** Withheld: 20 and 7 survey households have taxable income between the frozen and raised thresholds.
- **Taxpayers paying more.** About 870,000 pay more income tax because of the freeze (601 survey households), £243 a year on average. 92% of them pay £228, £293 or £424 more, the three steps in the post's household figures.
- **Static yield.** £213 million, about £215 million: £194 million from the higher rate threshold and £19 million from the advanced and top thresholds. One survey household with savings and dividend income only pays £33 less with the thresholds frozen, an artefact of how the model sets allowances against income types; it is under £0.1 million and `summarise.py` checks that without publishing the amount.

### Against the official costings

| | £ million, 2027-28 |
| - | -: |
| This analysis: freeze against 3.5%, static | 213 |
| This analysis: higher rate threshold, per £1,000 | 179 |
| Ready reckoner: higher rate threshold raised by £1,000 | 157 |
| Ready reckoners scaled to the 3.5% rises (157 × 1.084 + 5 × 2.177 + 1 × 4.363) | 185 |
| SFC, January 2026: freeze against thresholds raised by 2.3%, after behaviour | 124 |

- **Ready reckoner (£157m per £1,000 against our £179m).** The reckoners say "some behavioural responses are captured for Income Tax"; ours is static. A purely mechanical figure from the Commission's own 896,000 taxpayers above the threshold would be about 896,000 × £1,000 × 21% = £188 million, so the reckoner's £157 million is about a sixth below it. Ours is close to the mechanical figure for the model's 870,000 taxpayers above the threshold (870,000 × £210 = £183 million, less the part-effect on those within £1,000 of it).
- **SFC's £124 million.** It measures the freeze against thresholds raised by 2.3% (higher rate threshold £44,376, £714 above the frozen level), not 3.5% (£1,084 above), on its January 2026 forecast, and after behavioural responses. Scaled by 1,084 / 714 its higher-rate £116 million would be about £176 million.

## Rounding and what it protects

`results.json` holds weighted people to the nearest 10,000 and shares to three decimal places, each rounded from the unrounded weights. Two shares are written because the rounded counts would not give them: taxpayers with property income (6.4%) and taxpayers at the higher rate or above (26.3%).

Unrounded counts gave back groups under the floor:

- **Taxpayers the property rates add.** The announced and main-rates-only taxpayer counts differed by the people who pay tax only because of the 6p (4 survey households). Both now round to 3.33 million and 3.32 million.
- **Two more of the same kind.** "Higher and above" less "paying more because of the freeze" (one survey household), and the model baseline's "pay less" less the main-rates-only one (2 survey households). Each pair now rounds to the same figure.
- **Taxpayers with property income who pay less under the announced schedule (4 survey households; withheld).** Total paying less, minus the without-property share times taxpayers without property income, gave it to within 100 people.

What is left for the last one is a range, not an estimate. The post's three percentages (55.2%, 58.7% and 6.4%) are each good to ±0.05 percentage points, and together they place the withheld group between about 4,000 and 13,000 people (2% to 6% of taxpayers with property income). Using every figure in `results.json` together, the range is about 4,000 to 12,000. A narrower range would need the 58.7% or the 6.4% withheld, and the post's account of the fall from 59.2% to 55.2% needs both. The direction itself is not an estimate: the Budget taxes property income at 25 to 27% in the basic bands against the rest of the UK's 24%.

Commits on this branch before the rounding still hold the unrounded file.

## Run

```bash
export HUGGING_FACE_TOKEN=...   # private dataset; never commit it
uv run --extra model python analysis/income-tax-2027/run.py [path/to/microcosm_uk_2024_25.h5]
```

About a minute a simulation. Person arrays are cached in `.cache/income-tax-2027/` (ignored by git); `summarise.py` alone rebuilds `results.json` from them.
