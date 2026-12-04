# The £100 energy payment in Scotland, 2026-27

Analysis behind the PolicyEngine post on Scotland's £100 council tax credit for energy costs ([policyengine-app-v2#1656](https://github.com/PolicyEngine/policyengine-app-v2/pull/1656)). It stands apart from the dashboard pipeline: nothing here feeds `src/`, `public/` or the published results.

## The rule

The [Scottish Budget 2027-28](https://www.gov.scot/publications/scottish-budget-2027-to-2028/pages/1/) pays a one-off £100 to every household in council tax bands A to D, and to every household in bands E to H that receives Council Tax Reduction (CTR). England's Household Energy Payment stops at band D.

PolicyEngine UK models the UK payment for England only (`household_energy_payment`), so Scotland's rule is added here: £100 if `council_tax_band` is A to D, or E to H with `council_tax_reduction > 0`.

- `run.py` runs it as a PolicyEngine scenario. A second simulation pays the £100 through `ebr_council_tax_rebate`, the council tax rebate the model counts in household net income, as the dashboard's measure `council_tax_energy_credit` does. Every population figure is the change in `household_net_income` between the two simulations. The script checks that the change is £100 or nothing, that it goes to exactly the households the rule names, that no Council Tax Reduction award changes and that nobody outside Scotland is paid.
- `households.py` applies the rule to each example household's band and modelled CTR.

## Files

| File | Contents |
| - | - |
| `run.py` | Population estimate for Scotland: recipients, cost, income deciles |
| `results.json` | Output of `run.py` |
| `households.py` | Three example households, each with an English twin |
| `households.json` | Output of `households.py` |

## Run

From the repository root, with `HUGGING_FACE_TOKEN` set for the certified dataset:

```bash
uv run --no-project --with "policyengine[uk]==6.22.0" python -I analysis/energy-payment/run.py
uv run --no-project --with "policyengine[uk]==6.22.0" python -I analysis/energy-payment/households.py
```

## Method

- `pe.uk.managed_microsimulation()` on policyengine 6.22.0, policyengine-uk 2.179.2, certified dataset `microcosm_uk_2024_25` (build `uk-frs-calibration-attempt-20261203T195135Z-6608c43f`, SHA-256 `96b1c955…81a7`). `run.py` stops unless the file it loaded has the SHA-256 the release certifies, and records both in `results.json`.
- Period 2026 (2026-27): the First Minister expects payment in early 2027.
- Households with `country == "SCOTLAND"`: 7,198 records, weighted with `household_weight`. The dataset holds each survey household as several weighted records, so the 7,198 records come from 1,684 distinct survey households (`source_household_id`). Every sample size below counts distinct survey households.
- Static: no behavioural response, and no change in CTR take-up.
- Deciles are tenths of weighted households in Scotland ranked by `equiv_household_net_income`. The share of income uses `household_net_income`.
- No population figure is published on fewer than 3 distinct survey households, the dashboard's floor. Where an estimate rests on few, the table gives the count.

## Results

| | PolicyEngine estimate | Survey households | Published |
| - | -: | -: | -: |
| Households in Scotland | 2.58 million | 1,684 | |
| Households receiving £100 | 1.86 million (72%) | 1,382 | more than 1.9 million (Scottish Budget) |
| Cost at £100 each | £186 million | | £190 million (1.9 million × £100) |
| Bands A to D | 1.85 million | 1,371 | |
| Bands E to H on CTR | about 12,100 (£1.2 million) | 21 | 23,330 with a recorded band E to H, £2.3 million ([CTR statistics, March 2026, supplementary Table 4.2](https://www.gov.scot/publications/council-tax-reduction-scotland-2025-2026/documents/)) |
| Households with a CTR award | about 148,000 | 176 | 458,950 (March 2026) |

The model gives a CTR award to about a third of the administrative caseload, and its estimate of the extension, about 12,100 households, is about half the 23,330 the statistics record. It rests on 21 survey households, so it is imprecise. The post sizes the extension from the Scottish Government's statistics and gives the model's figure beside it.

### The extension by band

| | PolicyEngine estimate | Survey households |
| - | -: | -: |
| Band E on CTR | about 6,700 | 14 |
| Bands F to H on CTR | about 5,400 | 7 |

Bands F, G and H are shown together: at least one of them rests on fewer than 3 survey households, and a band shown alone could be found by subtraction.

There is no split of the extension by income decile: several decile cells hold fewer than 3 survey households. `results.json` records the survey households behind the extension in each decile only where there are at least 3, and `null` otherwise, which also hides whether a cell is empty. A survey household's records can fall in more than one decile, so the cells shown do not add up to the 21 behind the extension, and a suppressed cell cannot be found by subtraction. No weighted figure rests on fewer than 3 survey households.

### Income deciles (the whole rule)

| Decile | Average gain (£) | Share receiving | Gain (% of net income: total payments over total net income in the decile) | Survey households |
| -: | -: | -: | -: | -: |
| 1 | 89 | 89% | 0.54 | 392 |
| 2 | 83 | 83% | 0.30 | 345 |
| 3 | 80 | 80% | 0.23 | 360 |
| 4 | 82 | 82% | 0.20 | 396 |
| 5 | 73 | 73% | 0.15 | 347 |
| 6 | 78 | 78% | 0.15 | 372 |
| 7 | 75 | 75% | 0.13 | 329 |
| 8 | 61 | 61% | 0.09 | 278 |
| 9 | 59 | 59% | 0.08 | 298 |
| 10 | 41 | 41% | 0.03 | 324 |

The dashboard's measure `council_tax_energy_credit` pays the same rule in the same year and gives the same cost on this bundle, £186.0 million, with average gains by decile of £87, £82, £80, £77, £77, £75, £76, £58, £54 and £42 (PR #65, 4 December). Two things differ. Its deciles are tenths of people in Scotland (household weight times household size); the deciles here are tenths of households, as the post describes them. And it builds its simulations on the repository's forecast overlay, which this script does not apply. Neither has been tested as the cause: ranking by `household_weight * household_count_people` in `run.py` would show how much of the gap the ranking explains.

### England check

On the same run the model's own `household_energy_payment` reaches 19.65 million households in England, £1.96 billion.

### Example households

| Household | Band | Bill (£) | CTR (£) | England's rule | Scotland's rule |
| - | - | -: | -: | -: | -: |
| Single renter, 30, £28,000, rent £650 a month | C | 1,102.29 | 0 | £100 | £100 |
| Single pensioner, 72, full new State Pension (£12,547.60) and £2,000 private pension | F | 2,015.13 | 1,843.16 | £0 | £100 |
| Couple, 45, £45,000 and £30,000 | F | 2,686.84 | 0 | £0 | £0 |

Bills are Scotland's average band D charge for 2026-27 (£1,653.44) times the band's statutory ratio, less 25% for one adult. Claim flags for CTR, Pension Credit and Universal Credit are set true. An English twin of each household (North West) gives a modelled `household_energy_payment` of £100, £0 and £0.

## Limits

- Scotland also has a separate bands E to H relief with its own income rules. PolicyEngine UK does not model it, and the announcement does not say whether households receiving only that relief qualify.
- Neither the Budget nor the Deputy First Minister's letter gives a qualifying date.
